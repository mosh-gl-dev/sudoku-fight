import {
  type RoomClosedReason,
  type RoomCommandRefusal,
  type RoomStateMessage,
  roomViewOf,
  type RoomView,
} from '@sudoku-fight/protocol';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { TextStyle } from 'react-native';

import { ROOMS_UI } from '../../../config/rooms';
import i18n from '../../../i18n';
import { AVI_ID, DANA_ID, ME_ID, memberOf, roomStateOf } from '../../../net/testing/fakeRooms';
import { size, tokens } from '../../../theme';
import { ROOM_SIZE } from '../../../theme/rooms';
import { hidden, type Setup, setUp, styleOf, wait } from '../../game/connection/testing/setup';
import { RoomTableScreen, type RoomTableScreenProps } from '../RoomTableScreen';
import { cardMaxWidth, tableGeometry } from '../RoomTable';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../../services/feedback', () => ({ cue: jest.fn() }));

/**
 * M3, M4, M5, M12, M13 (rooms spec 19.5, 17.5): "שולחן המשחק" drawn. The places around the table (me at the start
 * edge), the sign with the code or "הקוד מוצג רק למוזמנים", the bar in its row, the gold button that does what its
 * row says, the player's sheet with its two questions (the safe choice gold), the game's sheet, the owner's
 * question before leaving, the closed dialog, the count, and reduced motion.
 */

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;
const { cue } = jest.requireMock<{ cue: jest.Mock }>('../../../services/feedback');

let env: Setup;
afterEach(() => env.restore());

const NOW = 1_000_000;
const clock = { now: () => NOW };
const viewOf = (o: Partial<RoomStateMessage> = {}): RoomView =>
  roomViewOf(roomStateOf({ ownerId: ME_ID, code: 'K7M4QX', serverTime: NOW, ...o }), NOW);
const ownerWith = (...guests: Parameters<typeof memberOf>[]) =>
  viewOf({
    members: [memberOf(ME_ID, { role: 'owner', ready: true }), ...guests.map((g) => memberOf(...g))],
  });
const guestView = (o: Partial<RoomStateMessage> = {}) =>
  viewOf({
    ownerId: DANA_ID,
    members: [memberOf(DANA_ID, { role: 'owner', ready: true }), memberOf(ME_ID)],
    ...o,
  });

function props(o: Partial<RoomTableScreenProps> = {}): RoomTableScreenProps {
  return {
    view: ownerWith(),
    connection: 'ok',
    gameFailed: 0,
    refused: null,
    closed: null,
    onSend: jest.fn(),
    onLeave: jest.fn(),
    onShare: jest.fn(),
    onCopy: jest.fn(),
    onSettings: jest.fn(),
    onBlock: jest.fn(),
    onReport: jest.fn(),
    onClosedAction: jest.fn(),
    toast: jest.fn(),
    clock,
    ...o,
  };
}

/** The screen, with the table's area laid out at 360 × 520 (a 360 × 800 phone's table area). */
async function show(o: Partial<RoomTableScreenProps> = {}) {
  const p = props(o);
  const out = await render(<RoomTableScreen {...p} />);
  await act(async () => {
    fireEvent(screen.getByTestId('room-table-box'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 520 } },
    });
  });
  return {
    p,
    rerender: (next: Partial<RoomTableScreenProps>) => out.rerender(<RoomTableScreen {...p} {...next} />),
  };
}

const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id));
  await wait(400);
};

describe('M3 the places and the gold button', () => {
  beforeEach(async () => {
    env = await setUp('he');
  });

  it('me at the near start edge (P1, ●, "אני"), the others across and beside in members order; `start`, never `left`', async () => {
    await show({
      view: guestView({
        members: [
          memberOf(DANA_ID, { role: 'owner', ready: true }),
          memberOf(AVI_ID, { ready: true }),
          memberOf(ME_ID),
        ],
      }),
    });
    const me = screen.getByTestId('room-seat-nearStart');
    expect(within(me).getByTestId('room-seat-me')).toHaveTextContent('אני');
    expect(within(me).getByTestId('glyph-circle', hidden)).toBeTruthy();
    expect(screen.getByTestId('room-seat-farStart-name')).toHaveTextContent('Dana');
    expect(screen.getByTestId('room-seat-farEnd-name')).toHaveTextContent('Avi');
    expect(
      within(screen.getByTestId('room-seat-farStart')).getByTestId('room-seat-farStart-crown'),
    ).toBeTruthy();
    expect(screen.getByTestId('room-seat-nearEnd-empty-invite')).toBeTruthy();
    // The side is the language's start edge: right in Hebrew, left in English, with no rule of the table's own.
    const style = styleOf(me);
    expect(style.start).toBeDefined();
    expect(style.left).toBeUndefined();
    expect(style.right).toBeUndefined();
    // Each place is a whole touch target (156 × 112 on a 360 phone).
    expect(Number(style.width)).toBeGreaterThanOrEqual(size.touch);
    expect(Number(style.height)).toBeGreaterThanOrEqual(size.touch);
  });

  it('the lamps follow `ready`; the rim is lit only when everyone at the table is', async () => {
    const { rerender } = await show({ view: ownerWith([DANA_ID, { ready: true }], [AVI_ID]) });
    expect(screen.getByTestId('room-lamp-nearStart-on', hidden)).toBeTruthy();
    expect(screen.getByTestId('room-lamp-farStart-on', hidden)).toBeTruthy();
    expect(screen.getByTestId('room-lamp-farEnd-off', hidden)).toBeTruthy();
    expect(screen.getByTestId('room-table-rim')).toBeTruthy();
    await act(async () =>
      rerender({ view: ownerWith([DANA_ID, { ready: true }], [AVI_ID, { ready: true }]) }),
    );
    expect(screen.getByTestId('room-table-rim-lit')).toBeTruthy();
  });

  it('the owner alone: "הזמן חברים" shares the code; with two lamps, "התחל משחק · ⁦2⁩ שחקנים" starts', async () => {
    const { p, rerender } = await show();
    expect(screen.getByTestId('room-gold-gold')).toHaveTextContent('הזמן חברים');
    expect(screen.queryByTestId('room-hint')).toBeNull();
    await press('room-gold-gold');
    expect(p.onShare).toHaveBeenCalledWith('K7M4QX');
    await act(async () => rerender({ view: ownerWith([DANA_ID, { ready: true }]) }));
    expect(screen.getByTestId('room-gold-gold')).toHaveTextContent('התחל משחק · 2 שחקנים');
    expect(screen.getByTestId('room-hint')).toHaveTextContent('כולם מוכנים');
    await press('room-gold-gold');
    expect(p.onSend).toHaveBeenCalledWith({ type: 'start' });
  });

  it('fewer than two lamps: "התחל משחק" off and not gold', async () => {
    await show({ view: ownerWith([DANA_ID]) });
    expect(screen.queryByTestId('room-gold-gold')).toBeNull();
    expect(screen.getByTestId('room-gold-off')).toHaveTextContent('התחל משחק');
    expect(screen.getByTestId('room-hint')).toHaveTextContent('צריך לפחות 2 שחקנים מוכנים כדי להתחיל');
  });

  it('the gold button is 56 high, ROOM_SIZE.buttonRoom [R70]', async () => {
    await show();
    expect(ROOM_SIZE.buttonRoom).toBe(56);
    expect(styleOf(screen.getByTestId('room-gold-gold-face'))).toMatchObject({ height: 56 });
  });

  it('a guest: "אני מוכן" lights my lamp; then "מוכן · הקש לביטול" (green, not gold) takes it back', async () => {
    const { p, rerender } = await show({ view: guestView() });
    await press('room-gold-gold');
    expect(p.onSend).toHaveBeenCalledWith({ type: 'setReady', ready: true });
    await act(async () =>
      rerender({
        view: guestView({
          members: [memberOf(DANA_ID, { role: 'owner', ready: true }), memberOf(ME_ID, { ready: true })],
        }),
      }),
    );
    const on = screen.getByTestId('room-gold-readyOn');
    expect(on).toHaveTextContent('מוכן · הקש לביטול');
    await press('room-gold-readyOn');
    expect(p.onSend).toHaveBeenLastCalledWith({ type: 'setReady', ready: false });
  });

  it('the count: the digit in the middle, its beat once each, "מתחילים…" off; nothing to press', async () => {
    const starting = {
      ...ownerWith([DANA_ID, { ready: true }]),
      phase: 'starting' as const,
      game: { startsAt: NOW + 2_500, players: [ME_ID, DANA_ID] },
    };
    cue.mockClear();
    const { p } = await show({ view: starting });
    await wait(0);
    expect(screen.getByTestId('room-countdown-3')).toHaveTextContent('3');
    expect(screen.queryByTestId('room-card')).toBeNull();
    expect(screen.getByTestId('room-gold-off')).toHaveTextContent('מתחילים…');
    expect(screen.getByTestId('room-seat-farStart')).toBeDisabled();
    expect(cue).toHaveBeenCalledWith('countdownBeat');
    // No settings during the count: neither the gear nor the owner's tag on the sign.
    expect(screen.getByTestId('room-settings')).toBeDisabled();
    expect(screen.getByTestId('room-badge-private')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('room-badge-private'));
    expect(p.onSettings).not.toHaveBeenCalled();
  });

  it('the settings open from the gear and the tag while waiting (not only after the count)', async () => {
    const { p } = await show({ view: ownerWith([DANA_ID, { ready: true }]) });
    expect(screen.getByTestId('room-settings')).not.toBeDisabled();
    expect(screen.getByTestId('room-badge-private')).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId('room-badge-private'));
    expect(p.onSettings).toHaveBeenCalledTimes(1);
  });

  it('a running game, for who waits: "משחק רץ · ⁦2⁩ שחקנים" and its clock, left to right', async () => {
    const v = guestView({
      phase: 'playing',
      game: { startsAt: NOW - 252_000, players: [DANA_ID, AVI_ID] },
      members: [
        memberOf(DANA_ID, { role: 'owner', presence: 'inGame' }),
        memberOf(ME_ID),
        memberOf(AVI_ID, { presence: 'inGame' }),
      ],
    });
    await show({ view: v });
    expect(screen.getByTestId('room-running')).toHaveTextContent(/משחק רץ · 2 שחקנים/);
    expect(screen.getByTestId('room-running-clock')).toHaveTextContent(iso('4:12'));
    expect(screen.getByTestId('room-seat-farStart-status')).toHaveTextContent('במשחק');
    expect(screen.getByTestId('room-gold-gold')).toHaveTextContent('מוכן למשחק הבא');
  });
});

describe('M4 the sign', () => {
  beforeEach(async () => {
    env = await setUp('he');
  });

  it('the owner sees "קוד ⁦K7M 4QX⁩" with copy and share (44 each); copy gives the code', async () => {
    const { p } = await show();
    expect(screen.getByTestId('room-plate-code-text')).toHaveTextContent(iso('K7M 4QX'));
    expect(screen.getByTestId('room-badge-private')).toHaveTextContent('פרטי');
    await press('room-copy');
    expect(p.onCopy).toHaveBeenCalledWith('K7M4QX');
    for (const id of ['room-copy', 'room-share'])
      expect(styleOf(screen.getByTestId(id))).toMatchObject({ width: size.touch, height: size.touch });
  });

  it('who has no code: "הקוד מוצג רק למוזמנים", no copy, no share', async () => {
    await show({ view: guestView({ code: undefined }) });
    expect(screen.getByTestId('room-plate-code-hidden')).toHaveTextContent('הקוד מוצג רק למוזמנים');
    expect(screen.queryByTestId('room-copy')).toBeNull();
    expect(screen.queryByTestId('room-share')).toBeNull();
  });

  it('locked: "נעול" with a shut door; copy and share off; the empty chairs are no buttons', async () => {
    const { p } = await show({ view: { ...ownerWith([DANA_ID]), locked: true } });
    expect(screen.getByTestId('room-badge-locked')).toHaveTextContent('נעול');
    expect(screen.getByTestId('room-copy')).toBeDisabled();
    expect(screen.getByTestId('room-share')).toBeDisabled();
    expect(screen.getByTestId('room-seat-farEnd-empty-locked')).toBeDisabled();
    // The owner's tap on the tag opens the room's settings.
    await press('room-badge-locked');
    expect(p.onSettings).toHaveBeenCalled();
  });

  it('one bar at a time takes the sign’s row: reconnecting, with the table faded and the button off', async () => {
    const { rerender } = await show({ view: guestView(), connection: 'lost' });
    expect(screen.queryByTestId('room-plate')).toBeNull();
    expect(screen.getByTestId('room-banner-lost')).toHaveTextContent('החיבור אבד. מתחבר מחדש…');
    expect(styleOf(screen.getByTestId('room-table-area'))).toMatchObject({ opacity: 0.5 });
    expect(screen.getByTestId('room-gold-gold')).toBeDisabled();
    expect(screen.getByTestId('room-hint')).toHaveTextContent('המקום שלך נשמר');
    await act(async () => rerender({ connection: 'ok' }));
    expect(screen.getByTestId('room-plate')).toBeTruthy();
  });

  it('"לא הצלחנו להתחיל" for 4 seconds after a gameFailed', async () => {
    const { rerender } = await show({ view: ownerWith([DANA_ID, { ready: true }]) });
    await act(async () => rerender({ gameFailed: 1 }));
    expect(screen.getByTestId('room-banner-gameFailed')).toHaveTextContent(
      'לא הצלחנו להתחיל את המשחק. נסה שוב.',
    );
    await wait(4_100);
    expect(screen.queryByTestId('room-banner-gameFailed')).toBeNull();
  });
});

describe('M5 the player sheet and the questions', () => {
  beforeEach(async () => {
    env = await setUp('he');
  });

  it('the owner on a guest: four rows; "הוצא מהחדר" asks first, "ביטול" the gold one, then the kick goes', async () => {
    const { p } = await show({ view: ownerWith([DANA_ID]) });
    await press('room-seat-farStart');
    const sheet = screen.getByTestId('player-sheet');
    for (const id of ['kick', 'ban', 'block', 'report'])
      expect(within(sheet).getByTestId(`player-sheet-${id}`)).toBeTruthy();
    expect(within(sheet).getByTestId('player-sheet-kick')).toHaveProp(
      'accessibilityHint',
      'בלי חזרה למשך 24 שעות',
    );
    await press('player-sheet-kick');
    const question = screen.getByTestId('room-kick-question');
    expect(question).toHaveTextContent(/להוציא את ⁨Dana⁩ מהחדר\?/);
    // The safe choice is the gold one; the action is red.
    expect(screen.getByTestId('room-kick-question-cancel-shadow')).toBeTruthy();
    expect(screen.queryByTestId('room-kick-question-confirm-shadow')).toBeNull();
    await press('room-kick-question-confirm');
    expect(p.onSend).toHaveBeenCalledWith({ type: 'kick', playerId: DANA_ID, kind: 'kick' });
  });

  it('"חסום מהחדר": its own question; "ביטול" sends nothing', async () => {
    const { p } = await show({ view: ownerWith([DANA_ID]) });
    await press('room-seat-farStart');
    await press('player-sheet-ban');
    expect(screen.getByTestId('room-ban-question')).toHaveTextContent(/לחסום את ⁨Dana⁩ מהחדר\?/);
    await press('room-ban-question-cancel');
    expect(p.onSend).not.toHaveBeenCalled();
  });

  it('"ייכנס לתוקף בסוף המשחק" for a player in the game', async () => {
    await show({ view: ownerWith([DANA_ID, { presence: 'inGame' }]) });
    await press('room-seat-farStart');
    expect(screen.getByTestId('player-sheet-after-game')).toHaveTextContent('ייכנס לתוקף בסוף המשחק');
  });

  it('a guest on the owner: only "חסום בכל המשחק" and "דווח", each the app’s own flow', async () => {
    const { p } = await show({ view: guestView() });
    await press('room-seat-farStart');
    expect(screen.queryByTestId('player-sheet-kick')).toBeNull();
    expect(screen.queryByTestId('player-sheet-ban')).toBeNull();
    await press('player-sheet-block');
    expect(p.onBlock).toHaveBeenCalledWith({ id: DANA_ID, name: 'Dana' });
  });

  it('my own place opens nothing', async () => {
    await show({ view: guestView() });
    expect(screen.getByTestId('room-seat-nearStart')).toBeDisabled();
  });

  it('the ban list full: the refusal is said once', async () => {
    const toast = jest.fn();
    const { rerender } = await show({ view: ownerWith([DANA_ID]), toast });
    const refused = { reason: 'banListFull' as RoomCommandRefusal, seq: 1 };
    await act(async () => rerender({ refused }));
    await act(async () => rerender({ refused }));
    expect(toast.mock.calls).toEqual([['הגעת ל־100 חסומים. בטל חסימה כדי לחסום שחקן נוסף.']]);
  });

  it('the game sheet (the owner’s tap on the card): the type, and "אני לא משחק הפעם"', async () => {
    const { p } = await show({ view: ownerWith([DANA_ID]) });
    expect(screen.getByTestId('room-card-type')).toHaveTextContent('רגיל');
    await press('room-card');
    await press('game-sheet-type-hard');
    expect(p.onSend).toHaveBeenCalledWith({ type: 'setGameType', gameType: 'hard' });
    await press('game-sheet-sit-out');
    expect(p.onSend).toHaveBeenCalledWith({ type: 'setSitOut', sitOut: true });
  });

  it('a guest’s card is no button: "בעל החדר בוחר"', async () => {
    await show({ view: guestView() });
    expect(screen.getByTestId('room-card')).toBeDisabled();
    expect(screen.getByTestId('room-card')).toHaveTextContent(/בעל החדר בוחר/);
  });
});

describe('M3 leaving and being out', () => {
  beforeEach(async () => {
    env = await setUp('he');
  });

  it('a guest leaves at once; the owner with guests is asked, "הישאר" the gold one', async () => {
    const guest = await show({ view: guestView() });
    await press('room-leave');
    expect(guest.p.onLeave).toHaveBeenCalled();

    const { p } = await show({ view: ownerWith([DANA_ID], [AVI_ID]) });
    await press('room-leave');
    expect(p.onLeave).not.toHaveBeenCalled();
    expect(screen.getByTestId('room-leave-question')).toHaveTextContent(/לסגור את החדר\? 2 שחקנים בפנים\./);
    expect(screen.getByTestId('room-leave-question-cancel')).toHaveTextContent('הישאר');
    expect(screen.getByTestId('room-leave-question-cancel-shadow')).toBeTruthy();
    await press('room-leave-question-confirm');
    expect(p.onLeave).toHaveBeenCalled();
  });

  it('28.11.2026 blank screen: a dialog’s way out runs once the dialog has left the screen, never as it closes', async () => {
    // "סגור את החדר" (the owner with guests): the question closes, and "יציאה" comes after its exit.
    const owner = await show({ view: ownerWith([DANA_ID]) });
    await press('room-leave');
    await fireEvent.press(screen.getByTestId('room-leave-question-confirm'));
    expect(owner.p.onLeave).not.toHaveBeenCalled();
    await wait(400);
    expect(owner.p.onLeave).toHaveBeenCalledTimes(1);

    // Taken out: "הבנתי" closes the dialog; Home comes after its exit; a second tap meanwhile does nothing.
    const { p } = await show({ view: null, closed: { reason: 'kicked', seq: 1 } });
    await fireEvent.press(screen.getByTestId('room-closed-kicked-confirm'));
    await fireEvent.press(screen.getByTestId('room-closed-kicked-confirm'));
    expect(p.onClosedAction).not.toHaveBeenCalled();
    await wait(400);
    expect(jest.mocked(p.onClosedAction).mock.calls).toEqual([['home']]);
    expect(screen.queryByTestId('room-closed-kicked-confirm')).toBeNull();
  });

  it('the closed dialog answered: a new closed note (another seq) asks again', async () => {
    const { p, rerender } = await show({ view: null, closed: { reason: 'ownerLeft', seq: 1 } });
    await press('room-closed-ownerLeft-confirm');
    expect(p.onClosedAction).toHaveBeenCalledWith('myRoom');
    await act(async () => rerender({ view: null, closed: { reason: 'ownerAway', seq: 2 } }));
    await wait(400);
    expect(screen.getByTestId('room-closed-ownerAway-cancel')).toBeTruthy();
  });

  it.each<[RoomClosedReason, string, boolean]>([
    ['kicked', 'בעל החדר הוציא אותך מהחדר.', false],
    ['ownerLeft', 'בעל החדר סגר את החדר.', true],
    ['ownerAway', 'בעל החדר לא חזר. החדר נסגר.', true],
    ['otherDevice', 'החדר נפתח במכשיר אחר.', true],
  ])('closed (%s): the dialog over the dimmed table', async (reason, title, twoButtons) => {
    const { p } = await show({ view: null, closed: { reason, seq: 1 } });
    const dialog = screen.getByTestId(`room-closed-${reason}`);
    expect(dialog).toHaveTextContent(new RegExp(title.replace(/[.?]/g, '\\$&')));
    if (twoButtons) {
      expect(screen.getByTestId(`room-closed-${reason}-confirm`)).toHaveTextContent('לחדר שלי');
      expect(screen.getByTestId(`room-closed-${reason}-cancel`)).toHaveTextContent('למסך הבית');
      await press(`room-closed-${reason}-confirm`);
      expect(p.onClosedAction).toHaveBeenCalledWith('myRoom');
    } else {
      expect(screen.queryByTestId(`room-closed-${reason}-cancel`)).toBeNull();
      await press(`room-closed-${reason}-confirm`);
      expect(p.onClosedAction).toHaveBeenCalledWith('home');
    }
  });

  it('who came in by code reads the way back from "חדרים שהייתי בהם"', async () => {
    const { rerender } = await show({ view: guestView() });
    await act(async () => rerender({ view: null, closed: { reason: 'ownerLeft', seq: 1 } }));
    expect(screen.getByTestId('room-closed-ownerLeft')).toHaveTextContent(/חדרים שהייתי בהם/);
    // The table stays under it, dimmed.
    expect(screen.getByTestId('room-title')).toHaveTextContent('החדר של ⁨Dana⁩');
  });
});

describe('M12 reduced motion, M13 English', () => {
  it('reduced motion: the bar’s spinner is three still dots, a lamp is lit at once', async () => {
    env = await setUp('he', 'on');
    const { rerender } = await show({ view: guestView(), connection: 'lost' });
    expect(screen.getByTestId('room-banner-dots')).toHaveTextContent('…');
    await act(async () => rerender({ connection: 'ok', view: ownerWith([DANA_ID, { ready: true }]) }));
    expect(screen.getByTestId('room-lamp-farStart-on', hidden)).toBeTruthy();
  });

  it('English: the same table, "I\'m ready", "Waiting for the owner"', async () => {
    env = await setUp('en');
    await show({ view: guestView() });
    expect(screen.getByTestId('room-gold-gold')).toHaveTextContent("I'm ready");
    expect(screen.getByTestId('room-hint')).toHaveTextContent('Waiting for the owner');
    expect(screen.getByTestId('room-subtitle')).toHaveTextContent(`${iso('2')} of ${iso('4')} in the room`);
    await i18n.changeLanguage('he');
  });
});

describe('M13 Arabic: the counts stay isolated in right-to-left text', () => {
  afterEach(async () => {
    await i18n.changeLanguage('he');
  });

  it('the header\'s "⁦2⁩ of ⁦4⁩", and a place read out with its rating isolated', async () => {
    env = await setUp('he');
    await i18n.changeLanguage('ar');
    await show({ view: guestView() });
    const subtitle = screen.getByTestId('room-subtitle');
    expect(subtitle).toHaveTextContent(new RegExp(`${iso('2')}.*${iso('4')}`));
    expect(subtitle).not.toHaveTextContent(/[A-Za-z]/);
    const label = screen.getByTestId('room-seat-farStart').props.accessibilityLabel as string;
    expect(label).toContain(iso(String(memberOf(DANA_ID).rating)));
  });
});

describe('17.5 a low screen', () => {
  it('the table shrinks from 264 to 200 between the far and the near places; below that the rating goes', () => {
    // The places are 156 × 120 (17.5): 2 × (120 − 22) + 264 = the board's 460.
    expect(tableGeometry(360, 520)).toMatchObject({
      compact: false,
      seatWidth: 156,
      seatHeight: 120,
      table: { height: 264, width: 304 },
    });
    expect(tableGeometry(360, 460).table.height).toBe(264);
    expect(tableGeometry(360, 400).table.height).toBe(204);
    const low = tableGeometry(360, 340);
    expect(low.compact).toBe(true);
    expect(low.table.height).toBe(200);
    // The rating line (ROOMS_UI.table.ratingLineHeight) is what goes.
    expect(tableGeometry(360, 520).seatHeight - low.seatHeight).toBe(ROOMS_UI.table.ratingLineHeight);
  });
});

describe('T10 long words: the card, the header and the code shrink before they are cut', () => {
  afterEach(async () => {
    await i18n.changeLanguage('he');
  });

  const fits = (id: string, scale: number) =>
    expect(screen.getByTestId(id).props).toMatchObject({
      numberOfLines: 1,
      adjustsFontSizeToFit: true,
      minimumFontScale: scale,
    });

  it('German "Standard", Russian "Следующая игра": the card grows from 208 up to the table’s inside, then shrinks its words', async () => {
    env = await setUp('he');
    await i18n.changeLanguage('ru');
    await show();
    const card = styleOf(screen.getByTestId('room-card'));
    // The table is 304 wide in a 360 area: 304 − 2 × (10 + 2 + 16) = 248.
    expect(cardMaxWidth(304)).toBe(248);
    expect(card).toMatchObject({ minWidth: ROOMS_UI.table.card.width, maxWidth: 248 });
    expect(card.width).toBeUndefined();
    expect(screen.getByTestId('room-card-type')).toHaveTextContent('Обычная');
    fits('room-card-type', ROOMS_UI.table.card.minFontScale);
    fits('room-card-next', ROOMS_UI.table.card.minFontScale);
    // A table narrower than the card keeps the card's own width.
    expect(cardMaxWidth(200)).toBe(ROOMS_UI.table.card.width);
  });

  it('the header "Комната игрока ⁨…⁩" shrinks, then is cut in the middle, so the owner’s name stays', async () => {
    env = await setUp('he');
    await i18n.changeLanguage('ru');
    await show({ view: guestView() });
    const title = screen.getByTestId('room-title');
    expect(title).toHaveTextContent('Комната игрока ⁨Dana⁩');
    fits('room-title', ROOMS_UI.table.titleMinFontScale);
    expect(title.props.ellipsizeMode).toBe('middle');
  });

  it('28.11.2026, Russian at display size 600: the title keeps 0.65 of its size (computed: Android has no floor), then is cut', async () => {
    env = await setUp('he');
    await i18n.changeLanguage('ru');
    await show({ view: guestView() });
    const fontSize = () => (styleOf(screen.getByTestId('room-title')) as TextStyle).fontSize;
    const base = fontSize()!;
    const lay = async (id: string, width: number) =>
      act(async () => {
        fireEvent(screen.getByTestId(id, hidden), 'layout', {
          nativeEvent: { layout: { x: 0, y: 0, width, height: 20 } },
        });
      });
    // The unseen copy is the title at full size, never read out.
    expect(screen.getByTestId('room-title-measure', hidden)).toHaveTextContent('Комната игрока ⁨Dana⁩');
    await lay('room-title-measure', 400);
    await lay('room-titles', 150);
    const title = screen.getByTestId('room-title');
    expect(fontSize()).toBeCloseTo(base * ROOMS_UI.table.titleMinFontScale);
    expect(title.props).toMatchObject({
      adjustsFontSizeToFit: false,
      numberOfLines: 1,
      ellipsizeMode: 'middle',
    });
    // Room for all of it: its full size.
    await lay('room-titles', 420);
    expect(fontSize()).toBe(base);
    // A little short: shrunk just enough (rounded down).
    await lay('room-titles', 300);
    expect(fontSize()).toBeCloseTo(base * 0.75);
  });

  it('29.11.2026, Russian at display size 600: past the floor the name alone shows, whole, and is read as the title', async () => {
    env = await setUp('he');
    await i18n.changeLanguage('ru');
    await show({ view: guestView() });
    const title = () => screen.getByTestId('room-title');
    const fontSize = () => (styleOf(title()) as TextStyle).fontSize;
    const base = fontSize()!;
    const lay = async (id: string, width: number) =>
      act(async () => {
        fireEvent(screen.getByTestId(id, hidden), 'layout', {
          nativeEvent: { layout: { x: 0, y: 0, width, height: 20 } },
        });
      });
    // Both unseen copies: the whole title and the name alone.
    expect(screen.getByTestId('room-title-name-measure', hidden)).toHaveTextContent('⁨Dana⁩');
    await lay('room-title-measure', 400);
    await lay('room-title-name-measure', 60);
    // 400 × 0.65 = 260 > 150: "Комната игрока" goes, the name stays at its full size.
    await lay('room-titles', 150);
    expect(title()).toHaveTextContent('⁨Dana⁩', { exact: true });
    expect(fontSize()).toBe(base);
    expect(title().props.accessibilityLabel).toBe('Комната игрока ⁨Dana⁩');
    expect(title().props).toMatchObject({ numberOfLines: 1, ellipsizeMode: 'middle' });
    // Room for the whole title at its floor: it comes back.
    await lay('room-titles', 300);
    expect(title()).toHaveTextContent('Комната игрока ⁨Dana⁩');
    expect(fontSize()).toBeCloseTo(base * 0.75);
  });

  it('the code on the sign shrinks rather than reach copy (a very large display size)', async () => {
    env = await setUp('he');
    await show();
    fits('room-plate-code-text', ROOMS_UI.table.codeMinFontScale);
    expect(styleOf(screen.getByTestId('room-plate-code-text'))).toMatchObject({ flexShrink: 1 });
    expect(styleOf(screen.getByTestId('room-plate-code'))).toMatchObject({ flex: 1, minWidth: 0 });
  });

  const layout = async (id: string, width: number) => {
    await act(async () => {
      fireEvent(screen.getByTestId(id, hidden), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width, height: 20 } },
      });
    });
  };

  it('English at a very large display size: the code keeps its floor, "Code" goes first, then the tag’s word', async () => {
    env = await setUp('he');
    await i18n.changeLanguage('en');
    await show();
    // The code is 50 wide at full size: its floor is 50 × 0.7 = 35, set as its least width (Android has no
    // minimumFontScale, so the floor is the width itself).
    await layout('room-plate-code-measure', 50);
    await layout('room-plate-code-label', 29);
    const floor = Math.ceil(50 * ROOMS_UI.table.codeMinFontScale);
    expect(styleOf(screen.getByTestId('room-plate-code-text'))).toMatchObject({ minWidth: floor });
    // A roomy row keeps everything.
    await layout('room-plate-code', 120);
    expect(screen.getByTestId('room-plate-code-label')).toHaveTextContent('Code');
    expect(screen.getByTestId('room-badge-word')).toHaveTextContent('Private');
    // 60 left: with "Code" (29 + the gap) only 25 would be the code's: the label goes, the tag stays.
    await layout('room-plate-code', 60);
    expect(screen.queryByTestId('room-plate-code-label')).toBeNull();
    expect(screen.getByTestId('room-badge-word')).toHaveTextContent('Private');
    // 30 left (the device's 288 dp wide English row): the tag keeps its icon and its read-out, not its word.
    await layout('room-plate-code', 30);
    expect(screen.queryByTestId('room-badge-word')).toBeNull();
    expect(screen.getByTestId('room-badge-private').props.accessibilityLabel).toBe('Private');
    expect(screen.getByTestId('room-plate-code').props.accessibilityLabel).toContain(iso('K7M 4QX'));
    // The step never goes back while nothing changed: a wider box (the word gone) keeps it.
    await layout('room-plate-code', 90);
    expect(screen.queryByTestId('room-badge-word')).toBeNull();
    // The unseen copy is never read out.
    expect(screen.getByTestId('room-plate-code-measure', hidden).props).toMatchObject({
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
    });
  });
});

describe('T4 the bar under reduced motion', () => {
  it('the still dots take their own width, the message the rest of the bar', async () => {
    env = await setUp('he', 'on');
    await show({ view: guestView(), connection: 'serverUpdating' });
    const dots = styleOf(screen.getByTestId('room-banner-dots'));
    expect(dots.flex).toBeUndefined();
    expect(dots.flexGrow).toBeUndefined();
    expect(dots.flexShrink).toBe(0);
    const message = screen.getByText('השרת מתעדכן. מחזיר אותך לחדר…');
    expect(styleOf(message)).toMatchObject({ flex: 1 });
  });
});

describe('T7 a locked room: copy and share look off', () => {
  it('faded to the disabled opacity, not only a shade fainter; open, at full strength', async () => {
    env = await setUp('he');
    const { rerender } = await show({ view: { ...ownerWith([DANA_ID]), locked: true } });
    for (const id of ['room-copy', 'room-share'])
      expect(styleOf(screen.getByTestId(id))).toMatchObject({ opacity: tokens.opacity.disabled });
    await act(async () => rerender({ view: ownerWith([DANA_ID]) }));
    for (const id of ['room-copy', 'room-share'])
      expect(styleOf(screen.getByTestId(id)).opacity).toBeUndefined();
  });

  it('28.11.2026: a free seat says the room is locked to a screen reader too', async () => {
    env = await setUp('he');
    await show({ view: { ...ownerWith([DANA_ID]), locked: true } });
    expect(screen.getByTestId('room-seat-farEnd-empty-locked').props.accessibilityLabel).toBe(
      'מקום פנוי, החדר נעול',
    );
  });
});

describe('M16 A2 at the table: the tagline, "הקוד הוחלף", the screen reader, the activity', () => {
  beforeEach(async () => {
    env = await setUp('he');
  });

  it('the header: "בשביל הכיף · ⁦2⁩ מתוך ⁦4⁩ בחדר", the tagline the part that is cut, read as one line', async () => {
    await show({ view: guestView({ tagline: 'forFun' }) });
    const tagline = screen.getByTestId('room-tagline');
    expect(tagline).toHaveTextContent('בשביל הכיף');
    expect(styleOf(tagline)).toMatchObject({ flexShrink: 1 });
    expect(tagline).toHaveProp('numberOfLines', 1);
    expect(styleOf(screen.getByTestId('room-subtitle'))).toMatchObject({ flexShrink: 0 });
    expect(screen.getByTestId('room-subtitle-row')).toHaveProp(
      'accessibilityLabel',
      `בשביל הכיף · ${iso('2')} מתוך ${iso('4')} בחדר`,
    );
  });

  it('no tagline: the count alone', async () => {
    await show({ view: guestView() });
    expect(screen.queryByTestId('room-tagline')).toBeNull();
    expect(screen.getByTestId('room-subtitle')).toHaveTextContent(`${iso('2')} מתוך ${iso('4')} בחדר`);
  });

  it('a guest in by a code the owner changed: "הקוד הוחלף", no copy, no share, the chairs no invites', async () => {
    await show({ view: guestView({ code: undefined, codeRotated: true }) });
    const plate = screen.getByTestId('room-plate-code-rotated');
    expect(plate).toHaveTextContent('הקוד הוחלף');
    expect(plate).toHaveProp('accessibilityLabel', 'קוד החדר הוחלף. אפשר לבקש את הקוד החדש מבעל החדר.');
    expect(screen.queryByTestId('room-copy')).toBeNull();
    expect(screen.queryByTestId('room-share')).toBeNull();
    expect(screen.queryByTestId('room-plate-code-hidden')).toBeNull();
    expect(screen.queryAllByRole('button', { name: /הזמן/ })).toHaveLength(0);
  });

  it('the screen reader hears "Dana: מוכן" and the lock, once each; the owner not the lock it changed', async () => {
    const before = ownerWith([DANA_ID, {}]);
    const { rerender } = await show({ view: before });
    await act(async () => rerender({ view: ownerWith([DANA_ID, { ready: true }]) }));
    await act(async () => rerender({ view: { ...ownerWith([DANA_ID, { ready: true }]), locked: true } }));
    expect(env.announced()).toEqual(['⁨Dana⁩: מוכן']);
  });

  it('a guest hears the owner lock the room', async () => {
    const { rerender } = await show({ view: guestView() });
    await act(async () => rerender({ view: { ...guestView(), locked: true } }));
    expect(env.announced()).toEqual(['החדר ננעל']);
  });

  it('behind the settings or "חסומים" (not focused) nothing is said, and nothing old when the table is back', async () => {
    const { rerender } = await show({ view: guestView(), focused: false });
    await act(async () => rerender({ view: { ...guestView(), locked: true }, focused: false }));
    await act(async () => rerender({ view: { ...guestView(), locked: true }, focused: true }));
    expect(env.announced()).toEqual([]);
    await act(async () => rerender({ view: guestView(), focused: true }));
    expect(env.announced()).toEqual(['החדר נפתח']);
  });

  it('every touch on the screen is activity (seen as it starts, never taken from what was touched)', async () => {
    const onActivity = jest.fn();
    await show({ onActivity });
    const root = screen.getByTestId('room-table');
    expect(root.props.onStartShouldSetResponderCapture()).toBe(false);
    expect(onActivity).toHaveBeenCalledTimes(1);
  });
});
