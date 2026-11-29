import type { BotLevelId, LevelEndReason, LevelKind, Stars } from '@sudoku-fight/engine';

import type { RoomTagline } from './rooms';

/**
 * Usage reporting from the app to our server (spec §27.1, §27.2): `POST /v1/events`.
 *
 * - Every install gets a random `installId` on first launch, so it counts even without an account.
 * - Events wait in a queue on the phone and go out in batches when there is a connection. Each event has its
 *   own id, so a batch that is sent twice (a retry after a lost answer) is stored once.
 * - Who the user is comes only from a verified Firebase ID token in the Authorization header (stage 8),
 *   never from the body.
 */

export const TELEMETRY_PATH = '/v1/events';

/** At most this many events in one batch. */
export const MAX_EVENTS_PER_BATCH = 100;
/** At most this many bytes of JSON in one event's props. */
export const MAX_PROPS_BYTES = 2048;
/**
 * At most this many bytes of JSON in one request body. 100 events with full props would pass it, so the app
 * splits a batch by size as well as by count.
 */
export const MAX_BATCH_BYTES = 64 * 1024;

export const PLATFORMS = ['ios', 'android', 'web'] as const;
export type Platform = (typeof PLATFORMS)[number];

/**
 * The events the app reports: spec §22's analytics list, plus `screen_view` (§27.1), plus staged practice's
 * six (1.0.2, spec §5.3, §22), plus two that 1.0.4 named for its friends room (generation 3, kept by name, D168:
 * sharing a room's link and opening the app by one), plus `app_update_required` (1.2.0, generation 4) and the
 * sixteen of the permanent rooms (phases A1, A2 and B, generation 4: ROOM_EVENT_NAMES). The 1.0.4 room's own four
 * events (friends_room_*) are gone with it (stage 18, D167): the server skips them as names it does not know.
 * The server stores no other name, so a typo can't fill the table with junk: since 1.0.2 it skips an event
 * whose name it does not know and stores the rest of the batch (`ignored` in the answer). A server before
 * that refuses the whole batch with a 400, which is why the app never mixes generations in one batch
 * (TELEMETRY_EVENT_GENERATION).
 */
export const TELEMETRY_EVENT_NAMES = [
  'app_open',
  'screen_view',
  'register_step',
  'register_complete',
  'game_start',
  'game_end',
  'interference_sent',
  'reaction_sent',
  'matchmaking_wait',
  'reconnect',
  'latency_sample',
  'replay_open',
  'account_delete',
  /**
   * A player report went out (spec §3.5): props `{ reason }` (a ReportReason) and nothing else, never an id
   * of the player or the game. The server refuses any other props for it.
   */
  'report_sent',
  /** The levels' map opens (staged practice, 1.0.2): LevelMapOpenProps. */
  'level_map_open',
  /** A level really starts (after "מוכן?" or "איך משחקים"): LevelStartProps. */
  'level_start',
  /** A level ends, any end that counts (a quit with the X too): LevelEndProps. */
  'level_end',
  /** A level left without an end (the app went away mid-level): LevelQuitProps. */
  'level_quit',
  /** An attempt at a closed gate, after a level of its chapter once the boss was played: ChapterGateProps. */
  'chapter_gate',
  /** The "איך משחקים" card of a kind was shown: LevelTutorialProps. */
  'level_tutorial',
  /** A room's link was shared ("שתף" at the table), never an id or a code: FriendsInviteShareProps. */
  'friends_invite_share',
  /** The app was opened by a room link: FriendsLinkOpenProps. */
  'friends_link_open',
  /** The "update required" screen was shown (1.2.0; rooms spec §18.1) [R46]: AppUpdateRequiredProps. */
  'app_update_required',
  // The permanent rooms (phase A1; rooms spec §18.1): ROOM_EVENT_NAMES below, with their props (RoomEventProps).
  'room_enter',
  'room_open',
  'room_close',
  'room_game_start',
  'room_game_back',
  'room_kick',
  'room_ban_lift',
  'room_lock',
  'room_ready',
  'rooms_visited',
  'rooms_visited_remove',
  'room_settings',
  'room_code_rotate',
  'rooms_list',
  'rooms_search',
  'rooms_join_refused',
] as const;
export type TelemetryEventName = (typeof TELEMETRY_EVENT_NAMES)[number];

/** 1: before 1.0.2; 2: staged practice (1.0.2); 3: friends (1.0.4); 4: "update required" (1.2.0), the rooms (A1). */
export type TelemetryEventGeneration = 1 | 2 | 3 | 4;

/**
 * When each event came. The app sends one generation per batch, so a server that does not know the newer
 * names refuses only the batch that has them (a server before 1.0.2; a newer one skips them), and the older
 * events still get through (spec §22, compatibility).
 */
export const TELEMETRY_EVENT_GENERATION: Readonly<Record<TelemetryEventName, TelemetryEventGeneration>> = {
  app_open: 1,
  screen_view: 1,
  register_step: 1,
  register_complete: 1,
  game_start: 1,
  game_end: 1,
  interference_sent: 1,
  reaction_sent: 1,
  matchmaking_wait: 1,
  reconnect: 1,
  latency_sample: 1,
  replay_open: 1,
  account_delete: 1,
  report_sent: 1,
  level_map_open: 2,
  level_start: 2,
  level_end: 2,
  level_quit: 2,
  chapter_gate: 2,
  level_tutorial: 2,
  friends_invite_share: 3,
  friends_link_open: 3,
  app_update_required: 4,
  room_enter: 4,
  room_open: 4,
  room_close: 4,
  room_game_start: 4,
  room_game_back: 4,
  room_kick: 4,
  room_ban_lift: 4,
  room_lock: 4,
  room_ready: 4,
  rooms_visited: 4,
  rooms_visited_remove: 4,
  room_settings: 4,
  room_code_rotate: 4,
  rooms_list: 4,
  rooms_search: 4,
  rooms_join_refused: 4,
};

// ---------------------------------------------------------------------------------------------------------
// Staged practice's events (1.0.2, spec §5.3, §22)

/**
 * The props of the six level events. The server checks each one (ranges, kinds) and lets an extra key through,
 * so the next app version can add a prop without losing batches. Rules for every prop:
 * - `level` is the level's number (1 … the server's maxLevel), never its id: the app's own filter before
 *   Google Analytics (apps/mobile/src/services/ga4.ts, PERSONAL_KEY) drops every key that ends in "id", and
 *   keys with name, user, device or install in them.
 * - Flat values only (TelemetryProps); booleans stay booleans; numbers are whole (ms too), but `metric`.
 * - A bad prop refuses the whole batch (400): build them with the types below.
 * - `kind` is checked against the server's LEVEL_KINDS, so a kind it does not know refuses the whole batch: a
 *   server that knows a new kind goes live before the app that sends it (1.0.3: puzzle, fillRow, fillCol).
 */

export { LEVEL_END_REASONS, type LevelEndReason } from '@sudoku-fight/engine';

/** `level_tutorial.kind`: a kind's card, or the boss's (a boss has its own "איך משחקים"). */
export type LevelTutorialKind = LevelKind | 'boss';

/** level_map_open: where the map opened. */
export interface LevelMapOpenProps {
  /** The current level (the map's current node). */
  level: number;
  /** All my best stars (0 … 3 × the levels). */
  stars: number;
}

/**
 * level_start: one per start, when the level's clock starts.
 *
 * `rev` (1.0.3) [D73], on level_start, level_end and level_quit: the level's rev in the app's levels.json (a
 * whole number ≥ 1), so the admin site can keep a rebuilt level's plays apart from the old rev's. Optional,
 * and never null: an app before 1.0.3 sends none, and every server takes the key (a server before 1.0.3 lets
 * an extra key through; since 1.0.3 it checks it). An event without `rev` is a 1.0.2 app's, whose levels were
 * all at rev 1.
 */
export interface LevelStartProps {
  level: number;
  /** The level's rev (1.0.3) [D73]; absent from an app before it. */
  rev?: number;
  /** 1 … LEVEL_RULES.chapterCount. */
  chapter: number;
  kind: LevelKind;
  /** This attempt's number: the plays so far + 1. */
  attempt: number;
  /** The best stars before it. */
  bestStars: Stars;
  /** Started by "לשלב הבא", straight from a result (the quick entry). */
  quick: boolean;
}

/** level_end: the end of an attempt, as the engine's levelOutcome reads it. */
export interface LevelEndProps {
  level: number;
  /** The level's rev (1.0.3) [D73], as in level_start; absent from an app before it. */
  rev?: number;
  kind: LevelKind;
  stars: Stars;
  /** The best stars before this attempt. */
  prevBest: Stars;
  /** The level clock at the end (levelOutcome's elapsedMs: penalties in, a background freeze out). */
  durationMs: number;
  reason: LevelEndReason;
  /** My mistakes: wrong digits, wrong taps' penalties, or a puzzle's wrong swaps [D70c]. */
  mistakes: number;
  /** The kind's measure (the engine's LEVEL_METRIC; a duel's lead may be below 0), or null when it has none. */
  metric: number | null;
  /** The bot's level (1–5), or null in a level without a bot. */
  botLevel: BotLevelId | null;
  attempt: number;
}

/** level_quit: an attempt left without an end (it does not count as played). */
export interface LevelQuitProps {
  level: number;
  /** The level's rev (1.0.3) [D73], as in level_start; absent from an app before it. */
  rev?: number;
  /** The level clock when it was left. */
  atMs: number;
}

/**
 * chapter_gate: after each end of a level of chapter k once its boss was played (that end included), while
 * the gate to k + 1 was still closed.
 */
export interface ChapterGateProps {
  /** The chapter behind the gate, k + 1 (2 … LEVEL_RULES.chapterCount). */
  chapter: number;
  /** The best stars of chapter k now (0 … 3 × chapterSize). */
  stars: number;
  /** The gate opened with this end. */
  open: boolean;
}

/** level_tutorial: "איך משחקים" was shown before the first level of a kind (or the first boss). */
export interface LevelTutorialProps {
  kind: LevelTutorialKind;
  /** "דלג" instead of going through it. */
  skipped: boolean;
}

/** The props of each level event, by name. */
export interface LevelEventProps {
  level_map_open: LevelMapOpenProps;
  level_start: LevelStartProps;
  level_end: LevelEndProps;
  level_quit: LevelQuitProps;
  chapter_gate: ChapterGateProps;
  level_tutorial: LevelTutorialProps;
}

// ---------------------------------------------------------------------------------------------------------
// The two link events (named in 1.0.4 for its friends room, kept by name: D168): generation 3

/**
 * As with the level events: flat values only, the server checks each one (an unknown value refuses the whole
 * batch), and an extra key passes. Never a room code, a room id or a player id.
 *
 * `game_start` and `game_end` (generation 1, props not checked) carry `friends: true` for a room's game, next to
 * their `mode` ('ranked': the same game, without a rating).
 */

/** Who shared the link: the room's owner ('host') or a guest [D87]. */
export const FRIENDS_SHARE_BY = ['host', 'guest'] as const;
export type FriendsShareBy = (typeof FRIENDS_SHARE_BY)[number];

/** friends_invite_share: the share sheet opened with the room's message and link (the table's "שתף"). */
export interface FriendsInviteShareProps {
  by: FriendsShareBy;
}

/** friends_link_open: a room link opened the app (before the sign-in, if there is one to do). */
export interface FriendsLinkOpenProps {
  /** Signed in with an account at that moment. */
  signedIn: boolean;
}

/** The props of each of the two, by name. */
export interface FriendsEventProps {
  friends_invite_share: FriendsInviteShareProps;
  friends_link_open: FriendsLinkOpenProps;
}

// ---------------------------------------------------------------------------------------------------------
// "Update required" (1.2.0; rooms spec §18.1, appVersion.ts) [R46]: generation 4

/**
 * app_update_required: the "update required" screen took the app's place, once per run of the app. It reaches
 * the server although the app is too old: POST /v1/events is never answered `appTooOld`. The server checks both
 * props (a bad one refuses the batch); an extra key passes.
 */
export interface AppUpdateRequiredProps {
  /** Always true: the screen was shown. */
  shown: boolean;
  /** The minimum the server asked for, as three numbers ("1.3.0"). */
  min: string;
}

// ---------------------------------------------------------------------------------------------------------
// Permanent rooms, phase A1 (rooms spec §18.1): generation 4, like app_update_required

/**
 * The room events of phase A1 (rooms.ts), in TELEMETRY_EVENT_NAMES at generation 4 (ROOM_EVENTS_GENERATION), with
 * their props checked by the server (telemetry/schema.ts) and a line each in the privacy policy. Never a code, a
 * room id, a player id or a name: counts, choices and outcomes only. A2 added room_settings (the tagline) and
 * room_code_rotate; B (stage 20) rooms_list, rooms_search and rooms_join_refused, and room_settings' visibility
 * and limitedKeys; C1 will add voice_* and age_gate.
 */
export const ROOM_EVENT_NAMES = [
  /** An attempt to enter a room, and how it ended: RoomEnterProps. */
  'room_enter',
  /** A session of my room opened (I am its owner): RoomOpenProps. */
  'room_open',
  /** This player was out of the room: RoomCloseProps. */
  'room_close',
  /** A game of the room started (sent by every player in it): RoomGameStartProps. */
  'room_game_start',
  /** Back at the table after a room's game ("חזרה לחדר"): RoomGameBackProps. */
  'room_game_back',
  /** The owner took a player out or banned them: RoomKickProps. */
  'room_kick',
  /** The owner lifted a kick or a ban: RoomBanLiftProps. */
  'room_ban_lift',
  /** The owner locked or unlocked the room: RoomLockProps. */
  'room_lock',
  /** "אני מוכן" on or off: RoomReadyProps. */
  'room_ready',
  /** "חדרים שהייתי בהם" shown, once per opening of the screen: RoomsVisitedProps. */
  'rooms_visited',
  /** A room removed from "חדרים שהייתי בהם": no props. */
  'rooms_visited_remove',
  /** The owner changed a setting of the room (A2: "סגנון החדר"): RoomSettingsProps. */
  'room_settings',
  /** The owner rotated the room's code ("החלף קוד", A2): RoomCodeRotateProps. */
  'room_code_rotate',
  /** The Rooms tab's list shown (B), once per opening of the tab: RoomsListProps. */
  'rooms_list',
  /** A search of the list by the owner's name (B), once per search: RoomsSearchProps. */
  'rooms_search',
  /** "הצטרף" on a card was refused (B): RoomsJoinRefusedProps. */
  'rooms_join_refused',
] as const satisfies readonly TelemetryEventName[];
export type RoomEventName = (typeof ROOM_EVENT_NAMES)[number];

export const ROOM_EVENTS_GENERATION = 4 satisfies TelemetryEventGeneration;

/** How an entry began: my room, a typed or pasted code, a link, a visited row, the list (B), or a return. */
export const ROOM_ENTER_VIAS = ['mine', 'code', 'link', 'visited', 'list', 'back'] as const;
export type RoomEnterVia = (typeof ROOM_ENTER_VIAS)[number];

/**
 * How an entry ended: `ok`, a refusal a player can meet (rooms.ts ROOMS_ERROR_CODES), the app's own `network`,
 * `notAvailable` or `appTooOld`, or `other` for anything else (roomEnterResultOf).
 */
export const ROOM_ENTER_RESULTS = [
  'ok',
  'notOpen',
  'roomFull',
  'cantJoin',
  'kicked',
  'inRoom',
  'suspended',
  'roomsBusy',
  'tooManyRequests',
  'badRequest',
  'gateRefused',
  'emailNotVerified',
  'levelTooLow',
  'accountTooNew',
  'publicRoomsBlocked',
  'network',
  'notAvailable',
  'appTooOld',
  'other',
] as const;
export type RoomEnterResult = (typeof ROOM_ENTER_RESULTS)[number];

export const roomEnterResultOf = (code: string): RoomEnterResult =>
  (ROOM_ENTER_RESULTS as readonly string[]).includes(code) ? (code as RoomEnterResult) : 'other';

/**
 * Why this player was out of the room: `left` (a guest left, or the owner closed it), or rooms.ts
 * ROOM_CLOSED_REASONS as the server said it.
 */
export const ROOM_CLOSE_REASONS = [
  'left',
  'kicked',
  'removed',
  'otherDevice',
  'ownerLeft',
  'ownerAway',
  'serverRestart',
  'closed',
] as const;
export type RoomCloseReason = (typeof ROOM_CLOSE_REASONS)[number];

/** Where the owner took a player out from: their seat (or the player sheet), or "היו כאן במפגש הזה". */
export const ROOM_KICK_FROM = ['seat', 'left'] as const;
export type RoomKickFrom = (typeof ROOM_KICK_FROM)[number];

/** room_enter: one per attempt (not a reconnection of the same connection), however it ended. */
export interface RoomEnterProps {
  via: RoomEnterVia;
  result: RoomEnterResult;
}

/** room_open: my room's session opened. */
export interface RoomOpenProps {
  visibility: 'private' | 'public';
}

/** room_close: this player was out of the room (left, taken out, or the room closed). */
export interface RoomCloseProps {
  reason: RoomCloseReason;
  /** Whole seconds this player was in the room. */
  sec: number;
  /** Games this player played in it. */
  games: number;
  /** The most members this player saw at once: 1–4. */
  peakMembers: number;
}

/** room_game_start: the countdown began (sent by every player in the game). */
export interface RoomGameStartProps {
  /** Players in the game: 2–4. */
  players: number;
  /** Members at the table: 2–4. */
  members: number;
  /** Whole seconds from this player's entry (or the last game's end) to the start. */
  waitedSec: number;
}

/** room_game_back: back at the table after a game. */
export interface RoomGameBackProps {
  /** Whole seconds from gameOver to the table. */
  sec: number;
}

export interface RoomKickProps {
  kind: 'kick' | 'ban';
  from: RoomKickFrom;
}

export interface RoomBanLiftProps {
  kind: 'kick' | 'ban';
}

export interface RoomLockProps {
  on: boolean;
}

export interface RoomReadyProps {
  on: boolean;
  /** Marked while a game runs (9.5). */
  waiting: boolean;
}

/**
 * room_settings (A2, B): the room's settings as the owner saved them. A2 has the tagline; B the visibility and
 * how many game types the rating gate limits (never the numbers); C1 will add voice (rooms spec §18.1).
 */
export interface RoomSettingsProps {
  /** rooms.ts ROOM_TAGLINES, or 'none'. */
  tagline: RoomTagline | 'none';
  /** Phase B: 'private' or 'public'. Absent from an A2 app. */
  visibility?: 'private' | 'public';
  /** Phase B: game types the gate limits, 0–3. */
  limitedKeys?: number;
}

/** rooms_list (B): the tab's list, once per opening of the tab. */
export interface RoomsListProps {
  /** Cards on the first page. */
  shown: number;
  /** Of them, open or playing (not full, not gated). */
  joinable: number;
}

/** rooms_search (B): one search by the owner's name (debounced: once per search the server answered). */
export interface RoomsSearchProps {
  /** Rooms the search found (the answer's `total`). */
  results: number;
}

/** rooms_join_refused (B): "הצטרף" refused, and why (rooms.ts ROOMS_ERROR_CODES, or the app's own). */
export interface RoomsJoinRefusedProps {
  reason: RoomEnterResult;
}

/** room_code_rotate (A2): the owner rotated the code. Never the code. */
export interface RoomCodeRotateProps {
  /** Rotations left in the window after this one: 0…ROOM_RULES.codeRotations.max − 1. */
  left: number;
}

export interface RoomsVisitedProps {
  /** Rows in the list. */
  shown: number;
  /** Rows that can be entered now ("פתוח", "במשחק"). */
  open: number;
}

/** The props of each room event, by name. */
export interface RoomEventProps {
  room_enter: RoomEnterProps;
  room_open: RoomOpenProps;
  room_close: RoomCloseProps;
  room_game_start: RoomGameStartProps;
  room_game_back: RoomGameBackProps;
  room_kick: RoomKickProps;
  room_ban_lift: RoomBanLiftProps;
  room_lock: RoomLockProps;
  room_ready: RoomReadyProps;
  rooms_visited: RoomsVisitedProps;
  rooms_visited_remove: Record<string, never>;
  room_settings: RoomSettingsProps;
  room_code_rotate: RoomCodeRotateProps;
  rooms_list: RoomsListProps;
  rooms_search: RoomsSearchProps;
  rooms_join_refused: RoomsJoinRefusedProps;
}

/** Flat values only; keys up to 64 characters, at most MAX_PROPS_BYTES of JSON in all. */
export type TelemetryProps = Record<string, string | number | boolean | null>;

export interface TelemetryEvent {
  /** A UUID made on the phone; the server ignores an id it already has. */
  id: string;
  name: TelemetryEventName;
  props: TelemetryProps;
  /**
   * The phone's clock, epoch ms (an integer), when it happened. Before 2024, or more than a day ahead of the
   * server's clock, is refused.
   */
  t: number;
}

export interface TelemetryBatch {
  /** A UUID made on first launch and kept on the phone. */
  installId: string;
  platform: Platform;
  /** The app's version, e.g. "0.1.0" (1–32 printable characters). */
  appVersion: string;
  events: TelemetryEvent[];
}

/**
 * The answers to `POST /v1/events`:
 * - 202 TelemetryResponse: stored; drop the batch from the queue.
 * - 400 / 413 TelemetryError: malformed or too big; sending it again won't help, so drop it. (An event of an
 *   unknown name is not a 400 since 1.0.2: it is skipped, and counted in `ignored`.)
 * - 429 TelemetryError: too many batches; keep it and wait `Retry-After` seconds.
 * - 5xx or no answer: keep it and try again later.
 */
export interface TelemetryResponse {
  /** New events stored. */
  accepted: number;
  /** Events already stored (same id). */
  duplicates: number;
  /**
   * Events skipped because this server does not know their name (a newer app): not stored, and sending them
   * again won't help. Only when there were some (and never from a server before 1.0.2, which refuses the batch).
   */
  ignored?: number;
}

export interface TelemetryError {
  error: 'badRequest' | 'tooLarge' | 'tooManyRequests' | 'internal';
  /** For 400: what was wrong, e.g. "events.3.name: Invalid option…". */
  message?: string;
}
