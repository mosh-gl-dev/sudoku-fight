import type { GateVerdict, RoomGateRefusal, RoomVia } from '@sudoku-fight/protocol';

import { decidePlace } from './places';
import {
  type AccountPlace,
  DEFAULT_PUBLIC_ROOMS_RULES,
  type PublicRoomsRules,
  type RoomEntryVia,
} from './rules';
import type { SessionEntryView } from './session';

/**
 * Every way into a room (§8.1, §8.6, §15, §16.3) as one decision with one order of checks. The routes gather
 * the facts (the database, the live session, the verified ticket) and act on the answer; nothing here reads a
 * clock or a database.
 *
 *   mine     POST /v1/rooms/mine/enter: the owner. A live session is joined (one per room, §5.3); none: a new
 *            one opens ('open'). A code or a visited row of my own room enters it the same way (§15).
 *   code     POST /v1/rooms/code/join (a link too): no gate.
 *   visited  POST /v1/rooms/visited/join: needs my visit row; `code` rows enter as a code would, `list` rows as
 *            the list does (below), but a room that is not in the list is notOpen (the row shows "סגור").
 *   list     POST /v1/rooms/public/join (phase B): the list's own order (DEC-24): suspended → the switch off
 *            (`notAvailable`) → the account (publicRoomsBlocked → emailNotVerified → levelTooLow → accountTooNew;
 *            they do not depend on the room) → the room not in the list for this account (not public, the owner
 *            away, locked, closing, the owner suspended or blocked from public rooms, a kick or ban, a block by
 *            anyone inside: `notOpen`) → the rating gate (`gateRefused`) → I blocked someone inside (`cantJoin`) →
 *            full → the budget → the rooms joined from the list this hour (`tooManyRequests`) → one place
 *            (`inRoom`). A held seat is a return here too: no gate, no list conditions.
 *   back     POST /v1/rooms/back: my held seat first; else a valid ticket of the session a server update
 *            closed (the one the live session replaced, `restartedFrom`); else `kicked` when the owner took me out while I was away in this session; else notOpen.
 *            A ticket of a code entrant signed before a code rotation (A2) brings it back without the code.
 *
 * The order of a guest's checks: suspended → the room (no code, no visit row: notOpen) → closed, locked,
 * closing, the owner suspended, a kick or ban in force, a block by anyone inside: all `notOpen`, one answer
 * for all [D85c] → I blocked someone inside: `cantJoin` → full → the connection budget (`roomsBusy`) → one place
 * per account (`inRoom`), last, so its `target` tells nothing a successful entry would not. A held seat is a
 * return on every route: no lock, no "full", no budget (§16.3) — but bans, blocks and the suspension always
 * apply.
 */

export type EntryRoute = 'mine' | 'code' | 'visited' | 'back' | 'list';

export type EntryError =
  | 'suspended'
  | 'notOpen'
  | 'kicked'
  | 'cantJoin'
  | 'roomFull'
  | 'roomsBusy'
  | 'inRoom'
  // Phase B: the list.
  | 'notAvailable'
  | 'publicRoomsBlocked'
  | 'emailNotVerified'
  | 'levelTooLow'
  | 'accountTooNew'
  | 'gateRefused'
  | 'tooManyRequests';

/** Phase B: what the list's checks need (route `list`, and a `list` visit row). */
export interface ListEntryFacts {
  /** The account has a public-rooms block in force (an admin's, or [R52]'s). */
  publicBlocked: boolean;
  /** The room's owner has one. */
  ownerPublicBlocked: boolean;
  /** The token says the email is verified. */
  emailVerified: boolean;
  /** The account's level (engine levelFor of its XP). */
  level: number;
  /** now − users.created_at. */
  accountAgeMs: number;
  /** The account against the room's gate (protocol passesGate). */
  gate: GateVerdict;
  /** The rooms joined from the list in the last hour leave room for this one (limits.ts ListJoinCounter). */
  listJoinAllowed: boolean;
  /** ROOM_RULES's conditions, unless ROOMS_PUBLIC_RULES lowered them (a load test; never in production). */
  rules?: PublicRoomsRules;
}

export interface EntryFacts {
  route: EntryRoute;
  /** The room asked for: its id, or null when there is no such room (a code no room has). Mine: never null. */
  roomId: string | null;
  /** The account asking is suspended. */
  suspended: boolean;
  /** The account asking owns this room. */
  isOwner: boolean;
  /** The room's owner is suspended. */
  ownerSuspended: boolean;
  /** The room's live session, as it looks for this account (RoomSession.entryView); null: closed. */
  session: SessionEntryView | null;
  /** A kick (unexpired) or a ban of this account in this room (bans.ts isBanActive). */
  activeBan: boolean;
  /** Someone in the room or on the way in (the owner included) blocked this account. */
  blockedByInside: boolean;
  /** This account blocked someone in the room or on the way in. */
  blockedInside: boolean;
  /** visited: this account's visit row of the room (its via), or null. */
  visit: RoomVia | null;
  /**
   * back: the ticket, verified for this account and room (backTicket.ts), or null. `codeGen`: the room's code
   * generation it was signed in (absent: 0).
   */
  ticket: { sessionId: string; via: RoomEntryVia; codeGen?: number } | null;
  /** The room's code generation now (rooms.code_set_at ms; absent or 0: never rotated) (A2, D158). */
  codeGen?: number;
  /**
   * back: the session the live one replaced after a server update (its close was `serverRestart`), or null.
   * Only a ticket of THAT session brings back a guest whose seat is gone (§15, §16.3).
   */
  restartedFrom: string | null;
  /** The rooms' connection budget has no space for one more member (sessions.ts). */
  budgetFull: boolean;
  /** Where the account is now (places.ts). */
  place: AccountPlace | null;
  leaveRoom: boolean;
  /** Phase B: the server's switch `rooms.public` is on (absent: off). */
  publicOn?: boolean;
  /** Phase B: route `list`, and `visited` with a `list` row, when the room exists (the caller reads them). */
  list?: ListEntryFacts;
}

export type EntrySeat =
  /** The account holds a seat in the live session: it goes back to it. */
  | 'held'
  /** A new seat in the live session (RoomSession.reserve(id, via)). */
  | 'new'
  /** A seat of an earlier session's ticket holder: may use the seats kept after a restart (reserve 'ticket'). */
  | 'ticket'
  /** The owner opens a new session. */
  | 'open';

export type EntryDecision =
  | {
      ok: true;
      seat: EntrySeat;
      /** How the account is in the room this session (the owner: 'owner'); a held seat keeps its own. */
      via: RoomEntryVia;
      /** The place to free first (leaveRoom), or null. */
      leave: AccountPlace | null;
      /**
       * A2 (D158): a guest by code back with a ticket signed before the code was rotated: in without the code
       * (RoomSession.reserve codeStale). Only on a `ticket` seat; a held seat keeps the session's own flag.
       */
      codeStale?: true;
    }
  | {
      ok: false;
      error: EntryError;
      /** A code (or link) that did not open: counted per IP (limits.ts) [S15]. */
      countsAsMiss: boolean;
      /** inRoom: where the account is. */
      place?: AccountPlace;
      /** Phase B, levelTooLow: the level needed. */
      need?: { level: number };
      /** Phase B, gateRefused: the first category that failed. */
      gate?: RoomGateRefusal;
    };

const refuse = (error: EntryError, countsAsMiss = false): EntryDecision => ({
  ok: false,
  error,
  countsAsMiss,
});

export function decideEntry(f: EntryFacts): EntryDecision {
  if (f.suspended) return refuse('suspended');
  const notOpen = refuse('notOpen', f.route === 'code');

  if (f.route === 'mine') return owners(f);
  // The list with the switch off: the feature is not there (before anything about the room).
  if (f.route === 'list' && f.publicOn !== true) return refuse('notAvailable');
  if (f.roomId === null) return notOpen;
  if (f.route === 'visited' && f.visit === null) return notOpen;
  if (f.route === 'back') return back(f);
  // A code, a link, a visited row or a card of my own room: as "כנס לחדר" (§15).
  if (f.isOwner) return owners(f);
  if (f.route === 'list' || (f.route === 'visited' && f.visit === 'list')) return fromList(f);

  const s = f.session;
  if (s === null || guardedOut(f)) return notOpen;
  const held = s.holdsSeat;
  if (!held && (s.locked || s.closing)) return notOpen;
  if (f.blockedInside) return refuse('cantJoin');
  if (!held) {
    if (s.freeSeats < 1) return refuse('roomFull');
    if (f.budgetFull) return refuse('roomsBusy');
  }
  const via: RoomVia = f.route === 'visited' ? (f.visit ?? 'code') : 'code';
  return placed(f, held ? 'held' : 'new', held ? (s.heldVia ?? via) : via);
}

/**
 * Phase B: a card of the public list, or a `list` visit row (DEC-24; the order in the header). A held seat is a
 * return: none of the list's conditions, as on every route (bans, blocks and the suspension still apply).
 */
function fromList(f: EntryFacts): EntryDecision {
  const s = f.session;
  const notOpen = refuse('notOpen');
  if (s !== null && s.holdsSeat && !guardedOut(f)) {
    if (f.blockedInside) return refuse('cantJoin');
    return placed(f, 'held', s.heldVia ?? 'list');
  }
  const l = f.list;
  // A `list` row with the switch off: the room is not in any list (its row shows "סגור").
  if (l === undefined || f.publicOn !== true) return notOpen;
  const rules = l.rules ?? DEFAULT_PUBLIC_ROOMS_RULES;
  if (l.publicBlocked) return refuse('publicRoomsBlocked');
  if (rules.publicJoinNeedsVerifiedEmail && !l.emailVerified) return refuse('emailNotVerified');
  if (l.level < rules.listJoinLevel)
    return { ok: false, error: 'levelTooLow', countsAsMiss: false, need: { level: rules.listJoinLevel } };
  if (l.accountAgeMs < rules.listJoinAccountAgeMs) return refuse('accountTooNew');
  if (
    s === null ||
    guardedOut(f) ||
    s.locked ||
    s.closing ||
    s.visibility !== 'public' ||
    s.ownerAway ||
    l.ownerPublicBlocked
  )
    return notOpen;
  if (!l.gate.ok) return { ok: false, error: 'gateRefused', countsAsMiss: false, gate: l.gate.refusal };
  if (f.blockedInside) return refuse('cantJoin');
  if (s.freeSeats < 1) return refuse('roomFull');
  if (f.budgetFull) return refuse('roomsBusy');
  if (!l.listJoinAllowed) return refuse('tooManyRequests');
  return placed(f, 'new', 'list');
}

/** The owner: join the live session, or open one. */
function owners(f: EntryFacts): EntryDecision {
  if (f.session !== null) return placed(f, 'held', 'owner');
  if (f.budgetFull) return refuse('roomsBusy');
  return placed(f, 'open', 'owner');
}

/**
 * POST /v1/rooms/back: no `leaveRoom`. A held seat goes back to a place that is mine (no place check); a
 * ticket's seat after a server update must find the account nowhere else.
 */
function back(f: EntryFacts): EntryDecision {
  const s = f.session;
  const notOpen = refuse('notOpen');
  if (s === null) return notOpen;
  let seat: EntrySeat;
  let via: RoomEntryVia;
  if (s.holdsSeat) {
    seat = 'held';
    via = s.heldVia ?? (f.isOwner ? 'owner' : 'code');
  } else if (
    !f.isOwner &&
    f.ticket !== null &&
    f.restartedFrom !== null &&
    f.ticket.sessionId === f.restartedFrom &&
    f.ticket.sessionId !== s.sessionId
  ) {
    // Only a ticket of the session a server update closed (the one this session replaced) brings back someone
    // whose seat is gone: not the current session's, not one the owner closed or the guest left.
    seat = 'ticket';
    via = f.ticket.via === 'owner' ? 'code' : f.ticket.via;
  } else if (!f.isOwner && s.kickedWhileAway) {
    return refuse('kicked');
  } else {
    return notOpen;
  }
  if (guardedOut(f)) return notOpen;
  if (seat === 'ticket' && s.closing) return notOpen;
  if (f.blockedInside) return refuse('cantJoin');
  if (seat === 'ticket') {
    if (s.freeSeatsForTicket < 1) return refuse('roomFull');
    if (f.budgetFull) return refuse('roomsBusy');
    // A held seat is a place that is already mine; a ticket's seat is not (the update forgot every place, and
    // the account may have gone elsewhere since): one place per account (§9.7). `back` has no leaveRoom, so an
    // account that is somewhere else is not brought back (notOpen: the app forgets this room).
    const roomId = f.roomId ?? '';
    if (!decidePlace(f.place, { kind: 'room', roomId }, false).ok) return notOpen;
  }
  if (seat === 'ticket' && via === 'code' && (f.ticket?.codeGen ?? 0) !== (f.codeGen ?? 0))
    return { ok: true, seat, via, leave: null, codeStale: true };
  return { ok: true, seat, via, leave: null };
}

/**
 * What always shuts a guest out, held seat or not: notOpen, never said why. One exception: a player of the
 * running game the owner took out (or a block put out) during it goes at gameOver (§7.1, §16.4א), so until then
 * its held seat still comes back (its kick or ban row is already written); gameOver then tells it `kicked`.
 */
function guardedOut(f: EntryFacts): boolean {
  if (f.isOwner) return false;
  if (f.ownerSuspended) return true;
  const leavingLater = f.session !== null && f.session.holdsSeat && f.session.leavingAtGameOver;
  return !leavingLater && (f.activeBan || f.blockedByInside);
}

/** The last check: one place per account. */
function placed(f: EntryFacts, seat: EntrySeat, via: RoomEntryVia): EntryDecision {
  const roomId = f.roomId ?? '';
  const decision = decidePlace(f.place, { kind: 'room', roomId }, f.leaveRoom);
  if (!decision.ok) return { ok: false, error: 'inRoom', countsAsMiss: false, place: decision.place };
  return { ok: true, seat, via, leave: decision.leave };
}
