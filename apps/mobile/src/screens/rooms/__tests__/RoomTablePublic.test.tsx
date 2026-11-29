import { ROOM_RULES, type RoomStateMessage, roomViewOf, type RoomView } from '@sudoku-fight/protocol';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ROOMS_UI } from '../../../config/rooms';
import i18n from '../../../i18n';
import { DANA_ID, ME_ID, memberOf, roomStateOf } from '../../../net/testing/fakeRooms';
import { type Setup, setUp, wait } from '../../game/connection/testing/setup';
import type { RoomsT } from '../roomsModel';
import { RoomTableScreen, type RoomTableScreenProps } from '../RoomTableScreen';
import {
  bannerOf,
  idleSecondsLeft,
  ownerNoteOf,
  plateOf,
  playerSheetOf,
  publicNoticeTimerOf,
  seatLabelOf,
  seatsOf,
} from '../tableModel';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../../services/feedback', () => ({ cue: jest.fn() }));

/**
 * M31 (rooms spec 4 [R42, R43], 5.5 [R41], 17.5 [R62, R74]; stage 20, DEC-20–DEC-22): the table of a public room.
 * The sign's tag (globe "ציבורי" / lock "פרטי"); the globe beside a list guest's name in the owner's view only, and
 * the words in the sheet and the screen reader; "החדר שלך פתוח לציבור · הפוך לפרטי" once per entry, until closed or
 * 15 s; "עדיין כאן?" with its count and "אני כאן" (stillHere); the private notes and the reset note.
 */

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;
const NOW = 1_000_000;
const clock = { now: () => NOW };

let env: Setup;
let t: RoomsT;
beforeEach(async () => {
  env = await setUp('he');
  t = i18n.getFixedT('he', 'rooms') as unknown as RoomsT;
});
afterEach(() => {
  jest.useRealTimers();
  env.restore();
});

const viewOf = (o: Partial<RoomStateMessage> = {}): RoomView =>
  roomViewOf(
    roomStateOf({ ownerId: ME_ID, code: 'K7M4QX', serverTime: NOW, visibility: 'public', ...o }),
    NOW,
  );
const ownerView = viewOf({
  members: [memberOf(ME_ID, { role: 'owner', ready: true }), memberOf(DANA_ID, { via: 'list' })],
});

function props(o: Partial<RoomTableScreenProps> = {}): RoomTableScreenProps {
  return {
    view: ownerView,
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
    onMakePrivate: jest.fn(),
    onStillHere: jest.fn(),
    onOwnerNoteSeen: jest.fn(),
    publicLevel: 3,
    clock,
    ...o,
  };
}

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

describe('M31 the model', () => {
  it('the tag: globe "ציבורי", lock "פרטי"', () => {
    expect(plateOf(ownerView)).toMatchObject({ badge: 'public', badgeIcon: 'globe' });
    expect(plateOf(viewOf({ visibility: 'private' }))).toMatchObject({ badge: 'private', badgeIcon: 'lock' });
  });

  it('a list guest: the globe and "נכנס מהרשימה" in the owner’s view only', () => {
    const seat = seatsOf({ view: ownerView, connection: 'ok' }).find(
      (s) => s.kind === 'member' && s.member.id === DANA_ID,
    );
    expect(seat && seat.kind === 'member' && seat.fromList).toBe(true);
    expect(seatLabelOf(t, seat!)).toContain('נכנס מהרשימה');
    const guestSeesIt = viewOf({
      ownerId: DANA_ID,
      code: undefined,
      members: [memberOf(DANA_ID, { role: 'owner' }), memberOf(ME_ID), memberOf('avi', { via: 'list' })],
    });
    const other = seatsOf({ view: guestSeesIt, connection: 'ok' }).find(
      (s) => s.kind === 'member' && s.member.id === 'avi',
    );
    expect(other && other.kind === 'member' && other.fromList).toBe(false);
    expect(playerSheetOf(t, ownerView, ownerView.members[1]!).via).toBe('נכנס מהרשימה');
  });

  it('the public bar: the lowest priority, only for the owner of a public room', () => {
    const input = { view: ownerView, connection: 'ok' as const, serverNow: NOW, publicNotice: true };
    expect(bannerOf(t, input)).toMatchObject({ kind: 'public', action: 'הפוך לפרטי' });
    expect(bannerOf(t, { ...input, gameFailed: true })?.kind).toBe('gameFailed');
    expect(bannerOf(t, { ...input, connection: 'lost' })?.kind).toBe('lost');
    expect(bannerOf(t, { ...input, view: viewOf({ visibility: 'private' }) })).toBeNull();
    expect(bannerOf(t, { ...input, publicNotice: false })).toBeNull();
  });

  it('D203: the public bar’s 15 s count only while the table is in front', () => {
    const ms = ROOMS_UI.publicNoticeMs;
    expect(publicNoticeTimerOf({ shown: true, focused: true, ms })).toBe(15_000);
    // Behind the settings: no timer; not shown (closed, "הפוך לפרטי", or timed out): none either.
    expect(publicNoticeTimerOf({ shown: true, focused: false, ms })).toBeNull();
    expect(publicNoticeTimerOf({ shown: false, focused: true, ms })).toBeNull();
    expect(publicNoticeTimerOf({ shown: false, focused: false, ms })).toBeNull();
  });

  it('"עדיין כאן?": whole seconds left, never below 0; the notes’ words', () => {
    expect(idleSecondsLeft(NOW + 59_001, NOW)).toBe(60);
    expect(idleSecondsLeft(NOW - 5, NOW)).toBe(0);
    expect(ownerNoteOf(t, { kind: 'notice', notice: 'privateIdle' })).toEqual({
      title: 'החדר שלך פרטי עכשיו',
      body: 'החדר חזר להיות פרטי כי לא הייתה בו פעילות.',
    });
    expect(ownerNoteOf(t, { kind: 'reset', reset: 'level', level: 3 }).body).toBe(
      `כדי לפתוח אותו לציבור צריך רמה ${iso('3')}.`,
    );
    for (const n of ['privateBlocked', 'privateAdmin', 'privateSwitchOff'])
      expect(ownerNoteOf(t, { kind: 'notice', notice: n }).body).not.toContain('table.notice');
    for (const r of ['email', 'blocked'])
      expect(ownerNoteOf(t, { kind: 'reset', reset: r }).body).not.toContain('table.reset');
    // No level given: the rule's own (ROOM_RULES.publicLevel), never a number of its own.
    expect(ownerNoteOf(t, { kind: 'reset', reset: 'level' }).body).toBe(
      `כדי לפתוח אותו לציבור צריך רמה ${iso(String(ROOM_RULES.publicLevel))}.`,
    );
  });
});

describe('M31 the screen', () => {
  it('the public bar once per entry; "הפוך לפרטי"; gone after 15 s', async () => {
    jest.useFakeTimers();
    const { p, rerender } = await show();
    expect(screen.getByTestId('room-banner-public')).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(ROOMS_UI.publicNoticeMs);
    });
    expect(screen.queryByTestId('room-banner-public')).toBeNull();
    // Another roomState of the same entry: not again.
    await act(async () =>
      rerender({ view: viewOf({ members: [memberOf(ME_ID, { role: 'owner', ready: true })] }) }),
    );
    expect(screen.queryByTestId('room-banner-public')).toBeNull();
    void p;
  });

  it('D203: under the settings the bar waits; back on the table it stays its whole 15 s', async () => {
    jest.useFakeTimers();
    // The settings opened over the table at once (the Rooms tab's "פתח את החדר שלך לציבור"), and the room went
    // public there.
    const { rerender } = await show({ view: viewOf({ visibility: 'private' }), focused: false });
    await act(async () => rerender({ view: ownerView, focused: false }));
    await act(async () => {
      jest.advanceTimersByTime(ROOMS_UI.publicNoticeMs * 3);
    });
    // Back on the table: there, and for the whole 15 s.
    await act(async () => rerender({ view: ownerView, focused: true }));
    expect(screen.getByTestId('room-banner-public')).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(ROOMS_UI.publicNoticeMs - 1);
    });
    expect(screen.getByTestId('room-banner-public')).toBeTruthy();
    // The settings again, half way: the count stops; back, the whole 15 s again.
    await act(async () => rerender({ view: ownerView, focused: false }));
    await act(async () => {
      jest.advanceTimersByTime(ROOMS_UI.publicNoticeMs * 2);
    });
    await act(async () => rerender({ view: ownerView, focused: true }));
    await act(async () => {
      jest.advanceTimersByTime(ROOMS_UI.publicNoticeMs - 1);
    });
    expect(screen.getByTestId('room-banner-public')).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('room-banner-public')).toBeNull();
  });

  it('D203: "הפוך לפרטי" still ends it at once, on the table', async () => {
    const { p, rerender } = await show({ focused: false });
    await act(async () => rerender({ focused: true }));
    await fireEvent.press(screen.getByTestId('room-banner-public-action'));
    expect(p.onMakePrivate).toHaveBeenCalled();
    expect(screen.queryByTestId('room-banner-public')).toBeNull();
  });

  it('"הפוך לפרטי" and × close it', async () => {
    const { p } = await show();
    await fireEvent.press(screen.getByTestId('room-banner-public-action'));
    expect(p.onMakePrivate).toHaveBeenCalled();
    expect(screen.queryByTestId('room-banner-public')).toBeNull();
  });

  it('a guest never sees it', async () => {
    await show({
      view: viewOf({
        ownerId: DANA_ID,
        code: undefined,
        members: [memberOf(DANA_ID, { role: 'owner' }), memberOf(ME_ID)],
      }),
    });
    expect(screen.queryByTestId('room-banner-public')).toBeNull();
  });

  it('"עדיין כאן?": the seconds left and "אני כאן"', async () => {
    const { p } = await show({ idleCheck: { deadline: NOW + 60_000, seq: 1 } });
    await wait(400);
    expect(screen.getByText('עדיין כאן?')).toBeTruthy();
    expect(screen.getByText('בלי תשובה, החדר יחזור להיות פרטי בעוד 60 שניות.')).toBeTruthy();
    await fireEvent.press(screen.getByText('אני כאן'));
    expect(p.onStillHere).toHaveBeenCalled();
  });

  it('a note: the room turned private (once); the reset dialog', async () => {
    const { p, rerender } = await show({ ownerNote: { kind: 'notice', notice: 'privateIdle', seq: 2 } });
    await wait(400);
    expect(screen.getByText('החדר חזר להיות פרטי כי לא הייתה בו פעילות.')).toBeTruthy();
    await fireEvent.press(screen.getByText('הבנתי'));
    expect(p.onOwnerNoteSeen).toHaveBeenCalled();
    await act(async () => rerender({ ownerNote: { kind: 'reset', reset: 'email', seq: 3 } }));
    await wait(400);
    expect(screen.getByText('כדי לפתוח אותו לציבור צריך מייל מאומת.')).toBeTruthy();
  });
});
