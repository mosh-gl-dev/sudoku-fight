import type { VisitedRoom } from '@sudoku-fight/protocol';
import i18n from '../../../i18n';

import { setUp } from '../../game/connection/testing/setup';
import {
  boxesOf,
  deleteKey,
  EMPTY_BOXES,
  failureText,
  filledOf,
  inRoomQuestionOf,
  pasteOf,
  rankedInRoomQuestionOf,
  type RoomsT,
  typedCodeOf,
  typedTextOf,
  typeKey,
  visitedRowOf,
  visitedRowsThatFit,
  visitedTapToast,
} from '../roomsModel';

/** M7, M8, M13 (rooms spec 19.5): the entry screens' pure model. */

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;
let t: RoomsT;
let restore: () => void;

beforeAll(async () => {
  const env = await setUp('he');
  restore = () => env.restore();
  t = i18n.getFixedT('he', 'rooms') as unknown as RoomsT;
});
afterAll(() => restore());

const dana = { name: 'Dana', avatarId: 'av00' as const, country: null };
const row = (state: VisitedRoom['state'], members: number | null = 2): VisitedRoom => ({
  roomId: `r-${state}`,
  owner: dana,
  state,
  members: state === 'closed' ? null : members,
  maxMembers: 4,
  via: 'code',
  lastVisitAt: 1,
});

describe('M7 the six boxes', () => {
  it('a key fills the first empty box; a full code takes no more; delete empties the last filled', () => {
    let b = EMPTY_BOXES;
    for (const k of 'K7M4QX') b = typeKey(b, k);
    expect(filledOf(b)).toBe('K7M4QX');
    expect(typeKey(b, '2')).toBe(b);
    b = deleteKey(b);
    expect(b).toEqual(['K', '7', 'M', '4', 'Q', '']);
    expect(deleteKey(EMPTY_BOXES)).toBe(EMPTY_BOXES);
  });

  it('what six boxes say: a code; six digits or all letters no code at all (D167)', () => {
    expect(typedCodeOf(boxesOf('K7M4QX'))).toEqual({ kind: 'code', code: 'K7M4QX' });
    expect(typedCodeOf(boxesOf('234567'))).toEqual({ kind: 'invalid' });
    expect(typedCodeOf(boxesOf('CDFGHJ'))).toEqual({ kind: 'invalid' });
    expect(typedCodeOf(boxesOf('K7M'))).toEqual({ kind: 'incomplete' });
  });

  it("the phone's keyboard: lower case and look-alikes read as the code reads them; 0, O, 1, I, L refused", () => {
    expect(typedTextOf(EMPTY_BOXES, 'k7m')).toEqual({
      boxes: boxesOf('K7M'),
      rejected: false,
      missed: false,
    });
    expect(typedTextOf(boxesOf('K7M'), 'K7Ms')).toEqual({
      boxes: boxesOf('K7M5'),
      rejected: false,
      missed: false,
    });
    expect(typedTextOf(boxesOf('K7M'), 'K7MO')).toEqual({
      boxes: boxesOf('K7M'),
      rejected: true,
      missed: false,
    });
    expect(typedTextOf(EMPTY_BOXES, 'K7M4QXC')).toEqual({
      boxes: boxesOf('K7M4QX'),
      rejected: false,
      missed: false,
    });
  });

  it('a paste into the field: a whole message reads its code; six digits are typed as they are (then no code)', () => {
    expect(typedTextOf(EMPTY_BOXES, 'בוא לחדר שלי! קוד החדר: ⁦K7M4QX⁩ https://x/r/K7M4QX').boxes).toEqual(
      boxesOf('K7M4QX'),
    );
    expect(typedTextOf(EMPTY_BOXES, '234567')).toEqual({
      boxes: boxesOf('234567'),
      rejected: false,
      missed: false,
    });
    expect(typedCodeOf(typedTextOf(EMPTY_BOXES, '234567').boxes)).toEqual({ kind: 'invalid' });
    expect(typedTextOf(boxesOf('K7'), 'שלום לכולם')).toEqual({
      boxes: boxesOf('K7'),
      rejected: false,
      missed: true,
    });
  });

  it('"הדבק": a code, a link, a message; six digits or nothing: none (no mapping of a word inside a message)', () => {
    expect(pasteOf('k7m 4qx')).toEqual({ kind: 'code', boxes: boxesOf('K7M4QX') });
    expect(pasteOf('https://sudokufight.app/r/C5D8G2')).toEqual({ kind: 'code', boxes: boxesOf('C5D8G2') });
    expect(pasteOf('123456')).toEqual({ kind: 'none' });
    expect(pasteOf('shhhhh brrrrr')).toEqual({ kind: 'none' });
    expect(pasteOf(null)).toEqual({ kind: 'none' });
  });
});

describe('M7 the words of a refusal (8.6), M13 isolated', () => {
  it('notOpen for a closed, locked, missing or blocked room alike', () => {
    expect(failureText(t, { code: 'notOpen' })).toBe('החדר הזה לא פתוח כרגע. נסה שוב כשבעל החדר בפנים.');
  });

  it('"החדר מלא (⁦4⁩ מתוך ⁦4⁩)." with the numbers isolated', () => {
    expect(failureText(t, { code: 'roomFull' })).toBe(`החדר מלא (${iso('4')} מתוך ${iso('4')}).`);
  });

  it('too many tries says how long to wait', () => {
    expect(failureText(t, { code: 'tooManyRequests', retryAfterSec: 240 })).toBe(
      'יותר מדי ניסיונות. נסה שוב בעוד 4 דקות.',
    );
    expect(failureText(t, { code: 'tooManyRequests' })).toBe('יותר מדי ניסיונות. נסה שוב בעוד דקה.');
  });

  it('every code has words, phase B ones a plain refusal', () => {
    for (const code of [
      'cantJoin',
      'kicked',
      'suspended',
      'roomsBusy',
      'badRequest',
      'network',
      'notAvailable',
      'appTooOld',
      'unauthorized',
      'unavailable',
      'internal',
      'gateRefused',
      'tooLarge',
    ] as const)
      expect(failureText(t, { code })).not.toMatch(/errors\./);
    // Stage 20: the list's own refusals have their own words now.
    expect(failureText(t, { code: 'gateRefused' })).toBe('החדר הזה פתוח רק לשחקנים בטווח דירוג מסוים.');
    expect(failureText(t, { code: 'cantJoin' })).toBe('חסמת שחקן שנמצא בחדר הזה.');
  });
});

describe('9.7 one place per account: the question', () => {
  it('a guest elsewhere: "לעבור לחדר של Dana?", "המקום שלך אצל Avi יתפנה.", the switch in gold', () => {
    const q = inRoomQuestionOf(
      t,
      { place: { kind: 'room', role: 'guest', owner: { ...dana, name: 'Avi' } }, target: dana },
      'room',
    );
    expect(q.title).toMatch(/^לעבור לחדר של .*Dana.*\?$/);
    expect(q.body).toMatch(/^המקום שלך אצל .*Avi.* יתפנה\.$/);
    expect(q).toMatchObject({ leave: 'עבור לחדר', stay: 'הישאר', safeFirst: false, notice: false });
  });

  it('my own room with guests: "החדר שלך ייסגר.", and "הישאר" is the gold (safe) choice', () => {
    const q = inRoomQuestionOf(
      t,
      { place: { kind: 'room', role: 'owner', guests: 2 }, target: dana },
      'room',
    );
    expect(q).toMatchObject({ body: 'החדר שלך ייסגר.', safeFirst: true });
    const alone = inRoomQuestionOf(t, { place: { kind: 'room', role: 'owner', guests: 0 } }, 'room');
    expect(alone).toMatchObject({ title: 'לעבור לחדר אחר?', body: undefined, safeFirst: false });
  });

  it('a ranked search: its own words; a ranked game: a notice only', () => {
    expect(inRoomQuestionOf(t, { place: { kind: 'queue' } }, 'room').body).toBe(
      'החיפוש של המשחק המדורג יבוטל.',
    );
    expect(inRoomQuestionOf(t, { place: { kind: 'rankedGame' } }, 'room')).toMatchObject({ notice: true });
  });

  it('"כנס לחדר" while a guest: "לצאת מהחדר של Dana ולהיכנס לחדר שלך?"', () => {
    const q = inRoomQuestionOf(t, { place: { kind: 'room', role: 'guest', owner: dana } }, 'mine');
    expect(q.title).toMatch(/^לצאת מהחדר של .*Dana.* ולהיכנס לחדר שלך\?$/);
    expect(q.leave).toBe('כן, לחדר שלי');
  });

  it('a ranked search from a room: "לצאת מהחדר ולחפש משחק מדורג?"', () => {
    expect(rankedInRoomQuestionOf(t, { role: 'guest', guests: 0 })).toMatchObject({
      title: 'לצאת מהחדר ולחפש משחק מדורג?',
      safeFirst: false,
    });
    expect(rankedInRoomQuestionOf(t, { role: 'owner', guests: 1 })).toMatchObject({
      body: 'החדר שלך ייסגר.',
      safeFirst: true,
    });
  });
});

describe('M8 a row of "חדרים שהייתי בהם"', () => {
  it('each state a word and a mark (never colour alone); "2/4" isolated; "כנס" only where a tap enters', () => {
    const open = visitedRowOf(t, row('open'));
    expect(open).toMatchObject({
      stateWord: 'פתוח',
      mark: { kind: 'dot', filled: true },
      count: iso('2/4'),
      enterable: true,
      dim: false,
    });
    expect(open.title).toMatch(/^החדר של .*Dana/);
    expect(visitedRowOf(t, row('playing', 3))).toMatchObject({
      stateWord: 'במשחק',
      mark: { kind: 'icon', icon: 'swords' },
      count: iso('3/4'),
      enterable: true,
    });
    expect(visitedRowOf(t, row('full', 4))).toMatchObject({
      stateWord: 'מלא',
      mark: { kind: 'icon', icon: 'users' },
      enterable: false,
      dim: true,
    });
    expect(visitedRowOf(t, row('closed'))).toMatchObject({
      stateWord: 'סגור',
      mark: { kind: 'dot', filled: false },
      count: null,
      enterable: false,
    });
  });

  it('read as one sentence: "החדר של Dana, פתוח, 2 מתוך 4"', () => {
    expect(visitedRowOf(t, row('open')).label).toBe(
      `החדר של ${'⁨'}Dana${'⁩'}, פתוח, ${iso('2')} מתוך ${iso('4')}`,
    );
    expect(visitedRowOf(t, row('closed')).label).toMatch(/^החדר של .*Dana.*, סגור$/);
  });

  it('D202: a gated row says what the gate asks, in the card’s words ("דרוש מהיר 1250+"), dimmed, no "כנס"', () => {
    const gate = { gameType: 'fast' as const, min: 1250, max: null, rating: 1180, more: 0 };
    const gated = visitedRowOf(t, { ...row('gated'), gate });
    expect(gated).toMatchObject({
      stateWord: 'לא עומד בשער',
      reason: `דרוש מהיר ${iso('1250+')}`,
      mark: { kind: 'icon', icon: 'lock' },
      count: iso('2/4'),
      enterable: false,
      dim: true,
    });
    expect(gated.label).toBe(
      `החדר של ${'⁨'}Dana${'⁩'}, דרוש מהיר ${iso('1250+')}, ${iso('2')} מתוך ${iso('4')}`,
    );
    // More categories failed: "ועוד 1"; a provisional rating: its own words.
    expect(visitedRowOf(t, { ...row('gated'), gate: { ...gate, more: 1 } }).reason).toBe(
      `דרוש מהיר ${iso('1250+')} ועוד ${iso('1')}`,
    );
    expect(visitedRowOf(t, { ...row('gated'), gate: { ...gate, unsettled: true } }).reason).toBe(
      'דרוש דירוג קבוע במהיר',
    );
    // No reason from the server: the state's word. Every other state: no reason.
    expect(visitedRowOf(t, row('gated'))).toMatchObject({ reason: null, stateWord: 'לא עומד בשער' });
    for (const s of ['open', 'playing', 'full', 'closed'] as const)
      expect(visitedRowOf(t, row(s)).reason).toBeNull();
  });

  it('a tap on a full or a closed row: a Toast, no entry', () => {
    expect(visitedTapToast(t, 'full')).toBe('החדר מלא כרגע.');
    expect(visitedTapToast(t, 'closed')).toBe('החדר הזה לא פתוח כרגע.');
    expect(visitedTapToast(t, 'open')).toBeNull();
    expect(visitedTapToast(t, 'playing')).toBeNull();
  });

  it('as many rows as fit, up to three, at least one', () => {
    const o = { title: 28, row: 60, max: 3 };
    expect(visitedRowsThatFit(28 + 3 * 60, o)).toBe(3);
    expect(visitedRowsThatFit(28 + 2 * 60 + 59, o)).toBe(2);
    expect(visitedRowsThatFit(500, o)).toBe(3);
    expect(visitedRowsThatFit(40, o)).toBe(1);
    expect(visitedRowsThatFit(0, o)).toBe(1);
  });
});
