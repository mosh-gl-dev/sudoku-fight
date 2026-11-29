import { useCallback, useEffect, useRef } from 'react';

/**
 * Leaving a screen from a dialog on it: the dialog closes first, and the way out runs once it has left the screen
 * (its onExited: the exit animation over and its native window gone), never in the same moment.
 *
 * Why (rooms, 28.11.2026: a blank screen after "למסך הבית", 3 of 3 on a Galaxy A16, the app dead until relaunched):
 * the dialog's choice changed the room's table (the closed note acknowledged: the dimmed table lit again, the
 * dialog unmounted while shown) as the screen was being popped. On Android, react-native-screens keeps a screen
 * that is going in a view transition (Screen.startRemovalTransition: `startViewTransition` on every view in it),
 * so a view Fabric takes out of its parent there keeps that parent; the same view put in another parent (a view
 * that stops being flattened, or starts) then fails ("addViewAt: … View already has a parent"), and React Native
 * tears itself down (ReactHost.handleHostException). The game's end had the same lesson (bug 9: never under a
 * closing window). So: close, wait for the exit, then go, and change nothing on the screen that goes.
 */

/**
 * The longest a choice waits for its dialog to report it has left the screen: its exit is `stateChange` (or a
 * reduced fade), a few hundred ms more on a busy phone. Only a ceiling: should the exit never be reported (the
 * dialog unmounted under it), the way out still runs. The game's end waits the same (DIALOG_GONE_CEILING_MS).
 */
export const EXIT_CEILING_MS = 1_500;

export interface AfterExit {
  /**
   * The dialog was just told to close (its `visible` false, in the same handler): `next` runs once it has left
   * the screen (`onExited`), or EXIT_CEILING_MS later at most. Once; a later call replaces a waiting one.
   */
  after(next: () => void): void;
  /** The dialog's `onExited`. Runs the waiting choice, if any. */
  onExited(): void;
  /** A choice waits for the dialog to leave (a second tap on the way out does nothing). */
  waiting(): boolean;
  /**
   * The waiting choice is dropped, unrun (the dialog was opened again before it left the screen: its exit is
   * cancelled, and the choice made on the way out no longer stands).
   */
  cancel(): void;
}

/** One dialog's way out, run after its exit (see above). Nothing runs once the component is gone. */
export function useAfterExit(ceilingMs: number = EXIT_CEILING_MS): AfterExit {
  const pending = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  const onExited = useCallback(() => {
    stop();
    const next = pending.current;
    pending.current = null;
    next?.();
  }, []);
  const after = useCallback(
    (next: () => void) => {
      pending.current = next;
      stop();
      timer.current = setTimeout(onExited, ceilingMs);
    },
    [ceilingMs, onExited],
  );
  const waiting = useCallback(() => pending.current !== null, []);
  const cancel = useCallback(() => {
    stop();
    pending.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  return { after, onExited, waiting, cancel };
}
