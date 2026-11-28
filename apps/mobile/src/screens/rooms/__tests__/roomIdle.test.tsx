import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type RoomStateMessage, type RoomView, roomViewOf } from '@sudoku-fight/protocol';
import { act, render } from '@testing-library/react-native';
import { useEffect } from 'react';
import type { AppStateStatus } from 'react-native';

import { ROOMS_UI } from '../../../config/rooms';
import { DANA_ID, ME_ID, memberOf, roomStateOf } from '../../../net/testing/fakeRooms';
import { KEEP_AWAKE_TAG, type KeepScreenOnDeps, useKeepScreenOn } from '../../../services/keepAwake';
import { keepScreenOnWanted, useScreenAwake } from '../../../state/screenAwake';
import {
  activitySignatureOf,
  idleCanRun,
  idleDeadlineOf,
  isRoomIdle,
  type RoomIdleDeps,
  useRoomIdle,
} from '../roomIdle';

/**
 * M19 (rooms spec 19.6, 5.5 [R41]; D162): the keep-awake's idle clock in a room. The screen stays on as everywhere,
 * until a waiting room's table has had nothing happen for exactly 20 minutes (not at 19:59); a touch, someone in or
 * out, a lamp, a phase, the app back in front and the table shown again each start the 20 minutes again; a game
 * starting or running (a guest waiting at the table too) is never idle; leaving the table gives the keep-on back.
 * The clock, the timers, AppState and expo-keep-awake are injected (fake timers move the clock).
 */

const MIN = 60_000;
const IDLE = 20 * MIN;

const viewOf = (o: Partial<RoomStateMessage> = {}): RoomView =>
  roomViewOf(
    roomStateOf({
      ownerId: DANA_ID,
      members: [memberOf(DANA_ID, { role: 'owner', ready: true }), memberOf(ME_ID)],
      ...o,
    }),
    1_000_000,
  );

describe('M19 the pure rules', () => {
  it('the root layout keeps the screen on as configured, except while the room is idle', () => {
    expect(keepScreenOnWanted(true, false)).toBe(true);
    expect(keepScreenOnWanted(true, true)).toBe(false);
    expect(keepScreenOnWanted(false, false)).toBe(false);
    // The root layout (app/_layout.tsx, too heavy to render here) asks it with the store's roomIdle.
    const layout = readFileSync(join(__dirname, '..', '..', '..', '..', 'app', '_layout.tsx'), 'utf8');
    expect(layout).toContain('const roomIdle = useScreenAwake((s) => s.roomIdle);');
    expect(layout).toContain('useKeepScreenOn(keepScreenOnWanted(displayConfig.keepScreenOn, roomIdle));');
  });

  it('20 minutes, as the spec says', () => {
    expect(ROOMS_UI.keepAwakeIdleMs).toBe(IDLE);
  });

  it('runs only while the room waits and no voice is connected', () => {
    expect(idleCanRun(viewOf())).toBe(true);
    expect(idleCanRun(viewOf(), true)).toBe(false);
    expect(idleCanRun(viewOf({ phase: 'starting' }))).toBe(false);
    expect(idleCanRun(viewOf({ phase: 'playing' }))).toBe(false);
    expect(idleCanRun(null)).toBe(false);
  });

  it('idle at exactly 20 minutes, not a millisecond before', () => {
    const at = (now: number, view: RoomView | null = viewOf()) =>
      isRoomIdle({ view, lastActivityAt: 0, now, idleMs: IDLE });
    expect(at(IDLE - 1)).toBe(false);
    expect(at(IDLE)).toBe(true);
    expect(at(IDLE * 3, viewOf({ phase: 'playing' }))).toBe(false);
    expect(idleDeadlineOf(5, IDLE)).toBe(IDLE + 5);
  });

  it('the activity signature changes with the phase, a member, presence and a lamp, not with the rest', () => {
    const base = viewOf();
    const sig = activitySignatureOf(base);
    expect(activitySignatureOf({ ...base, gameType: 'fast', locked: true })).toBe(sig);
    expect(activitySignatureOf({ ...base, phase: 'playing' })).not.toBe(sig);
    const changed = (f: (m: RoomView['members'][number]) => RoomView['members'][number]) =>
      activitySignatureOf({ ...base, members: base.members.map((m) => (m.id === ME_ID ? f(m) : m)) });
    expect(changed((m) => ({ ...m, ready: true }))).not.toBe(sig);
    expect(changed((m) => ({ ...m, presence: 'away' }))).not.toBe(sig);
    expect(activitySignatureOf({ ...base, members: base.members.slice(0, 1) })).not.toBe(sig);
    expect(activitySignatureOf(null)).toBe('');
  });
});

// ---------------------------------------------------------------------------------------------------------
// The hook with the root layout's keep-on

function fakeDevice() {
  const listeners = new Set<(state: AppStateStatus) => void>();
  const appState = {
    addEventListener: (_type: 'change', listener: (state: AppStateStatus) => void) => {
      listeners.add(listener);
      return { remove: () => void listeners.delete(listener) };
    },
    set: (state: AppStateStatus) => listeners.forEach((l) => l(state)),
  };
  const keep = { on: false };
  const module = {
    activateKeepAwakeAsync: jest.fn(async () => {
      keep.on = true;
    }),
    deactivateKeepAwake: jest.fn(async () => {
      keep.on = false;
    }),
  };
  const keepDeps: KeepScreenOnDeps = { load: () => module, appState, tag: KEEP_AWAKE_TAG };
  const idleDeps: RoomIdleDeps = {
    now: () => Date.now(),
    setTimeout: (cb, ms) => setTimeout(cb, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    appState,
    setIdle: (idle) => useScreenAwake.getState().setRoomIdle(idle),
    idleMs: IDLE,
  };
  return { appState, keep, keepDeps, idleDeps };
}

/** The table's touch, as the route hands it to the screen (set by the harness after each render). */
const handle = { touch: () => undefined as void };
const touch = () => handle.touch();

/** The room route's hook, and the root layout's keep-on (its `!roomIdle`). */
function Harness({
  view,
  shown,
  device,
}: {
  view: RoomView | null;
  shown: boolean;
  device: ReturnType<typeof fakeDevice>;
}) {
  const idle = useRoomIdle(view, shown, device.idleDeps);
  useEffect(() => {
    handle.touch = idle.touch;
  });
  return <Root device={device} />;
}

function Root({ device }: { device: ReturnType<typeof fakeDevice> }) {
  const roomIdle = useScreenAwake((s) => s.roomIdle);
  useKeepScreenOn(keepScreenOnWanted(true, roomIdle), device.keepDeps);
  return null;
}

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  useScreenAwake.setState({ roomIdle: false });
});
afterEach(() => jest.useRealTimers());

async function mount(view: RoomView | null = viewOf(), shown = true) {
  const device = fakeDevice();
  const out = await render(<Harness view={view} shown={shown} device={device} />);
  await advance(0);
  return {
    device,
    rerender: (next: { view?: RoomView | null; shown?: boolean }) =>
      act(async () => {
        await out.rerender(
          <Harness
            view={next.view === undefined ? view : next.view}
            shown={next.shown ?? shown}
            device={device}
          />,
        );
      }),
    unmount: () => act(async () => out.unmount()),
  };
}

describe('M19 the screen on a waiting table', () => {
  it('kept on; let go after exactly 20 minutes without activity, not at 19:59', async () => {
    const { device } = await mount();
    expect(device.keep.on).toBe(true);
    await advance(IDLE - 1);
    expect(device.keep.on).toBe(true);
    expect(useScreenAwake.getState().roomIdle).toBe(false);
    await advance(1);
    expect(useScreenAwake.getState().roomIdle).toBe(true);
    expect(device.keep.on).toBe(false);
  });

  it('a touch starts the 20 minutes again (and wakes an idle table at once)', async () => {
    const { device } = await mount();
    await advance(15 * MIN);
    touch();
    await advance(10 * MIN);
    expect(device.keep.on).toBe(true);
    await advance(10 * MIN);
    expect(device.keep.on).toBe(false);
    await act(async () => touch());
    expect(device.keep.on).toBe(true);
    await advance(IDLE - 1);
    expect(device.keep.on).toBe(true);
    await advance(1);
    expect(device.keep.on).toBe(false);
  });

  it('someone in, someone out, a lamp, a phase: each starts it again', async () => {
    const base = viewOf();
    const { device, rerender } = await mount(base);
    const steps: RoomView[] = [
      viewOf({ members: [...base.members, memberOf('avi')] }),
      viewOf(),
      viewOf({ members: base.members.map((m) => (m.id === ME_ID ? { ...m, ready: true } : m)) }),
    ];
    for (const next of steps) {
      await advance(19 * MIN);
      await rerender({ view: next });
      await advance(19 * MIN);
      expect(device.keep.on).toBe(true);
    }
    await advance(MIN);
    expect(device.keep.on).toBe(false);
    // A presence change wakes it.
    await rerender({
      view: viewOf({
        members: base.members.map((m) => (m.id === DANA_ID ? { ...m, presence: 'away' } : m)),
      }),
    });
    expect(device.keep.on).toBe(true);
  });

  it('back in the foreground starts it again', async () => {
    const { device } = await mount();
    await advance(19 * MIN);
    await act(async () => device.appState.set('active'));
    await advance(19 * MIN);
    expect(device.keep.on).toBe(true);
    await advance(MIN);
    expect(device.keep.on).toBe(false);
  });

  it('a game starting or running is never idle (a guest waiting at the table too)', async () => {
    const { device, rerender } = await mount(viewOf({ phase: 'playing' }));
    await advance(3 * IDLE);
    expect(device.keep.on).toBe(true);
    await rerender({ view: viewOf({ phase: 'starting' }) });
    await advance(3 * IDLE);
    expect(device.keep.on).toBe(true);
    // Back to waiting after the game: the 20 minutes start then.
    await rerender({ view: viewOf() });
    await advance(IDLE - 1);
    expect(device.keep.on).toBe(true);
    await advance(1);
    expect(device.keep.on).toBe(false);
  });

  it('a screen over the table (the settings), or the table gone: the screen is kept on again', async () => {
    const { device, rerender, unmount } = await mount();
    await advance(IDLE);
    expect(device.keep.on).toBe(false);
    await rerender({ shown: false });
    expect(device.keep.on).toBe(true);
    await advance(3 * IDLE);
    expect(device.keep.on).toBe(true);
    // Shown again: activity, a fresh 20 minutes.
    await rerender({ shown: true });
    await advance(IDLE - 1);
    expect(device.keep.on).toBe(true);
    await advance(1);
    expect(device.keep.on).toBe(false);
    await unmount();
    expect(useScreenAwake.getState().roomIdle).toBe(false);
  });

  it('no room (entering): nothing runs', async () => {
    const { device } = await mount(null);
    await advance(3 * IDLE);
    expect(device.keep.on).toBe(true);
  });
});
