import type { RoomView } from '@sudoku-fight/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { ROOMS_UI } from '../../config/rooms';
import { systemClock } from '../../game/clock';
import { useScreenAwake } from '../../state/screenAwake';

/**
 * The keep-awake's idle clock in a room (rooms spec 5.5 [R41], A2; D162): on the room's table, while the room
 * waits (no game on the table) and no voice is connected (none before phase C1), the screen stops being kept on
 * after ROOMS_UI.keepAwakeIdleMs without activity; the phone then sleeps as usual and the place is held for its
 * grace (15). Activity: the table shown (opened, or back on top), a touch on it, the app back in the foreground, a
 * change of phase, and a change of the members (in, out, here or away, "מוכן"). A game starting or running (a
 * guest who waits at the table too) is never idle. Leaving the table gives the keep-on back at once.
 */

/** What counts as a change in the room: the phase, and each member's place, presence and lamp. */
export function activitySignatureOf(view: RoomView | null): string {
  if (!view) return '';
  return [view.phase, ...view.members.map((m) => `${m.id}:${m.presence}:${m.ready ? 1 : 0}`)].join('|');
}

/** The idle clock runs only in a room that waits, with no voice connected. */
export const idleCanRun = (view: RoomView | null, voice = false): boolean =>
  view?.phase === 'waiting' && !voice;

/** The room is idle at `now`: it waits, and nothing happened for `idleMs` (at exactly `idleMs` it is). */
export function isRoomIdle(o: {
  view: RoomView | null;
  lastActivityAt: number;
  now: number;
  idleMs: number;
  voice?: boolean;
}): boolean {
  return idleCanRun(o.view, o.voice) && o.now - o.lastActivityAt >= o.idleMs;
}

/** When the room turns idle if nothing happens: the last activity plus `idleMs`. */
export const idleDeadlineOf = (lastActivityAt: number, idleMs: number): number => lastActivityAt + idleMs;

export interface RoomIdleDeps {
  now: () => number;
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  appState: { addEventListener(type: 'change', listener: (s: AppStateStatus) => void): { remove(): void } };
  setIdle: (idle: boolean) => void;
  idleMs: number;
}

const DEVICE: RoomIdleDeps = {
  now: () => systemClock.now(),
  setTimeout: (cb, ms) => setTimeout(cb, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  appState: AppState,
  setIdle: (idle) => useScreenAwake.getState().setRoomIdle(idle),
  idleMs: ROOMS_UI.keepAwakeIdleMs,
};

/**
 * The table's idle clock: sets `roomIdle` (state/screenAwake.ts) when it runs out, clears it on any activity and
 * when the table is not shown (`shown` false: a screen over it, or gone). Returns `touch`, for the table's touch.
 * Tests pass their `deps`, made once.
 */
export function useRoomIdle(
  view: RoomView | null,
  shown: boolean,
  deps: RoomIdleDeps = DEVICE,
): { touch: () => void } {
  const { now, setIdle, idleMs } = deps;
  const [activityAt, setActivityAt] = useState(() => now());
  const idleNow = useRef(false);
  const lastTouch = useRef(0);
  const touch = useCallback(() => {
    // A touch while not idle moves the clock without a render (the timer reads the latest time when it fires).
    lastTouch.current = now();
    if (idleNow.current) setActivityAt(lastTouch.current);
  }, [now]);

  // A change in the room, the table shown again: activity.
  const signature = activitySignatureOf(view);
  const seen = useRef({ signature, shown });
  useEffect(() => {
    const was = seen.current;
    seen.current = { signature, shown };
    if (was.signature !== signature || (shown && !was.shown)) setActivityAt(now());
  }, [signature, shown, now]);

  // Back in the foreground: activity.
  useEffect(() => {
    const sub = deps.appState.addEventListener('change', (state) => {
      if (state === 'active') setActivityAt(now());
    });
    return () => sub.remove();
  }, [deps.appState, now]);

  const runs = shown && idleCanRun(view);
  useEffect(() => {
    const mark = (idle: boolean) => {
      idleNow.current = idle;
      setIdle(idle);
    };
    mark(false);
    if (!runs) return undefined;
    let timer: unknown = null;
    const arm = () => {
      const last = Math.max(activityAt, lastTouch.current);
      const left = idleDeadlineOf(last, idleMs) - now();
      if (left <= 0) {
        timer = null;
        mark(true);
        return;
      }
      timer = deps.setTimeout(arm, left);
    };
    arm();
    return () => {
      if (timer !== null) deps.clearTimeout(timer);
      mark(false);
    };
  }, [runs, activityAt, idleMs, now, setIdle, deps]);

  return { touch };
}
