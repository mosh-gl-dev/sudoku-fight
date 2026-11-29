import {
  extractRoomCode,
  formatRoomCode,
  isEnterableVisitedState,
  normalizeRoomCode,
  readRoomCodeChar,
  ROOM_CODE_CONFUSABLES,
  ROOM_CODE_LENGTH,
  ROOM_RULES,
  type RoomOwner,
  type RoomsProblem,
  type VisitedRoom,
  type VisitedRoomState,
} from '@sudoku-fight/protocol';
import type { TFunction } from 'i18next';

import { ltr } from '../../components/player/format';
import type { IconName } from '../../components/Icon';
import { isolateName } from '../game/hit/hitModel';
import { refusalReasonOf } from './settingsModel';

/**
 * The rooms' entry screens as pure data (rooms spec 3.2, 8.6, 8.8, 9.7; phase A1): the six boxes and what a key
 * or a paste does to them, the words of every refusal, the question of one place per account, and a row of
 * "חדרים שהייתי בהם". No React and no network: nothing here decides a rule the server decides (the code is read
 * with the protocol's one normaliser).
 */

export type RoomsT = TFunction<'rooms'>;

// ---------------------------------------------------------------------------------------------------------
// The code as typed (3.2)

/** Six boxes, '' for an empty one; each holds one symbol of ROOM_CODE_ALPHABET. */
export type CodeBoxes = readonly string[];

export const EMPTY_BOXES: CodeBoxes = Array.from({ length: ROOM_CODE_LENGTH }, () => '');

/** A code as six boxes (the canonical code, or whatever fits). */
export const boxesOf = (code: string): CodeBoxes =>
  Array.from({ length: ROOM_CODE_LENGTH }, (_, i) => code[i] ?? '');

/** The text in the boxes, once all six are filled; else null. */
export const filledOf = (boxes: CodeBoxes): string | null =>
  boxes.length === ROOM_CODE_LENGTH && boxes.every((c) => c.length === 1) ? boxes.join('') : null;

/** The box the next symbol goes into: the first empty one (null: all six are filled). */
export const nextBoxOf = (boxes: CodeBoxes): number | null => {
  const i = boxes.findIndex((c) => c === '');
  return i < 0 ? null : i;
};

/** A key of the code keypad: the symbol into the first empty box (a full code takes no more). */
export function typeKey(boxes: CodeBoxes, symbol: string): CodeBoxes {
  const at = nextBoxOf(boxes);
  if (at === null) return boxes;
  const next = [...boxes];
  next[at] = symbol;
  return next;
}

/** The delete key: the last filled box empties. */
export function deleteKey(boxes: CodeBoxes): CodeBoxes {
  const filled = boxes.reduce((last, c, i) => (c !== '' ? i : last), -1);
  if (filled < 0) return boxes;
  const next = [...boxes];
  next[filled] = '';
  return next;
}

/** What the six boxes say, once filled: a code to enter, or no code at all (six digits too: D167). */
export type TypedCode = { kind: 'incomplete' } | { kind: 'code'; code: string } | { kind: 'invalid' };

export function typedCodeOf(boxes: CodeBoxes): TypedCode {
  const filled = filledOf(boxes);
  if (filled === null) return { kind: 'incomplete' };
  const read = normalizeRoomCode(filled);
  return read.kind === 'code' ? { kind: 'code', code: read.code } : { kind: 'invalid' };
}

/**
 * What the phone's keyboard typed into the field (`codeKeypad = 'system'`): each symbol of the code is kept
 * (lower case and S/B/Z read as the code reads them), a character never in a code is refused (the message line
 * names the look-alikes), anything else is dropped. More than one character at once that holds a whole code (a
 * paste): that code.
 */
export interface TypedText {
  boxes: CodeBoxes;
  /** A character never in a code was typed (the message line names the look-alikes). */
  rejected: boolean;
  /** A paste with no code in it: the boxes stay as they were ("לא מצאנו קוד במה שהודבק."). */
  missed: boolean;
}

export function typedTextOf(boxes: CodeBoxes, text: string): TypedText {
  const before = boxes.join('');
  // A paste or an autofill: a whole code (or a message or a link with one), every box at once.
  if (text.length > before.length + 1) {
    const found = extractRoomCode(text);
    if (found?.kind === 'code') return { boxes: boxesOf(found.code), rejected: false, missed: false };
    if (!text.startsWith(before)) return { boxes, rejected: false, missed: true };
  }
  let kept = '';
  let rejected = false;
  for (const ch of text) {
    const read = readRoomCodeChar(ch);
    if (read.kind === 'char') kept += read.char;
    else if (read.kind === 'rejected') rejected = true;
  }
  return { boxes: boxesOf(kept.slice(0, ROOM_CODE_LENGTH)), rejected, missed: false };
}

/** "הדבק": the code in a pasted text (whole, from a link, or a stand-alone word), as boxes; or why not. */
export type PasteResult = { kind: 'code'; boxes: CodeBoxes } | { kind: 'none' };

export function pasteOf(text: string | null): PasteResult {
  const found = text ? extractRoomCode(text) : null;
  return found?.kind === 'code' ? { kind: 'code', boxes: boxesOf(found.code) } : { kind: 'none' };
}

/** "בקוד אין ⁦0⁩, ⁦O⁩, ⁦1⁩, ⁦I⁩, ⁦L⁩": the characters a code never has, each isolated left to right. */
export const rejectedText = (t: RoomsT): string =>
  t('join.rejected', { chars: ROOM_CODE_CONFUSABLES.map((c) => ltr(c)).join(', ') });

/** "K7M 4QX", left to right inside any text. */
export const codeText = (code: string): string => formatRoomCode(code, { isolate: true });

// ---------------------------------------------------------------------------------------------------------
// Words

/** "4 דקות", "30 שניות": how long to wait after too many tries. */
export function waitText(t: RoomsT, seconds: number): string {
  const s = Math.max(1, Math.ceil(seconds));
  return s < 60 ? t('wait.seconds', { count: s }) : t('wait.minutes', { count: Math.ceil(s / 60) });
}

const OWN_TEXT: ReadonlySet<string> = new Set([
  'notOpen',
  'cantJoin',
  'kicked',
  'suspended',
  'roomsBusy',
  'badRequest',
  'network',
  'notAvailable',
  'appTooOld',
  'unauthorized',
  'notRegistered',
  'disabled',
  'unavailable',
  'internal',
  // Phase B (stage 20): the list's own refusals.
  'gateRefused',
  'emailNotVerified',
  'accountTooNew',
  'publicRoomsBlocked',
]);

/**
 * The words of a refusal (8.6), the same on every screen that can meet it. A block, a kick, a locked or a
 * closed room all read as "not open" [D85c]. Phase B's (the list's) have their own words; `levelTooLow` names the
 * level the server asked for.
 */
export function failureText(
  t: RoomsT,
  problem: Pick<RoomsProblem, 'code' | 'retryAfterSec'> & { need?: { level: number } },
): string {
  switch (problem.code) {
    case 'levelTooLow':
      return t('errors.levelTooLow', {
        level: ltr(String(problem.need?.level ?? ROOM_RULES.listJoinLevel)),
      });
    case 'roomFull':
      return t('errors.roomFull', {
        n: ltr(String(ROOM_RULES.maxMembers)),
        max: ltr(String(ROOM_RULES.maxMembers)),
      });
    case 'tooManyRequests':
      return t('errors.tooManyRequests', { wait: waitText(t, problem.retryAfterSec ?? 60) });
    case 'tooLarge':
      return t('errors.badRequest');
    default:
      return OWN_TEXT.has(problem.code) ? t(`errors.${problem.code}`) : t('errors.other');
  }
}

/**
 * Whether trying the same again can help: no connection, a busy or failing server, too many tries (after the
 * wait). A closed room, a full one or a refusal about me do not change by trying again.
 */
export const isRetryable = (code: RoomsProblem['code']): boolean =>
  code === 'network' ||
  code === 'internal' ||
  code === 'unavailable' ||
  code === 'roomsBusy' ||
  code === 'tooManyRequests' ||
  code === 'unauthorized';

/** Why the phone is out of its room, said once ("בעל החדר הוציא אותך מהחדר.", "החדר נסגר."). */
export const closedText = (t: RoomsT, reason: string): string =>
  t(`closed.${reason}`, { defaultValue: t('closed.closed') });

// ---------------------------------------------------------------------------------------------------------
// One place per account (9.7)

/** What the player asked for when the server answered `inRoom`. */
export type InRoomAsk = 'room' | 'mine' | 'ranked';

/**
 * The question of an `inRoom` refusal. `safeFirst`: I own a room with guests, so leaving closes it for them:
 * the safe choice ("הישאר") is the gold one, and the dialog never leaves on a stray tap or Android's back.
 * `notice`: a ranked game runs, and nothing leaves it (the answer is only "הבנתי").
 */
export interface InRoomQuestion {
  title: string;
  body?: string;
  /** The action that leaves the current place (sent again with leaveRoom: true). */
  leave: string;
  stay: string;
  safeFirst: boolean;
  notice: boolean;
}

export function inRoomQuestionOf(
  t: RoomsT,
  problem: Pick<RoomsProblem, 'place' | 'target'>,
  ask: InRoomAsk,
): InRoomQuestion {
  const place = problem.place;
  if (place?.kind === 'rankedGame')
    return {
      title: t('inRoom.rankedGameTitle'),
      body: t('inRoom.rankedGameBody'),
      leave: t('inRoom.ok'),
      stay: t('inRoom.ok'),
      safeFirst: false,
      notice: true,
    };
  const name = (owner: RoomOwner) => isolateName(owner.name);
  const title =
    ask === 'ranked'
      ? t('inRoom.rankedTitle')
      : ask === 'mine'
        ? place?.kind === 'room' && place.role === 'guest'
          ? t('inRoom.toMineTitle', { name: name(place.owner) })
          : t('inRoom.switchTitleUnknown')
        : problem.target
          ? t('inRoom.switchTitle', { name: name(problem.target) })
          : t('inRoom.switchTitleUnknown');
  const ownerWithGuests = place?.kind === 'room' && place.role === 'owner' && place.guests > 0;
  const body =
    place?.kind === 'queue'
      ? t('inRoom.queueBody')
      : place?.kind !== 'room'
        ? undefined
        : place.role === 'owner'
          ? place.guests > 0
            ? t('inRoom.ownerBody')
            : undefined
          : t('inRoom.guestBody', { name: name(place.owner) });
  return {
    title,
    body,
    leave: ask === 'ranked' ? t('inRoom.ranked') : ask === 'mine' ? t('inRoom.toMine') : t('inRoom.switch'),
    stay: t('inRoom.stay'),
    safeFirst: ownerWithGuests,
    notice: false,
  };
}

/**
 * The ranked search was refused `inRoom` (9.7; protocol matchmaking.ts MatchmakingInRoom): "לצאת מהחדר ולחפש
 * משחק מדורג?", and "החדר שלך ייסגר." when I own a room with guests (then "הישאר" is the gold choice).
 */
export function rankedInRoomQuestionOf(
  t: RoomsT,
  inRoom: { role: 'owner' | 'guest'; guests: number },
): InRoomQuestion {
  const closesOnGuests = inRoom.role === 'owner' && inRoom.guests > 0;
  return {
    title: t('inRoom.rankedTitle'),
    body: closesOnGuests ? t('inRoom.ownerBody') : undefined,
    leave: t('inRoom.ranked'),
    stay: t('inRoom.stay'),
    safeFirst: closesOnGuests,
    notice: false,
  };
}

// ---------------------------------------------------------------------------------------------------------
// "חדרים שהייתי בהם" (8.8)

/** A visited row as it is drawn: the state as a word and a mark (never colour alone), "2/4", and "כנס". */
export interface VisitedRowModel {
  roomId: string;
  title: string;
  stateWord: string;
  /**
   * A gated row (D202): what the gate asks of me, in the list card's words ("דרוש מהיר ⁦1250+⁩"), drawn instead of
   * the state's word, in the warning tone. Null: the state's word.
   */
  reason: string | null;
  /** The mark beside the word: a filled dot, the swords, the users, the lock, a hollow dot. */
  mark: { kind: 'dot'; filled: boolean } | { kind: 'icon'; icon: IconName };
  /** "2/4", isolated left to right; null when closed. */
  count: string | null;
  enterable: boolean;
  /** Dimmed: full, gated or closed. */
  dim: boolean;
  /** The row as one sentence for a screen reader. */
  label: string;
}

const MARKS: Readonly<Record<VisitedRoomState, VisitedRowModel['mark']>> = {
  open: { kind: 'dot', filled: true },
  playing: { kind: 'icon', icon: 'swords' },
  full: { kind: 'icon', icon: 'users' },
  // Phase B: a `list` row whose gate this player fails (rooms spec 8.5): the lock, dimmed, as a gated card.
  gated: { kind: 'icon', icon: 'lock' },
  closed: { kind: 'dot', filled: false },
};

export function visitedRowOf(t: RoomsT, room: VisitedRoom): VisitedRowModel {
  const name = isolateName(room.owner.name);
  const stateWord = t(`visited.state.${room.state}`);
  const reason = room.state === 'gated' && room.gate ? refusalReasonOf(t, room.gate) : null;
  const withCount = room.state !== 'closed' && room.members !== null;
  const count = withCount ? ltr(`${room.members}/${room.maxMembers}`) : null;
  const enterable = isEnterableVisitedState(room.state);
  const said = reason ?? stateWord;
  return {
    roomId: room.roomId,
    title: t('visited.roomOf', { name }),
    stateWord,
    reason,
    mark: MARKS[room.state],
    count,
    enterable,
    dim: !enterable,
    label: withCount
      ? t('visited.rowLabel', {
          name,
          state: said,
          n: ltr(String(room.members)),
          max: ltr(String(room.maxMembers)),
        })
      : t('visited.rowLabelClosed', { name, state: said }),
  };
}

/** A tap on a row that can't be entered: what the Toast says. Null: the row enters. */
export function visitedTapToast(t: RoomsT, state: VisitedRoomState): string | null {
  if (state === 'full') return t('visited.fullToast');
  if (state === 'gated') return t('errors.gateRefused');
  if (state === 'closed') return t('visited.closedToast');
  return null;
}

/**
 * How many rows the block shows (8.8): as many as fit in the height it has, at most `max`, at least one (the
 * block is hidden when the list is empty).
 */
export function visitedRowsThatFit(height: number, o: { title: number; row: number; max: number }): number {
  if (!(height > 0)) return 1;
  return Math.max(1, Math.min(o.max, Math.floor((height - o.title) / o.row)));
}
