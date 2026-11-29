// First: expo-router's testing library swaps Reanimated for its old mock (no useReducedMotion), unless the real
// module is already in place as the mock (see the jest.mock below).
import 'react-native-reanimated';
import type { MyRoom } from '@sudoku-fight/protocol';
import { act, fireEvent, screen, waitFor, within } from 'expo-router/testing-library';
import { StyleSheet, Text } from 'react-native';

import type { AccountFetch } from '../../../api/accountApi';
import { initAuth, setAuthDeps } from '../../../auth/authStore';
import { installSignedInPlayer } from '../../../auth/testing/testAuth';
import { openPracticeRepo } from '../../../game/practiceRepo';
import { practiceStorageOrNull } from '../../../game/storage';
import { memoryDb } from '../../../game/testing/sqlJsDb';
import i18n from '../../../i18n';
import { setRoomsFetch } from '../../../net/roomsHttpDevice';
import { forgetProgress } from '../../../progress/progressStore';
import { usePracticeHistory } from '../../../state/practiceHistory';
import { useProfile } from '../../../state/profile';
import { renderApp } from '../../home/testing/homeTesting';
import { usePracticeStats } from '../../home/practiceStats';
import type { RoomsT } from '../roomsModel';
import { myRoomLineOf } from '../MyRoomButton';

type Mocks = typeof import('../../home/testing/nativeMocks');

jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated'));
jest.mock(
  '../../../game/storage',
  () => jest.requireActual<Mocks>('../../home/testing/nativeMocks').practiceStorage,
);
jest.mock('../../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('expo-audio', () => jest.requireActual<Mocks>('../../home/testing/nativeMocks').expoAudio);
jest.mock('expo-haptics', () => jest.requireActual<Mocks>('../../home/testing/nativeMocks').expoHaptics);

/**
 * M9 (rooms spec 19.5, 11.2 [R20], 20.3): Home's "החדר שלי", half of the row it shares with "עוד סיבוב": a door,
 * the title, and its state from GET /v1/rooms/mine ("סגור · הקש כדי לפתוח", or "פתוח · ⁦2⁩ בפנים"); a tap
 * enters my room as "כנס לחדר" does. (New Game's "כנס לחדר": screens/home/__tests__/ModesAndGameType.test.tsx.)
 */

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;

const ROUTES = { 'room/index': () => <Text testID="stub-table">table</Text> };

/** GET /v1/rooms/mine answers this. */
function mineAnswers(room: MyRoom | null): jest.Mock {
  const calls = jest.fn();
  const fetch: AccountFetch = async (url) => {
    calls(url);
    return {
      status: 200,
      headers: { get: () => null },
      text: async () => JSON.stringify({ room }),
    };
  };
  setRoomsFetch(fetch);
  return calls;
}

beforeEach(async () => {
  const repo = await openPracticeRepo(await memoryDb());
  jest.mocked(practiceStorageOrNull).mockImplementation(async () => repo);
  usePracticeHistory.setState({ recent: [], status: 'idle' });
  usePracticeStats.setState({ gamesPlayed: null, winRate: null, streak: null });
  useProfile.setState({ name: null, avatarId: 'av00', country: 'US', lastPlay: null, botLevel: null });
  await i18n.changeLanguage('he');
});
afterEach(() => {
  setRoomsFetch(null);
  setAuthDeps(null);
  forgetProgress();
});

describe('M9 "החדר שלי": its line', () => {
  const t = () => i18n.getFixedT('he', 'rooms') as unknown as RoomsT;
  const mine = (o: Partial<MyRoom> = {}): MyRoom => ({
    code: 'K7M4QX',
    gameType: 'normal',
    open: false,
    members: 0,
    maxMembers: 4,
    rotations: { left: 3, max: 3, nextAt: null },
    visibility: 'private',
    gate: {},
    settledOnly: false,
    language: null,
    publicCheck: { ok: false, missing: 'switchOff', xp: 0, needXp: 600, level: 1, needLevel: 3 },
    ...o,
  });

  it('closed: "סגור · הקש כדי לפתוח"; open: "פתוח · ⁦2⁩ בפנים", the count isolated; unknown yet: "הקש כדי להיכנס"', () => {
    expect(myRoomLineOf(t(), null)).toBe('סגור · הקש כדי לפתוח');
    expect(myRoomLineOf(t(), mine())).toBe('סגור · הקש כדי לפתוח');
    expect(myRoomLineOf(t(), mine({ open: true, members: 2 }))).toBe(`פתוח · ${iso('2')} בפנים`);
    expect(myRoomLineOf(t(), undefined)).toBe('הקש כדי להיכנס');
  });
});

describe('M9 Home: "עוד סיבוב" and "החדר שלי" share one row', () => {
  it('half and half beside "עוד סיבוב"; closed, then open; a tap enters my room (/room?enter=mine)', async () => {
    useProfile.setState({ lastPlay: { mode: 'solo', gameType: 'hard' } });
    await installSignedInPlayer({ displayName: 'MosheG', avatarId: 'sun', country: 'IL' });
    await initAuth();
    const calls = mineAnswers(null);
    const app = await renderApp('/', ROUTES);
    const mine = await screen.findByTestId('home-my-room');
    await waitFor(() => expect(mine).toHaveTextContent(/סגור · הקש כדי לפתוח/));
    expect(calls.mock.calls[0]![0]).toMatch(/\/v1\/rooms\/mine$/);
    expect(mine).toHaveTextContent(/החדר שלי/);
    // One row, two halves (rooms spec 20.3): each takes half of it.
    expect(screen.getByTestId('play-again')).toBeOnTheScreen();
    expect(StyleSheet.flatten(mine.props.style)).toMatchObject({ flex: 1 });
    // T10: both halves in the compact layout (a column, no chevron), so their words are not cut to "החדר / שלי".
    for (const half of [mine, screen.getByTestId('play-again')]) {
      expect(StyleSheet.flatten(half.props.style)).toMatchObject({ flexDirection: 'column' });
      expect(within(half).queryByTestId('icon-chevronForward', { includeHiddenElements: true })).toBeNull();
    }
    await act(async () => fireEvent.press(mine));
    expect(app.pathname()).toBe('/room');
    expect(app.searchParams()).toEqual({ enter: 'mine' });
  });

  it('open: "פתוח · ⁦2⁩ בפנים"', async () => {
    await installSignedInPlayer({ displayName: 'MosheG', avatarId: 'sun', country: 'IL' });
    await initAuth();
    mineAnswers({
      code: 'K7M4QX',
      gameType: 'fast',
      open: true,
      members: 2,
      maxMembers: 4,
      rotations: { left: 3, max: 3, nextAt: null },
      visibility: 'private',
      gate: {},
      settledOnly: false,
      language: null,
      publicCheck: { ok: false, missing: 'switchOff', xp: 0, needXp: 600, level: 1, needLevel: 3 },
    });
    await renderApp('/', ROUTES);
    const mine = await screen.findByTestId('home-my-room');
    await waitFor(() => expect(mine).toHaveTextContent(new RegExp(`פתוח · ${iso('2')} בפנים`)));
    // Alone (no "עוד סיבוב"), it takes the row: the full row's layout, with its chevron.
    expect(screen.queryByTestId('play-again')).toBeNull();
    expect(StyleSheet.flatten(mine.props.style)).toMatchObject({ flexDirection: 'row' });
    expect(within(mine).getByTestId('icon-chevronForward', { includeHiddenElements: true })).toBeTruthy();
  });

  it('speaks English: "My room"', async () => {
    await i18n.changeLanguage('en');
    await installSignedInPlayer({ displayName: 'MosheG', avatarId: 'sun', country: 'IL' });
    await initAuth();
    mineAnswers(null);
    await renderApp('/', ROUTES);
    const mine = await screen.findByTestId('home-my-room');
    await waitFor(() => expect(mine).toHaveTextContent(/My room/));
    await waitFor(() => expect(mine).toHaveTextContent(/Closed · tap to open/));
  });
});
