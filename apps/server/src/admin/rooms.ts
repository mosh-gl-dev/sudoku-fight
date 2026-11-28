import {
  ADMIN_ROOM_SESSIONS_MAX,
  type AdminDayCount,
  type AdminRoomDetail,
  type AdminRooms,
  type AdminRoomSessionHistoryRow,
  type AdminRoomSessionRow,
  ROOM_RULES,
} from '@sudoku-fight/protocol';
import { and, count, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';

import { type Db, queryRows } from '../db';
import { roomBans, rooms, roomSessions, roomVisits, users } from '../db/schema';
import type { RoomsService } from '../roomsPermanent/service';
import { localDay, perDaySql, type StatsWindow } from './sql';

/**
 * The read-only "חדרים" page (phase A1; rooms spec §16.8, §16.7) [S30]:
 *   GET /admin/api/rooms?days=30           → AdminRooms: the live sessions (as the server holds them in memory: one
 *                                            machine), their counts, the connection budget, and per day the games
 *                                            played in rooms (games.room_id) and the sessions opened (room_sessions)
 *   GET /admin/api/rooms/owner/:playerId   → AdminRoomDetail: one player's room, its counts and latest sessions
 *
 * - Never a code: an admin sees a room (its id, owner, state, seats), not the key into it. Each row is copied field
 *   by field, so nothing else the service holds rides along.
 * - A server without the rooms (no database): no live sessions; the history still comes from the database.
 * - Actions ("סגור את החדר" and the rest) come in A2 / B, each written to admin_audit.
 */

/** What this page reads of the service. */
export type RoomsView = Pick<
  RoomsService,
  'adminSessions' | 'adminCounts' | 'connections' | 'adminSessionOf'
>;

function rowOf(r: AdminRoomSessionRow): AdminRoomSessionRow {
  return {
    roomId: r.roomId,
    sessionId: r.sessionId,
    ownerId: r.ownerId,
    ownerName: r.ownerName,
    visibility: r.visibility,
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
  const live = view?.adminCounts() ?? { open: 0, waiting: 0, playing: 0, members: 0 };
  return {
    counts: { ...live, rooms: made?.n ?? 0 },
    connections: view?.connections() ?? { used: 0, budget: ROOM_RULES.maxRoomConnections },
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
      createdAt: rooms.createdAt,
      lastOpenedAt: rooms.lastOpenedAt,
    })
    .from(rooms)
    .innerJoin(users, eq(users.id, rooms.ownerId))
    .where(eq(rooms.ownerId, playerId));
  if (room === undefined) return null;
  const [banRows, visitRows, sessions] = await Promise.all([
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
  ]);
  const live = view?.adminSessionOf(room.id) ?? null;
  return {
    roomId: room.id,
    ownerId: room.ownerId,
    ownerName: room.ownerName,
    gameType: room.gameType === 'fast' || room.gameType === 'hard' ? room.gameType : 'normal',
    visibility: room.visibility,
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
