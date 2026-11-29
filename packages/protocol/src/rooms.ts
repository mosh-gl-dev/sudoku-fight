import {
  DEFAULT_PROGRESS_RULES,
  GAME_TYPES,
  type GameType,
  INITIAL_RATING,
  isGameType,
  type League,
  LEAGUES,
  type PlayerId,
  type RatingOption,
} from '@sudoku-fight/engine';

import {
  type AvatarId,
  type CountryCode,
  isCountryCode,
  NO_AVATAR_ID,
  normalizeAvatarId,
  RATED_PLAYER_COUNTS,
} from './account';
import { APP_TOO_OLD_STATUS } from './appVersion';
import type { MatchSeatReservation } from './matchmaking';
import { PLAYER_ID_PATTERN } from './moderation';

/**
 * Permanent rooms, phase A1 (docs/05-ROOMS-SPEC.md v0.4: sections 3, 5–9, 15, 16.3, 16.4א; the decision table
 * of section 24 wins). One room per account, created on its owner's first entry; a permanent code of 6
 * characters; a waiting room ("the table") that lives as long as its owner is inside, with one game at a time.
 * It replaced the temporary friends room of 1.0.4, whose code, routes and messages are gone (stage 18, D167:
 * "אין שחקנים ישנים", no compatibility with apps before 1.2.0).
 *
 * The code is not the room's id. `rooms.id` (a uuid, RoomTicket.room.roomId) never shows; the code is a key the
 * owner shares. The code never travels in a ticket, and the phone never stores it: the current room is kept as
 * { roomId, back, until } (CurrentRoom). It reaches a member only in its own copy of `roomState`, and only when
 * that member may see it [R43].
 *
 * Who is calling: `Authorization: Bearer <Firebase ID token>` (or `dev:<uid>` outside production), as for the
 * account routes; the phase-0 headers X-App-Version / X-App-Platform (appVersion.ts). Bodies are JSON; times
 * are epoch ms. Answers are personal: `no-store`. Every error answer of the /v1/rooms routes carries
 * `rooms: true` (RoomsError), so the app tells a refusal from a server without the route: roomsErrorOf().
 *
 * Routes (ROOMS_PATHS; 16.3):
 *   POST   /v1/rooms/mine/enter      RoomEnterMineRequest    → 200 RoomTicket. Opens my room (the row and the
 *          code are made on first use) or joins its live session.
 *   GET    /v1/rooms/mine                                     → 200 MyRoomResponse ("החדר שלי" on Home)
 *   PATCH  /v1/rooms/mine            RoomPatchMineRequest    → 200 MyRoomResponse (A2: the tagline [R4]); 404
 *          notOpen before the first entry (no row)
 *   POST   /v1/rooms/mine/code                                → 200 MyRoomResponse (A2: "החלף קוד" [R3]): a new
 *          code; the old one is a code that does not exist from now on. At most ROOM_RULES.codeRotations.max in
 *          its window: then 429 tooManyRequests with `cap: 'codeRotations'` and `retryAfterSec`
 *   GET    /v1/rooms/mine/bans                                → 200 RoomBansResponse ("חסומים"; expired kicks
 *          are deleted first)
 *   DELETE /v1/rooms/mine/bans/:playerId                      → 204, also when there is none
 *   POST   /v1/rooms/code/join       RoomCodeJoinRequest     → 200 RoomTicket (no gate).
 *          Writes or refreshes my visit row.
 *   POST   /v1/rooms/back            RoomBackRequest         → 200 RoomTicket. In this order: a seat I hold in
 *          the live session (lock, full and gate do not apply) · a valid `back` issued in an EARLIER session of
 *          this room (after a server update), with the via inside it · 403 kicked (the owner took me out or
 *          banned me in this session while I was away) · 404 notOpen. A `back` of the current session never
 *          brings back someone whose seat is gone.
 *   GET    /v1/rooms/visited                                  → 200 VisitedRoomsResponse (never a code; the
 *          state is per viewer, and in the order of compareVisitedRooms)
 *   POST   /v1/rooms/visited/join    RoomVisitedJoinRequest  → 200 RoomTicket. No visit row: 404 notOpen.
 *   DELETE /v1/rooms/visited/:roomId                          → 204, also when it is not there
 *   GET    /r/:code   One page for every well-formed code (never says whether the room exists); any other segment
 *          gets the page of a link that is not a room's.
 * Phase B (stage 20, the public rooms; behind the server switch `rooms.public`, HealthReport.features):
 *   GET    /v1/rooms/public?type=&q=&lang=&joinable=&together=&cursor=&limit=  → 200 PublicRoomsResponse. The
 *          Rooms tab's list: only rooms active for this viewer (10.2), never a code, in the fixed order of 10.4
 *          (publicRoomsPath builds it). Switch off: 503 notAvailable
 *   POST   /v1/rooms/public/join     RoomPublicJoinRequest   → 200 RoomTicket. Join from the list: the account's
 *          conditions (4), the room's rating gate (8.2), then the checks every entry has. Writes a `list` visit row
 *   PATCH  /v1/rooms/mine            any of { tagline, visibility, gate, settledOnly, language } (B adds four)
 * A held seat is a return on every path (`code/join`, `visited/join` too): lock, full and gate do not apply.
 * Every entry but `back` takes `leaveRoom` (9.7): without it, an account that is somewhere else gets 409 inRoom
 * with `place` (where it is) and `target` (whose room it asked for). The server checks inRoom LAST, after every
 * other check passed, so `target` tells nothing that a successful entry would not.
 *
 * In the room (a Colyseus room named ROOM_LOBBY_NAME; joined only with the ticket's reservation,
 * `client.consumeSeatReservation(ticket.reservation)`): `roomState` to everyone on every change (each receiver
 * its own copy), `gameTicket` to each player of a game that starts (a seat in ROOM_GAME_NAME, a thin GameRoom:
 * the game itself speaks GameRoom's messages, unchanged; gameOver carries no ratingChanges), `commandRefused`,
 * `gameFailed` and `roomClosed`. Commands: RoomCommand, as `room.send(command.type, command)`.
 * PROTOCOL_VERSION stays 1 and GameHost is unchanged: all of this lives in a new room.
 */

// ---------------------------------------------------------------------------------------------------------
// Names and rules

/** The waiting room's name in Colyseus (16.4). Clients never create it or join it by id. */
export const ROOM_LOBBY_NAME = 'room';
/** The game room of a room's game (16.4): a thin GameRoom with roomGameMaker. */
export const ROOM_GAME_NAME = 'roomGame';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** One hold per visibility (5.4). */
export interface RoomHold {
  private: number;
  public: number;
}

/**
 * The room's rules, shared by the server and the app (the app shows some of them: "⁦4⁩ מתוך ⁦4⁩", "⁦24⁩ שעות",
 * "⁦100⁩ חסומים"). The server's rate limits (8.7) are its own settings (config.ts), not here.
 */
export const ROOM_RULES = {
  /** Seats in a room, the owner's included [R7]. */
  maxMembers: 4,
  /** Lamps that must be lit before "התחל משחק" (9.3). */
  minPlayers: 2,
  /** How long an away owner keeps the room open (5.4): 6 h private, 5 min public. */
  ownerAwayHoldMs: { private: 6 * HOUR, public: 5 * MINUTE } satisfies RoomHold,
  /** How long an away guest keeps the seat (5.4): 30 min private, 2 min public. */
  guestAwayHoldMs: { private: 30 * MINUTE, public: 2 * MINUTE } satisfies RoomHold,
  /** Two players on the last seat: the first one the server took has it reserved this long (15). */
  lastSeatHoldMs: 30_000,
  /** After a server update, seats are kept this long for holders of a `back` ticket (15). */
  restartHoldMs: 90_000,
  /** A `back` ticket is good this long after it was signed (15). */
  backTicketMs: 10 * MINUTE,
  /**
   * The server signs a fresh `back` for each member at least this often (RoomStateMessage.back), so that a
   * member who sat in the room for an hour still holds a valid ticket when a server update comes.
   */
  backRefreshMs: 5 * MINUTE,
  /** "הוצא מהחדר": no way back for 24 h [R67]. */
  kickHoldMs: 24 * HOUR,
  /** "חסום מהחדר": at most this many bans per room; kicks are not counted [R14]. */
  maxBans: 100,
  /** "חדרים שהייתי בהם": visit rows per account; the oldest goes [R64]. */
  maxVisited: 20,
  /** "היו כאן במפגש הזה": the guests who left this session, newest first, in memory only [R68]. */
  maxLeft: 10,
  /** A retired code (rotated or of a deleted account) is free again after 180 days (3.2). */
  codeRetireMs: 180 * DAY,
  /** "החלף קוד" (A2): 3 times in 30 days. */
  codeRotations: { max: 3, windowMs: 30 * DAY },
  /** Every connection of every room, games included (16.7) [R45]. */
  maxRoomConnections: 400,
  /** Each member counts as this many connections from entry on (a room's game never waits on the budget). */
  connectionsPerMember: 2,
  /** Commands in the room: 10 per 10 s per player (8.7). */
  commandLimit: { max: 10, windowMs: 10_000 },
  /** A new room's game type [D82]. */
  defaultGameType: 'normal' as GameType,
  // Phase B: the public rooms (4, 5.5, 8.2, 10.5, 13.3) [R2, R10, R13, R23, R41, R52].
  /** Opening my room to the public: this level (600 XP in all) … */
  publicLevel: 3,
  /** … and a verified email. */
  publicNeedsVerifiedEmail: true,
  /** Joining someone's room from the list: this level (200 XP) … */
  listJoinLevel: 2,
  /** … an account at least this old … */
  listJoinAccountAgeMs: DAY,
  /** … and a verified email [R13]. */
  publicJoinNeedsVerifiedEmail: true,
  /** The rating gate's control: steps of 50 between 800 and 2400 (8.2). Bounds of the control, not of ratings. */
  gate: { step: 50, min: 800, max: 2400 },
  /** "קרוב אליי": my rating rounded to 50, this much on each side (8.2). */
  nearMeSpan: 150,
  /** A public room with no activity this long asks its owner "עדיין כאן?" (5.5) [R41]. */
  publicIdleMs: 30 * MINUTE,
  /** … and turns private when there is no answer within this. */
  idleAnswerMs: 60_000,
  /** 3 different owners took out a guest who came from the list, within 7 days: 7 days without the list [R52]. */
  autoPublicBlock: { owners: 3, windowMs: 7 * DAY, holdMs: 7 * DAY },
  /** The list's page (10.5) [R23]; a refresh may read up to listPageMax (the cards on the screen). */
  listPageSize: 20,
  listPageMax: 60,
  /** The search by the owner's name starts at this many characters (10.4). */
  searchMinChars: 2,
  /** Different rooms joined from the list in an hour, per account (8.7; the server's ROOMS_LIST_JOINS_PER_HOUR). */
  listJoinsPerHour: 12,
  /**
   * Runs a drawn code may not contain (3.2): offensive abbreviations written without vowels, in the code's own
   * alphabet. A draw that has one is drawn again (roomCodeDenied).
   */
  codeDenyList: [
    'FCK',
    'FKN',
    'FKR',
    'CNT',
    'DCK',
    'KKK',
    'NGR',
    'NGGR',
    'FGT',
    'FGGT',
    'PRN',
    'XXX',
    'WTF',
    'TWT',
    'KNT',
    'J3W',
    'H8',
    '88',
    '69',
    '666',
  ] as readonly string[],
} as const;

export const ROOM_VISIBILITIES = ['private', 'public'] as const;
/**
 * 'public' (phase B) only while the server's switch `rooms.public` is on: with it off a room stored public is
 * private in every answer and every rule (its row keeps the choice for when the switch is on again).
 */
export type RoomVisibility = (typeof ROOM_VISIBILITIES)[number];
export const isRoomVisibility = (v: unknown): v is RoomVisibility =>
  ROOM_VISIBILITIES.includes(v as RoomVisibility);

/**
 * "סגנון החדר" (A2) [R4]: one line the owner may pick, shown to everyone in the room (roomState.tagline). None is
 * the default (absent). The app shows each one in its words (rooms.json `tagline.<id>`); the server keeps the id.
 */
export const ROOM_TAGLINES = [
  'everyoneWelcome',
  'serious',
  'forFun',
  'beginners',
  'fastOnly',
  'quiet',
] as const;
export type RoomTagline = (typeof ROOM_TAGLINES)[number];
export const isRoomTagline = (v: unknown): v is RoomTagline => ROOM_TAGLINES.includes(v as RoomTagline);

/** How long the server keeps an away member's place (5.4). */
export function awayHoldMs(role: RoomRole, visibility: RoomVisibility = 'private'): number {
  return (role === 'owner' ? ROOM_RULES.ownerAwayHoldMs : ROOM_RULES.guestAwayHoldMs)[visibility];
}

// ---------------------------------------------------------------------------------------------------------
// The code (3.2) [R3]

/**
 * The 24 symbols of a code, in the order the code keypad shows them: the digits ascending, then the letters
 * A–Z. No 0/O, 1/I/L (look-alikes), no S/B/Z (they read as 5/8/2), no vowels and no Y (no words by chance).
 */
export const ROOM_CODE_ALPHABET = '23456789CDFGHJKMNPQRTVWX';
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_DIGITS = '23456789';
export const ROOM_CODE_LETTERS = 'CDFGHJKMNPQRTVWX';

/** Letters that look like a digit, with one source only: read as that digit (step 5). */
export const ROOM_CODE_LOOKALIKES: Readonly<Record<string, string>> = { S: '5', B: '8', Z: '2' };
/** Characters never in a code and never mapped (step 6): 0, O, 1, I, L and the vowels (and Y). */
export const ROOM_CODE_NEVER = '0O1ILAEUY';
/** The characters "בקוד אין ⁦0⁩, ⁦O⁩, ⁦1⁩, ⁦I⁩ ו־⁦L⁩" names, in that order. */
export const ROOM_CODE_CONFUSABLES = ['0', 'O', '1', 'I', 'L'] as const;

const ALPHABET_RUN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/** A canonical code: 6 symbols of the alphabet, at least one letter AND at least one digit. */
export function isRoomCode(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    ALPHABET_RUN.test(v) &&
    [...v].some((ch) => ROOM_CODE_LETTERS.includes(ch)) &&
    [...v].some((ch) => ROOM_CODE_DIGITS.includes(ch))
  );
}

/** 24⁶ − 8⁶ − 16⁶ = 174,063,616: every code that has a letter and a digit. */
export const ROOM_CODE_SPACE =
  ROOM_CODE_ALPHABET.length ** ROOM_CODE_LENGTH -
  ROOM_CODE_DIGITS.length ** ROOM_CODE_LENGTH -
  ROOM_CODE_LETTERS.length ** ROOM_CODE_LENGTH;

/** The code has a run of ROOM_RULES.codeDenyList (the server draws again). */
export const roomCodeDenied = (
  code: string,
  denyList: readonly string[] = ROOM_RULES.codeDenyList,
): boolean => denyList.some((run) => code.includes(run));

/** Bidi controls: LRM, RLM, ALM, the embeddings and the isolates LRI…PDI. */
const BIDI_CONTROLS = /[‎‏؜‪-‮⁦-⁩]/g;
/** What may stand between the characters of a typed or pasted code: spaces (NBSP too), dashes and dots. */
const CODE_SEPARATORS = /[\s\-‐-―.]/g;

/** Arabic-Indic, Eastern Arabic-Indic and full-width digits, as ASCII (some keyboards type them). */
function asciiDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹０-９]/g, (ch) => {
    const c = ch.charCodeAt(0);
    const zero = c >= 0xff10 ? 0xff10 : c >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(c - zero);
  });
}

const cleanText = (text: string): string => asciiDigits(text.replace(BIDI_CONTROLS, ''));

/**
 * What an input reads as:
 * - `code`: a code, canonical (6 symbols, upper case, no space);
 * - `rejected`: it has characters that are never in a code (ROOM_CODE_NEVER), listed once each in order;
 * - `invalid`: anything else (another length, all letters, all digits after the mapping, other characters).
 */
export type RoomCodeReading =
  { kind: 'code'; code: string } | { kind: 'rejected'; chars: string[] } | { kind: 'invalid' };

const INVALID: RoomCodeReading = { kind: 'invalid' };

/**
 * The one normaliser of every code input (3.2: typing, paste, link, the search field, a request body):
 * 1. bidi controls, spaces, dashes and dots go; 2. Arabic-Indic and full-width digits become ASCII;
 * 3. upper case; 4. S/B/Z read as 5/8/2; 5. any other character that is not in the code is rejected, never
 * mapped; 6. a code only with 6 symbols, a letter and a digit. Six digits are simply not a code (D167: the 1.0.4
 * codes have no special reading any more): "234567" is invalid, "123456" rejected (1).
 */
export function normalizeRoomCode(input: unknown): RoomCodeReading {
  if (typeof input !== 'string' || input.length > 64) return INVALID;
  const text = cleanText(input).replace(CODE_SEPARATORS, '').toUpperCase();
  const mapped = [...text].map((ch) => ROOM_CODE_LOOKALIKES[ch] ?? ch).join('');
  const never = [...new Set([...mapped].filter((ch) => ROOM_CODE_NEVER.includes(ch)))];
  if (never.length > 0) return { kind: 'rejected', chars: never };
  return isRoomCode(mapped) ? { kind: 'code', code: mapped } : INVALID;
}

/** The canonical code of an input, or null (a rejected character or anything else). */
export function roomCodeOf(input: unknown): string | null {
  const read = normalizeRoomCode(input);
  return read.kind === 'code' ? read.code : null;
}

/** One typed character (the boxes with the phone's keyboard, `codeKeypad = 'system'`). */
export type RoomCodeCharReading =
  | { kind: 'char'; char: string }
  /** 0, O, 1, I, L or a vowel: the box takes nothing, and the message line names the look-alikes. */
  | { kind: 'rejected'; char: string }
  /** A separator, a bidi control or anything else: ignored without a message. */
  | { kind: 'other' };

export function readRoomCodeChar(ch: string): RoomCodeCharReading {
  const c = cleanText(ch).replace(CODE_SEPARATORS, '').toUpperCase();
  if (c.length !== 1) return { kind: 'other' };
  const mapped = ROOM_CODE_LOOKALIKES[c] ?? c;
  if (ROOM_CODE_ALPHABET.includes(mapped)) return { kind: 'char', char: mapped };
  if (ROOM_CODE_NEVER.includes(mapped)) return { kind: 'rejected', char: mapped };
  return { kind: 'other' };
}

/** The code keypad's delete key. */
export const ROOM_CODE_BACKSPACE = 'backspace';
export const ROOM_CODE_KEYPAD_COLUMNS = 5;

/**
 * The code keypad (3.2): 5 × 5, the alphabet in its order and the delete key last. Always left to right, in
 * every language. Drawn from the alphabet, so it always has exactly the code's symbols.
 */
export function roomCodeKeypadRows(): string[][] {
  const keys = [...ROOM_CODE_ALPHABET, ROOM_CODE_BACKSPACE];
  const rows: string[][] = [];
  for (let i = 0; i < keys.length; i += ROOM_CODE_KEYPAD_COLUMNS)
    rows.push(keys.slice(i, i + ROOM_CODE_KEYPAD_COLUMNS));
  return rows;
}

const LRI = '⁦';
const PDI = '⁩';

/**
 * "K7M 4QX": the code as the screens show it, upper case, two groups of 3, always left to right. `isolate`
 * wraps it in LRI…PDI for Hebrew or Arabic text (a code that starts with a digit would flip without it).
 * An input that is not a code comes back as it is (isolated when asked).
 */
export function formatRoomCode(code: string, opts: { isolate?: boolean } = {}): string {
  const c = roomCodeOf(code);
  const shown = c === null ? code : `${c.slice(0, 3)} ${c.slice(3)}`;
  return opts.isolate ? `${LRI}${shown}${PDI}` : shown;
}

// ---------------------------------------------------------------------------------------------------------
// Links (3.3): https://<server>/r/K7M4QX, and sudokufight://room/K7M4QX. No native change: same path.

/** The app's own link scheme (app.json `scheme`). */
export const ROOMS_APP_SCHEME = 'sudokufight';
/** A room link's path on the server: `/r/K7M4QX` (Android filters by this prefix). */
export const ROOM_LINK_PREFIX = '/r/';
export const roomCodeLinkPath = (code: string): string => `${ROOM_LINK_PREFIX}${code}`;

function canonicalOrThrow(code: string): string {
  const c = roomCodeOf(code);
  if (c === null) throw new RangeError(`not a room code: ${code}`);
  return c;
}

/**
 * A room's link: `https://<server>/r/K7M4QX`, always upper case. `server` is a host name (https assumed) or
 * an origin; a default port and trailing slashes are dropped. Throws on a code that is not one (a bug).
 */
export function roomCodeLink(server: string, code: string): string {
  const c = canonicalOrThrow(code);
  let origin = server.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(origin)) origin = `https://${origin}`;
  origin = origin.replace(/^(https:\/\/[^/]+):443$/i, '$1').replace(/^(http:\/\/[^/]+):80$/i, '$1');
  return `${origin}${roomCodeLinkPath(c)}`;
}

/** The app's own link to a room, `sudokufight://room/K7M4QX`. */
export function roomCodeAppLink(code: string): string {
  return `${ROOMS_APP_SCHEME}://room/${canonicalOrThrow(code)}`;
}

/** What a room link holds: a code, or a bad segment (anything else, six digits included). */
export type RoomLinkReading = { kind: 'code'; code: string } | { kind: 'badCode' };

const SEGMENT_END = '(?=$|[/?#])';
const HTTP_LINK = new RegExp(`^https?://([^/?#\\s]+)/r/([^/?#\\s]*)${SEGMENT_END}`, 'i');
const APP_LINK = new RegExp(`^${ROOMS_APP_SCHEME}://(?:/)?room/([^/?#\\s]*)${SEGMENT_END}`, 'i');
const PATH_LINK = new RegExp(`^/(?:r|room)/([^/?#\\s]*)${SEGMENT_END}`);

function readSegment(segment: string): RoomLinkReading {
  let text = segment;
  try {
    text = decodeURIComponent(segment);
  } catch {
    return { kind: 'badCode' };
  }
  const read = normalizeRoomCode(text);
  return read.kind === 'code' ? read : { kind: 'badCode' };
}

/**
 * The code of a room link the app was opened with: `https://<host>/r/<code>` (or http),
 * `sudokufight://room/<code>`, or a bare path `/r/<code>`, `/room/<code>`. Case does not matter, and the
 * look-alikes S/B/Z are mapped (3.2). null: not a room link at all, or (with `expectedHost`) a link to a room
 * on another server.
 */
export function roomCodeFromLink(url: string, expectedHost?: string): RoomLinkReading | null {
  const text = url.trim();
  const http = HTTP_LINK.exec(text);
  if (http) {
    const host = http[1]!
      .replace(/^[^@]*@/, '')
      .replace(/:\d+$/, '')
      .toLowerCase();
    if (expectedHost !== undefined && host !== expectedHost.trim().toLowerCase()) return null;
    return readSegment(http[2]!);
  }
  const segment = APP_LINK.exec(text)?.[1] ?? PATH_LINK.exec(text)?.[1];
  return segment === undefined ? null : readSegment(segment);
}

const LINK_IN_TEXT = new RegExp(
  `(?:https?://[^/?#\\s]+/r/|${ROOMS_APP_SCHEME}://(?:/)?room/)([^/?#\\s]*)${SEGMENT_END}`,
  'gi',
);
/** Characters that join two runs into one thing ("K7M4QX.5", "site.com/K7M4QX"). */
const RUN_GLUE = /[.,:/@_]/;
/** Between the two halves of "K7M 4QX": spaces and dashes only, 1–3 of them. */
const HALVES_GAP = /^[\s\-‐-―]{1,3}$/;

/** What a whole pasted message holds. */
export type RoomCodeInText = { kind: 'code'; code: string } | null;

interface Run {
  start: number;
  end: number;
  text: string;
}

/** A word as written (upper-cased only, NO look-alike mapping) that is a code. */
const asWrittenCode = (word: string): string | null => {
  const up = word.toUpperCase();
  return isRoomCode(up) ? up : null;
};

/**
 * The code in a whole pasted message (3.2, "קוד בתוך הודעה שלמה"), in this order:
 * 1. text that is a code and nothing else (the normaliser, with the S/B/Z mapping);
 * 2. else the first room link in it (https or sudokufight://; mapped as a link);
 * 3. else the first stand-alone word of 6 code symbols as written, or two words of 3 split by 1–3 spaces or
 *    dashes, that has a letter and a REAL digit. No mapping here: "shhhhh", "brrrrr" and "psssst" are not
 *    codes, and neither are "kkkkkk", "hmmmmm" or a phone number. A word glued to more text by . , : / @ _
 *    is not stand-alone ("site.com/K7M4QX").
 */
export function extractRoomCode(text: unknown): RoomCodeInText {
  if (typeof text !== 'string') return null;
  const whole = normalizeRoomCode(text);
  if (whole.kind === 'code') return whole;
  const clean = cleanText(text.slice(0, 4096));

  for (const m of clean.matchAll(LINK_IN_TEXT)) {
    const read = readSegment(m[1]!);
    if (read.kind !== 'badCode') return read;
  }

  const runs: Run[] = [];
  for (const m of clean.matchAll(/[0-9A-Za-z]+/g))
    runs.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
  const isWord = (ch: string | undefined) => ch !== undefined && /[0-9A-Za-z]/.test(ch);
  const gluedLeft = (r: Run) =>
    r.start >= 2 && RUN_GLUE.test(clean[r.start - 1]!) && isWord(clean[r.start - 2]);
  const gluedRight = (r: Run) => RUN_GLUE.test(clean[r.end] ?? '') && isWord(clean[r.end + 1]);
  const spaced = (a: Run | undefined, b: Run | undefined) =>
    a !== undefined && b !== undefined && HALVES_GAP.test(clean.slice(a.end, b.start));
  /** A neighbour that would make "K7M 4QX" part of a longer spaced run ("K7M 4QX 9CD"): 3 code symbols. */
  const chunk = (r: Run | undefined) =>
    r !== undefined &&
    r.text.length === 3 &&
    [...r.text.toUpperCase()].every((ch) => ROOM_CODE_ALPHABET.includes(ch));

  for (let i = 0; i < runs.length; i++) {
    const run = runs[i]!;
    if (run.text.length === ROOM_CODE_LENGTH && !gluedLeft(run) && !gluedRight(run)) {
      const code = asWrittenCode(run.text);
      if (code !== null) return { kind: 'code', code };
    }
    const next = runs[i + 1];
    if (
      next !== undefined &&
      run.text.length === 3 &&
      next.text.length === 3 &&
      spaced(run, next) &&
      !gluedLeft(run) &&
      !gluedRight(next) &&
      !(chunk(runs[i - 1]) && spaced(runs[i - 1], run)) &&
      !(chunk(runs[i + 2]) && spaced(next, runs[i + 2]))
    ) {
      const code = asWrittenCode(run.text + next.text);
      if (code !== null) return { kind: 'code', code };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// HTTP (16.3)

export const ROOMS_PATHS = {
  /** POST: open my room, or join its live session. */
  mineEnter: '/v1/rooms/mine/enter',
  /** GET: my room without entering it. PATCH: its settings (A2: the tagline). */
  mine: '/v1/rooms/mine',
  /** POST: "החלף קוד" (A2): a new code for my room. */
  mineCode: '/v1/rooms/mine/code',
  /** GET: "חסומים". */
  mineBans: '/v1/rooms/mine/bans',
  /** DELETE: lift a kick or a ban (the route pattern; roomBanPath() builds one). */
  mineBan: '/v1/rooms/mine/bans/:playerId',
  /** POST: join by code or link. */
  codeJoin: '/v1/rooms/code/join',
  /** POST: back to the room I am in. */
  back: '/v1/rooms/back',
  /** GET: "חדרים שהייתי בהם". */
  visited: '/v1/rooms/visited',
  /** POST: re-enter with one tap. */
  visitedJoin: '/v1/rooms/visited/join',
  /** DELETE: remove a room from my list (the route pattern; visitedRoomPath() builds one). */
  visitedRoom: '/v1/rooms/visited/:roomId',
  /** GET, public: a room link opened in a browser. */
  link: '/r/:code',
  /** GET (phase B): the Rooms tab's list (publicRoomsPath builds one with its query). */
  publicList: '/v1/rooms/public',
  /** POST (phase B): join a room from the list. */
  publicJoin: '/v1/rooms/public/join',
} as const;

/**
 * The two public files the app's links need (Android App Links, iOS universal links), served by the server at
 * the site's root (apps/server/src/friends/links.ts). Moved here from the 1.0.4 friends.ts (D168).
 */
export const APP_LINK_FILES = {
  /** GET, public: Android App Links (ANDROID_APP_LINK_SHA256); 404 when the server has no keys set. */
  assetLinks: '/.well-known/assetlinks.json',
  /** GET, public: iOS universal links (IOS_APP_ID); 404 without it. */
  appleAppSiteAssociation: '/.well-known/apple-app-site-association',
} as const;

export const roomBanPath = (playerId: PlayerId): string =>
  `/v1/rooms/mine/bans/${encodeURIComponent(playerId)}`;
export const visitedRoomPath = (roomId: string): string => `/v1/rooms/visited/${encodeURIComponent(roomId)}`;

/** `rooms.id`: a uuid, lower case. */
export const ROOM_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isRoomId = (v: unknown): v is string => typeof v === 'string' && ROOM_ID_PATTERN.test(v);

/** A `back` ticket is opaque to the app (signed by the server); at most this long. */
export const ROOM_BACK_MAX_LENGTH = 1024;
export const isRoomBackTicket = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= ROOM_BACK_MAX_LENGTH;

/** Every entry but `back` (9.7). */
export interface RoomEntryOptions {
  /** Leave the place this account is in (a room, the ranked queue) first: the answer to a 409 inRoom. */
  leaveRoom?: boolean;
}

/** The interference kinds this app can show [D47], as in MatchmakingJoinOptions. Absent: the legacy kinds. */
interface WithInterferenceKinds {
  interferenceKinds?: string[];
}

/**
 * POST /v1/rooms/mine/enter. `appLanguage` (phase B, [R25]): the app's language (ROOM_LANGUAGES), the room's
 * language for this session while the owner left "שפת החדר" on automatic (MyRoom.language null).
 */
export type RoomEnterMineRequest = WithInterferenceKinds & RoomEntryOptions & { appLanguage?: string };

/** POST /v1/rooms/code/join. The code as typed: the server reads it with normalizeRoomCode. */
export interface RoomCodeJoinRequest extends WithInterferenceKinds, RoomEntryOptions {
  code: string;
}

/** POST /v1/rooms/back. No leaveRoom: it goes back to a place that is mine already. */
export interface RoomBackRequest extends WithInterferenceKinds {
  roomId: string;
  /** The last return ticket the phone holds (CurrentRoom.back); absent when it has none. */
  back?: string;
}

/** POST /v1/rooms/visited/join. */
export interface RoomVisitedJoinRequest extends WithInterferenceKinds, RoomEntryOptions {
  roomId: string;
}

/** POST /v1/rooms/public/join (phase B): a room of the list, by its id (never a code). */
export interface RoomPublicJoinRequest extends WithInterferenceKinds, RoomEntryOptions {
  roomId: string;
}

export const ROOM_ROLES = ['owner', 'guest'] as const;
export type RoomRole = (typeof ROOM_ROLES)[number];

export const ROOM_PHASES = ['waiting', 'starting', 'playing'] as const;
/** `starting`: the countdown; `playing`: a game runs. Back to `waiting` at gameOver (9.5). */
export type RoomPhase = (typeof ROOM_PHASES)[number];

/** How a guest came in: `code` (a link too, or a `code` visit row) or `list` (phase B: the public list). */
export const ROOM_VIAS = ['code', 'list'] as const;
export type RoomVia = (typeof ROOM_VIAS)[number];

/** The owner of a room, as a ticket, a visited row or an inRoom answer shows them. */
export interface RoomOwner {
  name: string;
  avatarId: AvatarId | typeof NO_AVATAR_ID;
  country: CountryCode | null;
}

/** The room a ticket opens. Never the code [R43]. */
export interface RoomTicketRoom {
  /** `rooms.id`: what the phone keeps (CurrentRoom), and what `back` and `visited/join` take. */
  roomId: string;
  owner: RoomOwner;
  gameType: GameType;
  /** Seats taken now, the caller's included. */
  members: number;
  maxMembers: number;
  phase: RoomPhase;
  /** The room's visibility now (with the switch off: always 'private'). */
  visibility: RoomVisibility;
}

/**
 * Why my room was opened private although its row said public (phase B, 4: "מי שירד מתחת לתנאי"): the owner's
 * level fell below ROOM_RULES.publicLevel, the email is no longer verified, or an admin blocked public rooms.
 */
export const ROOM_VISIBILITY_RESETS = ['level', 'email', 'blocked'] as const;
export type RoomVisibilityReset = (typeof ROOM_VISIBILITY_RESETS)[number];

/** The answer of every entry: `mine/enter`, `code/join`, `visited/join`, `back` and `public/join`. */
export interface RoomTicket {
  /** Join ROOM_LOBBY_NAME with it at once (`client.consumeSeatReservation`): single use, short lived. */
  reservation: MatchSeatReservation;
  room: RoomTicketRoom;
  /** The return ticket (15): signed, ROOM_RULES.backTicketMs. Opaque to the app. */
  back: string;
  /** `mine/enter` only: the room went back to private on this entry, and why (one dialog explains it). */
  visibilityReset?: RoomVisibilityReset;
}

/**
 * "החלף קוד" (A2) [R3]: how many rotations are left in the rolling window (ROOM_RULES.codeRotations: 3 in 30
 * days; a rotation counts while it is younger than the window), and when the oldest one in it leaves it.
 */
export interface RoomCodeRotations {
  /** 0…max. */
  left: number;
  /** ROOM_RULES.codeRotations.max. */
  max: number;
  /** When one more rotation frees up (the oldest in the window leaves it); null when `left === max`. */
  nextAt: number | null;
}

/** GET /v1/rooms/mine. `open`: a live session; `members`: 0 when closed. */
export interface MyRoom {
  code: string;
  gameType: GameType;
  open: boolean;
  members: number;
  maxMembers: number;
  /** "סגנון החדר" (A2); absent: none. */
  tagline?: RoomTagline;
  /** "החלף קוד" (A2): how many rotations are left in the window. */
  rotations: RoomCodeRotations;
  /**
   * "פרטי / ציבורי" (phase B), as stored (kept from session to session [R42]). With the switch off the room is
   * private whatever this says (publicCheck.missing 'switchOff').
   */
  visibility: RoomVisibility;
  /** "שער הדירוג" (8.2) [R10]: `{}` is no limit. */
  gate: RoomGate;
  /** "רק שחקנים עם דירוג קבוע" (8.3) [R11]. */
  settledOnly: boolean;
  /** "שפת החדר" [R25]: a ROOM_LANGUAGES id, or null: automatic (the app's language at each opening). */
  language: string | null;
  /** Can this owner open the room to the public now, and if not, what is missing (4). */
  publicCheck: RoomPublicCheck;
}

/**
 * What stands between the owner and "פתח לציבור" (4), first in this order: the server's switch is off, an admin's
 * public-rooms block, no verified email, a level under ROOM_RULES.publicLevel. `xp` and `level` are the owner's
 * now; `needXp` the total XP of `needLevel` (600 for level 3): "⁦420 / 600 XP⁩".
 */
export const ROOM_PUBLIC_MISSING = ['switchOff', 'blocked', 'email', 'level'] as const;
export type RoomPublicMissing = (typeof ROOM_PUBLIC_MISSING)[number];

export interface RoomPublicCheck {
  ok: boolean;
  /** null exactly when `ok`. */
  missing: RoomPublicMissing | null;
  xp: number;
  needXp: number;
  level: number;
  needLevel: number;
  /** `blocked`: when the block ends; null: until an admin lifts it. Absent otherwise. */
  blockedUntil?: number | null;
}

/**
 * PATCH /v1/rooms/mine: the room's settings, any of them (at least one key). `tagline` null: none (A2).
 * Phase B: `visibility` (opening to the public is checked: notAvailable, suspended, publicRoomsBlocked,
 * emailNotVerified, levelTooLow with `need`), `gate` (isValidGate; else 400 badRequest field 'gate'),
 * `settledOnly`, `language` (a ROOM_LANGUAGES id, or null: automatic).
 */
export interface RoomPatchMineRequest {
  tagline?: RoomTagline | null;
  visibility?: RoomVisibility;
  gate?: RoomGate;
  settledOnly?: boolean;
  language?: string | null;
}

export interface MyRoomResponse {
  /** null before my first entry (no row yet). */
  room: MyRoom | null;
}

export const ROOM_BAN_KINDS = ['kick', 'ban'] as const;
/** `kick`: "הוצא מהחדר", 24 h; `ban`: "חסום מהחדר", until lifted [R67]. */
export type RoomBanKind = (typeof ROOM_BAN_KINDS)[number];

/** A row of "חסומים". */
export interface RoomBan {
  playerId: PlayerId;
  name: string;
  avatarId: AvatarId | typeof NO_AVATAR_ID;
  kind: RoomBanKind;
  /** A kick's end (created + kickHoldMs); null for a ban. */
  until: number | null;
  createdAt: number;
}

/** GET /v1/rooms/mine/bans. Newest first. */
export interface RoomBansResponse {
  bans: RoomBan[];
  /** Rows of kind 'ban' (the cap counts bans only). */
  banCount: number;
  /** ROOM_RULES.maxBans. */
  maxBans: number;
}

/**
 * The state of a visited row, per viewer (8.8). `gated` (phase B): a `list` row whose room is public now but whose
 * rating gate this viewer does not pass (8.5): dimmed, with the reason (VisitedRoom.gate).
 */
export const VISITED_ROOM_STATES = ['open', 'playing', 'full', 'gated', 'closed'] as const;
export type VisitedRoomState = (typeof VISITED_ROOM_STATES)[number];

/** A row of "חדרים שהייתי בהם". Never a code. */
export interface VisitedRoom {
  roomId: string;
  owner: RoomOwner;
  /** `closed` whenever this viewer would get `notOpen`; a countdown is `open`. */
  state: VisitedRoomState;
  /** Seats taken; null when `closed`. */
  members: number | null;
  maxMembers: number;
  via: RoomVia;
  lastVisitAt: number;
  /** `gated` only: the first category that failed (8.5). */
  gate?: RoomGateRefusal;
  /**
   * `gated` only: the room's limited categories (gateSummary), as its card in the list shows them, so the
   * not-eligible sheet a visited row opens names the other ones too (D202). Absent from an older server.
   */
  limits?: RoomGateLimit[];
}

/** GET /v1/rooms/visited: already in the order of compareVisitedRooms. */
export interface VisitedRoomsResponse {
  rooms: VisitedRoom[];
  /** ROOM_RULES.maxVisited. */
  max: number;
}

/** A row can be entered now: "כנס" shows, and a tap enters. */
export const isEnterableVisitedState = (state: VisitedRoomState): boolean =>
  state === 'open' || state === 'playing';

const VISITED_ORDER: Readonly<Record<VisitedRoomState, number>> = {
  open: 0,
  playing: 1,
  full: 2,
  gated: 2,
  closed: 3,
};

/** The order of 8.8: open, playing, full (and gated), closed; within each, my latest visit first. */
export function compareVisitedRooms(
  a: Pick<VisitedRoom, 'state' | 'lastVisitAt'>,
  b: Pick<VisitedRoom, 'state' | 'lastVisitAt'>,
): number {
  return VISITED_ORDER[a.state] - VISITED_ORDER[b.state] || b.lastVisitAt - a.lastVisitAt;
}

/** What the server knows, for one viewer and one visited room (roomStateOf). */
export interface VisitedRoomFacts {
  /** The viewer's visit row. */
  via: RoomVia;
  /** The room's live session; null when there is none. */
  session: {
    visibility: RoomVisibility;
    locked: boolean;
    /** "נסגר בסוף המשחק" (5.3). */
    closing: boolean;
    /** The owner is "לא בחדר כרגע". */
    ownerAway: boolean;
    phase: RoomPhase;
    /** Seats taken, away included. */
    members: number;
    maxMembers: number;
    /**
     * Seats the viewer could take as a newcomer now, when the server knows better than maxMembers − members
     * (after a server update the guests' seats are kept for return tickets for 90 s, §15). Absent: that.
     */
    freeSeats?: number;
    /** The viewer holds a seat in it (another device): its entry is a return, lock and full do not apply. */
    holdsSeat: boolean;
  } | null;
  ownerSuspended: boolean;
  /** A member now inside blocked the viewer (the game-wide block): the viewer gets notOpen [D85c]. */
  blockedByMemberInside: boolean;
  /** An active kick or ban of the viewer in this room (its row is deleted with it; this is the guard). */
  kickedOrBanned: boolean;
  /** Phase B, a `list` row: the owner has an admin's public-rooms block (the room is not in the list). */
  ownerPublicBlocked?: boolean;
  /** Phase B, a `list` row: the rating gate this viewer fails (passesGate), or null/absent: passes. */
  gate?: RoomGateRefusal | null;
}

/**
 * The state of a visited row for one viewer (8.8): `closed` if and only if this viewer's entry would be
 * answered `notOpen`. No session, locked, closing, the owner suspended, a member inside who blocked the
 * viewer, a kick or ban, or a `list` row while the room is not in the public list (private, the switch off, its
 * owner away or blocked from public rooms): closed. A `list` row that fails the rating gate: gated (8.5). Else
 * full (no seat, unless the viewer holds one), playing, or open (the countdown included). A guest the VIEWER
 * blocked changes nothing here: the row shows the real state, and the entry answers cantJoin.
 */
export function roomStateOf(facts: VisitedRoomFacts): { state: VisitedRoomState; members: number | null } {
  const s = facts.session;
  const closed = { state: 'closed', members: null } as const;
  if (s === null || facts.ownerSuspended || facts.blockedByMemberInside || facts.kickedOrBanned)
    return closed;
  if (!s.holdsSeat && (s.locked || s.closing)) return closed;
  const list = facts.via === 'list' && !s.holdsSeat;
  if (list && (s.visibility !== 'public' || s.ownerAway || facts.ownerPublicBlocked === true)) return closed;
  if (list && facts.gate != null) return { state: 'gated', members: s.members };
  const free = s.freeSeats ?? s.maxMembers - s.members;
  if (!s.holdsSeat && free < 1) return { state: 'full', members: s.members };
  return { state: s.phase === 'playing' ? 'playing' : 'open', members: s.members };
}

// ---------------------------------------------------------------------------------------------------------
// Errors (8.6)

export const ROOMS_ERROR_CODES = [
  /** 400: a malformed body; `field` says which. A code that is not one is badRequest too (not counted). */
  'badRequest',
  /** 401: no token, or a bad or expired one. Refresh the ID token and try once more. */
  'unauthorized',
  /** 403: the account is suspended. */
  'suspended',
  /** 403: the caller blocked a player who is in the room ("חסמת שחקן שנמצא בחדר הזה"). */
  'cantJoin',
  /**
   * 403, from `back` only: the owner took me out or banned me in this session while I was away ("בעל החדר
   * הוציא אותך מהחדר."). Every other entry answers notOpen for the same thing [R69].
   */
  'kicked',
  /** 404: this sign-in has no account. */
  'notRegistered',
  /**
   * 404: a code that does not exist, a closed, locked or closing room, a kick or ban, a block by someone inside,
   * a visit row that is not there, or a `back` with no seat and no valid ticket: one answer for all [D85c].
   */
  'notOpen',
  /** 409: ROOM_RULES.maxMembers seats are taken. */
  'roomFull',
  /** 409: the account is somewhere else (`place`), and the request had no `leaveRoom: true` (9.7). */
  'inRoom',
  /** 413: the body is too big. */
  'tooLarge',
  /** 429: too many entries, or too many codes that did not open from this IP; wait `retryAfterSec`. */
  'tooManyRequests',
  /** 500. */
  'internal',
  /** 503: accounts are off on this server. */
  'disabled',
  /** 503: tokens can't be checked right now, or the room could not open. Try again later. */
  'unavailable',
  /** 503: the rooms' connection budget is full ("יש עומס כרגע") [R45]. Ranked play is never refused for it. */
  'roomsBusy',
  // Phase B (the public rooms): defined in A1, sent since stage 20.
  /** 403: the list's rating gate (`gate`: the first category that failed). */
  'gateRefused',
  /** 403: entering from the list, or opening to the public, needs a verified email. */
  'emailNotVerified',
  /** 403: entering from the list, or opening to the public, needs a level (`need.level`). */
  'levelTooLow',
  /** 403: the account is too new for the list. */
  'accountTooNew',
  /** 403: this account is blocked from public rooms (an admin's, or the automatic one of [R52]). */
  'publicRoomsBlocked',
  /** 503: public rooms are off on this server (`rooms.public`). */
  'notAvailable',
] as const;
export type RoomsErrorCode = (typeof ROOMS_ERROR_CODES)[number];

/** The codes phase B added (defined in A1; sent since stage 20). */
export const ROOMS_LATER_ERROR_CODES = [
  'gateRefused',
  'emailNotVerified',
  'levelTooLow',
  'accountTooNew',
  'publicRoomsBlocked',
  'notAvailable',
] as const satisfies readonly RoomsErrorCode[];

export const isRoomsErrorCode = (v: unknown): v is RoomsErrorCode =>
  ROOMS_ERROR_CODES.includes(v as RoomsErrorCode);

export const ROOMS_ERROR_STATUS: Readonly<Record<RoomsErrorCode, number>> = {
  badRequest: 400,
  unauthorized: 401,
  suspended: 403,
  cantJoin: 403,
  kicked: 403,
  notRegistered: 404,
  notOpen: 404,
  roomFull: 409,
  inRoom: 409,
  tooLarge: 413,
  tooManyRequests: 429,
  internal: 500,
  disabled: 503,
  unavailable: 503,
  roomsBusy: 503,
  gateRefused: 403,
  emailNotVerified: 403,
  levelTooLow: 403,
  accountTooNew: 403,
  publicRoomsBlocked: 403,
  notAvailable: 503,
};

export type RoomsField =
  | 'code'
  | 'roomId'
  | 'back'
  | 'interferenceKinds'
  | 'leaveRoom'
  | 'playerId'
  | 'tagline'
  | 'body'
  // Phase B.
  | 'visibility'
  | 'gate'
  | 'settledOnly'
  | 'language'
  | 'appLanguage'
  | 'query';

/** A 429 that is a cap of the room, not a rate limit: "החלף קוד" ran out for its window (A2). */
export const ROOMS_CAPS = ['codeRotations'] as const;
export type RoomsCap = (typeof ROOMS_CAPS)[number];

/** Where the account is now (409 inRoom; 9.7). */
export type RoomPlace =
  /** My own room is open; `guests`: the others in it now ("החדר שלך ייסגר." when there are some). */
  | { kind: 'room'; role: 'owner'; guests: number }
  /** A guest in someone's room. */
  | { kind: 'room'; role: 'guest'; owner: RoomOwner }
  /** Searching for a ranked match ("לצאת מהתור?"). */
  | { kind: 'queue' }
  /** A ranked game runs. `leaveRoom` never ends it: finish it first (the invite waits, 15). */
  | { kind: 'rankedGame' };

/**
 * gateRefused (phase B): the first category that failed (GAME_TYPES order), and how many more. `rating` is the
 * number the viewer was checked by (gateRatingOf: 1200 with no rated games). `unsettled`: the rating was inside
 * the limits, but the room takes settled ratings only ("רק שחקנים עם דירוג קבוע") and this one is provisional.
 */
export interface RoomGateRefusal {
  gameType: GameType;
  min: number | null;
  max: number | null;
  rating: number;
  /** Other categories that failed too ("ועוד ⁦1⁩"). */
  more: number;
  unsettled?: true;
}

/** The body of every error answer of a /v1/rooms route. */
export interface RoomsError {
  error: RoomsErrorCode;
  /** Always there: see roomsErrorOf(). */
  rooms: true;
  message?: string;
  /** badRequest: the field at fault. */
  field?: RoomsField;
  /** tooManyRequests: whole seconds to wait (at least 1; also the Retry-After header). */
  retryAfterSec?: number;
  /** tooManyRequests that is a cap (A2: `codeRotations`), not the rate limit; `retryAfterSec` until it frees. */
  cap?: RoomsCap;
  /** inRoom: where the account is. */
  place?: RoomPlace;
  /** inRoom: whose room the request asked for ("לעבור לחדר של Dana?"); absent for my own room. */
  target?: RoomOwner;
  /** gateRefused (phase B). */
  gate?: RoomGateRefusal;
  /** levelTooLow (phase B): the level the action needs ("כדי להצטרף מהרשימה צריך רמה ⁦2⁩"). */
  need?: { level: number };
}

/** What only the app can tell: no answer at all, a server without the route, and phase 0's 426. */
export const ROOMS_APP_ERRORS = ['network', 'notAvailable', 'appTooOld'] as const;
export type RoomsAppError = (typeof ROOMS_APP_ERRORS)[number];

/**
 * The code of an error answer (status and JSON body) of a /v1/rooms route. A 404 without `rooms: true` is a
 * server that has no such route (before A1): `notAvailable`. 426 is phase 0's `appTooOld`. A body without a
 * code this file knows (a proxy's page) goes by its status.
 */
export function roomsErrorOf(status: number, body: unknown): RoomsErrorCode | RoomsAppError {
  const record = isRecord(body) ? body : null;
  const error = record?.error;
  if (status === APP_TOO_OLD_STATUS) return 'appTooOld';
  if (isRoomsErrorCode(error) && (status !== 404 || record?.rooms === true)) return error;
  if (status === 404 || status === 405 || status === 501) return 'notAvailable';
  if (status === 400) return 'badRequest';
  if (status === 401) return 'unauthorized';
  if (status === 413) return 'tooLarge';
  if (status === 429) return 'tooManyRequests';
  if (status === 502 || status === 503 || status === 504) return 'unavailable';
  return 'internal';
}

/** A refusal, as the app keeps it: the code and what came with it. */
export interface RoomsProblem {
  code: RoomsErrorCode | RoomsAppError;
  retryAfterSec?: number;
  /** tooManyRequests: a cap of the room (A2), not the rate limit. */
  cap?: RoomsCap;
  place?: RoomPlace;
  target?: RoomOwner;
  gate?: RoomGateRefusal;
  need?: { level: number };
}

/** An error answer read whole (roomsErrorOf, plus the fields that are well formed). */
export function readRoomsProblem(status: number, body: unknown): RoomsProblem {
  const problem: RoomsProblem = { code: roomsErrorOf(status, body) };
  if (!isRecord(body)) return problem;
  if (isCount(body.retryAfterSec) && body.retryAfterSec > 0) problem.retryAfterSec = body.retryAfterSec;
  if (problem.code === 'tooManyRequests' && isOneOf(ROOMS_CAPS, body.cap)) problem.cap = body.cap;
  const place = readRoomPlace(body.place);
  if (place !== null) problem.place = place;
  const target = readRoomOwner(body.target);
  if (target !== null) problem.target = target;
  if (problem.code === 'gateRefused') {
    const gate = readGateRefusal(body.gate);
    if (gate !== null) problem.gate = gate;
  }
  if (
    problem.code === 'levelTooLow' &&
    isRecord(body.need) &&
    isCount(body.need.level) &&
    body.need.level > 0
  )
    problem.need = { level: body.need.level };
  return problem;
}

/** A RoomGateRefusal as the server sends it (gateRefused, a gated card or visited row), or null. */
export function readGateRefusal(v: unknown): RoomGateRefusal | null {
  if (
    !isRecord(v) ||
    !isGameType(v.gameType) ||
    !(v.min === null || isCount(v.min)) ||
    !(v.max === null || isCount(v.max)) ||
    typeof v.rating !== 'number' ||
    !Number.isFinite(v.rating) ||
    !isCount(v.more) ||
    !(v.unsettled === undefined || v.unsettled === true)
  )
    return null;
  const r: RoomGateRefusal = { gameType: v.gameType, min: v.min, max: v.max, rating: v.rating, more: v.more };
  if (v.unsettled === true) r.unsettled = true;
  return r;
}

// ---------------------------------------------------------------------------------------------------------
// Reading the server's answers (an answer the app can't read is refused, never half used)

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isPlayerId = (v: unknown): v is PlayerId => typeof v === 'string' && PLAYER_ID_PATTERN.test(v);
const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => list.includes(v as T);

/** An avatar id this app does not know (a newer catalog's) reads as none, never as a refusal. */
const readAvatar = (v: unknown): AvatarId | typeof NO_AVATAR_ID | null =>
  typeof v === 'string' ? normalizeAvatarId(v) : null;
/** A country this app does not know reads as none. */
const readCountry = (v: unknown): CountryCode | null | undefined =>
  v === null ? null : typeof v === 'string' ? (isCountryCode(v) ? v : null) : undefined;

export function readRoomOwner(v: unknown): RoomOwner | null {
  if (!isRecord(v) || typeof v.name !== 'string') return null;
  const avatarId = readAvatar(v.avatarId);
  const country = readCountry(v.country);
  if (avatarId === null || country === undefined) return null;
  return { name: v.name, avatarId, country };
}

export function readRoomPlace(v: unknown): RoomPlace | null {
  if (!isRecord(v)) return null;
  if (v.kind === 'queue' || v.kind === 'rankedGame') return { kind: v.kind };
  if (v.kind !== 'room') return null;
  if (v.role === 'owner') return isCount(v.guests) ? { kind: 'room', role: 'owner', guests: v.guests } : null;
  if (v.role === 'guest') {
    const owner = readRoomOwner(v.owner);
    return owner === null ? null : { kind: 'room', role: 'guest', owner };
  }
  return null;
}

function readReservation(v: unknown): MatchSeatReservation | null {
  if (
    !isRecord(v) ||
    typeof v.name !== 'string' ||
    typeof v.sessionId !== 'string' ||
    typeof v.roomId !== 'string' ||
    v.sessionId === '' ||
    v.roomId === ''
  )
    return null;
  return v as unknown as MatchSeatReservation;
}

export function readRoomTicket(v: unknown): RoomTicket | null {
  if (!isRecord(v) || !isRecord(v.room) || !isRoomBackTicket(v.back)) return null;
  const reservation = readReservation(v.reservation);
  const r = v.room;
  const owner = readRoomOwner(r.owner);
  if (
    reservation === null ||
    owner === null ||
    !isRoomId(r.roomId) ||
    !isGameType(r.gameType) ||
    !isCount(r.members) ||
    !isCount(r.maxMembers) ||
    r.members < 1 ||
    r.members > r.maxMembers ||
    !isOneOf(ROOM_PHASES, r.phase) ||
    !isRoomVisibility(r.visibility) ||
    !(v.visibilityReset === undefined || isOneOf(ROOM_VISIBILITY_RESETS, v.visibilityReset))
  )
    return null;
  const ticket: RoomTicket = {
    reservation,
    room: {
      roomId: r.roomId,
      owner,
      gameType: r.gameType,
      members: r.members,
      maxMembers: r.maxMembers,
      phase: r.phase,
      visibility: r.visibility,
    },
    back: v.back,
  };
  if (v.visibilityReset !== undefined) ticket.visibilityReset = v.visibilityReset;
  return ticket;
}

export function readMyRoom(v: unknown): MyRoomResponse | null {
  if (!isRecord(v) || !('room' in v)) return null;
  if (v.room === null) return { room: null };
  const r = v.room;
  if (
    !isRecord(r) ||
    !isRoomCode(r.code) ||
    !isGameType(r.gameType) ||
    typeof r.open !== 'boolean' ||
    !isCount(r.members) ||
    !isCount(r.maxMembers) ||
    r.members > r.maxMembers ||
    !(r.tagline === undefined || isRoomTagline(r.tagline)) ||
    !isRoomVisibility(r.visibility) ||
    typeof r.settledOnly !== 'boolean' ||
    !(r.language === null || isRoomLanguage(r.language))
  )
    return null;
  const rotations = readRotations(r.rotations);
  const gate = readRoomGate(r.gate);
  const publicCheck = readPublicCheck(r.publicCheck);
  if (rotations === null || gate === null || publicCheck === null) return null;
  const room: MyRoom = {
    code: r.code,
    gameType: r.gameType,
    open: r.open,
    members: r.members,
    maxMembers: r.maxMembers,
    rotations,
    visibility: r.visibility,
    gate,
    settledOnly: r.settledOnly,
    language: r.language,
    publicCheck,
  };
  if (r.tagline !== undefined) room.tagline = r.tagline;
  return { room };
}

function readPublicCheck(v: unknown): RoomPublicCheck | null {
  if (
    !isRecord(v) ||
    typeof v.ok !== 'boolean' ||
    !(v.missing === null || isOneOf(ROOM_PUBLIC_MISSING, v.missing)) ||
    (v.missing === null) !== v.ok ||
    !isCount(v.xp) ||
    !isCount(v.needXp) ||
    !isCount(v.level) ||
    !isCount(v.needLevel) ||
    !(v.blockedUntil === undefined || v.blockedUntil === null || isTime(v.blockedUntil))
  )
    return null;
  const check: RoomPublicCheck = {
    ok: v.ok,
    missing: v.missing,
    xp: v.xp,
    needXp: v.needXp,
    level: v.level,
    needLevel: v.needLevel,
  };
  if (v.blockedUntil !== undefined) check.blockedUntil = v.blockedUntil;
  return check;
}

function readRotations(v: unknown): RoomCodeRotations | null {
  if (
    !isRecord(v) ||
    !isCount(v.left) ||
    !isCount(v.max) ||
    v.left > v.max ||
    !(v.nextAt === null || isTime(v.nextAt)) ||
    (v.nextAt === null) !== (v.left === v.max)
  )
    return null;
  return { left: v.left, max: v.max, nextAt: v.nextAt };
}

export function readRoomBans(v: unknown): RoomBansResponse | null {
  if (!isRecord(v) || !Array.isArray(v.bans) || !isCount(v.banCount) || !isCount(v.maxBans)) return null;
  const bans: RoomBan[] = [];
  for (const b of v.bans) {
    if (!isRecord(b)) return null;
    const avatarId = readAvatar(b.avatarId);
    if (
      !isPlayerId(b.playerId) ||
      typeof b.name !== 'string' ||
      avatarId === null ||
      !isOneOf(ROOM_BAN_KINDS, b.kind) ||
      !(b.until === null || isTime(b.until)) ||
      (b.kind === 'kick') !== (b.until !== null) ||
      !isTime(b.createdAt)
    )
      return null;
    bans.push({
      playerId: b.playerId,
      name: b.name,
      avatarId,
      kind: b.kind,
      until: b.until,
      createdAt: b.createdAt,
    });
  }
  return { bans, banCount: v.banCount, maxBans: v.maxBans };
}

/**
 * GET /v1/rooms/visited. A state this app does not know (a later phase's) reads as `closed` with no count, rather
 * than refusing the list. A `gated` row comes with its gate refusal (else the row is refused), and may come with
 * the room's limits (D202; a malformed list is refused).
 */
export function readVisitedRooms(v: unknown): VisitedRoomsResponse | null {
  if (!isRecord(v) || !Array.isArray(v.rooms) || !isCount(v.max)) return null;
  const rooms: VisitedRoom[] = [];
  for (const r of v.rooms) {
    if (!isRecord(r) || typeof r.state !== 'string') return null;
    const owner = readRoomOwner(r.owner);
    const known = isOneOf(VISITED_ROOM_STATES, r.state);
    const state: VisitedRoomState = known ? (r.state as VisitedRoomState) : 'closed';
    const members = state === 'closed' ? null : r.members;
    const gate = state === 'gated' ? readGateRefusal(r.gate) : null;
    // The room's limits (D202): optional, but a malformed list refuses the answer, as a card's would.
    const limits =
      state !== 'gated' || r.limits === undefined
        ? undefined
        : Array.isArray(r.limits)
          ? readRoomGate(gateOfSummary(r.limits))
          : null;
    if (
      owner === null ||
      !isRoomId(r.roomId) ||
      !isCount(r.maxMembers) ||
      !isOneOf(ROOM_VIAS, r.via) ||
      !isTime(r.lastVisitAt) ||
      (members !== null && (!isCount(members) || members > r.maxMembers)) ||
      (state === 'gated' && gate === null) ||
      limits === null
    )
      return null;
    const row: VisitedRoom = {
      roomId: r.roomId,
      owner,
      state,
      members: members,
      maxMembers: r.maxMembers,
      via: r.via,
      lastVisitAt: r.lastVisitAt,
    };
    if (gate !== null) row.gate = gate;
    if (limits !== undefined) row.limits = gateSummary(limits);
    rooms.push(row);
  }
  return { rooms, max: v.max };
}

// ---------------------------------------------------------------------------------------------------------
// In the room (16.4א): server → client

export const ROOM_PRESENCES = ['here', 'away', 'inGame', 'inResults'] as const;
/** `away`: "לא בחדר כרגע" (the place is held); `inGame`; `inResults`: "במסך התוצאות". */
export type RoomPresence = (typeof ROOM_PRESENCES)[number];

/** A member as the table draws them. */
export interface RoomMemberView {
  id: PlayerId;
  name: string;
  avatarId: AvatarId | typeof NO_AVATAR_ID;
  country: CountryCode | null;
  /** The rating of the room's current game type. */
  rating: number;
  role: RoomRole;
  presence: RoomPresence;
  /** The lamp: plays in the next game. The owner: true unless sitting out [R71]; away: never. */
  ready: boolean;
  /** How this guest came in: ONLY in the owner's copy [R62]; never on the owner. */
  via?: RoomVia;
  /** ONLY in the owner's copy: taken out or banned while in the game; goes at gameOver (7.1). */
  leaving?: true;
}

/** A guest who left this session ("היו כאן במפגש הזה"): ONLY in the owner's copy. */
export interface RoomLeftGuest {
  id: PlayerId;
  name: string;
  avatarId: AvatarId | typeof NO_AVATAR_ID;
}

/** The game of the session, while starting or playing. */
export interface RoomGameInfo {
  /** Server ms of GO; null until the countdown began. The table counts down to it, then runs the clock. */
  startsAt: number | null;
  players: PlayerId[];
}

/** To everyone on every change; each receiver gets its own copy (16.4א). */
export interface RoomStateMessage {
  type: 'roomState';
  roomId: string;
  ownerId: PlayerId;
  /** The receiver. */
  me: PlayerId;
  /**
   * ONLY for the owner and for members whose via is 'code' [R43]; absent otherwise ("הקוד מוצג רק למוזמנים").
   * After a code rotation (A2): only the owner and members who came in with the new code.
   */
  code?: string;
  /** A member who came in by code before a rotation in this session (A2): "הקוד הוחלף", no copy, no share. */
  codeRotated?: true;
  /** "סגנון החדר" (A2) [R4], to every receiver; absent: none. */
  tagline?: RoomTagline;
  /** The room's visibility now: 'public' only while the server's switch is on (phase B). */
  visibility: RoomVisibility;
  /** Phase B: the room's language this session (ROOM_LANGUAGES; the owner's choice, else their app's); absent: none. */
  language?: string;
  /** Phase B: the rating gate's limited categories (gateSummary), for the plate and the player sheet; absent: none. */
  gate?: RoomGateLimit[];
  locked: boolean;
  gameType: GameType;
  phase: RoomPhase;
  /** The owner left during a game: the room closes at its end (5.3). */
  closing: boolean;
  /** While starting or playing. */
  game?: RoomGameInfo;
  minPlayers: number;
  maxMembers: number;
  /** In the order they came in; the owner is always among them. A member back in a held seat keeps its place. */
  members: RoomMemberView[];
  /** ONLY in the owner's copy: guests who left since the room opened, newest first, at most maxLeft. */
  left?: RoomLeftGuest[];
  /** ONLY in the owner's copy: "אני לא משחק הפעם" [R71]; kept from game to game, reset when the room closes. */
  sitOut?: boolean;
  /**
   * The receiver's own fresh return ticket (15): the phone keeps the latest one (CurrentRoom.back). The server
   * re-signs it at least every ROOM_RULES.backRefreshMs, sending a roomState for it if nothing else changed.
   */
  back: string;
  serverTime: number;
}

/** To each player of the game that is starting: a seat in ROOM_GAME_NAME. The room connection stays open. */
export interface RoomGameTicketMessage {
  type: 'gameTicket';
  reservation: MatchSeatReservation;
}

export const ROOM_COMMAND_REFUSALS = [
  /** An owner-only command from a guest. */
  'notOwner',
  /** `start` with fewer than minPlayers lamps lit. */
  'notEnoughPlayers',
  /** `start` (or `setReady` of a player in it) while a game runs: one game per session. */
  'gameRunning',
  /** A `ban` with ROOM_RULES.maxBans bans already ("הגעת ל־⁦100⁩ חסומים"); a `kick` still works. */
  'banListFull',
  /** Malformed, an unknown game type, a kick of the owner or of nobody in the room or in left[]. */
  'badCommand',
  /** Too many commands; wait a moment. */
  'tooManyRequests',
] as const;
export type RoomCommandRefusal = (typeof ROOM_COMMAND_REFUSALS)[number];

/** To the sender only: its command was refused. */
export interface RoomCommandRefusedMessage {
  type: 'commandRefused';
  command: RoomCommandType;
  reason: RoomCommandRefusal;
}

/** To everyone: the game room did not open (9.3); phase is 'waiting' again, the lamps kept. */
export interface RoomGameFailedMessage {
  type: 'gameFailed';
}

export const ROOM_CLOSED_REASONS = [
  /** The owner took me out or banned me: one reason for both [R69] ("בעל החדר הוציא אותך מהחדר."). */
  'kicked',
  /** Out because of a block between two players (13.4). */
  'removed',
  /** The same account took this place on another device ("החדר נפתח במכשיר אחר."). */
  'otherDevice',
  /** The owner closed the room. */
  'ownerLeft',
  /** The owner's grace ran out. */
  'ownerAway',
  /** An update; the app comes back by itself (15): "השרת מתעדכן. מחזיר אותך לחדר…". */
  'serverRestart',
  /** Anything else (an admin, a suspension, the owner moved on): "החדר נסגר.". */
  'closed',
] as const;
export type RoomClosedReason = (typeof ROOM_CLOSED_REASONS)[number];

/** To one connection, then the server closes it. Don't reconnect (but serverRestart: come back via `back`). */
export interface RoomClosedMessage {
  type: 'roomClosed';
  reason: RoomClosedReason;
}

/**
 * Phase B, to the owner only: "עדיין כאן?" (5.5) [R41]. The public room had no activity for
 * ROOM_RULES.publicIdleMs; without the command `stillHere` by `deadline` (server ms) it turns private.
 * `deadline: null`: the question is closed without an answer (a guest came or went, a game started, the room is
 * private now): the dialog goes.
 */
export interface RoomIdleCheckMessage {
  type: 'idleCheck';
  deadline: number | null;
}

/**
 * Phase B, to the owner only: the public room turned private, not by the owner (a roomState follows):
 * `privateIdle` "עדיין כאן?" got no answer (5.5); `privateBlocked` an admin blocked the owner's public rooms;
 * `privateAdmin` an admin's "הפוך לפרטי"; `privateSwitchOff` the server's switch went off (the stored choice is
 * kept for when it is on again).
 */
export const ROOM_NOTICES = ['privateIdle', 'privateBlocked', 'privateAdmin', 'privateSwitchOff'] as const;
export type RoomNotice = (typeof ROOM_NOTICES)[number];

export interface RoomNoticeMessage {
  type: 'roomNotice';
  notice: RoomNotice;
}

export type RoomServerMessage =
  | RoomStateMessage
  | RoomGameTicketMessage
  | RoomCommandRefusedMessage
  | RoomGameFailedMessage
  | RoomClosedMessage
  | RoomIdleCheckMessage
  | RoomNoticeMessage;
export type RoomServerMessageType = RoomServerMessage['type'];

export const ROOM_SERVER_MESSAGE_TYPES = [
  'roomState',
  'gameTicket',
  'commandRefused',
  'gameFailed',
  'roomClosed',
  'idleCheck',
  'roomNotice',
] as const satisfies readonly RoomServerMessageType[];

function readMember(v: unknown): RoomMemberView | null {
  if (!isRecord(v)) return null;
  const avatarId = readAvatar(v.avatarId);
  const country = readCountry(v.country);
  if (
    !isPlayerId(v.id) ||
    typeof v.name !== 'string' ||
    avatarId === null ||
    country === undefined ||
    typeof v.rating !== 'number' ||
    !Number.isFinite(v.rating) ||
    !isOneOf(ROOM_ROLES, v.role) ||
    !isOneOf(ROOM_PRESENCES, v.presence) ||
    typeof v.ready !== 'boolean' ||
    !(v.via === undefined || isOneOf(ROOM_VIAS, v.via)) ||
    !(v.leaving === undefined || v.leaving === true)
  )
    return null;
  const member: RoomMemberView = {
    id: v.id,
    name: v.name,
    avatarId,
    country,
    rating: v.rating,
    role: v.role,
    presence: v.presence,
    ready: v.ready,
  };
  if (v.via !== undefined) member.via = v.via;
  if (v.leaving === true) member.leaving = true;
  return member;
}

/**
 * A `roomState` as the app may use it, or null (P8): every field of its type; the receiver and the owner among
 * the members, once each, with exactly one owner; a code only when it is one; `game` while starting or playing.
 */
export function readRoomState(v: unknown): RoomStateMessage | null {
  if (!isRecord(v) || (v.type !== undefined && v.type !== 'roomState')) return null;
  if (
    !isRoomId(v.roomId) ||
    !isPlayerId(v.ownerId) ||
    !isPlayerId(v.me) ||
    !(v.code === undefined || isRoomCode(v.code)) ||
    !(v.codeRotated === undefined || v.codeRotated === true) ||
    (v.code !== undefined && v.codeRotated !== undefined) ||
    !(v.tagline === undefined || isRoomTagline(v.tagline)) ||
    !isOneOf(ROOM_VISIBILITIES, v.visibility) ||
    !(v.language === undefined || isRoomLanguage(v.language)) ||
    typeof v.locked !== 'boolean' ||
    !isGameType(v.gameType) ||
    !isOneOf(ROOM_PHASES, v.phase) ||
    typeof v.closing !== 'boolean' ||
    !isCount(v.minPlayers) ||
    !isCount(v.maxMembers) ||
    !Array.isArray(v.members) ||
    v.members.length < 1 ||
    v.members.length > v.maxMembers ||
    !(v.sitOut === undefined || typeof v.sitOut === 'boolean') ||
    !isRoomBackTicket(v.back) ||
    !isTime(v.serverTime)
  )
    return null;

  const members: RoomMemberView[] = [];
  for (const m of v.members) {
    const member = readMember(m);
    if (member === null) return null;
    members.push(member);
  }
  const ids = new Set(members.map((m) => m.id));
  const owners = members.filter((m) => m.role === 'owner');
  if (ids.size !== members.length || owners.length !== 1 || owners[0]!.id !== v.ownerId || !ids.has(v.me))
    return null;

  let game: RoomGameInfo | undefined;
  if (v.game !== undefined) {
    const g = v.game;
    if (
      !isRecord(g) ||
      !(g.startsAt === null || isTime(g.startsAt)) ||
      !Array.isArray(g.players) ||
      !g.players.every(isPlayerId)
    )
      return null;
    game = { startsAt: g.startsAt, players: [...g.players] };
  }
  if (v.phase !== 'waiting' && game === undefined) return null;

  let gate: RoomGateLimit[] | undefined;
  if (v.gate !== undefined) {
    const g = readRoomGate(Array.isArray(v.gate) ? gateOfSummary(v.gate) : null);
    if (g === null) return null;
    gate = gateSummary(g);
  }

  let left: RoomLeftGuest[] | undefined;
  if (v.left !== undefined) {
    if (!Array.isArray(v.left) || v.left.length > ROOM_RULES.maxLeft) return null;
    left = [];
    for (const l of v.left) {
      const avatarId = isRecord(l) ? readAvatar(l.avatarId) : null;
      if (!isRecord(l) || !isPlayerId(l.id) || typeof l.name !== 'string' || avatarId === null) return null;
      left.push({ id: l.id, name: l.name, avatarId });
    }
  }

  const state: RoomStateMessage = {
    type: 'roomState',
    roomId: v.roomId,
    ownerId: v.ownerId,
    me: v.me,
    visibility: v.visibility,
    locked: v.locked,
    gameType: v.gameType,
    phase: v.phase,
    closing: v.closing,
    minPlayers: v.minPlayers,
    maxMembers: v.maxMembers,
    members,
    back: v.back,
    serverTime: v.serverTime,
  };
  if (v.code !== undefined) state.code = v.code;
  if (v.codeRotated === true) state.codeRotated = true;
  if (v.tagline !== undefined) state.tagline = v.tagline;
  if (v.language !== undefined) state.language = v.language;
  if (gate !== undefined && gate.length > 0) state.gate = gate;
  if (game !== undefined) state.game = game;
  if (left !== undefined) state.left = left;
  if (v.sitOut !== undefined) state.sitOut = v.sitOut;
  return state;
}

/** One message of the waiting room (its Colyseus type and payload), checked; null when malformed or unknown. */
export function readRoomServerMessage(type: unknown, payload: unknown): RoomServerMessage | null {
  const p = isRecord(payload) ? payload : {};
  switch (type) {
    case 'roomState':
      return readRoomState({ ...p, type: 'roomState' });
    case 'gameTicket': {
      const reservation = readReservation(p.reservation);
      return reservation === null ? null : { type, reservation };
    }
    case 'commandRefused':
      return isOneOf(ROOM_COMMAND_TYPES, p.command) && isOneOf(ROOM_COMMAND_REFUSALS, p.reason)
        ? { type, command: p.command, reason: p.reason }
        : null;
    case 'gameFailed':
      return { type };
    case 'roomClosed':
      return isOneOf(ROOM_CLOSED_REASONS, p.reason) ? { type, reason: p.reason } : null;
    case 'idleCheck':
      return isTime(p.deadline) || p.deadline === null ? { type, deadline: p.deadline } : null;
    case 'roomNotice':
      return isOneOf(ROOM_NOTICES, p.notice) ? { type, notice: p.notice } : null;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------------------------
// In the room: client → server (room.send(command.type, command))

/**
 * Everyone: `setReady` (not while I am in the game; reset as in 9.2), `leave` (a guest leaves; the owner closes
 * the room, the app asked first). The owner only: `start` (2 lit lamps, phase 'waiting'), `setGameType`
 * (saved to rooms.game_type), `setSitOut` [R71], `setLocked` [R68] (resets when the room closes), `kick`
 * (a member now in the room, away included, or one of left[]; never the owner; a player in the game: at
 * gameOver, until then members[].leaving in the owner's copy). Phase B: `stillHere`, the owner's answer to
 * `idleCheck` ("אני כאן"): the public room stays public, and its idle clock starts again.
 */
export type RoomCommand =
  | { type: 'setReady'; ready: boolean }
  | { type: 'leave' }
  | { type: 'start' }
  | { type: 'setGameType'; gameType: GameType }
  | { type: 'setSitOut'; sitOut: boolean }
  | { type: 'setLocked'; locked: boolean }
  | { type: 'kick'; playerId: PlayerId; kind: RoomBanKind }
  | { type: 'stillHere' };
export type RoomCommandType = RoomCommand['type'];

export const ROOM_COMMAND_TYPES = [
  'setReady',
  'leave',
  'start',
  'setGameType',
  'setSitOut',
  'setLocked',
  'kick',
  'stillHere',
] as const satisfies readonly RoomCommandType[];

/** The commands only the owner may send (anyone else: commandRefused notOwner). */
export const ROOM_OWNER_COMMANDS = [
  'start',
  'setGameType',
  'setSitOut',
  'setLocked',
  'kick',
  'stillHere',
] as const satisfies readonly RoomCommandType[];

export const isRoomOwnerCommand = (type: RoomCommandType): boolean =>
  (ROOM_OWNER_COMMANDS as readonly string[]).includes(type);

/** The command a message is, checked (the room's message handlers use it), or null. Extra keys are ignored. */
export function roomCommandOf(type: unknown, message: unknown): RoomCommand | null {
  const m = isRecord(message) ? message : {};
  switch (type) {
    case 'setReady':
      return typeof m.ready === 'boolean' ? { type, ready: m.ready } : null;
    case 'leave':
    case 'start':
    case 'stillHere':
      return { type };
    case 'setGameType':
      return isGameType(m.gameType) ? { type, gameType: m.gameType } : null;
    case 'setSitOut':
      return typeof m.sitOut === 'boolean' ? { type, sitOut: m.sitOut } : null;
    case 'setLocked':
      return typeof m.locked === 'boolean' ? { type, locked: m.locked } : null;
    case 'kick':
      return isPlayerId(m.playerId) && isOneOf(ROOM_BAN_KINDS, m.kind)
        ? { type, playerId: m.playerId, kind: m.kind }
        : null;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------------------------
// The screens' side: RoomView, the current room, RoomHost (16.4א)

/** Why "התחל משחק" can't be pressed now (null: it can). */
export type RoomStartBlock = 'notOwner' | 'gameRunning' | 'notEnoughPlayers';

/** The last roomState, as the table draws it. */
export interface RoomView extends Omit<RoomStateMessage, 'type'> {
  isOwner: boolean;
  /** The receiver's own member. */
  self: RoomMemberView;
  /** The seats around the table: me first (the near side, at the start edge), then the others in members order. */
  seats: RoomMemberView[];
  /** Lamps lit: the players of the next game ("התחל משחק · ⁦3⁩ שחקנים"). */
  lit: number;
  /** The owner alone in the room: the gold button is "הזמן חברים" (9.3). */
  alone: boolean;
  startBlock: RoomStartBlock | null;
  /** serverTime − the phone's clock when the state came: add it to Date-like phone times to get server times. */
  clockOffsetMs: number;
}

/** A roomState as the table draws it. `receivedAt`: the phone's clock when it came (injected; no Date.now()). */
export function roomViewOf(state: RoomStateMessage, receivedAt: number): RoomView {
  const { type, ...rest } = state;
  void type;
  const self = state.members.find((m) => m.id === state.me)!;
  const seats = [self, ...state.members.filter((m) => m.id !== state.me)];
  const lit = state.members.filter((m) => m.ready && m.presence !== 'away').length;
  const isOwner = state.me === state.ownerId;
  const startBlock: RoomStartBlock | null = !isOwner
    ? 'notOwner'
    : state.phase !== 'waiting'
      ? 'gameRunning'
      : lit < state.minPlayers
        ? 'notEnoughPlayers'
        : null;
  return {
    ...rest,
    isOwner,
    self,
    seats,
    lit,
    alone: state.members.length === 1,
    startBlock,
    clockOffsetMs: state.serverTime - receivedAt,
  };
}

/**
 * The room the phone is in, as it keeps it (16.3, 16.9): never the code. `until`: the phone's clock past which
 * the server no longer holds the place (awayHoldMs from the last time the room was seen); a start of the app
 * before it calls returnTo (my own room: enterMine). notOpen or kicked: forget it. An explicit leave: forget it.
 */
export interface CurrentRoom {
  roomId: string;
  back: string;
  until: number;
  /** My own room: the way back is enterMine. */
  mine: boolean;
}

/** The current room after a ticket or a roomState, seen at `now` (the phone's clock, injected). */
export function currentRoomOf(
  roomId: string,
  back: string,
  role: RoomRole,
  now: number,
  visibility: RoomVisibility = 'private',
): CurrentRoom {
  return { roomId, back, until: now + awayHoldMs(role, visibility), mine: role === 'owner' };
}

export function isCurrentRoom(v: unknown): v is CurrentRoom {
  return (
    isRecord(v) &&
    isRoomId(v.roomId) &&
    isRoomBackTicket(v.back) &&
    isTime(v.until) &&
    typeof v.mine === 'boolean'
  );
}

/** What RoomHost.onEvent tells the screens, apart from roomState (subscribe). */
export type RoomHostEvent =
  | RoomGameTicketMessage
  | RoomCommandRefusedMessage
  | RoomGameFailedMessage
  | RoomClosedMessage
  /** Phase B, the owner only: "עדיין כאן?" (5.5), and the room turned private not by the owner. */
  | RoomIdleCheckMessage
  | RoomNoticeMessage
  /** The room connection: lost (reconnecting, "החיבור אבד…"), back, or the server is updating (15). */
  | { type: 'connection'; state: 'lost' | 'back' | 'serverUpdating' };

/** The answer of a RoomHost call: the value, or the refusal. */
export type RoomsResult<T> = { ok: true; value: T } | { ok: false; problem: RoomsProblem };

/**
 * What the screens talk to (16.2, 16.4א). One implementation, RemoteRoomHost (no room offline), and a fake for
 * tests. An entry that succeeds also joins the waiting room; its roomState then comes through subscribe().
 */
export interface RoomHost {
  enterMine(opts?: RoomEntryOptions): Promise<RoomsResult<RoomTicket>>;
  joinByCode(code: string, opts?: RoomEntryOptions): Promise<RoomsResult<RoomTicket>>;
  joinVisited(roomId: string, opts?: RoomEntryOptions): Promise<RoomsResult<RoomTicket>>;
  /** POST /v1/rooms/back with the room as the phone keeps it. The owner's own room: enterMine. */
  returnTo(current: Pick<CurrentRoom, 'roomId' | 'back'>): Promise<RoomsResult<RoomTicket>>;
  /** The last roomState, as the screen draws it; null outside a room. */
  state(): RoomView | null;
  subscribe(listener: (view: RoomView | null) => void): () => void;
  send(command: RoomCommand): void;
  /** Sends `leave` and closes the room connection; the current room is forgotten. */
  leave(): Promise<void>;
  onEvent(listener: (event: RoomHostEvent) => void): () => void;
  /** "חדרים שהייתי בהם" (8.8), in the server's order. */
  visited(): Promise<RoomsResult<VisitedRoom[]>>;
  removeVisited(roomId: string): Promise<RoomsResult<void>>;
  /** GET /v1/rooms/mine: null before the first entry. */
  myRoom(): Promise<RoomsResult<MyRoom | null>>;
  /** "חסומים" (7.1), newest first. */
  bans(): Promise<RoomsResult<RoomBan[]>>;
  liftBan(playerId: PlayerId): Promise<RoomsResult<void>>;
  /**
   * My room's settings (PATCH /v1/rooms/mine): any of "סגנון החדר" (A2), "פרטי / ציבורי", "שער הדירוג", "רק
   * שחקנים עם דירוג קבוע" and "שפת החדר" (phase B). The answer is my room now.
   */
  updateMine(patch: RoomPatchMineRequest): Promise<RoomsResult<MyRoom>>;
  /** Phase B: a page of the Rooms tab's list (GET /v1/rooms/public). */
  publicRooms(query?: PublicRoomsQuery): Promise<RoomsResult<PublicRoomsResponse>>;
  /** Phase B: "הצטרף" on a card of the list (POST /v1/rooms/public/join; never a code). */
  joinPublic(roomId: string, opts?: RoomEntryOptions): Promise<RoomsResult<RoomTicket>>;
  /**
   * "החלף קוד" (A2, POST /v1/rooms/mine/code): a new code for my room; the old one stops working at once. At the
   * cap: `tooManyRequests` with `cap: 'codeRotations'` and `retryAfterSec`.
   */
  rotateCode(): Promise<RoomsResult<MyRoom>>;
}

// ---------------------------------------------------------------------------------------------------------
// Phase B: the public rooms (rooms spec 4, 5.5, 8.2–8.6, 10; stage 20). Behind the server's switch `rooms.public`
// (HealthReport.features.roomsPublic, appVersion.ts): with it off none of this is reachable, and the app shows
// the four tabs of phase A.

/**
 * A room's language [R25]: the app's 19 languages, by their ids (the app's i18n LANGUAGES, the server's legal
 * PAGE_LANGUAGES; tests keep the three equal). "השפה שלי" matches the exact id (pt-BR, zh-Hans and zh-Hant are
 * three languages).
 */
export const ROOM_LANGUAGES = [
  'he',
  'en',
  'ar',
  'es',
  'pt-BR',
  'de',
  'fr',
  'ja',
  'ru',
  'ko',
  'it',
  'tr',
  'zh-Hans',
  'id',
  'pl',
  'zh-Hant',
  'vi',
  'th',
  'nl',
] as const;
export type RoomLanguage = (typeof ROOM_LANGUAGES)[number];
export const isRoomLanguage = (v: unknown): v is RoomLanguage => ROOM_LANGUAGES.includes(v as RoomLanguage);

// -- the rating gate (8.2, 8.3) [R10, R11, R58] ------------------------------------------------------------

/** One game type's limits; at least one of the two (a type with neither is no limit, and is left out). */
export interface RoomGateRange {
  min?: number;
  max?: number;
}

/** rooms.gate: `{ fast?: {min?, max?}, normal?: …, hard?: … }`; `{}` is no limit at all (the default). */
export type RoomGate = Partial<Record<GameType, RoomGateRange>>;

/** The four options of a game type's row on the gate screen. */
export const ROOM_GATE_OPTIONS = ['none', 'min', 'max', 'range'] as const;
export type RoomGateOption = (typeof ROOM_GATE_OPTIONS)[number];

export function gateOptionOf(range: RoomGateRange | undefined): RoomGateOption {
  const min = range?.min !== undefined;
  const max = range?.max !== undefined;
  return min && max ? 'range' : min ? 'min' : max ? 'max' : 'none';
}

/** A bound of the control: a multiple of ROOM_RULES.gate.step between its min and max. */
export const isGateValue = (v: unknown): v is number =>
  typeof v === 'number' &&
  Number.isInteger(v) &&
  v >= ROOM_RULES.gate.min &&
  v <= ROOM_RULES.gate.max &&
  v % ROOM_RULES.gate.step === 0;

/**
 * A gate as stored and sent, canonical, or null: an object whose keys are game types, each with `min` and/or
 * `max` (isGateValue, min ≤ max) and nothing else. A type with an empty object is dropped (no limit); an unknown
 * key, a value off the steps, min > max: null (the server answers 400 badRequest field 'gate').
 */
export function readRoomGate(v: unknown): RoomGate | null {
  if (!isRecord(v) || Array.isArray(v)) return null;
  const gate: RoomGate = {};
  for (const [key, range] of Object.entries(v)) {
    if (!isGameType(key) || !isRecord(range) || Array.isArray(range)) return null;
    if (Object.keys(range).some((k) => k !== 'min' && k !== 'max')) return null;
    const { min, max } = range;
    if (min !== undefined && !isGateValue(min)) return null;
    if (max !== undefined && !isGateValue(max)) return null;
    if (min !== undefined && max !== undefined && min > max) return null;
    if (min === undefined && max === undefined) continue;
    const r: RoomGateRange = {};
    if (min !== undefined) r.min = min;
    if (max !== undefined) r.max = max;
    gate[key] = r;
  }
  // Canonical: the game types in their order.
  const ordered: RoomGate = {};
  for (const type of GAME_TYPES) if (gate[type] !== undefined) ordered[type] = gate[type];
  return ordered;
}

export const isValidGate = (v: unknown): v is RoomGate => readRoomGate(v) !== null;

/** One limited category, as a card, the plate and a refusal show it ("מהיר ⁦1100–1400⁩"). */
export interface RoomGateLimit {
  gameType: GameType;
  min: number | null;
  max: number | null;
}

/** The limited categories in GAME_TYPES order; `[]`: "פתוח לכולם". */
export function gateSummary(gate: RoomGate): RoomGateLimit[] {
  return GAME_TYPES.flatMap((gameType) => {
    const r = gate[gameType];
    if (r === undefined || (r.min === undefined && r.max === undefined)) return [];
    return [{ gameType, min: r.min ?? null, max: r.max ?? null }];
  });
}

/**
 * A summary back into a gate (the readers): null bounds dropped; the result still goes through readRoomGate, so
 * anything malformed comes out as a gate readRoomGate refuses.
 */
export function gateOfSummary(limits: readonly unknown[]): Record<string, unknown> {
  const gate: Record<string, unknown> = {};
  for (const l of limits) {
    if (!isRecord(l) || typeof l.gameType !== 'string' || l.gameType in gate) return { bad: true };
    const r: Record<string, unknown> = {};
    if (l.min !== null) r.min = l.min;
    if (l.max !== null) r.max = l.max;
    if (Object.keys(r).length === 0) return { bad: true };
    gate[l.gameType] = r;
  }
  return gate;
}

/** A rating row as the gate reads it (account.ts RatingEntry). */
export type GateRatingEntry = { key: string; rating: number; games: number; provisional: boolean };

/**
 * The rating keys of a game type under a rating option (`gateKeysFor(RATING_OPTION, gameType)`, 8.2): option B
 * its one key; option A its three, by player count (2p first).
 */
export function gateKeysFor(option: RatingOption, gameType: GameType): string[] {
  if (option === 'B') return [gameType];
  return RATED_PLAYER_COUNTS.map((n) => `${gameType}-${n}p`);
}

/**
 * The number a player is checked by in a game type (8.2, 8.3) [R11]: under option B the rating of its key; under
 * option A the rating of the type's key with the most rated games (a tie: the one with fewer players). No rated
 * game in the type: INITIAL_RATING (1200), in both options. `settled`: that key's rating is no longer
 * provisional (a player with no games is never settled).
 */
export function gateRatingOf(
  entries: readonly GateRatingEntry[],
  option: RatingOption,
  gameType: GameType,
): { rating: number; settled: boolean } {
  let best: GateRatingEntry | null = null;
  for (const key of gateKeysFor(option, gameType)) {
    const e = entries.find((x) => x.key === key && x.games > 0);
    if (e !== undefined && (best === null || e.games > best.games)) best = e;
  }
  if (best === null) return { rating: INITIAL_RATING, settled: false };
  return { rating: Math.round(best.rating), settled: !best.provisional };
}

export type GateVerdict = { ok: true } | { ok: false; refusal: RoomGateRefusal };

/**
 * Does this player pass the room's gate (8.2–8.4)? "וגם": every limited category, its bounds inclusive (760
 * passes "עד ⁦800⁩" and not "⁦800+⁩"). `settledOnly` is checked in every limited category, or in the room's game
 * type when none is limited. The refusal is the first category that failed (GAME_TYPES order) and how many more.
 * The owner is never checked (the caller's business).
 */
export function passesGate(o: {
  ratings: readonly GateRatingEntry[];
  option: RatingOption;
  gate: RoomGate;
  settledOnly: boolean;
  roomGameType: GameType;
}): GateVerdict {
  const limits = gateSummary(o.gate);
  const checked: RoomGateLimit[] =
    limits.length > 0 || !o.settledOnly ? limits : [{ gameType: o.roomGameType, min: null, max: null }];
  const failed: RoomGateRefusal[] = [];
  for (const l of checked) {
    const { rating, settled } = gateRatingOf(o.ratings, o.option, l.gameType);
    const inRange = (l.min === null || rating >= l.min) && (l.max === null || rating <= l.max);
    if (inRange && (!o.settledOnly || settled)) continue;
    const refusal: RoomGateRefusal = { gameType: l.gameType, min: l.min, max: l.max, rating, more: 0 };
    if (inRange) refusal.unsettled = true;
    failed.push(refusal);
  }
  if (failed.length === 0) return { ok: true };
  return { ok: false, refusal: { ...failed[0]!, more: failed.length - 1 } };
}

/**
 * "קרוב אליי" (8.2): my rating rounded to the nearest 50, ROOM_RULES.nearMeSpan on each side, within the control's
 * bounds (1180 → 1050–1350). It fills the range once: it does not follow my rating later.
 */
export function nearMeRange(rating: number): { min: number; max: number } {
  const { step, min, max } = ROOM_RULES.gate;
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const center = Math.round(rating / step) * step;
  return { min: clamp(center - ROOM_RULES.nearMeSpan), max: clamp(center + ROOM_RULES.nearMeSpan) };
}

/** The league shortcuts of the gate screen (8.2): "כסף ומעלה" 1100+, "זהב ומעלה" 1250+, "יהלום ומעלה" 1400+. */
export const GATE_LEAGUE_SHORTCUTS: readonly { league: League; min: number }[] = (
  ['silver', 'gold', 'diamond'] as const
).map((league) => ({ league, min: DEFAULT_PROGRESS_RULES.leagues[league] }));

// -- the public list (10.2–10.5) [R22, R23, R57] -----------------------------------------------------------

/**
 * A card's state for this viewer (10.3, 8.5): `open` (waiting or counting down, with a seat), `playing` (a game
 * runs, with a seat), `full`, or `gated` (this viewer fails the rating gate: dimmed, with the reason). Account
 * conditions (level, email, age, a block) are not a state: "הצטרף" answers them.
 */
export const PUBLIC_ROOM_STATES = ['open', 'playing', 'full', 'gated'] as const;
export type PublicRoomState = (typeof PUBLIC_ROOM_STATES)[number];

/** The owner on a card: as everywhere, plus the league tag and the rating in the room's game type. */
export interface PublicRoomOwner extends RoomOwner {
  /** playerLeague (null: every rating still provisional). */
  league: League | null;
  rating: number;
}

/** One card of the list (10.3). Never a code, never who is inside. */
export interface PublicRoomCard {
  roomId: string;
  owner: PublicRoomOwner;
  tagline?: RoomTagline;
  gameType: GameType;
  /** Seats taken (the owner's included). */
  members: number;
  maxMembers: number;
  /** One per seat, in seat order: taken (a filled shape) or free (an outlined one). */
  seats: boolean[];
  /** "ממתינים" (the countdown too) or "במשחק". */
  phase: 'waiting' | 'playing';
  state: PublicRoomState;
  /** The gate's limited categories; `[]`: "פתוח לכולם". */
  gate: RoomGateLimit[];
  settledOnly: boolean;
  /** ROOM_LANGUAGES id, or null: none known. */
  language: string | null;
  /** "שיחקתם יחד": I played with the owner in a room, both invited [R47]. */
  playedTogether: boolean;
  /** `gated`: the first category this viewer fails. */
  refusal?: RoomGateRefusal;
}

/** GET /v1/rooms/public. */
export interface PublicRoomsResponse {
  rooms: PublicRoomCard[];
  /** The next page (opaque); null: this was the last. */
  nextCursor: string | null;
  /** Rooms that match the query now (the filters, not the paging). */
  total: number;
}

/**
 * The list's query (10.4, 10.5): `type` the chip; `q` the owner's name starts with it (after trimming, at least
 * ROOM_RULES.searchMinChars; names compared as normalizeForCompare does); `lang` "השפה שלי" (a ROOM_LANGUAGES
 * id); `joinable` "רק שאפשר להיכנס" (full and gated rooms left out); `together` only rooms of owners I played
 * with (the Home dot, ROOMS_UI.tabDot); `cursor` the next page; `limit` 1…ROOM_RULES.listPageMax (default
 * listPageSize; a refresh asks for as many cards as the screen has).
 */
export interface PublicRoomsQuery {
  type?: GameType;
  q?: string;
  lang?: string;
  joinable?: boolean;
  together?: boolean;
  cursor?: string;
  limit?: number;
}

/** GET /v1/rooms/public with this query, as a path. */
export function publicRoomsPath(query: PublicRoomsQuery = {}): string {
  const params: string[] = [];
  const add = (k: string, v: string) => params.push(`${k}=${encodeURIComponent(v)}`);
  if (query.type !== undefined) add('type', query.type);
  if (query.q !== undefined && query.q.trim() !== '') add('q', query.q.trim());
  if (query.lang !== undefined) add('lang', query.lang);
  if (query.joinable === true) add('joinable', '1');
  if (query.together === true) add('together', '1');
  if (query.cursor !== undefined) add('cursor', query.cursor);
  if (query.limit !== undefined) add('limit', String(query.limit));
  return params.length === 0 ? ROOMS_PATHS.publicList : `${ROOMS_PATHS.publicList}?${params.join('&')}`;
}

/** The list's cursor is opaque, and at most this long. */
export const PUBLIC_ROOMS_CURSOR_MAX = 200;

function readSeats(v: unknown, members: number, maxMembers: number): boolean[] | null {
  if (!Array.isArray(v) || v.length !== maxMembers || !v.every((s) => typeof s === 'boolean')) return null;
  return v.filter(Boolean).length === members ? [...v] : null;
}

function readCard(v: unknown): PublicRoomCard | null {
  if (!isRecord(v) || !isRecord(v.owner)) return null;
  const owner = readRoomOwner(v.owner);
  const o = v.owner;
  if (
    owner === null ||
    !(o.league === null || isOneOf(LEAGUES, o.league)) ||
    typeof o.rating !== 'number' ||
    !Number.isFinite(o.rating) ||
    !isRoomId(v.roomId) ||
    !(v.tagline === undefined || isRoomTagline(v.tagline)) ||
    !isGameType(v.gameType) ||
    !isCount(v.members) ||
    !isCount(v.maxMembers) ||
    v.members < 1 ||
    v.members > v.maxMembers ||
    !(v.phase === 'waiting' || v.phase === 'playing') ||
    !isOneOf(PUBLIC_ROOM_STATES, v.state) ||
    !Array.isArray(v.gate) ||
    typeof v.settledOnly !== 'boolean' ||
    !(v.language === null || isRoomLanguage(v.language)) ||
    typeof v.playedTogether !== 'boolean'
  )
    return null;
  const seats = readSeats(v.seats, v.members, v.maxMembers);
  const gate = readRoomGate(gateOfSummary(v.gate));
  const refusal = v.state === 'gated' ? readGateRefusal(v.refusal) : null;
  if (seats === null || gate === null || (v.state === 'gated' && refusal === null)) return null;
  const card: PublicRoomCard = {
    roomId: v.roomId,
    owner: { ...owner, league: o.league, rating: o.rating },
    gameType: v.gameType,
    members: v.members,
    maxMembers: v.maxMembers,
    seats,
    phase: v.phase,
    state: v.state,
    gate: gateSummary(gate),
    settledOnly: v.settledOnly,
    language: v.language,
    playedTogether: v.playedTogether,
  };
  if (v.tagline !== undefined) card.tagline = v.tagline;
  if (refusal !== null) card.refusal = refusal;
  return card;
}

/** GET /v1/rooms/public, read whole: a card that can't be read refuses the answer (never half used). */
export function readPublicRooms(v: unknown): PublicRoomsResponse | null {
  if (
    !isRecord(v) ||
    !Array.isArray(v.rooms) ||
    !isCount(v.total) ||
    !(
      v.nextCursor === null ||
      (typeof v.nextCursor === 'string' &&
        v.nextCursor.length > 0 &&
        v.nextCursor.length <= PUBLIC_ROOMS_CURSOR_MAX)
    )
  )
    return null;
  const rooms: PublicRoomCard[] = [];
  for (const r of v.rooms) {
    const card = readCard(r);
    if (card === null) return null;
    rooms.push(card);
  }
  return { rooms, nextCursor: v.nextCursor, total: v.total };
}

// -- levels (4) --------------------------------------------------------------------------------------------

/** The total XP a level takes (engine levelFor: level n needs levelStep × n more): level 3 → 600, level 2 → 200. */
export function xpOfLevel(level: number, levelStep: number = DEFAULT_PROGRESS_RULES.levelStep): number {
  const n = Math.max(1, Math.floor(level));
  return (levelStep * (n - 1) * n) / 2;
}
