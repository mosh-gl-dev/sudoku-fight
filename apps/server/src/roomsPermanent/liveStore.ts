import {
  GAME_TYPES,
  type GameType,
  type PlayerId,
  playerLeague,
  type RatingOption,
} from '@sudoku-fight/engine';
import {
  isCountryCode,
  NO_AVATAR_ID,
  normalizeAvatarId,
  ratingKeysFor,
  type RoomBanKind,
  type RoomClosedReason,
  type RoomOwner,
} from '@sudoku-fight/protocol';
import { and, desc, eq, gt, inArray, isNotNull, isNull, or } from 'drizzle-orm';

import type { Db } from '../db';
import { ratings, roomBans, rooms, roomSessions, users } from '../db/schema';
import type { RoomMemberProfile } from './rules';

/**
 * What the live rooms read and write besides store.ts (§15, §16.5): a member's card as the table shows it, the
 * suspended accounts among some, the active kicks and bans of one viewer, and the session rows (room_sessions:
 * no names) with rooms.last_opened_at and rooms.game_type. Each one a query or two; the rules are elsewhere.
 */

/** 'fast' (option B) or 'fast-2p' (option A): the game type of a rating key; null for any other key. */
function gameTypeOfKey(key: string): GameType | null {
  return GAME_TYPES.find((type) => key === type || key.startsWith(`${type}-`)) ?? null;
}

/**
 * A member's card (§15: read again on every way in): avatar, flag, and the rating of each game type the
 * player has a rated game of (the best of that type's keys, as the leaderboards show it), and (phase B) the league
 * tag. A deleted or unknown account reads as no avatar and no flag.
 */
export async function readMemberProfile(
  db: Db,
  userId: PlayerId,
  name: string,
  ratingOption: RatingOption,
): Promise<RoomMemberProfile> {
  const keys = ratingKeysFor(ratingOption);
  const [user] = await db
    .select({ avatarId: users.avatarId, country: users.country })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)));
  const rows = await db
    .select({ key: ratings.ratingKey, rating: ratings.rating, games: ratings.games })
    .from(ratings)
    .where(and(eq(ratings.userId, userId), inArray(ratings.ratingKey, keys), gt(ratings.games, 0)))
    .orderBy(desc(ratings.rating), desc(ratings.games), ratings.ratingKey);
  const byType: Partial<Record<GameType, number>> = {};
  for (const row of rows) {
    const type = gameTypeOfKey(row.key);
    if (type !== null && byType[type] === undefined) byType[type] = Math.round(row.rating);
  }
  return {
    id: userId,
    name,
    avatarId: user === undefined ? NO_AVATAR_ID : normalizeAvatarId(user.avatarId),
    country: user !== undefined && isCountryCode(user.country) ? user.country : null,
    ratings: byType,
    // Phase B: the league tag of a public room's card (as everywhere: settled keys only).
    league: playerLeague(rows),
  };
}

/** A room's owner as a ticket, a visited row or an inRoom answer shows them. */
export async function ownerCardOf(db: Db, ownerId: PlayerId): Promise<RoomOwner> {
  const [u] = await db
    .select({ name: users.displayName, avatarId: users.avatarId, country: users.country })
    .from(users)
    .where(eq(users.id, ownerId));
  return {
    name: u?.name ?? '',
    avatarId: u === undefined ? NO_AVATAR_ID : normalizeAvatarId(u.avatarId),
    country: u !== undefined && isCountryCode(u.country) ? u.country : null,
  };
}

/** The accounts among these that are suspended now. */
export async function suspendedAmong(db: Db, userIds: readonly PlayerId[]): Promise<Set<PlayerId>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(users.id, ids), isNotNull(users.suspendedAt)));
  return new Set(rows.map((r) => r.id));
}

/** The rooms (of these) where this account has a kick or a ban in force now. */
export async function bannedIn(
  db: Db,
  userId: PlayerId,
  roomIds: readonly string[],
  now: number,
): Promise<Set<string>> {
  if (roomIds.length === 0) return new Set();
  const rows = await db
    .select({ roomId: roomBans.roomId, kind: roomBans.kind })
    .from(roomBans)
    .where(
      and(
        eq(roomBans.userId, userId),
        inArray(roomBans.roomId, [...roomIds]),
        or(isNull(roomBans.until), gt(roomBans.until, new Date(now))),
      ),
    );
  return new Set(rows.map((r) => r.roomId));
}

/** The kind of this player's row in this room, whatever its end (a ban over a kick, the cap). */
export async function banKindOf(db: Db, roomId: string, userId: PlayerId): Promise<RoomBanKind | null> {
  const [row] = await db
    .select({ kind: roomBans.kind })
    .from(roomBans)
    .where(and(eq(roomBans.roomId, roomId), eq(roomBans.userId, userId)));
  return row?.kind ?? null;
}

/** The room's latest session row, for the seats kept after a server update (sessions.ts restartHoldOf). */
export async function latestSessionOf(
  db: Db,
  roomId: string,
): Promise<{ id: string; closeReason: string | null; closedAt: number | null } | null> {
  const [row] = await db
    .select({ id: roomSessions.id, closeReason: roomSessions.closeReason, closedAt: roomSessions.closedAt })
    .from(roomSessions)
    .where(eq(roomSessions.roomId, roomId))
    .orderBy(desc(roomSessions.openedAt))
    .limit(1);
  return row === undefined
    ? null
    : { id: row.id, closeReason: row.closeReason, closedAt: row.closedAt?.getTime() ?? null };
}

/** A session opened: its row, and rooms.last_opened_at. */
export async function writeSessionOpened(
  db: Db,
  s: { sessionId: string; roomId: string; now: number; wasPublic: boolean },
): Promise<void> {
  const at = new Date(s.now);
  await db.transaction(async (tx) => {
    await tx
      .insert(roomSessions)
      .values({ id: s.sessionId, roomId: s.roomId, openedAt: at, wasPublic: s.wasPublic });
    await tx.update(rooms).set({ lastOpenedAt: at, updatedAt: at }).where(eq(rooms.id, s.roomId));
  });
}

/** A session closed: when, why, and its summary (no names). */
export async function writeSessionClosed(
  db: Db,
  s: { sessionId: string; now: number; reason: RoomClosedReason; peakMembers: number; games: number },
): Promise<void> {
  await db
    .update(roomSessions)
    .set({
      closedAt: new Date(s.now),
      closeReason: s.reason,
      peakMembers: s.peakMembers,
      games: s.games,
    })
    .where(and(eq(roomSessions.id, s.sessionId), isNull(roomSessions.closedAt)));
}

/** The owner's choice of game type, kept for the next session [D82]. */
export async function saveRoomGameType(
  db: Db,
  roomId: string,
  gameType: GameType,
  now: number,
): Promise<void> {
  await db
    .update(rooms)
    .set({ gameType, updatedAt: new Date(now) })
    .where(eq(rooms.id, roomId));
}

/** Sessions a crash left open (closed_at null) are closed as `serverRestart` at start (§15). */
export async function closeOrphanSessions(db: Db, now: number): Promise<number> {
  const rows = await db
    .update(roomSessions)
    .set({ closedAt: new Date(now), closeReason: 'serverRestart' })
    .where(isNull(roomSessions.closedAt))
    .returning({ id: roomSessions.id });
  return rows.length;
}
