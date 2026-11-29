import {
  ADMIN_ROOM_CLOSE_PATH,
  ADMIN_ROOM_PRIVATE_PATH,
  ADMIN_ROOM_SESSIONS_MAX,
  type AdminAuditEntry,
  type AdminDayCount,
  type AdminRoomActionResult,
  type AdminRoomDetail,
  type AdminRooms,
  type AdminRoomSessionHistoryRow,
  type AdminRoomSessionRow,
  isRoomId,
  ROOM_RULES,
} from '@sudoku-fight/protocol';
import { and, count, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { json, type Request, type RequestHandler, type Response, Router } from 'express';
import { z } from 'zod';

import { type Db, queryRows } from '../db';
import { roomBans, rooms, roomSessions, roomVisits, users } from '../db/schema';
import { sendError } from '../http/errors';
import { adminName, recordRoomAction } from '../moderation/admin';
import { DEFAULT_CONNECTIONS_HARD_LIMIT, type RoomsService } from '../roomsPermanent/service';
import { getPublicSwitch, type RoomsPublicSwitchControl } from './publicRooms';
import { rotationTimesOf, setRoomVisibility } from '../roomsPermanent/store';
import type { AdminIdentity } from './session';
import { localDay, perDaySql, type StatsWindow } from './sql';

/**
 * The "חדרים" page (phases A1, A2; rooms spec §16.8, §16.7) [S30, S41]:
 *   GET  /admin/api/rooms?days=30           → AdminRooms: the live sessions (as the server holds them in memory: one
 *                                            machine), their counts, the connection budget, and per day the games
 *                                            played in rooms (games.room_id) and the sessions opened (room_sessions)
 *   GET  /admin/api/rooms/owner/:playerId   → AdminRoomDetail: one player's room, its counts, tagline, rotations in
 *                                            30 days, and latest sessions
 *   POST /admin/api/rooms/:roomId/close  {} → AdminRoomActionResult: "סגור את החדר" (A2, D163)
 *   POST /admin/api/rooms/:roomId/private {} → AdminRoomActionResult: "הפוך לפרטי" (A2, D164)
 * Phase B (stage 20): each live session's gate and language, the public ones counted, and the switch `rooms.public`
 * (./publicRooms.ts has its routes, the 18.2 metrics and the public-rooms blocks).
 *
 * - Never a code: an admin sees a room (its id, owner, state, seats), not the key into it. Each row is copied field
 *   by field, so nothing else the service holds rides along. The audit rows carry no code and no names.
 * - A server without the rooms (no database): no live sessions; the history still comes from the database.
 * - The actions are like the moderation ones (D165): a JSON `{}` body, a Google session where Google sign-in is
 *   offered (403 `googleRequired`: the audit log must name the admin), and one admin_audit row per action that
 *   changed something. "סגור את החדר" of a room with no live session: 404, nothing written. "הפוך לפרטי" of a
 *   private room: 200, nothing written (`audit: null`).
 */

/** What this page reads of the service, and its two actions. */
export type RoomsView = Pick<
  RoomsService,
  'adminSessions' | 'adminCounts' | 'connections' | 'adminSessionOf' | 'adminClose' | 'roomVisibilityChanged'
>;

function rowOf(r: AdminRoomSessionRow): AdminRoomSessionRow {
  return {
    roomId: r.roomId,
    sessionId: r.sessionId,
    ownerId: r.ownerId,
    ownerName: r.ownerName,
    visibility: r.visibility,
    gate: (r.gate ?? []).map((g) => ({ gameType: g.gameType, min: g.min, max: g.max })),
    language: r.language ?? null,
    phase: r.phase,
    locked: r.locked,
    closing: r.closing,
    members: r.members,
    away: r.away,
    maxMembers: r.maxMembers,
    inVoice: r.inVoice,
    games: r.games,
    openedAt: r.openedAt,
    gameStartedAt: r.gameStartedAt,
  };
}

export async function getRooms(
  db: Db,
  view: RoomsView | undefined,
  window: StatsWindow,
  publicSwitch?: RoomsPublicSwitchControl,
): Promise<AdminRooms> {
  const [gamesPerDay, sessionsPerDay, [made]] = await Promise.all([
    queryRows<{ day: string; count: number }>(
      db,
      perDaySql(
        window,
        sql`select ${localDay(sql`started_at`, window.tz)} as day from games
            where room_id is not null and started_at >= (select start from bounds)`,
      ),
    ) as Promise<AdminDayCount[]>,
    queryRows<{ day: string; count: number }>(
      db,
      perDaySql(
        window,
        sql`select ${localDay(sql`opened_at`, window.tz)} as day from room_sessions
            where opened_at >= (select start from bounds)`,
      ),
    ) as Promise<AdminDayCount[]>,
    db.select({ n: count() }).from(rooms),
  ]);
  const live = view?.adminCounts() ?? { open: 0, publicOpen: 0, waiting: 0, playing: 0, members: 0 };
  return {
    counts: { ...live, rooms: made?.n ?? 0 },
    connections: view?.connections() ?? {
      used: 0,
      budget: ROOM_RULES.maxRoomConnections,
      total: 0,
      hardLimit: DEFAULT_CONNECTIONS_HARD_LIMIT,
    },
    publicSwitch: await getPublicSwitch(publicSwitch),
    sessions: (view?.adminSessions() ?? []).map(rowOf),
    days: window.days,
    gamesPerDay,
    sessionsPerDay,
  };
}

/** One player's room; null when that player has none yet (404). */
export async function getRoomOfOwner(
  db: Db,
  view: RoomsView | undefined,
  playerId: string,
  now: number,
): Promise<AdminRoomDetail | null> {
  const [room] = await db
    .select({
      id: rooms.id,
      ownerId: rooms.ownerId,
      ownerName: users.displayName,
      gameType: rooms.gameType,
      visibility: rooms.visibility,
      tagline: rooms.tagline,
      createdAt: rooms.createdAt,
      lastOpenedAt: rooms.lastOpenedAt,
    })
    .from(rooms)
    .innerJoin(users, eq(users.id, rooms.ownerId))
    .where(eq(rooms.ownerId, playerId));
  if (room === undefined) return null;
  const [banRows, visitRows, sessions, rotations] = await Promise.all([
    db
      .select({ kind: roomBans.kind, n: count() })
      .from(roomBans)
      .where(and(eq(roomBans.roomId, room.id), or(isNull(roomBans.until), gt(roomBans.until, new Date(now)))))
      .groupBy(roomBans.kind),
    db.select({ n: count() }).from(roomVisits).where(eq(roomVisits.roomId, room.id)),
    db
      .select()
      .from(roomSessions)
      .where(eq(roomSessions.roomId, room.id))
      .orderBy(desc(roomSessions.openedAt))
      .limit(ADMIN_ROOM_SESSIONS_MAX),
    rotationTimesOf(db, room.id, now, ROOM_RULES.codeRotations.windowMs),
  ]);
  const live = view?.adminSessionOf(room.id) ?? null;
  return {
    roomId: room.id,
    ownerId: room.ownerId,
    ownerName: room.ownerName,
    gameType: room.gameType === 'fast' || room.gameType === 'hard' ? room.gameType : 'normal',
    visibility: room.visibility,
    tagline: room.tagline,
    codeRotations30d: rotations.length,
    createdAt: room.createdAt.getTime(),
    lastOpenedAt: room.lastOpenedAt?.getTime() ?? null,
    bans: banRows.find((r) => r.kind === 'ban')?.n ?? 0,
    kicks: banRows.find((r) => r.kind === 'kick')?.n ?? 0,
    visits: visitRows[0]?.n ?? 0,
    sessions: sessions.map((s): AdminRoomSessionHistoryRow => ({
      sessionId: s.id,
      openedAt: s.openedAt.getTime(),
      closedAt: s.closedAt?.getTime() ?? null,
      closeReason: s.closeReason,
      wasPublic: s.wasPublic,
      peakMembers: s.peakMembers,
      games: s.games,
    })),
    live: live === null ? null : rowOf(live),
  };
}

// ---- the actions (A2) ---------------------------------------------------------------------------------------

/**
 * "סגור את החדר" (D163): the live session closes now, or at the end of its running game for good (the owner's
 * return does not cancel it). Null: no such room, or no live session (nothing done, nothing written).
 */
export async function closeRoom(
  db: Db,
  view: RoomsView | undefined,
  roomId: string,
  admin: string,
  now: number,
): Promise<AdminRoomActionResult | null> {
  const [room] = await db
    .select({ ownerId: rooms.ownerId, visibility: rooms.visibility })
    .from(rooms)
    .where(eq(rooms.id, roomId));
  if (room === undefined || view === undefined) return null;
  const before = view.adminSessionOf(roomId);
  if (before === null) return null;
  // The audit row first, and the close inside its transaction (D165): a close that cannot be written is not done,
  // and a session gone in the meantime rolls the row back (404, nothing written).
  try {
    return await db.transaction(async (tx): Promise<AdminRoomActionResult> => {
      const audit = await recordRoomAction(
        tx,
        admin,
        'roomClose',
        room.ownerId,
        { roomId, sessionId: before.sessionId, phase: before.phase, members: before.members },
        now,
      );
      const done = view.adminClose(roomId);
      if (done === null) throw new NotLive();
      return { live: done.after === null ? null : rowOf(done.after), visibility: room.visibility, audit };
    });
  } catch (error) {
    if (error instanceof NotLive) return null;
    throw error;
  }
}

/** The session closed between the check and the close: the audit row is rolled back. */
class NotLive extends Error {}

/**
 * "הפוך לפרטי" (D164): rooms.visibility 'private' and its audit row in one transaction, then the live session.
 * Already private: nothing written (`audit: null`). Null: no such room.
 */
export async function makeRoomPrivate(
  db: Db,
  view: RoomsView | undefined,
  roomId: string,
  admin: string,
  now: number,
): Promise<AdminRoomActionResult | null> {
  const done = await db.transaction(async (tx): Promise<{ audit: AdminAuditEntry | null } | null> => {
    const r = await setRoomVisibility(tx, roomId, 'private', now);
    if (r === null) return null;
    if (!r.changed) return { audit: null };
    return {
      audit: await recordRoomAction(tx, admin, 'roomPrivate', r.ownerId, { roomId, from: r.from }, now),
    };
  });
  if (done === null) return null;
  if (done.audit !== null) view?.roomVisibilityChanged(roomId, 'private');
  const live = view?.adminSessionOf(roomId) ?? null;
  return { live: live === null ? null : rowOf(live), visibility: 'private', audit: done.audit };
}

export interface RoomsAdminDeps {
  db: Db;
  now: () => number;
  rooms?: RoomsView;
  /** The signed-in admin of the request (the session check ran before). */
  adminOf: (req: Request) => AdminIdentity | null;
  /** The server offers Google sign-in: the actions want a Google session (403 `googleRequired` otherwise). */
  googleRequired: boolean;
}

const emptyBody = z.strictObject({});

/** POST /rooms/:roomId/close and /rooms/:roomId/private, mounted by admin/router.ts behind its session check. */
export function roomsAdminRoutes({ db, now, rooms: view, adminOf, googleRequired }: RoomsAdminDeps): Router {
  const router = Router();

  /** A JSON `{}` body, the admin (Google where required), and a room id; else the answer is sent, null back. */
  function actor(req: Request, res: Response): { admin: string; roomId: string } | null {
    if (!emptyBody.safeParse(req.body).success) {
      sendError(res, 400, 'badRequest', 'send Content-Type: application/json and a body of {}');
      return null;
    }
    const who = adminOf(req);
    if (who === null) {
      sendError(res, 401, 'unauthorized');
      return null;
    }
    if (googleRequired && who.method !== 'google') {
      sendError(
        res,
        403,
        'googleRequired',
        'admin actions need a Google sign-in (the audit log names the admin)',
      );
      return null;
    }
    const roomId = req.params.roomId;
    if (!isRoomId(roomId)) {
      sendError(res, 404, 'notFound');
      return null;
    }
    return { admin: adminName(who), roomId };
  }

  const action =
    (run: typeof closeRoom): RequestHandler =>
    async (req, res) => {
      const a = actor(req, res);
      if (a === null) return;
      const result = await run(db, view, a.roomId, a.admin, now());
      if (result === null) return sendError(res, 404, 'notFound');
      res.json(result);
    };

  router.post(ADMIN_ROOM_CLOSE_PATH, json({ limit: 1024 }), action(closeRoom));
  router.post(ADMIN_ROOM_PRIVATE_PATH, json({ limit: 1024 }), action(makeRoomPrivate));
  return router;
}
