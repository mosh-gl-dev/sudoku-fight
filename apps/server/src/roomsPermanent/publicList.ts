import {
  type GameType,
  INITIAL_RATING,
  type League,
  type PlayerId,
  type RatingOption,
} from '@sudoku-fight/engine';
import {
  type GateRatingEntry,
  gateRatingOf,
  gateSummary,
  normalizeForCompare,
  passesGate,
  PUBLIC_ROOMS_CURSOR_MAX,
  type PublicRoomCard,
  type PublicRoomsQuery,
  type PublicRoomsResponse,
  type PublicRoomState,
  ROOM_RULES,
  type RoomGate,
  type RoomOwner,
  type RoomPhase,
  type RoomTagline,
  type RoomVisibility,
} from '@sudoku-fight/protocol';

/**
 * The Rooms tab's list (rooms spec §10.2–§10.5) [R22, R23, R47, R57] [S45, S46], as rules only: the service
 * (./service.ts) reads the live sessions from memory and, per page, one query each for the viewer's facts; this
 * module decides which rooms the viewer sees, how each card looks, their order and the pages.
 *
 * - Active for this viewer (§10.2): public now (the switch on), not locked, not closing, its owner here (not
 *   "לא בחדר כרגע"), not suspended, not blocked from public rooms, not a persona; no block either way between the
 *   viewer and anyone inside (the owner included); no kick or ban of the viewer in it; not the viewer's own room;
 *   and not a room of the viewer's "חדרים שהייתי בהם" (shown above the list: never twice, DEC-14). Full rooms and
 *   rooms in a game are listed; private rooms never are. A block hides, never refuses: the viewer can't tell.
 * - A card's state: `gated` when the viewer fails the gate (8.5), else `full` (no seat), `playing`, `open`.
 * - The fixed order (§10.4, DEC-26): 1 rooms of owners I played with in a room, both invited ("שיחקתם יחד",
 *   opponent_history.room_played_at); 2 open; 3 playing; 4 full; 5 gated. Inside a bucket: the owner's rating
 *   closest to mine in the room's game type first, then by room id.
 * - Pages (§10.5, DEC-16): a keyset over (bucket, distance, roomId), opaque to the app: a room that opens or
 *   closes while the viewer pages neither repeats nor skips the others.
 * - Filters (DEC-15): type, the owner's name prefix (normalizeForCompare, at least ROOM_RULES.searchMinChars),
 *   language (exact id), joinable (open and playing only), together (bucket 1 only).
 */

/** One live session, as the list reads it (the service builds it from the session and the page's queries). */
export interface ListedRoom {
  roomId: string;
  ownerId: PlayerId;
  owner: RoomOwner;
  ownerLeague: League | null;
  /** The owner's rating in each game type they have a rated game of (the card shows the room's type's). */
  ownerRatings: Partial<Record<GameType, number>>;
  tagline: RoomTagline | null;
  gameType: GameType;
  /** Now (the switch included). */
  visibility: RoomVisibility;
  locked: boolean;
  closing: boolean;
  ownerAway: boolean;
  phase: RoomPhase;
  /** Seats taken (members and accounts on their way in). */
  taken: number;
  maxMembers: number;
  /** Seats a newcomer may take now. */
  freeSeats: number;
  /** Everyone inside or on the way in, the owner included. */
  memberIds: readonly PlayerId[];
  gate: RoomGate;
  settledOnly: boolean;
  language: string | null;
  // From the page's queries:
  ownerSuspended: boolean;
  ownerPublicBlocked: boolean;
  ownerIsPersona: boolean;
}

/** What the server knows about the viewer for one page (one query each, §16.7). */
export interface ListViewer {
  id: PlayerId;
  ratings: readonly GateRatingEntry[];
  option: RatingOption;
  /** Every account in a block with the viewer, either way (among the page's members). */
  blocked: ReadonlySet<PlayerId>;
  /** Rooms where the viewer has a kick or a ban in force. */
  bannedIn: ReadonlySet<string>;
  /** Rooms of the viewer's visit rows ("חדרים שהייתי בהם"). */
  visited: ReadonlySet<string>;
  /** Owners the viewer played with in a room, both invited (opponent_history.room_played_at). */
  together: ReadonlySet<PlayerId>;
}

/** 10.2: the room is in this viewer's list (before the filters). */
export function isActiveFor(room: ListedRoom, viewer: ListViewer): boolean {
  if (room.ownerId === viewer.id || room.ownerIsPersona) return false;
  if (room.visibility !== 'public' || room.locked || room.closing || room.ownerAway) return false;
  if (room.ownerSuspended || room.ownerPublicBlocked) return false;
  if (room.memberIds.some((id) => viewer.blocked.has(id)) || viewer.blocked.has(room.ownerId)) return false;
  if (viewer.bannedIn.has(room.roomId) || viewer.visited.has(room.roomId)) return false;
  return true;
}

/** One card, as this viewer sees it. Never a code, never who is inside. */
export function cardOf(room: ListedRoom, viewer: ListViewer): PublicRoomCard {
  const verdict = passesGate({
    ratings: viewer.ratings,
    option: viewer.option,
    gate: room.gate,
    settledOnly: room.settledOnly,
    roomGameType: room.gameType,
  });
  const state: PublicRoomState = !verdict.ok
    ? 'gated'
    : room.freeSeats < 1
      ? 'full'
      : room.phase === 'playing'
        ? 'playing'
        : 'open';
  const card: PublicRoomCard = {
    roomId: room.roomId,
    owner: { ...room.owner, league: room.ownerLeague, rating: ownerRatingOf(room) },
    gameType: room.gameType,
    members: room.taken,
    maxMembers: room.maxMembers,
    seats: Array.from({ length: room.maxMembers }, (_, i) => i < room.taken),
    phase: room.phase === 'playing' ? 'playing' : 'waiting',
    state,
    gate: gateSummary(room.gate),
    settledOnly: room.settledOnly,
    language: room.language,
    playedTogether: viewer.together.has(room.ownerId),
  };
  if (room.tagline !== null) card.tagline = room.tagline;
  if (!verdict.ok) card.refusal = verdict.refusal;
  return card;
}

const ownerRatingOf = (room: ListedRoom): number => room.ownerRatings[room.gameType] ?? INITIAL_RATING;

/** 10.4: the bucket of a card (1 played together · 2 open · 3 playing · 4 full · 5 gated). */
export function bucketOf(card: PublicRoomCard): number {
  if (card.playedTogether) return 1;
  return { open: 2, playing: 3, full: 4, gated: 5 }[card.state];
}

/** The order inside a bucket: how far the owner's rating is from mine, in the room's game type. */
export function distanceOf(card: PublicRoomCard, viewer: ListViewer): number {
  const mine = gateRatingOf(viewer.ratings, viewer.option, card.gameType).rating;
  return Math.abs(card.owner.rating - mine);
}

/** A card's place in the order: the keyset of the pages. */
export type SortKey = readonly [bucket: number, distance: number, roomId: string];

export function sortKeyOf(card: PublicRoomCard, viewer: ListViewer): SortKey {
  return [bucketOf(card), distanceOf(card, viewer), card.roomId];
}

export function compareKeys(a: SortKey, b: SortKey): number {
  return a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);
}

/** The opaque cursor of the page after `key`. */
export function encodeCursor(key: SortKey): string {
  return Buffer.from(JSON.stringify(key)).toString('base64url');
}

/** A cursor as the app sent it back, or null (anything else: the router answers 400 badRequest field 'query'). */
export function decodeCursor(cursor: string): SortKey | null {
  if (cursor.length === 0 || cursor.length > PUBLIC_ROOMS_CURSOR_MAX) return null;
  try {
    const v: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(v) &&
      v.length === 3 &&
      Number.isInteger(v[0]) &&
      typeof v[1] === 'number' &&
      Number.isFinite(v[1]) &&
      typeof v[2] === 'string'
    )
      return [v[0] as number, v[1], v[2]];
  } catch {
    return null;
  }
  return null;
}

/** The list's query, after the router read it (DEC-15). */
export interface ListQuery extends Omit<PublicRoomsQuery, 'cursor' | 'limit'> {
  after: SortKey | null;
  limit: number;
}

/** Does a card pass the query's filters? */
export function matchesQuery(card: PublicRoomCard, query: ListQuery): boolean {
  if (query.type !== undefined && card.gameType !== query.type) return false;
  if (query.lang !== undefined && card.language !== query.lang) return false;
  if (query.joinable === true && card.state !== 'open' && card.state !== 'playing') return false;
  if (query.together === true && !card.playedTogether) return false;
  if (query.q !== undefined) {
    const q = normalizeForCompare(query.q.trim());
    if (q.length >= ROOM_RULES.searchMinChars && !normalizeForCompare(card.owner.name).startsWith(q))
      return false;
  }
  return true;
}

/** GET /v1/rooms/public for this viewer: the rooms active for it, filtered, in order, one page. */
export function pageOf(
  rooms: readonly ListedRoom[],
  viewer: ListViewer,
  query: ListQuery,
): PublicRoomsResponse {
  const cards = rooms
    .filter((r) => isActiveFor(r, viewer))
    .map((r) => cardOf(r, viewer))
    .filter((c) => matchesQuery(c, query))
    .map((card) => ({ card, key: sortKeyOf(card, viewer) }))
    .sort((a, b) => compareKeys(a.key, b.key));
  const after = query.after;
  const rest = after === null ? cards : cards.filter((c) => compareKeys(c.key, after) > 0);
  const page = rest.slice(0, query.limit);
  const last = page[page.length - 1];
  return {
    rooms: page.map((c) => c.card),
    nextCursor: rest.length > page.length && last !== undefined ? encodeCursor(last.key) : null,
    total: cards.length,
  };
}
