import type { GameType, League, PlayerId } from '@sudoku-fight/engine';
import {
  type AvatarId,
  type CountryCode,
  type NO_AVATAR_ID,
  ROOM_RULES,
  type RoomRole,
  type RoomVia,
} from '@sudoku-fight/protocol';

import type { RateLimitRule } from '../http/rateLimiter';

/**
 * Permanent rooms, phase A1, as rules only (docs/05-ROOMS-SPEC.md v0.4; the decision table of §24 wins): no
 * Colyseus, no HTTP, no database. The room (rooms/RoomLobby.ts) and the routes turn connections and requests
 * into calls here, and the answers into messages and rows. Time and randomness are injected everywhere, so the
 * tests move both: no Date.now(), no Math.random().
 *
 *   rules.ts      the shared types and the rate limits of §8.7 (defaults; config.ts may override them)
 *   codes.ts      drawing a permanent code (§3.2) [S1]
 *   session.ts    a room's live session: seats, presence, "מוכן", the owner's commands, the game [S2–S9]
 *   sessions.ts   one session per room, and the connection budget (§16.7) [S2, S14]
 *   places.ts     one place per account: a room, the ranked queue or a ranked game (§9.7) [S12]
 *   entry.ts      every way in (mine, code, visited, back): the checks and their order (§8.6, §16.3) [S3, S5,
 *                 S9, S12, S13]
 *   backTicket.ts the signed return ticket (§15) [S13]
 *   view.ts       each receiver's copy of roomState; who sees the code (§7.2) [S11]
 *   bans.ts       kicks and bans (§7.1) [S8]
 *   visits.ts     "חדרים שהייתי בהם" (§8.8) [S10]
 *   limits.ts     the codes that did not open, per IP, the command limit, and the rooms joined from the list
 *                 (§8.7) [S15, S44]
 *
 * Phase B (stage 20), the public rooms:
 *   publicList.ts the list of the Rooms tab: which rooms are active for a viewer, the order, the pages (§10)
 *                 [S45, S46]
 *   idle.ts       "עדיין כאן?" of a public room (§5.5) [S49]
 *   strikes.ts    the automatic public-rooms block (§13.3) [R52] [S50]
 *   sanctions.ts  a sanction in force at a time (§13.3)
 *   publicSwitch.ts the server's switch `rooms.public` (§10.1, §10.6)
 *
 * And the database, rules aside (§16.5) [S16]:
 *   codeStore.ts  a free code: no room has it, not retired, or retired over ROOM_RULES.codeRetireMs ago
 *   store.ts      the room of an account, kicks and bans, visit rows, and an account's deletion
 */

/** How a member came into this session: the owner, or a guest by code (a link, a `code` visit row) or list. */
export type RoomEntryVia = 'owner' | RoomVia;

/** Where an account is (§9.7): one place at a time. */
export type AccountPlace =
  { kind: 'room'; roomId: string; role: RoomRole } | { kind: 'queue' } | { kind: 'rankedGame' };

/** A player as the room shows them; the routes read it from the database on every way in (§15). */
export interface RoomMemberProfile {
  id: PlayerId;
  name: string;
  avatarId: AvatarId | typeof NO_AVATAR_ID;
  country: CountryCode | null;
  /**
   * The rating of each game type the player has a rated game of; a type without one shows INITIAL_RATING (§8.3:
   * no games is 1200). The seat follows the room's game type.
   */
  ratings: Partial<Record<GameType, number>>;
  /** Phase B: the league tag a public room's card shows for its owner (playerLeague; null: all provisional). */
  league?: League | null;
}

/**
 * The rate limits of §8.7 (token buckets, src/http/rateLimiter.ts), as defaults: the HTTP step reads its
 * settings over them (config.ts). The per-IP count of codes that did not open is not a bucket: limits.ts.
 */
export interface RoomsLimits {
  /** POST /v1/rooms/mine/enter: 30 an hour per account (ROOMS_ENTERS_PER_HOUR). */
  enterMine: RateLimitRule;
  /** Joins (code, link, visited) and `back`: 20 in 10 minutes per account (FRIENDS_JOINS_PER_10_MIN). */
  joinPerAccount: RateLimitRule;
  /** The same, 60 in 10 minutes per IP (FRIENDS_JOINS_PER_10_MIN_PER_IP). */
  joinPerIp: RateLimitRule;
  /** `notOpen` answers to a code or a link: 30 an hour per IP, then an hour without code joins. */
  codeMissesPerIp: RateLimitRule & { blockMs: number };
  /** GET and DELETE of "חדרים שהייתי בהם": 30 a minute per account (ROOMS_LIST_PER_MIN). */
  list: RateLimitRule;
  /** GET and DELETE of "חסומים", and every settings change: 20 in 10 minutes per account (ROOMS_SETTINGS_PER_10_MIN). */
  settings: RateLimitRule;
  /**
   * Phase B: different rooms joined from the list, 12 an hour per account (ROOMS_LIST_JOINS_PER_HOUR); a room
   * joined again within the hour does not count again (limits.ts ListJoinCounter). The list itself shares `list`.
   */
  listJoins: RateLimitRule;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const DEFAULT_ROOMS_LIMITS: RoomsLimits = {
  enterMine: { limit: 30, windowMs: HOUR },
  joinPerAccount: { limit: 20, windowMs: 10 * MINUTE },
  joinPerIp: { limit: 60, windowMs: 10 * MINUTE },
  codeMissesPerIp: { limit: 30, windowMs: HOUR, blockMs: HOUR },
  list: { limit: 30, windowMs: MINUTE },
  settings: { limit: 20, windowMs: 10 * MINUTE },
  listJoins: { limit: ROOM_RULES.listJoinsPerHour, windowMs: HOUR },
};

/** The numbers a session runs by (ROOM_RULES; a test may shrink them). */
export interface RoomSessionRules {
  maxMembers: number;
  minPlayers: number;
  /** A seat reserved for an account on its way in (a ticket not yet used) holds this long (§15). */
  lastSeatHoldMs: number;
  /** "היו כאן במפגש הזה": at most this many (§7.1). */
  maxLeft: number;
  ownerAwayHoldMs: { private: number; public: number };
  guestAwayHoldMs: { private: number; public: number };
  /** Phase B: a public room's idle time before "עדיין כאן?", and the time to answer it (§5.5). */
  publicIdleMs: number;
  idleAnswerMs: number;
}

export const DEFAULT_ROOM_SESSION_RULES: RoomSessionRules = {
  maxMembers: ROOM_RULES.maxMembers,
  minPlayers: ROOM_RULES.minPlayers,
  lastSeatHoldMs: ROOM_RULES.lastSeatHoldMs,
  maxLeft: ROOM_RULES.maxLeft,
  ownerAwayHoldMs: ROOM_RULES.ownerAwayHoldMs,
  guestAwayHoldMs: ROOM_RULES.guestAwayHoldMs,
  publicIdleMs: ROOM_RULES.publicIdleMs,
  idleAnswerMs: ROOM_RULES.idleAnswerMs,
};

/**
 * The account conditions of the public rooms (§4) [R2, R13]: ROOM_RULES's, unless ROOMS_PUBLIC_RULES (config.ts;
 * refused in production) lowers them for a load test.
 */
export interface PublicRoomsRules {
  publicLevel: number;
  publicNeedsVerifiedEmail: boolean;
  listJoinLevel: number;
  listJoinAccountAgeMs: number;
  publicJoinNeedsVerifiedEmail: boolean;
}

export const DEFAULT_PUBLIC_ROOMS_RULES: PublicRoomsRules = {
  publicLevel: ROOM_RULES.publicLevel,
  publicNeedsVerifiedEmail: ROOM_RULES.publicNeedsVerifiedEmail,
  listJoinLevel: ROOM_RULES.listJoinLevel,
  listJoinAccountAgeMs: ROOM_RULES.listJoinAccountAgeMs,
  publicJoinNeedsVerifiedEmail: ROOM_RULES.publicJoinNeedsVerifiedEmail,
};
