import { levelFor, type PlayerId, type RatingOption } from '@sudoku-fight/engine';
import {
  type GateRatingEntry,
  ratingKeysFor,
  ROOM_RULES,
  type RoomGate,
  type RoomTagline,
  type RoomVisibility,
} from '@sudoku-fight/protocol';
import { and, desc, eq, gt, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm';

import type { Db } from '../db';
import {
  opponentHistory,
  ratings,
  type RoomRow,
  roomListStrikes,
  rooms,
  roomVisits,
  type SanctionKind,
  serverSamples,
  userBlocks,
  users,
  userSanctions,
  xp,
} from '../db/schema';
import { activeSanction, autoBlockEnd, isSanctionActive } from './sanctions';
import { liveStrikes, shouldAutoBlock, type StrikeRule } from './strikes';

/**
 * The public rooms' rows (rooms spec §4, §9.4, §10, §13.3, §16.5, §18.2; phase B, stage 20): the room's settings in
 * one transaction, an account's facts (age, XP, level), the public-rooms blocks (user_sanctions) and the strikes of
 * [R52] (room_list_strikes), what one page of the list needs about its viewer (one query each, §16.7), and the
 * server's samples. The rules are the pure modules (publicList.ts, sanctions.ts, strikes.ts); this file only
 * reads and writes.
 */

// -- the room's settings (PATCH /v1/rooms/mine) -------------------------------------------------------------

export interface RoomSettingsPatch {
  tagline?: RoomTagline | null;
  visibility?: RoomVisibility;
  gate?: RoomGate;
  settledOnly?: boolean;
  /** null: automatic. */
  language?: string | null;
}

/**
 * The owner's room's settings, in one transaction with the row locked (as a code rotation locks it): only the keys
 * given change. `before` is the row as it was. Null when the owner has no room (PATCH answers 404 notOpen). The
 * caller checked a visibility of 'public' (the switch, the block, the email, the level) before.
 */
export async function setRoomSettings(
  db: Db,
  ownerId: PlayerId,
  patch: RoomSettingsPatch,
  now: number,
): Promise<{ before: RoomRow; room: RoomRow } | null> {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(rooms).where(eq(rooms.ownerId, ownerId)).for('update');
    if (before === undefined) return null;
    const set: Partial<typeof rooms.$inferInsert> = { updatedAt: new Date(now) };
    if (patch.tagline !== undefined) set.tagline = patch.tagline;
    if (patch.visibility !== undefined) set.visibility = patch.visibility;
    if (patch.gate !== undefined) set.gate = patch.gate;
    if (patch.settledOnly !== undefined) set.settledOnly = patch.settledOnly;
    if (patch.language !== undefined) set.language = patch.language;
    const [room] = await tx.update(rooms).set(set).where(eq(rooms.id, before.id)).returning();
    return { before, room: room! };
  });
}

/** A room's gate as stored (rooms.gate jsonb; written only through readRoomGate, read back as it is). */
export const gateOfRow = (row: Pick<RoomRow, 'gate'>): RoomGate => row.gate;

// -- an account's facts (§4) ----------------------------------------------------------------------------------

export interface AccountFacts {
  /** users.created_at. */
  createdAt: number;
  /** Total XP, and the level it reaches (engine levelFor). */
  xp: number;
  level: number;
  /** A stealth bot's persona (never in rooms). */
  persona: boolean;
}

/** One read: the account's age, XP and level. Null: no such live account. */
export async function accountFactsOf(db: Db, userId: PlayerId): Promise<AccountFacts | null> {
  const [row] = await db
    .select({ createdAt: users.createdAt, kind: users.kind, xp: xp.xp })
    .from(users)
    .leftJoin(xp, eq(xp.userId, users.id))
    .where(and(eq(users.id, userId), isNull(users.deletedAt)));
  if (row === undefined) return null;
  const total = row.xp ?? 0;
  return {
    createdAt: row.createdAt.getTime(),
    xp: total,
    level: levelFor(total).level,
    persona: row.kind === 'persona',
  };
}

/** The account's rating rows under the server's option, as the gate reads them. */
export async function gateRatingsOf(
  db: Db,
  userId: PlayerId,
  option: RatingOption,
): Promise<GateRatingEntry[]> {
  const rows = await db
    .select({
      key: ratings.ratingKey,
      rating: ratings.rating,
      games: ratings.games,
      provisional: ratings.provisional,
    })
    .from(ratings)
    .where(and(eq(ratings.userId, userId), inArray(ratings.ratingKey, ratingKeysFor(option))));
  return rows;
}

// -- sanctions (§13.3) ---------------------------------------------------------------------------------------

export interface SanctionRow {
  id: string;
  userId: PlayerId;
  kind: SanctionKind;
  level: string | null;
  until: number | null;
  auto: boolean;
  by: string | null;
  reason: string | null;
  createdAt: number;
  liftedAt: number | null;
}

const sanctionOf = (r: typeof userSanctions.$inferSelect): SanctionRow => ({
  id: r.id,
  userId: r.userId,
  kind: r.kind,
  level: r.level,
  until: r.until?.getTime() ?? null,
  auto: r.auto,
  by: r.by,
  reason: r.reason,
  createdAt: r.createdAt.getTime(),
  liftedAt: r.liftedAt?.getTime() ?? null,
});

/**
 * The public-rooms blocks in force at `now` among these accounts: each blocked one with its end (null: until
 * lifted). One query (the partial index of the open rows).
 */
export async function publicBlocksAmong(
  db: Db,
  userIds: readonly PlayerId[],
  now: number,
): Promise<Map<PlayerId, number | null>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select()
    .from(userSanctions)
    .where(
      and(
        inArray(userSanctions.userId, ids),
        eq(userSanctions.kind, 'publicRooms'),
        isNull(userSanctions.liftedAt),
        or(isNull(userSanctions.until), gt(userSanctions.until, new Date(now))),
      ),
    );
  const out = new Map<PlayerId, number | null>();
  for (const id of ids) {
    const active = activeSanction(rows.filter((r) => r.userId === id).map(sanctionOf), now);
    if (active !== null) out.set(id, active.until);
  }
  return out;
}

/** An account's sanctions (any kind), newest first. */
export async function sanctionsOf(db: Db, userId: PlayerId): Promise<SanctionRow[]> {
  const rows = await db
    .select()
    .from(userSanctions)
    .where(eq(userSanctions.userId, userId))
    .orderBy(desc(userSanctions.createdAt), desc(userSanctions.id));
  return rows.map(sanctionOf);
}

export async function sanctionById(db: Db, id: string): Promise<SanctionRow | null> {
  const [row] = await db.select().from(userSanctions).where(eq(userSanctions.id, id));
  return row === undefined ? null : sanctionOf(row);
}

/** The sanctions to review (§16.8): the automatic ones (or all), in force now (or all), newest first. */
export async function listSanctions(
  db: Db,
  o: { autoOnly: boolean; openOnly: boolean; now: number; limit?: number },
): Promise<(SanctionRow & { userName: string })[]> {
  const where = [];
  if (o.autoOnly) where.push(eq(userSanctions.auto, true));
  if (o.openOnly)
    where.push(
      isNull(userSanctions.liftedAt),
      or(isNull(userSanctions.until), gt(userSanctions.until, new Date(o.now))),
    );
  const rows = await db
    .select({ s: userSanctions, userName: users.displayName })
    .from(userSanctions)
    .innerJoin(users, eq(users.id, userSanctions.userId))
    .where(where.length === 0 ? undefined : and(...where))
    .orderBy(desc(userSanctions.createdAt), desc(userSanctions.id))
    .limit(o.limit ?? 200);
  return rows.map((r) => ({ ...sanctionOf(r.s), userName: r.userName }));
}

/** A new sanction row. */
export async function insertSanction(
  db: Db,
  s: {
    userId: PlayerId;
    kind: SanctionKind;
    until: number | null;
    auto: boolean;
    by: string | null;
    reason: string | null;
    now: number;
  },
): Promise<SanctionRow> {
  const [row] = await db
    .insert(userSanctions)
    .values({
      userId: s.userId,
      kind: s.kind,
      until: s.until === null ? null : new Date(s.until),
      auto: s.auto,
      by: s.by,
      reason: s.reason,
      createdAt: new Date(s.now),
    })
    .returning();
  return sanctionOf(row!);
}

/** Lift a sanction in force (null: none, or not in force). */
export async function liftSanction(db: Db, id: string, now: number): Promise<SanctionRow | null> {
  const before = await sanctionById(db, id);
  if (before === null || !isSanctionActive(before, now)) return null;
  const [row] = await db
    .update(userSanctions)
    .set({ liftedAt: new Date(now) })
    .where(and(eq(userSanctions.id, id), isNull(userSanctions.liftedAt)))
    .returning();
  return row === undefined ? null : sanctionOf(row);
}

/** A new end for a sanction in force (null: permanent). Null: none, or not in force. */
export async function extendSanction(
  db: Db,
  id: string,
  until: number | null,
  now: number,
): Promise<{ before: SanctionRow; after: SanctionRow } | null> {
  const before = await sanctionById(db, id);
  if (before === null || !isSanctionActive(before, now)) return null;
  const [row] = await db
    .update(userSanctions)
    .set({ until: until === null ? null : new Date(until) })
    .where(and(eq(userSanctions.id, id), isNull(userSanctions.liftedAt)))
    .returning();
  return row === undefined ? null : { before, after: sanctionOf(row) };
}

// -- [R52]: the strikes and the automatic block ------------------------------------------------------------

/**
 * An owner took out (or banned) a guest who came from the list (strikes.ts): the strike written (one per guest and
 * owner, the latest), the guest's stale ones deleted, and when 3 different owners are within the window and no
 * public-rooms block is in force, the automatic one written. One transaction. The new block, or null.
 */
export async function recordStrike(
  db: Db,
  s: { userId: PlayerId; ownerId: PlayerId; now: number; rule?: StrikeRule },
): Promise<SanctionRow | null> {
  return db.transaction(async (tx) => {
    const at = new Date(s.now);
    await tx
      .insert(roomListStrikes)
      .values({ userId: s.userId, ownerId: s.ownerId, at })
      .onConflictDoUpdate({ target: [roomListStrikes.userId, roomListStrikes.ownerId], set: { at } });
    const rows = await tx
      .select({ ownerId: roomListStrikes.ownerId, at: roomListStrikes.at })
      .from(roomListStrikes)
      .where(eq(roomListStrikes.userId, s.userId));
    const strikes = rows.map((r) => ({ ownerId: r.ownerId, at: r.at.getTime() }));
    const { stale } = liveStrikes(strikes, s.now, s.rule);
    if (stale.length > 0)
      await tx.delete(roomListStrikes).where(
        and(
          eq(roomListStrikes.userId, s.userId),
          inArray(
            roomListStrikes.ownerId,
            stale.map((x) => x.ownerId),
          ),
        ),
      );
    const blocked = (await publicBlocksAmong(tx, [s.userId], s.now)).has(s.userId);
    if (!shouldAutoBlock(strikes, s.now, blocked, s.rule)) return null;
    return insertSanction(tx, {
      userId: s.userId,
      kind: 'publicRooms',
      until: autoBlockEnd(s.now, (s.rule ?? ROOM_RULES.autoPublicBlock).holdMs),
      auto: true,
      by: null,
      reason: null,
      now: s.now,
    });
  });
}

/** The owner lifted that kick or ban ("בטל"): the owner's strike of that guest goes (a mistake does not count). */
export async function removeStrike(db: Db, userId: PlayerId, ownerId: PlayerId): Promise<void> {
  await db
    .delete(roomListStrikes)
    .where(and(eq(roomListStrikes.userId, userId), eq(roomListStrikes.ownerId, ownerId)));
}

/**
 * An admin lifted the automatic block of [R52] (judged it unfair): the guest's strikes go with it, so the next kick
 * from the list starts a new count and does not block again at once.
 */
export async function clearStrikes(db: Db, userId: PlayerId): Promise<void> {
  await db.delete(roomListStrikes).where(eq(roomListStrikes.userId, userId));
}

// -- one page of the list, the viewer's facts (§16.7: one query each) ----------------------------------------

/** Every account among `ids` in a block with the viewer, either way. */
export async function blockedWith(
  db: Db,
  viewerId: PlayerId,
  ids: readonly PlayerId[],
): Promise<Set<PlayerId>> {
  const others = [...new Set(ids)].filter((id) => id !== viewerId);
  if (others.length === 0) return new Set();
  const rows = await db
    .select({ blockerId: userBlocks.blockerId, blockedId: userBlocks.blockedId })
    .from(userBlocks)
    .where(
      or(
        and(eq(userBlocks.blockerId, viewerId), inArray(userBlocks.blockedId, others)),
        and(eq(userBlocks.blockedId, viewerId), inArray(userBlocks.blockerId, others)),
      ),
    );
  return new Set(rows.map((r) => (r.blockerId === viewerId ? r.blockedId : r.blockerId)));
}

/** The rooms of the viewer's visit rows. */
export async function visitedRoomIdsOf(db: Db, userId: PlayerId): Promise<Set<string>> {
  const rows = await db
    .select({ roomId: roomVisits.roomId })
    .from(roomVisits)
    .where(eq(roomVisits.userId, userId));
  return new Set(rows.map((r) => r.roomId));
}

/** Of these owners, those the viewer played with in a room, both invited (room_played_at) [R47]. */
export async function playedTogetherAmong(
  db: Db,
  viewerId: PlayerId,
  ownerIds: readonly PlayerId[],
): Promise<Set<PlayerId>> {
  const ids = [...new Set(ownerIds)];
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ opponentId: opponentHistory.opponentId })
    .from(opponentHistory)
    .where(
      and(
        eq(opponentHistory.userId, viewerId),
        inArray(opponentHistory.opponentId, ids),
        isNotNull(opponentHistory.roomPlayedAt),
      ),
    );
  return new Set(rows.map((r) => r.opponentId));
}

/** Which of these accounts are a stealth bot's personas. */
export async function personasAmong(db: Db, ids: readonly PlayerId[]): Promise<Set<PlayerId>> {
  const list = [...new Set(ids)];
  if (list.length === 0) return new Set();
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(users.id, list), eq(users.kind, 'persona')));
  return new Set(rows.map((r) => r.id));
}

// -- the server's samples (§18.2) ----------------------------------------------------------------------------

export interface ServerSample {
  at: number;
  connections: number;
  roomMembers: number;
  publicRooms: number;
  privateSessions2plus: number;
  queue: number;
}

/** Days a sample is kept. */
export const SAMPLE_KEEP_DAYS = 60;

/** One sample written, and the ones older than SAMPLE_KEEP_DAYS deleted. */
export async function writeSample(db: Db, s: ServerSample): Promise<void> {
  await db
    .insert(serverSamples)
    .values({
      at: new Date(s.at),
      connections: s.connections,
      roomMembers: s.roomMembers,
      publicRooms: s.publicRooms,
      privateSessions2plus: s.privateSessions2plus,
      queue: s.queue,
    })
    .onConflictDoNothing();
  await db.delete(serverSamples).where(lte(serverSamples.at, new Date(s.at - SAMPLE_KEEP_DAYS * 86_400_000)));
}

// -- a deleted account -------------------------------------------------------------------------------------

/** Inside the deletion's transaction (store.ts forgetRooms): the account's sanctions and strikes either way. */
export async function forgetPublicRows(db: Db, userId: PlayerId): Promise<void> {
  await db.delete(userSanctions).where(eq(userSanctions.userId, userId));
  await db
    .delete(roomListStrikes)
    .where(or(eq(roomListStrikes.userId, userId), eq(roomListStrikes.ownerId, userId)));
}
