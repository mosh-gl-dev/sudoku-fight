import type { GameType } from '@sudoku-fight/engine';
import {
  isEnterableVisitedState,
  type MyRoom,
  normalizeRoomCode,
  type PublicRoomCard,
  type PublicRoomsQuery,
  ROOM_RULES,
  type RoomGateRefusal,
  type RoomsProblem,
  type RoomVisibility,
  type VisitedRoom,
} from '@sudoku-fight/protocol';

import type { IconName } from '../../../components/Icon';
import { ltr } from '../../../components/player/format';
import { isolateName } from '../../game/hit/hitModel';
import { failureText, type RoomsT } from '../roomsModel';
import {
  gameTypeName,
  gateRangeText,
  gateSummaryText,
  refusalReasonOf,
  roomLanguageMark,
} from '../settingsModel';

/**
 * The Rooms tab as pure data (rooms spec 10 [R19, R22–R25, R57, R64]; stage 20; board rooms-4-tab.png, refreshed
 * 29.11.2026): the header's line, the filters and the query they make, what the search field says (a name, too
 * short, a code), the refresh that keeps the cards in place, which state the list is in, a card's words and its
 * one sentence, and what a refusal of "הצטרף" shows. No React and no network: the server decides who sees what
 * (the order, the gate, the conditions); this only words it.
 */

// ---------------------------------------------------------------------------------------------------------
// The header (board decision 1, DEC-6)

/** My room as the tab's title line shows it: unknown yet, closed, or open (public or not) with who is in. */
export type MyRoomLine = { open: boolean; members: number; visibility: RoomVisibility } | null | undefined;

/** "החדר שלך סגור" · "החדר שלך פתוח · ⁦2⁩ בפנים" · "פתוח · ציבורי · ⁦2⁩ בפנים"; unknown: the tap's hint. */
export function myRoomLineOf(t: RoomsT, room: MyRoomLine): string {
  if (room === undefined) return t('entry.myRoomTap');
  if (room === null || !room.open) return t('tab.mineClosed');
  const n = ltr(String(room.members));
  return room.visibility === 'public' ? t('tab.minePublic', { n }) : t('tab.mineOpen', { n });
}

/** The line from GET mine, or my own room's count while I am in it (the store's view). */
export function myRoomLineInput(
  mine: Pick<MyRoom, 'open' | 'members' | 'visibility'> | null | undefined,
  inMine: { members: number; visibility: RoomVisibility } | null,
): MyRoomLine {
  if (inMine !== null) return { open: true, members: inMine.members, visibility: inMine.visibility };
  if (mine === undefined || mine === null) return mine;
  return { open: mine.open, members: mine.members, visibility: mine.visibility };
}

// ---------------------------------------------------------------------------------------------------------
// "חדרים שהייתי בהם" in the tab [R64] (DEC-14)

/**
 * The visited block in the tab: the rooms that are open now, up to `max`. The ones I can enter first (open,
 * playing: "כנס"), then, dimmed, the open ones I can't enter now: full, or gated for me, with the requirement
 * ("דרוש מהיר ⁦1250+⁩", D202; a gated room is not in the public list either, D174, so this row is where it is seen).
 * When no room is open but rows exist (all of them really closed), the one 48 dp line ("⁦4⁩ חדרים שהייתי בהם ·
 * סגורים כרגע"); no rows: nothing. A room that is open never counts as closed. "הצג הכל" opens them all.
 */
export interface TabVisited {
  rows: VisitedRoom[];
  /** The closed rooms behind the 48 dp line; null: no line. */
  closedLine: number | null;
  total: number;
}

export function tabVisitedOf(rooms: readonly VisitedRoom[], max: number): TabVisited {
  const enterable = rooms.filter((r) => isEnterableVisitedState(r.state));
  const dimmed = rooms.filter((r) => r.state !== 'closed' && !isEnterableVisitedState(r.state));
  const rows = [...enterable, ...dimmed].slice(0, max);
  if (rows.length > 0) return { rows, closedLine: null, total: rooms.length };
  const closed = rooms.filter((r) => r.state === 'closed').length;
  return { rows: [], closedLine: closed > 0 ? closed : null, total: rooms.length };
}

// ---------------------------------------------------------------------------------------------------------
// The filters and the search (10.4, DEC-15)

export type TypeChip = 'all' | GameType;
export const TYPE_CHIPS: readonly TypeChip[] = ['all', 'fast', 'normal', 'hard'];

export interface ListFilter {
  type: TypeChip;
  /** "רק שאפשר להיכנס". */
  joinable: boolean;
  /** "השפה שלי". */
  myLanguage: boolean;
}

export const NO_FILTER: ListFilter = { type: 'all', joinable: false, myLanguage: false };

export const filterActive = (f: ListFilter): boolean => f.type !== 'all' || f.joinable || f.myLanguage;

/** What the search field holds: nothing, too little for a name, a name to look for, or a room's code. */
export type SearchTerm =
  | { kind: 'none' }
  | { kind: 'short' }
  | { kind: 'name'; q: string }
  /** A code (the protocol's one reader; six digits are not one, D167): "הצטרף עם הקוד", and the names too. */
  | { kind: 'code'; code: string; q: string };

export function searchTermOf(text: string): SearchTerm {
  const q = text.trim();
  if (q === '') return { kind: 'none' };
  const read = normalizeRoomCode(q);
  if (read.kind === 'code') return { kind: 'code', code: read.code, q };
  return q.length < ROOM_RULES.searchMinChars ? { kind: 'short' } : { kind: 'name', q };
}

/** The list's query for these filters and this search (the cursor and the limit as given). */
export function queryOf(
  filter: ListFilter,
  term: SearchTerm,
  appLanguage: string,
  page: { cursor?: string; limit?: number } = {},
): PublicRoomsQuery {
  const query: PublicRoomsQuery = {};
  if (filter.type !== 'all') query.type = filter.type;
  if (filter.joinable) query.joinable = true;
  if (filter.myLanguage) query.lang = appLanguage;
  if ((term.kind === 'name' || term.kind === 'code') && term.q.length >= ROOM_RULES.searchMinChars)
    query.q = term.q;
  if (page.cursor !== undefined) query.cursor = page.cursor;
  if (page.limit !== undefined) query.limit = page.limit;
  return query;
}

// ---------------------------------------------------------------------------------------------------------
// The refresh (10.5, DEC-16)

/**
 * A refresh read the list again from the top: the cards on the screen change in place (state, count, gate), and a
 * room that is new is not slipped in under the finger: it is counted for the pill ("⁦3⁩ חדרים חדשים"), and its tap
 * (or a pull) shows the list as the server sent it. A shown room missing from the answer is gone only when the
 * answer is the whole list (`complete`: no next page). A cut answer (more rooms than it asked for, or past
 * ROOM_RULES.listPageMax cards on the screen) may just not reach it, since new rooms and rooms that turned full
 * move others down: such a card stays as it was, and the next page's cursor still follows it.
 */
export interface MergedList {
  cards: PublicRoomCard[];
  /** New rooms waiting behind the pill. */
  newCount: number;
}

export function mergeRefresh(
  shown: readonly PublicRoomCard[],
  fresh: readonly PublicRoomCard[],
  complete: boolean,
): MergedList {
  const byId = new Map(fresh.map((c) => [c.roomId, c]));
  const known = new Set(shown.map((c) => c.roomId));
  const cards = shown.flatMap((c) => {
    const next = byId.get(c.roomId);
    return next ? [next] : complete ? [] : [c];
  });
  return { cards, newCount: fresh.filter((c) => !known.has(c.roomId)).length };
}

/** A next page added under the list (a room already shown is not shown twice). */
export function appendPage(
  shown: readonly PublicRoomCard[],
  page: readonly PublicRoomCard[],
): PublicRoomCard[] {
  const known = new Set(shown.map((c) => c.roomId));
  return [...shown, ...page.filter((c) => !known.has(c.roomId))];
}

/** How many cards a refresh asks for: as many as are shown, at least a page, at most ROOM_RULES.listPageMax. */
export const refreshLimitOf = (shown: number): number =>
  Math.min(ROOM_RULES.listPageMax, Math.max(ROOM_RULES.listPageSize, shown));

// ---------------------------------------------------------------------------------------------------------
// The list's state (10.6, board "Rooms · Empty" and the small states)

export type ListKind =
  | 'loading'
  | 'error'
  | 'offline'
  /** No room at all: "אין חדרים פתוחים כרגע." and two quiet actions (DEC-8). */
  | 'empty'
  /** The filter emptied it (DEC-12): "אין חדרים שמתאימים לסינון", how many there are without it, "נקה סינון". */
  | 'filterEmpty'
  /** A search found nothing. */
  | 'searchEmpty'
  | 'cards';

export function listKindOf(o: {
  offline: boolean;
  loading: boolean;
  error: boolean;
  cards: number;
  filter: ListFilter;
  term: SearchTerm;
}): ListKind {
  if (o.offline) return 'offline';
  if (o.cards > 0) return 'cards';
  if (o.loading) return 'loading';
  if (o.error) return 'error';
  if (o.term.kind === 'name' || o.term.kind === 'code') return 'searchEmpty';
  return filterActive(o.filter) ? 'filterEmpty' : 'empty';
}

// ---------------------------------------------------------------------------------------------------------
// A card (10.3 [R57]; three lines, 120 dp)

export interface CardModel {
  roomId: string;
  /** "החדר של Dana". */
  title: string;
  /** "זהב ⁦1318⁩ · מהיר". */
  ownerLine: string;
  tagline: string | null;
  /** The state as a word and a mark, never colour alone. */
  stateWord: string;
  mark: { kind: 'dot'; filled: boolean } | { kind: 'icon'; icon: IconName };
  /** "⁦2/4⁩". */
  count: string;
  /** The gate in a line ("פתוח לכולם", "מהיר ⁦1100–1400⁩ · …"), and its mark. */
  gateLine: string;
  gateIcon: IconName;
  /** The gated card's reason, in the warning tone: "דרוש מהיר ⁦1100–1400⁩". */
  reason: string | null;
  /** "HE"; null: none known. */
  language: string | null;
  together: boolean;
  /** "הצטרף" is there (open or playing). */
  joinable: boolean;
  /** Dimmed: full, or not passing the gate. */
  dim: boolean;
  /** Seat shapes: taken (filled) or free (outlined), in seat order. */
  seats: readonly boolean[];
  /** The card as one sentence (17.1). */
  label: string;
}

const STATE_MARKS: Readonly<Record<PublicRoomCard['state'], CardModel['mark']>> = {
  open: { kind: 'dot', filled: true },
  playing: { kind: 'icon', icon: 'swords' },
  full: { kind: 'icon', icon: 'users' },
  gated: { kind: 'icon', icon: 'lock' },
};

/** "דרוש מהיר ⁦1100–1400⁩": settingsModel's, shared with a gated row of "חדרים שהייתי בהם" (D202). */
export { refusalReasonOf };

export function cardModelOf(t: RoomsT, card: PublicRoomCard): CardModel {
  const name = isolateName(card.owner.name);
  const type = gameTypeName(t, card.gameType);
  const league = card.owner.league ? t(`player:league.${card.owner.league}`) : null;
  const rating = ltr(String(Math.round(card.owner.rating)));
  const ownerLine = [league ? `${league} ${rating}` : rating, type].join(t('player:sep'));
  const stateWord =
    card.state === 'gated'
      ? t('tab.state.gated')
      : card.state === 'full'
        ? t('tab.state.full')
        : card.phase === 'playing'
          ? t('tab.state.playing')
          : t('tab.state.waiting');
  const gateText = card.gate.length > 0 ? gateSummaryText(t, card.gate) : t('tab.card.openToAll');
  const gateLine = card.settledOnly ? [gateText, t('tab.card.settled')].join(t('player:sep')) : gateText;
  const reason = card.state === 'gated' && card.refusal ? refusalReasonOf(t, card.refusal) : null;
  const joinable = card.state === 'open' || card.state === 'playing';
  const count = ltr(`${card.members}/${card.maxMembers}`);
  const parts = [
    t('tab.card.label', {
      name,
      type,
      n: ltr(String(card.members)),
      max: ltr(String(card.maxMembers)),
      state: stateWord,
    }),
    reason ?? gateLine,
  ];
  if (card.playedTogether) parts.push(t('tab.card.together'));
  return {
    roomId: card.roomId,
    title: t('visited.roomOf', { name }),
    ownerLine,
    tagline: card.tagline ? t(`tagline.${card.tagline}`) : null,
    stateWord,
    mark: card.state === 'open' && card.phase === 'playing' ? STATE_MARKS.playing : STATE_MARKS[card.state],
    count,
    gateLine,
    gateIcon: card.gate.length > 0 || card.settledOnly ? 'shield' : 'check',
    reason,
    language: card.language ? roomLanguageMark(card.language) : null,
    together: card.playedTogether,
    joinable,
    dim: !joinable,
    seats: card.seats,
    label: parts.join(t('player:listSep')),
  };
}

// ---------------------------------------------------------------------------------------------------------
// "הצטרף" refused (8.6; board decision 6, DEC-11)

/**
 * What a refusal shows: a Toast with its reason's mark; the not-eligible sheet (the gate, [R12]); the email sheet
 * ("אמת עכשיו": a Toast has no button, so the sheet carries it); or the question of one place per account (9.7).
 */
export type JoinRefusal =
  | { kind: 'toast'; message: string; icon: IconName }
  | { kind: 'gate'; refusal: RoomGateRefusal | null }
  | { kind: 'email' }
  | { kind: 'inRoom' };

const REFUSAL_ICONS: Partial<Record<RoomsProblem['code'], IconName>> = {
  notOpen: 'doorClosed',
  roomFull: 'users',
  levelTooLow: 'lock',
  accountTooNew: 'history',
  publicRoomsBlocked: 'block',
  notAvailable: 'globe',
  tooManyRequests: 'history',
  network: 'wifiOff',
  kicked: 'block',
  cantJoin: 'block',
  suspended: 'block',
};

export function joinRefusalOf(t: RoomsT, problem: RoomsProblem): JoinRefusal {
  switch (problem.code) {
    case 'inRoom':
      return { kind: 'inRoom' };
    case 'gateRefused':
      return { kind: 'gate', refusal: problem.gate ?? null };
    case 'emailNotVerified':
      return { kind: 'email' };
    case 'notAvailable':
      return { kind: 'toast', message: t('tab.notAvailable'), icon: 'globe' };
    default:
      return {
        kind: 'toast',
        message: failureText(t, problem),
        icon: REFUSAL_ICONS[problem.code] ?? 'alert',
      };
  }
}

// ---------------------------------------------------------------------------------------------------------
// The not-eligible sheet ([R12])

/** "מהיר: דרוש ⁦1100–1400⁩", "שלך ⁦1042⁩ · חסרות ⁦58⁩ נקודות" (or "… מעל"), or "הדירוג שלך עוד לא קבוע". */
export function gateGapOf(t: RoomsT, refusal: RoomGateRefusal): { need: string; mine: string } {
  const need = t('tab.notEligible.need', {
    type: gameTypeName(t, refusal.gameType),
    range: gateRangeText(t, refusal),
  });
  const rating = ltr(String(Math.round(refusal.rating)));
  if (refusal.unsettled) return { need, mine: t('tab.notEligible.unsettled', { rating }) };
  const below = refusal.min !== null && refusal.rating < refusal.min;
  const gap = below ? refusal.min! - refusal.rating : refusal.rating - (refusal.max ?? refusal.rating);
  const points = Math.max(0, Math.round(gap));
  return {
    need,
    mine: below
      ? t('tab.notEligible.below', { rating, count: points })
      : t('tab.notEligible.above', { rating, count: points }),
  };
}
