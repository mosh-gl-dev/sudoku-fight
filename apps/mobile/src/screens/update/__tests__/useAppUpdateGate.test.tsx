import { appTooOldBody } from '@sudoku-fight/protocol';
import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus, Keyboard } from 'react-native';

import { APP_UPDATE } from '../../../config/appUpdate';
import { useGameStore } from '../../../game/gameStore';
import type { AppIdentity } from '../../../net/appFetch';
import {
  type CheckFetch,
  type CheckResponse,
  reportAppTooOld,
  resetAppUpdate,
  useAppUpdate,
} from '../../../state/appUpdate';
import { type LiveGameSource, liveOnlineGame, silenceMusic, useAppUpdateGate } from '../useAppUpdateGate';

/**
 * The root layout's part of "the app is too old" (rooms spec §16.9; phase-0 plan tests 47 and 49): when the app
 * asks the game server about its version, that a verdict during an online game waits for the game's end, and
 * that whatever was going on is closed when the screen comes up.
 */

jest.mock('../../../services/analytics', () => ({ track: jest.fn() }));

const SERVER = 'https://game.example:443';
const ME: AppIdentity = { version: '1.2.0', platform: 'android' };
const VERDICT = { minVersion: '1.3.0', storeUrl: null, server: SERVER };

const answer = (status: number, body?: unknown): CheckResponse => ({
  status,
  text: async () => (body === undefined ? '' : JSON.stringify(body)),
});

/** An online session as the gate reads it, with the game store's close(). */
function session(over: Partial<LiveGameSource> & { status?: string; view?: string } = {}) {
  const state = { status: over.status ?? 'live', view: over.view ?? 'playing' };
  const fake = {
    hasGame: over.hasGame ?? true,
    getView: () => ({ status: state.view }),
    get online() {
      return { status: state.status, startsAt: over.online?.startsAt ?? null };
    },
    request: over.request ?? { kind: 'match' },
    queueKey: over.queueKey ?? null,
    close: jest.fn(),
  };
  return { fake, state };
}

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

let onChange: ((state: AppStateStatus) => void) | null = null;
const remove = jest.fn();
let fetch: jest.Mock<ReturnType<CheckFetch>, Parameters<CheckFetch>>;
let respond: () => Promise<CheckResponse>;
const appState = AppState as unknown as { currentState: unknown };
let savedAppState: unknown;

beforeEach(() => {
  jest.useFakeTimers();
  onChange = null;
  remove.mockClear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    onChange = handler as (state: AppStateStatus) => void;
    return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  savedAppState = appState.currentState;
  appState.currentState = 'active';
  respond = async () => answer(200);
  fetch = jest.fn<ReturnType<CheckFetch>, Parameters<CheckFetch>>(() => respond());
  resetAppUpdate({
    identity: () => ME,
    server: () => SERVER,
    fetch,
    track: jest.fn(),
    // The game store's own probe, as the file wires it at import.
    liveGame: () => liveOnlineGame(useGameStore.getState().online as LiveGameSource | null),
  });
  useGameStore.setState({ session: null, online: null, match: null, view: null, lastUpdate: null });
});

afterEach(() => {
  appState.currentState = savedAppState;
  jest.restoreAllMocks();
  jest.useRealTimers();
  useGameStore.setState({ session: null, online: null, match: null, view: null, lastUpdate: null });
  resetAppUpdate();
});

describe('liveOnlineGame', () => {
  const of = (over: Parameters<typeof session>[0]) => liveOnlineGame(session(over).fake);

  it('no session, or a closed one: no', () => {
    expect(liveOnlineGame(null)).toBe(false);
    expect(of({ status: 'closed' })).toBe(false);
    expect(of({ status: 'closed', hasGame: false, request: { kind: 'match' } })).toBe(false);
  });

  it('a game whose connection dropped (closed, lostConnection) is still played: its way back is open [R77]', () => {
    const closed = (closeReason: string, view = 'playing', hasGame = true) =>
      liveOnlineGame({
        hasGame,
        getView: () => ({ status: view }),
        online: { status: 'closed', closeReason },
        request: { kind: 'friends' },
        queueKey: null,
      });
    expect(closed('lostConnection')).toBe(true);
    expect(closed('lostConnection', 'over')).toBe(false);
    expect(closed('lostConnection', 'playing', false)).toBe(false);
    for (const reason of ['left', 'kicked', 'roomClosed', 'error']) expect(closed(reason)).toBe(false);
  });

  it('a game being played: yes, through a reconnection too; its results: no', () => {
    expect(of({ view: 'playing' })).toBe(true);
    expect(of({ view: 'playing', status: 'reconnecting' })).toBe(true);
    expect(of({ view: 'countdown' })).toBe(true);
    expect(of({ view: 'over' })).toBe(false);
  });

  it('before the board: a ranked match that was found, a ranked game joined again, a room whose host started', () => {
    expect(of({ hasGame: false, request: { kind: 'match' } })).toBe(true);
    expect(of({ hasGame: false, request: { kind: 'join' }, queueKey: 'normal-2p' })).toBe(true);
    expect(
      of({ hasGame: false, request: { kind: 'friends' }, online: { status: 'live', startsAt: 5 } }),
    ).toBe(true);
  });

  it('a friends room before its start, and a private room’s lobby: no (the screen may take their place)', () => {
    expect(of({ hasGame: false, request: { kind: 'friends' } })).toBe(false);
    expect(of({ hasGame: false, request: { kind: 'create' } })).toBe(false);
    expect(of({ hasGame: false, request: { kind: 'join' } })).toBe(false);
  });
});

describe('the checks', () => {
  it('asks once at the start, without holding anything up, and nothing is required when the server takes the app', async () => {
    const { result } = await renderHook(() => useAppUpdateGate());
    // The first render does not wait for the answer.
    expect(result.current).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(flush);
    expect(result.current).toBeNull();
    // While the app is as it is, it does not keep asking on a timer.
    await act(async () => {
      jest.advanceTimersByTime(APP_UPDATE.recheckMs * 5);
      await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('asks again on every return to the foreground, and only then', async () => {
    await renderHook(() => useAppUpdateGate());
    await act(flush);
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      onChange?.('background');
      onChange?.('inactive');
      await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      onChange?.('active');
      await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    await act(async () => {
      onChange?.('active');
      await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('the start’s answer puts the screen up; while it is up it asks every minute, in the foreground only', async () => {
    respond = async () => answer(426, appTooOldBody('1.3.0', null));
    const { result } = await renderHook(() => useAppUpdateGate());
    await act(flush);
    expect(result.current).toEqual(VERDICT);
    expect(fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(APP_UPDATE.recheckMs - 1);
      await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(1);
      await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(2);

    // In the background: no requests.
    appState.currentState = 'background';
    await act(async () => {
      jest.advanceTimersByTime(APP_UPDATE.recheckMs * 3);
      await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    appState.currentState = 'active';
    await act(async () => {
      jest.advanceTimersByTime(APP_UPDATE.recheckMs);
      await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(result.current).toEqual(VERDICT);
  });

  it('the minimum was lowered: the next check lets the app back in, and the timer stops', async () => {
    respond = async () => answer(426, appTooOldBody('1.3.0', null));
    const { result } = await renderHook(() => useAppUpdateGate());
    await act(flush);
    expect(result.current).toEqual(VERDICT);

    respond = async () => answer(200);
    await act(async () => {
      jest.advanceTimersByTime(APP_UPDATE.recheckMs);
      await flush();
    });
    expect(result.current).toBeNull();
    const calls = fetch.mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(APP_UPDATE.recheckMs * 4);
      await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(calls);
  });

  it('no answer changes nothing: the app stays as it is, and a screen that is up stays up', async () => {
    respond = () => Promise.reject(new TypeError('Network request failed'));
    const { result } = await renderHook(() => useAppUpdateGate());
    await act(flush);
    expect(result.current).toBeNull();

    await act(async () => {
      reportAppTooOld(appTooOldBody('1.3.0', null));
      await flush();
    });
    expect(result.current).toEqual(VERDICT);
    await act(async () => {
      onChange?.('active');
      jest.advanceTimersByTime(APP_UPDATE.recheckMs * 2);
      await flush();
    });
    expect(result.current).toEqual(VERDICT);
  });

  it('unmounted: no listener, no timer', async () => {
    respond = async () => answer(426, appTooOldBody('1.3.0', null));
    const { unmount } = await renderHook(() => useAppUpdateGate());
    await act(flush);
    await unmount();
    expect(remove).toHaveBeenCalled();
    const calls = fetch.mock.calls.length;
    jest.advanceTimersByTime(APP_UPDATE.recheckMs * 3);
    expect(fetch).toHaveBeenCalledTimes(calls);
  });
});

describe('when the screen comes up', () => {
  it('whatever was going on is closed, the keyboard goes, and the music is told to be silent', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    const lobby = session({ hasGame: false, request: { kind: 'friends' } });
    useGameStore.setState({ online: lobby.fake as never });
    const { result } = await renderHook(() => useAppUpdateGate());
    await act(flush);
    expect(lobby.fake.close).not.toHaveBeenCalled();

    await act(async () => {
      reportAppTooOld(appTooOldBody('1.3.0', null));
      await flush();
    });
    expect(result.current).toEqual(VERDICT);
    expect(lobby.fake.close).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState().online).toBeNull();
    expect(dismiss).toHaveBeenCalled();
  });

  it('silenceMusic asks the music service for silence, and a build without music is fine', () => {
    const play = jest.fn();
    silenceMusic(() => ({ music: { play } }));
    expect(play).toHaveBeenCalledWith(null);
    expect(() => silenceMusic(() => ({}))).not.toThrow();
    expect(() => silenceMusic(() => null)).not.toThrow();
    expect(() =>
      silenceMusic(() => {
        throw new Error("Cannot find native module 'ExpoAudio'");
      }),
    ).not.toThrow();
  });
});

describe('a wait kept on the phone: the app was closed in the game (`restored`) [R77]', () => {
  const restore = () => {
    useAppUpdate.setState({ verdict: VERDICT, held: true, restored: true });
    // The server still says so: the start's check is answered 426.
    respond = async () => answer(426, appTooOldBody('1.3.0', null));
  };
  const SETTINGS = { recheckMs: 60_000, heldAtStartMs: 60_000 };

  it('no game comes back: the screen shows once heldAtStartMs from the start have passed', async () => {
    restore();
    let now = 1_000_000;
    const { result } = await renderHook(() => useAppUpdateGate(SETTINGS, () => now));
    await act(flush);
    expect(result.current).toBeNull();
    now += 59_000;
    await act(async () => {
      jest.advanceTimersByTime(2000);
      await flush();
    });
    expect(result.current).toBeNull();
    now += 1000;
    await act(async () => {
      jest.advanceTimersByTime(2000);
      await flush();
    });
    expect(result.current).toEqual(VERDICT);
    expect(useAppUpdate.getState()).toMatchObject({ held: false, restored: false });
  });

  it('the game comes back (the quiet rejoin): it holds to the game’s end, past heldAtStartMs', async () => {
    restore();
    let now = 1_000_000;
    const { result } = await renderHook(() => useAppUpdateGate(SETTINGS, () => now));
    await act(flush);
    const game = session({ view: 'playing' });
    await act(async () => {
      useGameStore.setState({ online: game.fake as never });
      await flush();
    });
    now += 10 * 60_000;
    await act(async () => {
      jest.advanceTimersByTime(4000);
      await flush();
    });
    expect(result.current).toBeNull();
    expect(game.fake.close).not.toHaveBeenCalled();
    game.state.view = 'over';
    await act(async () => {
      useGameStore.setState({ lastUpdate: null });
      await flush();
    });
    expect(result.current).toEqual(VERDICT);
  });

  it('a wait that came during this run (not restored) is released at once when no game is on', async () => {
    useAppUpdate.setState({ verdict: VERDICT, held: true, restored: false });
    respond = async () => answer(426, appTooOldBody('1.3.0', null));
    const { result } = await renderHook(() => useAppUpdateGate(SETTINGS, () => 5));
    await act(flush);
    expect(result.current).toEqual(VERDICT);
  });
});

describe('a verdict during an online game', () => {
  it('waits: the game goes on untouched; at its end the screen comes up and the session is closed', async () => {
    const game = session({ view: 'playing' });
    useGameStore.setState({ online: game.fake as never });
    const { result } = await renderHook(() => useAppUpdateGate());
    await act(flush);

    await act(async () => {
      reportAppTooOld(appTooOldBody('1.3.0', null));
      await flush();
    });
    expect(useAppUpdate.getState()).toEqual({
      verdict: VERDICT,
      held: true,
      restored: false,
      dismissed: false,
    });
    expect(result.current).toBeNull();
    expect(game.fake.close).not.toHaveBeenCalled();
    expect(useGameStore.getState().online).toBe(game.fake);

    // The game store's updates while it is played change nothing.
    await act(async () => {
      useGameStore.setState({ lastUpdate: null });
      jest.advanceTimersByTime(10_000);
      await flush();
    });
    expect(result.current).toBeNull();

    // The game ends (the store says so with its last update).
    game.state.view = 'over';
    await act(async () => {
      useGameStore.setState({ lastUpdate: null });
      await flush();
    });
    expect(result.current).toEqual(VERDICT);
    expect(game.fake.close).toHaveBeenCalledTimes(1);
  });

  it('a connection that closed for good (no store update) is seen within seconds', async () => {
    const game = session({ view: 'playing' });
    useGameStore.setState({ online: game.fake as never });
    const { result } = await renderHook(() => useAppUpdateGate());
    await act(async () => {
      reportAppTooOld(appTooOldBody('1.3.0', null));
      await flush();
    });
    expect(result.current).toBeNull();
    game.state.status = 'closed';
    await act(async () => {
      jest.advanceTimersByTime(2000);
      await flush();
    });
    expect(result.current).toEqual(VERDICT);
  });

  it('a minimum lowered during the game: nothing ever shows', async () => {
    const game = session({ view: 'playing' });
    useGameStore.setState({ online: game.fake as never });
    const { result } = await renderHook(() => useAppUpdateGate());
    await act(async () => {
      reportAppTooOld(appTooOldBody('1.3.0', null));
      await flush();
    });
    expect(useAppUpdate.getState().held).toBe(true);
    // Back from the background mid-game: the check is answered 200.
    await act(async () => {
      onChange?.('active');
      await flush();
    });
    expect(useAppUpdate.getState()).toEqual({
      verdict: null,
      held: false,
      restored: false,
      dismissed: false,
    });
    game.state.view = 'over';
    await act(async () => {
      useGameStore.setState({ lastUpdate: null });
      jest.advanceTimersByTime(5000);
      await flush();
    });
    expect(result.current).toBeNull();
    expect(game.fake.close).not.toHaveBeenCalled();
  });

  it('with the setting off, the screen comes up at once', async () => {
    resetAppUpdate({
      identity: () => ME,
      server: () => SERVER,
      fetch,
      track: jest.fn(),
      liveGame: () => true,
      settings: { ...APP_UPDATE, deferDuringOnlineGame: false },
    });
    const game = session({ view: 'playing' });
    useGameStore.setState({ online: game.fake as never });
    const { result } = await renderHook(() => useAppUpdateGate());
    await act(async () => {
      reportAppTooOld(appTooOldBody('1.3.0', null));
      await flush();
    });
    expect(result.current).toEqual(VERDICT);
  });
});
