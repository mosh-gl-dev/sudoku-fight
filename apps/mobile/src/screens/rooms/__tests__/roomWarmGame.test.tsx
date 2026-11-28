// First: expo-router's testing library swaps Reanimated for its old mock (no useReducedMotion), unless the real
// module is already in place as the mock (see the jest.mock below).
import 'react-native-reanimated';
import { INTERFERENCE_KINDS } from '@sudoku-fight/engine';
import { type Href, router } from 'expo-router';
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { createAudioPlayer } from 'expo-audio';
import { Text } from 'react-native';

import RoomTableRoute from '../../../../app/room/index';
import RoomSettingsRoute from '../../../../app/room/settings';
import { useGameStore } from '../../../game/gameStore';
import i18n from '../../../i18n';
import {
  DANA_ID,
  FakeRoomsServer,
  fakeRoomHost,
  flush,
  ME_ID,
  memberOf,
} from '../../../net/testing/fakeRooms';
import { CUES, GAME_CUES, preloadCues } from '../../../services/feedback';
import { sfx, type SoundId, voicesOf } from '../../../services/sfx';
import { setRoomStoreHost, useRoomStore } from '../../../state/roomStore';
import { useSettings } from '../../../state/settings';
import {
  GAME_WARM_DELAY_MS,
  hitWarmCues,
  loadGameCode,
  ROOM_COUNT_CUES,
  warmRoomGameSteps,
} from '../../match/warmGame';

/**
 * QA go-hold-long-on-joiner (APK 14, found in the 1.0.4 lobby): on the phone that joined a room right after the app
 * started, GO! with "מכינים את הלוח…" stayed ~2.1 s before the board; ~1.0 s in every later game. That phone never
 * passed the game type screen or a search, where a ranked game's first game is made ready (warmGame.ts, QA K2), so
 * its first game built the game screen's 13 sound players (each a stall of the UI thread with the JS thread
 * waiting) and loaded its code as the board was coming, under GO!. The room's table (app/room/index.tsx) makes
 * them while it waits and is in front, a step per idle moment, and stops at the count.
 */

type Mocks = typeof import('../../home/testing/nativeMocks');

jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated'));
jest.mock('../../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('expo-audio', () => jest.requireActual<Mocks>('../../home/testing/nativeMocks').expoAudio);
jest.mock('expo-haptics', () => jest.requireActual<Mocks>('../../home/testing/nativeMocks').expoHaptics);
// The game screen's code: when it is first required.
const mockGameCode = jest.fn();
jest.mock('../../game', () => {
  mockGameCode();
  return {};
});

jest.setTimeout(30_000);

const ROUTES = {
  index: () => <Text testID="stub-home">home</Text>,
  'room/index': RoomTableRoute,
  'room/settings': RoomSettingsRoute,
  game: () => <Text testID="stub-game">game</Text>,
};

const made = jest.mocked(createAudioPlayer);
const playersOf = (cues: readonly (keyof typeof CUES)[]) =>
  [...new Set(cues.map((c) => CUES[c].sound))]
    .filter((s): s is SoundId => s !== null)
    .reduce((n, id) => n + voicesOf(id), 0);
const HITS = hitWarmCues(INTERFERENCE_KINDS);
const ALL = playersOf([...GAME_CUES, ...ROOM_COUNT_CUES, ...HITS]);

let rooms: FakeRoomsServer;

/** renderRouter runs on Jest's fake timers: the warm-up's delay and its idle moments (setTimeout 0 in Jest). */
async function pass(ms: number) {
  for (let left = ms; left > 0; left -= 50)
    await act(async () => {
      jest.advanceTimersByTime(50);
      await flush(5);
    });
}

async function myRoomState(o: Parameters<FakeRoomsServer['connections'][number]['state']>[0] = {}) {
  await act(async () => {
    rooms.last!.state({
      ownerId: ME_ID,
      code: 'K7M4QX',
      members: [memberOf(ME_ID, { role: 'owner', ready: true }), memberOf(DANA_ID, { ready: true })],
      ...o,
    });
    await flush(5);
  });
}

async function atMyTable() {
  const app = renderRouter(ROUTES, { initialUrl: '/room?enter=mine' });
  await app;
  await act(async () => flush(10));
  await myRoomState();
  await waitFor(() => expect(screen.getByTestId('room-title')).toHaveTextContent('החדר של ⁨Me⁩'));
}

beforeEach(async () => {
  await i18n.changeLanguage('he');
  useSettings.setState({ reduceMotion: 'on', sound: true, haptics: false });
  rooms = new FakeRoomsServer();
  setRoomStoreHost(() => fakeRoomHost(rooms, { clock: { now: Date.now() } }).host);
  useRoomStore.getState().reset();
  useGameStore.setState({ startOnline: jest.fn() } as never);
  sfx.release();
  made.mockClear();
  mockGameCode.mockClear();
});
afterEach(() => {
  setRoomStoreHost(null);
  useRoomStore.getState().reset();
  sfx.release();
});

it('the waiting table makes the first game’s players and loads its code; the count makes nothing new', async () => {
  await atMyTable();
  // The game screen's players and code, then the count's two, then the interferences' (QA warp-standby-stalls:
  // no longer made in the board's first seconds). (The table's own cues may make one more.)
  await pass(GAME_WARM_DELAY_MS + 50 * (warmRoomGameSteps().length + 2));
  expect(made.mock.calls.length).toBeGreaterThanOrEqual(ALL);
  expect(mockGameCode).toHaveBeenCalledTimes(1);
  const before = made.mock.calls.length;
  // The game screen's own warm-up of the interferences' sounds, in the board's first seconds, finds them made.
  HITS.forEach((name) => preloadCues([name]));
  expect(made).toHaveBeenCalledTimes(before);
  // 3… 2… 1…: the count plays players already made.
  await myRoomState({ phase: 'starting', game: { startsAt: Date.now() + 3_000, players: [ME_ID, DANA_ID] } });
  await pass(1_000);
  expect(made).toHaveBeenCalledTimes(before);
});

it('only while the table waits in front: nothing under the settings, all of it back at the table', async () => {
  await atMyTable();
  // Covered at once by the settings: nothing is made while they are in front.
  await act(async () => router.push('/room/settings' as Href));
  await waitFor(() => expect(screen.getByTestId('room-settings-screen')).toBeTruthy());
  await pass(GAME_WARM_DELAY_MS + 1_000);
  expect(made).not.toHaveBeenCalled();
  // Back at the table: the warm-up runs (the game screen's code was loaded by the test above: a module once).
  await act(async () => router.back());
  await pass(GAME_WARM_DELAY_MS + 50 * (warmRoomGameSteps().length + 2));
  expect(made.mock.calls.length).toBeGreaterThanOrEqual(ALL);
});

it('the steps: the game screen’s sounds first, then its code, then the count’s two, then the interferences’', () => {
  const steps = warmRoomGameSteps();
  expect(steps).toHaveLength(GAME_CUES.length + 1 + ROOM_COUNT_CUES.length + HITS.length);
  expect(steps[GAME_CUES.length]).toBe(loadGameCode);
  // The interferences' last, one player each.
  steps.slice(0, GAME_CUES.length + 1 + ROOM_COUNT_CUES.length).forEach((step) => step());
  const before = made.mock.calls.length;
  steps.slice(-HITS.length).forEach((step, k) => {
    step();
    expect(made).toHaveBeenCalledTimes(before + playersOf(HITS.slice(0, k + 1)));
  });
});
