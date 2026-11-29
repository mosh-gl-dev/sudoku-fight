import type {
  MyRoom,
  PublicRoomCard,
  PublicRoomsResponse,
  RoomsProblem,
  RoomsResult,
  RoomTicket,
  VisitedRoom,
} from '@sudoku-fight/protocol';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ROOMS_UI } from '../../../../config/rooms';
import { myRoomOf, publicCardOf, ticketOf } from '../../../../net/testing/fakeRooms';
import { type Setup, setUp, wait } from '../../../game/connection/testing/setup';
import { RoomsTabScreen, type RoomsTabScreenProps } from '../RoomsTabScreen';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../../../services/feedback', () => ({ cue: jest.fn() }));

/**
 * M27 (the Rooms tab) and M28 (a card): rooms spec 10 [R19, R22–R25, R57, R64]; stage 20, board rooms-4-tab.png.
 * The header and its pair; the visited block in the tab (enterable only, the 48 dp line, folded while searching);
 * the search (a code's suggestion; none for six digits), chips and toggles; the cards (open, playing, full, gated,
 * together; 120 dp; seat shapes); the states (loading, error, offline, empty with no gold, locked, filter-empty,
 * search-empty); the refresh every 10 s only while live, in place with the pill; paging; "הצטרף" → table; the
 * refusals (a Toast, the not-eligible sheet, the email sheet, the one-place question).
 */

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;
/** What a screen reader skips (the pill, the small table's seats) is still on the screen. */
const HIDDEN = { includeHiddenElements: true } as const;

let env: Setup;
beforeEach(async () => {
  env = await setUp('he');
});
afterEach(() => {
  jest.useRealTimers();
  env.restore();
});

const ok = <T,>(value: T): RoomsResult<T> => ({ ok: true, value });
const page = (rooms: PublicRoomCard[], o: Partial<PublicRoomsResponse> = {}): PublicRoomsResponse => ({
  rooms,
  nextCursor: null,
  total: rooms.length,
  ...o,
});
const dana = { name: 'Dana', avatarId: 'av00' as const, country: null };
const vrow = (id: string, state: VisitedRoom['state']): VisitedRoom => ({
  roomId: id,
  owner: dana,
  state,
  members: state === 'closed' ? null : 2,
  maxMembers: 4,
  via: 'code',
  lastVisitAt: 1,
});

const CARDS = [
  publicCardOf({ roomId: 'r-open', name: 'Lior.K', playedTogether: true }),
  publicCardOf({ roomId: 'r-play', name: 'Zoe.Q', state: 'playing', phase: 'playing' }),
  publicCardOf({ roomId: 'r-full', name: 'Kofi', state: 'full', members: 4 }),
  publicCardOf({
    roomId: 'r-gate',
    name: 'Aiko',
    state: 'gated',
    gate: [{ gameType: 'fast', min: 1400, max: null }],
    refusal: { gameType: 'fast', min: 1400, max: null, rating: 1342, more: 0 },
  }),
];

function props(o: Partial<RoomsTabScreenProps> = {}): RoomsTabScreenProps {
  return {
    loadMine: jest.fn(async () => ok<MyRoom | null>(myRoomOf())),
    inMine: null,
    loadVisited: jest.fn(async () => ok<VisitedRoom[]>([vrow('v1', 'open'), vrow('v2', 'closed')])),
    removeVisited: jest.fn(async () => ok(undefined)),
    loadList: jest.fn(async () => ok(page(CARDS))),
    joinPublic: jest.fn(async () => ok<RoomTicket>(ticketOf())),
    joinVisited: jest.fn(async () => ok<RoomTicket>(ticketOf())),
    joinCode: jest.fn(async () => ok<RoomTicket>(ticketOf())),
    appLanguage: 'he',
    offline: false,
    live: true,
    onEnterMine: jest.fn(),
    onJoinWithCode: jest.fn(),
    onJoined: jest.fn(),
    onOpenPublic: jest.fn(),
    onPlayRanked: jest.fn(),
    onVerifyEmail: jest.fn(),
    onTab: jest.fn(),
    toast: jest.fn(),
    ...o,
  };
}

async function show(o: Partial<RoomsTabScreenProps> = {}) {
  const p = props(o);
  const out = await render(<RoomsTabScreen {...p} />);
  await wait(0);
  return {
    p,
    rerender: (next: Partial<RoomsTabScreenProps>) => out.rerender(<RoomsTabScreen {...p} {...next} />),
  };
}

const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id));
  await wait(0);
};

describe('M27 the header and the visited block', () => {
  it('"חדרים", my room’s line, "כנס לחדר" and "הצטרף עם קוד"', async () => {
    const { p } = await show();
    expect(screen.getByText('חדרים')).toBeTruthy();
    expect(screen.getByTestId('rooms-tab-mine')).toHaveTextContent('החדר שלך סגור');
    await press('rooms-tab-enter');
    await press('rooms-tab-join-code');
    expect(p.onEnterMine).toHaveBeenCalled();
    expect(p.onJoinWithCode).toHaveBeenCalled();
  });

  it('my room open and public, from the store while I am in it', async () => {
    await show({ inMine: { members: 3, visibility: 'public' } });
    expect(screen.getByTestId('rooms-tab-mine')).toHaveTextContent(`פתוח · ציבורי · ${iso('3')} בפנים`);
  });

  it('only rooms I can enter; "הצג הכל (N)" with all of them', async () => {
    await show();
    expect(screen.getByTestId('rooms-tab-visited-row-v1')).toBeTruthy();
    expect(screen.queryByTestId('rooms-tab-visited-row-v2')).toBeNull();
    expect(screen.getByTestId('rooms-tab-visited-all')).toHaveTextContent(`הצג הכל (${iso('2')})`);
  });

  it('all of them closed: the one 48 dp line; it opens them all', async () => {
    await show({
      loadVisited: async () =>
        ok([vrow('a', 'closed'), vrow('b', 'closed'), vrow('c', 'closed'), vrow('d', 'closed')]),
    });
    const line = screen.getByTestId('rooms-tab-visited-closed-line');
    expect(StyleSheet.flatten(line.props.style)).toMatchObject({
      minHeight: ROOMS_UI.visitedClosedLineHeight,
    });
    expect(line).toHaveTextContent(`4 חדרים שהייתי בהם · סגורים כרגע`, { exact: false });
    await press('rooms-tab-visited-closed-line');
    expect(screen.getByTestId('rooms-tab-visited-sheet')).toBeTruthy();
  });

  it('D202: an open room gated for me is a dimmed row with "דרוש מהיר 1250+"; its tap opens the not-eligible sheet', async () => {
    const gate = { gameType: 'fast' as const, min: 1250, max: null, rating: 1180, more: 0 };
    const { p } = await show({
      loadVisited: async () => ok([{ ...vrow('g', 'gated'), via: 'list' as const, gate }]),
    });
    // Never "סגור כרגע" for it: no folded line, the row with the requirement in the list card's words.
    expect(screen.queryByTestId('rooms-tab-visited-closed-line')).toBeNull();
    expect(screen.queryByText('סגור כרגע', { exact: false })).toBeNull();
    expect(screen.getByTestId('rooms-tab-visited-row-g-reason')).toHaveTextContent(
      `דרוש מהיר ${iso('1250+')}`,
    );
    expect(screen.queryByText('כנס')).toBeNull();
    await press('rooms-tab-visited-row-g-tap');
    const sheet = screen.getByTestId('rooms-tab-not-eligible');
    expect(within(sheet).getByText('החדר של ⁨Dana⁩')).toBeTruthy();
    expect(within(sheet).getByTestId('rooms-tab-not-eligible-gap')).toHaveTextContent(
      `שלך ${iso('1180')} · חסרות 70 נקודות`,
      { exact: false },
    );
    expect(p.joinVisited).not.toHaveBeenCalled();
    expect(p.toast).not.toHaveBeenCalled();
  });

  it('D202: a gated row’s sheet names the room’s other limits, as the card’s does, and keeps its title on the way out', async () => {
    const gate = { gameType: 'fast' as const, min: 1250, max: null, rating: 1180, more: 1 };
    const limits = [
      { gameType: 'fast' as const, min: 1250, max: null },
      { gameType: 'hard' as const, min: null, max: 1500 },
    ];
    await show({
      loadVisited: async () => ok([{ ...vrow('g', 'gated'), via: 'list' as const, gate, limits }]),
    });
    expect(screen.getByTestId('rooms-tab-visited-row-g-reason')).toHaveTextContent(
      `דרוש מהיר ${iso('1250+')} ועוד ${iso('1')}`,
    );
    await press('rooms-tab-visited-row-g-tap');
    const sheet = screen.getByTestId('rooms-tab-not-eligible');
    // The failed category is the gap row; the other one ("ועוד 1") is named under it.
    expect(within(sheet).getByText(`קשה עד ${iso('1500')}`)).toBeTruthy();
    // Closing: the sheet slides away still titled "החדר של Dana", with its gap (no jump to the bare sheet's).
    // (No timer is run: the exit has only begun.)
    await fireEvent.press(screen.getByTestId('rooms-tab-not-eligible-ok'));
    const leaving = screen.getByTestId('rooms-tab-not-eligible');
    expect(within(leaving).getByText('החדר של ⁨Dana⁩')).toBeTruthy();
    expect(within(leaving).getByTestId('rooms-tab-not-eligible-gap')).toBeTruthy();
    expect(within(leaving).queryByText('שער הדירוג')).toBeNull();
    await wait(600);
    expect(screen.queryByTestId('rooms-tab-not-eligible-gap')).toBeNull();
  });

  it('D202: from "הצג הכל", a gated row’s sheet opens once that sheet has left the screen', async () => {
    const gate = { gameType: 'fast' as const, min: 1250, max: null, rating: 1180, more: 0 };
    await show({
      loadVisited: async () =>
        ok([vrow('a', 'open'), vrow('b', 'open'), vrow('c', 'open'), { ...vrow('g', 'gated'), gate }]),
    });
    // Three rooms I can enter fill the block: the gated one is behind "הצג הכל".
    expect(screen.queryByTestId('rooms-tab-visited-row-g')).toBeNull();
    await press('rooms-tab-visited-all');
    await wait(400);
    await press('rooms-tab-visited-row-g-tap');
    await wait(600);
    expect(screen.queryByTestId('rooms-tab-visited-sheet')).toBeNull();
    expect(screen.getByTestId('rooms-tab-not-eligible-gap')).toHaveTextContent(`שלך ${iso('1180')}`, {
      exact: false,
    });
  });

  it('D202: a full room is a dimmed row too (a Toast on its tap); closed ones only behind "הצג הכל"', async () => {
    const { p } = await show({
      loadVisited: async () => ok([vrow('f', 'full'), vrow('x', 'closed'), vrow('y', 'closed')]),
    });
    expect(screen.queryByTestId('rooms-tab-visited-closed-line')).toBeNull();
    expect(screen.getByTestId('rooms-tab-visited-row-f')).toBeTruthy();
    expect(screen.queryByTestId('rooms-tab-visited-row-x')).toBeNull();
    expect(screen.getByTestId('rooms-tab-visited-all')).toHaveTextContent(`הצג הכל (${iso('3')})`);
    await press('rooms-tab-visited-row-f-tap');
    expect(p.toast).toHaveBeenCalledWith('החדר מלא כרגע.', 'users');
    expect(p.joinVisited).not.toHaveBeenCalled();
  });

  it('no visited rooms: nothing at all', async () => {
    await show({ loadVisited: async () => ok([]) });
    expect(screen.queryByTestId('rooms-tab-visited')).toBeNull();
    expect(screen.queryByText('חדרים שהייתי בהם')).toBeNull();
  });

  it('a visited row enters; the table opens', async () => {
    const { p } = await show();
    await press('rooms-tab-visited-row-v1-tap');
    expect(p.joinVisited).toHaveBeenCalledWith('v1', undefined);
    expect(p.onJoined).toHaveBeenCalled();
  });
});

describe('M27 the search, the chips and the toggles', () => {
  it('a name: debounced, then the list asked with q and rooms_search; the visited block folds away', async () => {
    jest.useFakeTimers();
    const { p } = await show();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('rooms-tab-search'), 'Li');
    });
    expect(p.loadList).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(ROOMS_UI.searchDebounceMs);
    });
    expect(p.loadList).toHaveBeenLastCalledWith({ q: 'Li' }, 'search');
    expect(screen.queryByTestId('rooms-tab-visited')).toBeNull();
  });

  it('one character: "מקלידים לפחות" and no call', async () => {
    jest.useFakeTimers();
    const { p } = await show();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('rooms-tab-search'), 'L');
      jest.advanceTimersByTime(ROOMS_UI.searchDebounceMs);
    });
    expect(screen.getByTestId('rooms-tab-search-short')).toBeTruthy();
    expect(p.loadList).toHaveBeenCalledTimes(1);
  });

  it('a code: "הצטרף עם הקוד" above the names, left to right; six digits: none', async () => {
    const { p } = await show();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('rooms-tab-search'), 'k7m4qx');
    });
    await wait(0);
    expect(screen.getByTestId('rooms-tab-code-suggest')).toHaveTextContent(
      `הצטרף עם הקוד ${iso('K7M 4QX')}`,
      {
        exact: false,
      },
    );
    await press('rooms-tab-code-suggest');
    expect(p.joinCode).toHaveBeenCalledWith('K7M4QX', undefined);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('rooms-tab-search'), '123456');
    });
    expect(screen.queryByTestId('rooms-tab-code-suggest')).toBeNull();
  });

  it('chips and toggles make the query ("השפה שלי" = the app language)', async () => {
    const { p } = await show({ appLanguage: 'pt-BR' });
    await press('rooms-tab-type-hard');
    await press('rooms-tab-joinable');
    await press('rooms-tab-my-language');
    expect(p.loadList).toHaveBeenLastCalledWith({ type: 'hard', joinable: true, lang: 'pt-BR' }, undefined);
    expect(screen.getByTestId('rooms-tab-type-hard')).toHaveProp('accessibilityState', { checked: true });
  });
});

describe('M28 the cards', () => {
  it('the first page reports rooms_list; open and playing join, full and gated are dimmed', async () => {
    const { p } = await show();
    expect(p.loadList).toHaveBeenCalledWith({}, 'list');
    expect(screen.getByTestId('room-card-r-open-join', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('room-card-r-play-join', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('room-card-r-full-join', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('room-card-r-gate-join', HIDDEN)).toBeNull();
    expect(screen.getByTestId('room-card-r-gate-reason')).toHaveTextContent(`דרוש מהיר ${iso('1400+')}`);
    expect(screen.getByTestId('room-card-r-open-together')).toBeTruthy();
  });

  it('120 dp, three lines, the seats as shapes in seat order (taken filled, free outlined), one sentence', async () => {
    await show();
    const card = screen.getByTestId('room-card-r-open');
    expect(StyleSheet.flatten(card.props.style)).toMatchObject({ minHeight: 120 });
    expect(screen.getByTestId('room-card-r-open-table-seat-0-taken', HIDDEN)).toHaveTextContent('●');
    expect(screen.getByTestId('room-card-r-open-table-seat-1-taken', HIDDEN)).toHaveTextContent('▲');
    expect(screen.getByTestId('room-card-r-open-table-seat-2-free', HIDDEN)).toHaveTextContent('□');
    expect(screen.getByTestId('room-card-r-open-table-seat-3-free', HIDDEN)).toHaveTextContent('◇');
    expect(card.props.accessibilityLabel).toContain(`${iso('2')} מתוך ${iso('4')}`);
    expect(card.props.accessibilityLabel).toContain('שיחקתם יחד');
  });

  it('10.3: the owner’s flag beside the title (silent: the card’s sentence is what is heard); none without a country', async () => {
    const israeli = publicCardOf({ roomId: 'r-il', name: 'Noa' });
    const card: PublicRoomCard = { ...israeli, owner: { ...israeli.owner, country: 'IL' } };
    await show({ loadList: jest.fn(async () => ok(page([card, CARDS[1]!]))) });
    const flag = within(screen.getByTestId('room-card-r-il')).getByTestId('flag-IL', HIDDEN);
    expect(flag).toHaveTextContent('🇮🇱');
    expect(flag.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(within(screen.getByTestId('room-card-r-play')).queryByTestId(/^flag-/, HIDDEN)).toBeNull();
  });

  it('"הצטרף": in, the table opens', async () => {
    const { p } = await show();
    await press('room-card-r-open');
    expect(p.joinPublic).toHaveBeenCalledWith('r-open', undefined);
    expect(p.onJoined).toHaveBeenCalled();
  });

  it('a full card: the Toast; a gated card: the not-eligible sheet with the gap', async () => {
    const { p } = await show();
    await press('room-card-r-full');
    expect(p.toast).toHaveBeenCalledWith('החדר מלא כרגע.', 'users');
    await press('room-card-r-gate');
    const sheet = screen.getByTestId('rooms-tab-not-eligible');
    expect(within(sheet).getByTestId('rooms-tab-not-eligible-gap')).toHaveTextContent(
      `שלך ${iso('1342')} · חסרות 58 נקודות`,
      { exact: false },
    );
    expect(p.joinPublic).not.toHaveBeenCalled();
  });
});

describe('M27 refusals of "הצטרף" (8.6, DEC-11)', () => {
  const refuse = (problem: RoomsProblem) =>
    jest.fn(async () => ({ ok: false, problem }) as RoomsResult<RoomTicket>);

  it('a Toast with the reason’s mark; full or gone: the list is read again', async () => {
    const { p } = await show({ joinPublic: refuse({ code: 'roomFull' }) });
    const calls = (p.loadList as jest.Mock).mock.calls.length;
    await press('room-card-r-open');
    expect(p.toast).toHaveBeenCalledWith(expect.stringContaining('החדר מלא'), 'users');
    expect((p.loadList as jest.Mock).mock.calls.length).toBe(calls + 1);
    expect(p.onJoined).not.toHaveBeenCalled();
  });

  it('the level: "כדי להצטרף מהרשימה צריך רמה 2."', async () => {
    const { p } = await show({ joinPublic: refuse({ code: 'levelTooLow', need: { level: 2 } }) });
    await press('room-card-r-open');
    expect(p.toast).toHaveBeenCalledWith(`כדי להצטרף מהרשימה צריך רמה ${iso('2')}.`, 'lock');
  });

  it('the gate refused by the server: the sheet; "הצטרף עם קוד" from it', async () => {
    const gate = { gameType: 'normal' as const, min: null, max: 1300, rating: 1350, more: 0 };
    const { p } = await show({ joinPublic: refuse({ code: 'gateRefused', gate }) });
    await press('room-card-r-open');
    expect(screen.getByTestId('rooms-tab-not-eligible-gap')).toHaveTextContent(`50 נקודות מעל`, {
      exact: false,
    });
    await press('rooms-tab-not-eligible-code');
    expect(p.onJoinWithCode).toHaveBeenCalled();
  });

  it('no verified email: its sheet, "אמת עכשיו"', async () => {
    const { p } = await show({ joinPublic: refuse({ code: 'emailNotVerified' }) });
    await press('room-card-r-open');
    await press('rooms-tab-email-verify');
    expect(p.onVerifyEmail).toHaveBeenCalled();
  });

  it('inRoom: asked first; "עבור לחדר" sends it again with leaveRoom', async () => {
    const joinPublic = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, problem: { code: 'inRoom', place: { kind: 'queue' } } })
      .mockResolvedValueOnce({ ok: true, value: ticketOf() });
    const { p } = await show({ joinPublic });
    await press('room-card-r-open');
    await wait(400);
    await fireEvent.press(screen.getByText('עבור לחדר'));
    await wait(400);
    expect(joinPublic).toHaveBeenLastCalledWith('r-open', { leaveRoom: true });
    expect(p.onJoined).toHaveBeenCalled();
  });
});

describe('M27 the states', () => {
  it('loading: skeletons; error: "נסה שוב" reads again', async () => {
    let answer: (v: RoomsResult<PublicRoomsResponse>) => void = () => undefined;
    const loadList = jest.fn(() => new Promise<RoomsResult<PublicRoomsResponse>>((r) => (answer = r)));
    await show({ loadList });
    expect(screen.getByTestId('rooms-tab-loading')).toBeTruthy();
    await act(async () => answer({ ok: false, problem: { code: 'network' } }));
    expect(screen.getByTestId('rooms-tab-error')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('rooms-tab-retry'));
    expect(loadList).toHaveBeenCalledTimes(2);
  });

  it('offline: "חדרים זמינים כשיש חיבור", no call', async () => {
    const { p } = await show({ offline: true });
    expect(screen.getByTestId('rooms-tab-offline')).toHaveTextContent('חדרים זמינים כשיש חיבור.', {
      exact: false,
    });
    expect(p.loadList).not.toHaveBeenCalled();
  });

  it('empty: no gold; "פתח את החדר שלך לציבור" (slate) and "שחק מדורג"', async () => {
    const { p } = await show({ loadList: async () => ok(page([])) });
    expect(screen.getByTestId('rooms-tab-empty')).toHaveTextContent('אין חדרים פתוחים כרגע.', {
      exact: false,
    });
    await press('rooms-tab-open-public');
    await press('rooms-tab-play-ranked');
    expect(p.onOpenPublic).toHaveBeenCalled();
    expect(p.onPlayRanked).toHaveBeenCalled();
  });

  it('empty under the level: the locked "נפתח ברמה 3"', async () => {
    await show({
      loadList: async () => ok(page([])),
      loadMine: async () =>
        ok(
          myRoomOf({
            publicCheck: { ok: false, missing: 'level', xp: 420, needXp: 600, level: 2, needLevel: 3 },
          }),
        ),
    });
    await wait(0);
    expect(screen.getByTestId('rooms-tab-open-public')).toHaveTextContent(`נפתח ברמה ${iso('3')}`, {
      exact: false,
    });
  });

  it('the filter emptied the list: its own state, "נקה סינון"', async () => {
    const loadList = jest.fn(async (q: { type?: string }) => ok(page(q.type ? [] : CARDS)));
    await show({ loadList });
    await press('rooms-tab-type-hard');
    expect(screen.getByTestId('rooms-tab-filter-empty')).toHaveTextContent('4 חדרים פתוחים בלי הסינון', {
      exact: false,
    });
    await press('rooms-tab-clear-filter');
    expect(screen.getByTestId('room-card-r-open')).toBeTruthy();
  });
});

describe('M27 the refresh (10.5, DEC-16, DEC-36)', () => {
  it('every 10 s while live: in place, the pill counts the new; its tap shows them', async () => {
    jest.useFakeTimers();
    const loadList = jest.fn(async () => ok(page(CARDS)));
    const { rerender } = await show({ loadList });
    loadList.mockImplementation(async () =>
      ok(page([publicCardOf({ roomId: 'r-new', name: 'Nico' }), ...CARDS.slice(0, 3)])),
    );
    await act(async () => {
      jest.advanceTimersByTime(ROOMS_UI.listRefreshMs);
    });
    expect(loadList).toHaveBeenLastCalledWith({ limit: 20 }, undefined);
    expect(screen.queryByTestId('room-card-r-new')).toBeNull();
    expect(screen.queryByTestId('room-card-r-gate')).toBeNull();
    expect(screen.getByTestId('rooms-tab-new')).toHaveTextContent('חדר חדש אחד');
    await act(async () => {
      fireEvent.press(screen.getByTestId('rooms-tab-new'));
    });
    expect(screen.getByTestId('room-card-r-new')).toBeTruthy();
    // Not live (another screen in front, or the app in the background): no more reads.
    const calls = loadList.mock.calls.length;
    await act(async () => rerender({ loadList, live: false }));
    await act(async () => {
      jest.advanceTimersByTime(ROOMS_UI.listRefreshMs * 3);
    });
    expect(loadList.mock.calls.length).toBe(calls);
    // In front again: the list at once, reported as an opening (rooms_list).
    await act(async () => rerender({ loadList, live: true }));
    expect(loadList).toHaveBeenLastCalledWith({ limit: 20 }, 'list');
  });

  it('the next page with the cursor at the list’s end', async () => {
    const loadList = jest
      .fn()
      .mockResolvedValueOnce(ok(page(CARDS.slice(0, 2), { nextCursor: 'c2', total: 4 })))
      .mockResolvedValue(ok(page(CARDS.slice(2), { total: 4 })));
    await show({ loadList });
    await act(async () => {
      screen.getByTestId('rooms-tab-list').props.onEndReached();
    });
    await wait(0);
    expect(loadList).toHaveBeenLastCalledWith({ cursor: 'c2' }, undefined);
    expect(screen.getByTestId('room-card-r-gate')).toBeTruthy();
    expect(screen.getByTestId('rooms-tab-end')).toBeTruthy();
  });

  it('a refresh while a page is read: the page still lands, its skeleton goes; cut refresh drops no card', async () => {
    jest.useFakeTimers();
    let pageAnswer!: (r: RoomsResult<PublicRoomsResponse>) => void;
    const loadList = jest.fn(async (q: { cursor?: string }): Promise<RoomsResult<PublicRoomsResponse>> =>
      q.cursor !== undefined
        ? new Promise((r) => (pageAnswer = r))
        : ok(page(CARDS.slice(0, 2), { nextCursor: 'c2', total: 4 })),
    );
    await show({ loadList });
    await act(async () => {
      screen.getByTestId('rooms-tab-list').props.onEndReached();
    });
    expect(screen.getByTestId('rooms-tab-more')).toBeTruthy();
    // The 10 s refresh answers first (a cut answer: only the first card, more behind it).
    loadList.mockImplementationOnce(async () => ok(page(CARDS.slice(0, 1), { nextCursor: 'c1', total: 4 })));
    await act(async () => {
      jest.advanceTimersByTime(ROOMS_UI.listRefreshMs);
    });
    expect(screen.getByTestId('room-card-r-play')).toBeTruthy();
    await act(async () => pageAnswer(ok(page(CARDS.slice(2), { total: 4 }))));
    expect(screen.queryByTestId('rooms-tab-more')).toBeNull();
    expect(screen.getByTestId('room-card-r-gate')).toBeTruthy();
    expect(screen.getByTestId('rooms-tab-end')).toBeTruthy();
  });

  it('the pill’s list comes with its own next page', async () => {
    jest.useFakeTimers();
    const loadList = jest.fn(async () => ok(page(CARDS.slice(0, 2), { nextCursor: 'c2', total: 4 })));
    await show({ loadList });
    loadList.mockImplementation(async () =>
      ok(
        page([publicCardOf({ roomId: 'r-new', name: 'Nico' }), CARDS[0]!], { nextCursor: 'c-new', total: 5 }),
      ),
    );
    await act(async () => {
      jest.advanceTimersByTime(ROOMS_UI.listRefreshMs);
    });
    // Cut: r-play is not in the answer, and stays.
    expect(screen.getByTestId('room-card-r-play')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByTestId('rooms-tab-new'));
    });
    expect(screen.getByTestId('room-card-r-new')).toBeTruthy();
    await act(async () => {
      screen.getByTestId('rooms-tab-list').props.onEndReached();
    });
    expect(loadList).toHaveBeenLastCalledWith({ cursor: 'c-new' }, undefined);
  });
});
