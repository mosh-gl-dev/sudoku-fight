import { useEffect, useRef } from 'react';
import { AppState, Keyboard } from 'react-native';

import { APP_UPDATE, type AppUpdateSettings } from '../../config/appUpdate';
import { useGameStore } from '../../game/gameStore';
import {
  type AppUpdateVerdict,
  checkAppVersion,
  releaseAppUpdateHold,
  setAppUpdateDeps,
  shownVerdict,
  useAppUpdate,
} from '../../state/appUpdate';

/**
 * The root layout's part of "the app is too old" (rooms spec §16.9, state/appUpdate.ts) [R46, R54]: asks the
 * game server about this app's version, and says whether the "update required" screen takes the app's place.
 *
 * - Asks at the start (nothing waits for the answer: the first screen comes as fast as before), on every return
 *   to the foreground, and every APP_UPDATE.recheckMs while the screen is up and the app is in the foreground,
 *   so a minimum that was lowered lets the app back in.
 * - A verdict that came during an online game waits for the game's end (liveOnlineGame), then shows. One that
 *   was still waiting when the app was closed (`restored` at this start) waits APP_UPDATE.heldAtStartMs for
 *   that game to come back (the ranked rejoin, the friends room's way back), and to its end if it does [R77].
 * - When the screen comes up, whatever was going on is closed (a practice is saved as interrupted, a search
 *   leaves the queue, a friends room is left): nothing may find a match or start a game under a screen that has
 *   no way to it. The music goes silent with it: its director (music/MusicDirector.tsx) is not mounted under
 *   the screen, and a track plays on until told otherwise.
 */

/** How often a waiting verdict looks whether its game is over, beside the game store's own changes. */
const HELD_POLL_MS = 2000;

/** The parts of an online session read here (game/onlineSession.ts OnlineSession; plain objects in tests). */
export interface LiveGameSource {
  readonly hasGame: boolean;
  getView(): { status: string };
  readonly online: {
    readonly status: string;
    readonly startsAt?: number | null;
    /** Why a closed connection closed ('lostConnection': it dropped, and the game may be gone back to). */
    readonly closeReason?: string | null;
  };
  readonly request: { readonly kind: string };
  readonly queueKey: string | null;
}

/**
 * An online game is being played: from a ranked match that was found (from there on leaving is abandonment,
 * D32) or a room whose host started (3… 2… 1…), through the game, to its end; and a game whose connection
 * dropped ('lostConnection', its "נסה שוב" and the friends room's way back are never refused for the version).
 * A friends room before its start, a search, a practice and a finished game's results are not: the screen may
 * take their place.
 */
export function liveOnlineGame(online: LiveGameSource | null): boolean {
  if (!online) return false;
  if (online.online.status === 'closed')
    return (
      online.online.closeReason === 'lostConnection' && online.hasGame && online.getView().status !== 'over'
    );
  if (online.hasGame) return online.getView().status !== 'over';
  return online.request.kind === 'match' || online.queueKey !== null || online.online.startsAt != null;
}

const playingOnline = (): boolean => liveOnlineGame(useGameStore.getState().online);

// The store asks this when a verdict arrives (state/appUpdate.ts): the game store is this file's to know.
setAppUpdateDeps({ liveGame: playingOnline });

/**
 * Silence, asked of the music service the way its director asks (services/music.ts `music.play(null)`). Loaded
 * here on use and read loosely: the music is optional, and a build without it, or with another shape of it,
 * changes nothing about this screen.
 */
export function silenceMusic(
  /* eslint-disable @typescript-eslint/no-require-imports -- lazy on purpose: not part of the start */
  load: () => unknown = () => require('../../services/music'),
  /* eslint-enable @typescript-eslint/no-require-imports */
): void {
  try {
    const service = (load() as { music?: { play?: (track: null) => void } } | null)?.music;
    service?.play?.(null);
  } catch {
    // no music in this build
  }
}

const inForeground = (): boolean =>
  AppState.currentState !== 'background' && AppState.currentState !== 'inactive';

/** The verdict whose screen is up now, or null: the app as it is. */
export function useAppUpdateGate(
  settings: Pick<AppUpdateSettings, 'recheckMs' | 'heldAtStartMs'> = APP_UPDATE,
  now: () => number = Date.now,
): AppUpdateVerdict | null {
  const verdict = useAppUpdate(shownVerdict);
  const held = useAppUpdate((s) => s.held);
  const shown = verdict !== null;
  // When this start began (the root layout mounts once): a wait kept on the phone counts from here.
  const startedAt = useRef<number | null>(null);
  if (startedAt.current === null) startedAt.current = now();

  useEffect(() => {
    void checkAppVersion();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void checkAppVersion();
    });
    return () => sub?.remove();
  }, []);

  useEffect(() => {
    if (!shown) return;
    const id = setInterval(() => {
      if (inForeground()) void checkAppVersion();
    }, settings.recheckMs);
    return () => clearInterval(id);
  }, [shown, settings.recheckMs]);

  useEffect(() => {
    if (!held) return;
    let sawGame = false;
    const release = () => {
      if (playingOnline()) {
        sawGame = true;
        return;
      }
      // Kept on the phone from a game the app was closed in: that game may still come back (its quiet rejoin
      // runs on Home, under nothing), for heldAtStartMs from the start. One that came back holds to its end.
      const waiting = useAppUpdate.getState().restored && !sawGame;
      if (waiting && now() - (startedAt.current ?? now()) < settings.heldAtStartMs) return;
      releaseAppUpdateHold();
    };
    release();
    const unsubscribe = useGameStore.subscribe(release);
    // A connection that closed says so on the session, not in the game store.
    const id = setInterval(release, HELD_POLL_MS);
    return () => {
      unsubscribe();
      clearInterval(id);
    };
  }, [held, settings.heldAtStartMs, now]);

  useEffect(() => {
    if (!shown) return;
    Keyboard.dismiss();
    useGameStore.getState().clear();
    silenceMusic();
  }, [shown]);

  return verdict;
}
