import type { PlayerId } from '@sudoku-fight/engine';
import {
  isCountryCode,
  normalizeAvatarId,
  ROOM_RULES,
  type RoomBan,
  type RoomBanKind,
  type RoomCodeRotations,
  type RoomOwner,
  type RoomTagline,
  type RoomVia,
  type RoomVisibility,
} from '@sudoku-fight/protocol';
import { and, desc, eq, gt, inArray } from 'drizzle-orm';

import { uniqueViolation } from '../accounts/store';
import type { Db } from '../db';
import { type RoomRow, roomBans, roomCodesRetired, rooms, roomVisits, users } from '../db/schema';
import { bansView, isBanActive, nextBan } from './bans';
import { type CodeRotationRules, codeRotationsOf, retryAfterMsOf } from './codeRotation';
import { drawFreeRoomCode } from './codeStore';
import { forgetPublicRows } from './publicStore';
import type { RandomInt } from './codes';
import { recordVisit, type VisitRow } from './visits';

/**
 * The permanent rooms' rows (§16.5): the room of an account, its kicks and bans, the visit rows, and what an
 * account's deletion does to them. The rules are the pure modules (codes.ts, bans.ts, visits.ts); this file
 * only reads and writes, each change in one transaction. The routes (step 5) and the room (step 4) call it.
 */

const ROOM_CODE_UNIQUE = 'rooms_code_unique';

/**
 * The account's room, made on its first entry (§3.1, POST /v1/rooms/mine/enter): a free code from
 * drawFreeRoomCode in the transaction that inserts it. Two entries at once: one inserts, the other reads that
 * row. A code taken in between (the unique index) is drawn again. Throws when no code could be drawn
 * (the route answers 503 unavailable).
 */
export async function ensureRoom(
  db: Db,
  ownerId: PlayerId,
  o: { random: RandomInt; now: number; maxDraws?: number },
): Promise<{ room: RoomRow; created: boolean }> {
  const existing = await roomOfOwner(db, ownerId);
  if (existing !== null) return { room: existing, created: false };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const made = await db.transaction(async (tx) => {
        const code = await drawFreeRoomCode(tx, {
          random: o.random,
          now: o.now,
          ...(o.maxDraws === undefined ? {} : { maxDraws: o.maxDraws }),
        });
        if (code === null) throw new Error('No free room code was drawn');
        const at = new Date(o.now);
        const [row] = await tx
          .insert(rooms)
          .values({ ownerId, code, gameType: ROOM_RULES.defaultGameType, createdAt: at, updatedAt: at })
          .onConflictDoNothing({ target: rooms.ownerId })
          .returning();
        return row ?? null;
      });
      if (made !== null) return { room: made, created: true };
      const raced = await roomOfOwner(db, ownerId);
      if (raced !== null) return { room: raced, created: false };
    } catch (err) {
      if (uniqueViolation(err) !== ROOM_CODE_UNIQUE) throw err;
    }
  }
  throw new Error(`No room could be made for ${ownerId}`);
}

export async function roomOfOwner(db: Db, ownerId: PlayerId): Promise<RoomRow | null> {
  const [row] = await db.select().from(rooms).where(eq(rooms.ownerId, ownerId)).limit(1);
  return row ?? null;
}

export async function roomById(db: Db, roomId: string): Promise<RoomRow | null> {
  const [row] = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
  return row ?? null;
}

/** The room of a canonical code (normalizeRoomCode's), or null: no room has it. */
export async function roomByCode(db: Db, code: string): Promise<RoomRow | null> {
  const [row] = await db.select().from(rooms).where(eq(rooms.code, code)).limit(1);
  return row ?? null;
}

/** The code's generation (A2, D158): rooms.code_set_at in ms, 0 for the room's first code. */
export const codeGenOf = (row: Pick<RoomRow, 'codeSetAt'>): number => row.codeSetAt?.getTime() ?? 0;

// -- the settings (A2: §3.2 "החלף קוד", §3.4 "סגנון החדר") ----------------------------------------------------

/**
 * When this room's code was rotated, within `windowMs` before `now` (its 'rotated' retirement rows; the
 * partial index room_codes_retired_room_idx serves it). Older rows don't count against the cap (codeRotation.ts).
 */
export async function rotationTimesOf(
  db: Db,
  roomId: string,
  now: number,
  windowMs: number = ROOM_RULES.codeRotations.windowMs,
): Promise<number[]> {
  const rows = await db
    .select({ retiredAt: roomCodesRetired.retiredAt })
    .from(roomCodesRetired)
    .where(
      and(
        eq(roomCodesRetired.roomId, roomId),
        eq(roomCodesRetired.reason, 'rotated'),
        gt(roomCodesRetired.retiredAt, new Date(now - windowMs)),
      ),
    );
  return rows.map((r) => r.retiredAt.getTime());
}

/** "החלף קוד" of this room as the owner's settings show it (left, max, nextAt). */
export async function rotationsOf(
  db: Db,
  roomId: string,
  now: number,
  rules: CodeRotationRules = ROOM_RULES.codeRotations,
): Promise<RoomCodeRotations> {
  return codeRotationsOf(await rotationTimesOf(db, roomId, now, rules.windowMs), now, rules);
}

export type RotateRoomCodeResult =
  | {
      ok: true;
      /** The row with its new code. */
      room: RoomRow;
      /** The code it had (for the caller to compare; never logged). */
      oldCode: string;
      /** After this rotation. */
      rotations: RoomCodeRotations;
      /** The room's `code` visit rows deleted (D157). */
      visitsDeleted: number;
    }
  | { ok: false; error: 'noRoom' }
  | { ok: false; error: 'cap'; retryAfterMs: number; rotations: RoomCodeRotations };

/**
 * The owner's room row, locked until the transaction ends (SELECT … FOR UPDATE): two rotations at the same moment
 * count the cap one after the other, never both under it.
 */
export function ownerRoomLocked(tx: Db, ownerId: PlayerId) {
  return tx.select().from(rooms).where(eq(rooms.ownerId, ownerId)).for('update');
}

/**
 * "החלף קוד" (A2; §3.2) [R3] [S35], in one transaction: the room's row locked (FOR UPDATE: two rotations at once
 * are taken one after the other, so they never pass the cap together); its rotations in the window read from
 * the retirement rows; at the cap nothing is written (`cap`, with how long until one frees). Else a free code is
 * drawn (drawFreeRoomCode: no room has it, not retired in the last 180 days), the old code retires as 'rotated'
 * with the room's id, the row takes the new code and `code_set_at`, and the room's `code` visit rows go (an old
 * code's holder loses the one-tap way back; `list` rows stay). A new code taken by another room in between (the
 * unique index) is drawn again. Throws when no code could be drawn.
 */
export async function rotateRoomCode(
  db: Db,
  o: { ownerId: PlayerId; random: RandomInt; now: number; rules?: CodeRotationRules; maxDraws?: number },
): Promise<RotateRoomCodeResult> {
  const rules = o.rules ?? ROOM_RULES.codeRotations;
  const at = new Date(o.now);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.transaction(async (tx): Promise<RotateRoomCodeResult> => {
        const [row] = await ownerRoomLocked(tx, o.ownerId);
        if (row === undefined) return { ok: false, error: 'noRoom' };
        const times = await rotationTimesOf(tx, row.id, o.now, rules.windowMs);
        const before = codeRotationsOf(times, o.now, rules);
        if (before.left < 1)
          return {
            ok: false,
            error: 'cap',
            retryAfterMs: retryAfterMsOf(times, o.now, rules),
            rotations: before,
          };
        const code = await drawFreeRoomCode(tx, {
          random: o.random,
          now: o.now,
          ...(o.maxDraws === undefined ? {} : { maxDraws: o.maxDraws }),
        });
        if (code === null) throw new Error('No free room code was drawn');
        const retired = { retiredAt: at, reason: 'rotated' as const, roomId: row.id };
        await tx
          .insert(roomCodesRetired)
          .values({ code: row.code, ...retired })
          .onConflictDoUpdate({ target: roomCodesRetired.code, set: retired });
        const [room] = await tx
          .update(rooms)
          .set({ code, codeSetAt: at, updatedAt: at })
          .where(eq(rooms.id, row.id))
          .returning();
        const gone = await tx
          .delete(roomVisits)
          .where(and(eq(roomVisits.roomId, row.id), eq(roomVisits.via, 'code')))
          .returning({ userId: roomVisits.userId });
        return {
          ok: true,
          room: room!,
          oldCode: row.code,
          rotations: codeRotationsOf([...times, o.now], o.now, rules),
          visitsDeleted: gone.length,
        };
      });
    } catch (err) {
      if (uniqueViolation(err) !== ROOM_CODE_UNIQUE) throw err;
    }
  }
  throw new Error(`No new code could be set for the room of ${o.ownerId}`);
}

/** "סגנון החדר" (A2; §3.4) [R4]: the owner's room's tagline (null: none). Null when the owner has no room. */
export async function setRoomTagline(
  db: Db,
  ownerId: PlayerId,
  tagline: RoomTagline | null,
  now: number,
): Promise<RoomRow | null> {
  const [row] = await db
    .update(rooms)
    .set({ tagline, updatedAt: new Date(now) })
    .where(eq(rooms.ownerId, ownerId))
    .returning();
  return row ?? null;
}

/**
 * A room's visibility (the admin's "הפוך לפרטי", A2; phase B: a block, the idle question), in the caller's
 * transaction when it gives one: `from`, what it was, or null when there is no such room. The same value again writes nothing
 * (`changed` false).
 */
export async function setRoomVisibility(
  db: Db,
  roomId: string,
  visibility: RoomVisibility,
  now: number,
): Promise<{ from: RoomVisibility; ownerId: PlayerId; changed: boolean } | null> {
  const [row] = await db
    .select({ visibility: rooms.visibility, ownerId: rooms.ownerId })
    .from(rooms)
    .where(eq(rooms.id, roomId))
    .for('update');
  if (row === undefined) return null;
  if (row.visibility === visibility) return { from: row.visibility, ownerId: row.ownerId, changed: false };
  await db
    .update(rooms)
    .set({ visibility, updatedAt: new Date(now) })
    .where(eq(rooms.id, roomId));
  return { from: row.visibility, ownerId: row.ownerId, changed: true };
}

// -- kicks and bans (§7.1) -----------------------------------------------------------------------------------

/** The row of this player in this room when it refuses them now (an ended kick is deleted on the way). */
export async function activeBanOf(
  db: Db,
  roomId: string,
  userId: PlayerId,
  now: number,
): Promise<{ kind: RoomBanKind; until: number | null } | null> {
  const [row] = await db
    .select({ kind: roomBans.kind, until: roomBans.until })
    .from(roomBans)
    .where(and(eq(roomBans.roomId, roomId), eq(roomBans.userId, userId)));
  if (row === undefined) return null;
  const ban = { kind: row.kind, until: row.until?.getTime() ?? null };
  if (isBanActive(ban, now)) return ban;
  await db.delete(roomBans).where(and(eq(roomBans.roomId, roomId), eq(roomBans.userId, userId)));
  return null;
}

/** Bans (kind 'ban') of the room: the cap counts these only. */
export async function banCountOf(db: Db, roomId: string): Promise<number> {
  const rows = await db
    .select({ userId: roomBans.userId })
    .from(roomBans)
    .where(and(eq(roomBans.roomId, roomId), eq(roomBans.kind, 'ban')));
  return rows.length;
}

/**
 * A kick or ban the session accepted (session.ts kick()), written at once with the target's visit row of
 * this room deleted, in one transaction. False when nothing changed (a kick or ban over a ban).
 */
export async function writeBan(
  db: Db,
  b: { roomId: string; userId: PlayerId; kind: RoomBanKind; via: RoomVia; now: number },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ kind: roomBans.kind, until: roomBans.until })
      .from(roomBans)
      .where(and(eq(roomBans.roomId, b.roomId), eq(roomBans.userId, b.userId)))
      .for('update');
    await tx.delete(roomVisits).where(and(eq(roomVisits.roomId, b.roomId), eq(roomVisits.userId, b.userId)));
    const next = nextBan(
      row === undefined ? null : { kind: row.kind, until: row.until?.getTime() ?? null },
      { kind: b.kind, via: b.via },
      b.now,
    );
    if (next === null) return false;
    const values = {
      kind: next.kind,
      until: next.until === null ? null : new Date(next.until),
      via: next.via,
      createdAt: new Date(next.createdAt),
    };
    await tx
      .insert(roomBans)
      .values({ roomId: b.roomId, userId: b.userId, ...values })
      .onConflictDoUpdate({ target: [roomBans.roomId, roomBans.userId], set: values });
    return true;
  });
}

/** GET /v1/rooms/mine/bans: the rows in force, newest first, with names; ended kicks are deleted first. */
export async function listBans(
  db: Db,
  roomId: string,
  now: number,
): Promise<{ bans: RoomBan[]; banCount: number }> {
  const rows = await db
    .select({
      userId: roomBans.userId,
      kind: roomBans.kind,
      until: roomBans.until,
      via: roomBans.via,
      createdAt: roomBans.createdAt,
      name: users.displayName,
      avatarId: users.avatarId,
    })
    .from(roomBans)
    .innerJoin(users, eq(users.id, roomBans.userId))
    .where(eq(roomBans.roomId, roomId));
  const view = bansView(
    rows.map((r) => ({ ...r, until: r.until?.getTime() ?? null, createdAt: r.createdAt.getTime() })),
    now,
  );
  if (view.expired.length > 0)
    await db.delete(roomBans).where(and(eq(roomBans.roomId, roomId), inArray(roomBans.userId, view.expired)));
  return {
    bans: view.live.map((r) => ({
      playerId: r.userId,
      name: r.name,
      avatarId: normalizeAvatarId(r.avatarId),
      kind: r.kind,
      until: r.until,
      createdAt: r.createdAt,
    })),
    banCount: view.banCount,
  };
}

/** DELETE /v1/rooms/mine/bans/:playerId: lifts a kick or a ban; the visit row does not come back (§7.1). */
export async function liftBan(db: Db, roomId: string, userId: PlayerId): Promise<void> {
  await db.delete(roomBans).where(and(eq(roomBans.roomId, roomId), eq(roomBans.userId, userId)));
}

// -- "חדרים שהייתי בהם" (§8.8) -------------------------------------------------------------------------------

/**
 * A successful entry into someone else's room: the row upserted (via only up to 'code') and the player's
 * oldest rows past ROOM_RULES.maxVisited deleted, in one transaction. Never call it for the owner's own room.
 */
export async function recordVisitRow(
  db: Db,
  v: { userId: PlayerId; roomId: string; via: RoomVia; now: number; max?: number },
): Promise<void> {
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ roomId: roomVisits.roomId, via: roomVisits.via, lastVisitAt: roomVisits.lastVisitAt })
      .from(roomVisits)
      .where(eq(roomVisits.userId, v.userId))
      .for('update');
    const { row, drop } = recordVisit(
      rows.map((r): VisitRow => ({ ...r, lastVisitAt: r.lastVisitAt.getTime() })),
      { roomId: v.roomId, via: v.via, at: v.now },
      v.max,
    );
    const set = { via: row.via, lastVisitAt: new Date(row.lastVisitAt) };
    await tx
      .insert(roomVisits)
      .values({ userId: v.userId, roomId: row.roomId, ...set })
      .onConflictDoUpdate({ target: [roomVisits.userId, roomVisits.roomId], set });
    if (drop.length > 0)
      await tx
        .delete(roomVisits)
        .where(and(eq(roomVisits.userId, v.userId), inArray(roomVisits.roomId, drop)));
  });
}

/** The player's visit row of this room (visited/join needs one), or null. */
export async function visitOf(db: Db, userId: PlayerId, roomId: string): Promise<RoomVia | null> {
  const [row] = await db
    .select({ via: roomVisits.via })
    .from(roomVisits)
    .where(and(eq(roomVisits.userId, userId), eq(roomVisits.roomId, roomId)));
  return row?.via ?? null;
}

/** The player's rows, newest first, with each room's owner (for visitedRoomsView). */
export async function visitRowsOf(
  db: Db,
  userId: PlayerId,
  max: number = ROOM_RULES.maxVisited,
): Promise<(VisitRow & { ownerId: PlayerId; owner: RoomOwner })[]> {
  const rows = await db
    .select({
      roomId: roomVisits.roomId,
      via: roomVisits.via,
      lastVisitAt: roomVisits.lastVisitAt,
      ownerId: rooms.ownerId,
      name: users.displayName,
      avatarId: users.avatarId,
      country: users.country,
    })
    .from(roomVisits)
    .innerJoin(rooms, eq(rooms.id, roomVisits.roomId))
    .innerJoin(users, eq(users.id, rooms.ownerId))
    .where(eq(roomVisits.userId, userId))
    .orderBy(desc(roomVisits.lastVisitAt))
    .limit(max);
  return rows.map((r) => ({
    roomId: r.roomId,
    via: r.via,
    lastVisitAt: r.lastVisitAt.getTime(),
    ownerId: r.ownerId,
    owner: {
      name: r.name,
      avatarId: normalizeAvatarId(r.avatarId),
      country: isCountryCode(r.country) ? r.country : null,
    },
  }));
}

/** DELETE /v1/rooms/visited/:roomId: nothing to say when it is not there. */
export async function removeVisit(db: Db, userId: PlayerId, roomId: string): Promise<void> {
  await db.delete(roomVisits).where(and(eq(roomVisits.userId, userId), eq(roomVisits.roomId, roomId)));
}

// -- a deleted account (§15, §16.5) ----------------------------------------------------------------------------

/**
 * What an account's deletion does to rooms, inside the deletion's own transaction (accounts are anonymized,
 * not deleted, so the cascades of users do not fire): the account's room goes (with its bans, visit rows and
 * sessions; its games keep their history with room_id null) and its code retires as 'deleted' for
 * ROOM_RULES.codeRetireMs (its earlier codes, retired 'rotated', stay retired, their room_id set null); and the
 * account's own bans and visit rows in other rooms go. The caller closes the
 * live session first (roomClosed `closed` to everyone in it) and takes the account out of any room it sits in.
 */
export async function forgetRooms(db: Db, userId: PlayerId, now: number): Promise<void> {
  const own = await roomOfOwner(db, userId);
  if (own !== null) {
    await db
      .insert(roomCodesRetired)
      .values({ code: own.code, retiredAt: new Date(now), reason: 'deleted', roomId: null })
      .onConflictDoUpdate({
        target: roomCodesRetired.code,
        set: { retiredAt: new Date(now), reason: 'deleted', roomId: null },
      });
    await db.delete(rooms).where(eq(rooms.id, own.id));
  }
  await db.delete(roomBans).where(eq(roomBans.userId, userId));
  await db.delete(roomVisits).where(eq(roomVisits.userId, userId));
  // Phase B: the account's public-rooms blocks, and the strikes of [R52] either way.
  await forgetPublicRows(db, userId);
}
