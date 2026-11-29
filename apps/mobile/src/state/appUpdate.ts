import {
  APP_TOO_OLD_STATUS,
  APP_VERSION_CHECK_PATH,
  type AppTooOldBody,
  appTooOldOf,
  type AppUpdateRequiredProps,
  compareAppVersions,
  isAppTooOld,
  isAppVersion,
} from '@sudoku-fight/protocol';
import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import { APP_UPDATE, type AppUpdateSettings } from '../config/appUpdate';
import { appIdentity } from '../config/appVersion';
import { httpBaseUrl } from '../config/server';
import {
  appFetch,
  type AppIdentity,
  appVersionHeadersOf,
  judgedVersionOf,
  setAppVersionWiring,
} from '../net/appFetch';
import { track } from '../services/analytics';
import { reportServerFeatures } from './serverFeatures';

/**
 * "The app is too old" on the phone (rooms spec §3.5, §16.3, §16.9, §19; work plan stage 16) [R46, R54]: what
 * the game server said about this app's version, and whether the "update required" screen is up in place of the
 * whole app (app/_layout.tsx, screens/update).
 *
 * How a verdict gets here:
 * - any answer of the game server with status 426 and the gate's body (net/appFetch.ts hears every HTTP call);
 * - the app's own check, `GET /health` with the app's version: at the start, on every return to the
 *   foreground, every minute while the screen is up (screens/update/useAppUpdateGate.ts), and when the Colyseus
 *   SDK met a 426, whose body it drops (net/errors.ts).
 *
 * It can never lock out an app that is new enough, and never without a server that set a minimum:
 * - a verdict is believed only when its minimum is above this app's own version (three numbers on both sides);
 * - an app that does not know its version sends none, is never answered 426, and holds no verdict;
 * - no answer, an error, a timeout, any other status: nothing changes, in either direction.
 *
 * The verdict is kept on the phone (read synchronously, as the settings are), so after the server said it the
 * screen is the first thing the next start shows, offline too: an app too old has no practice either [R54]. It
 * goes when:
 * - the installed app is no longer below that minimum (it was updated: no network needed, read at the start);
 * - a check is answered 200, or 426 with a minimum this app meets (the minimum was lowered or removed);
 * - the app is pointed at another game server (a staging build's verdict says nothing about production).
 *
 * The same check's 200 carries the server's switches (`features`, stage 20): state/serverFeatures.ts keeps them.
 *
 * A verdict that arrives during an online game waits for the game's end (`held`, APP_UPDATE
 * .deferDuringOnlineGame): the server does not cut a running game for a minimum raised meanwhile (reconnect,
 * joinById and a friends room's way back for its players are never refused for the version), and neither does
 * the app [R77]. The wait is kept on the phone with the verdict: when the app is closed in the game (Android
 * killed it in the background), the next start waits APP_UPDATE.heldAtStartMs for the game to come back
 * (`restored`, screens/update/useAppUpdateGate.ts), and to its end if it does; else the screen shows.
 *
 * With APP_UPDATE.allowPracticeWhenBlocked (off: R54 as approved; rooms spec §20.9) the screen can be put away
 * for the run (`dismissed`): practice works, anything online is still refused by the server.
 *
 * Analytics (spec §27, protocol telemetry.ts): one `app_update_required {shown, min}` per run, when the screen
 * first shows. `POST /v1/events` is never refused for an old app, so it arrives.
 */

/** What the server said, as it is kept. */
export interface AppUpdateVerdict {
  /** The lowest version the server takes from this platform ("1.3.0"). */
  minVersion: string;
  /** The store's page for this platform as the server knows it (https), or null. */
  storeUrl: string | null;
  /** The game server that said so (config/server.ts httpBaseUrl). */
  server: string;
}

export interface AppUpdateState {
  verdict: AppUpdateVerdict | null;
  /** The verdict came during an online game and waits for its end (kept on the phone with the verdict). */
  held: boolean;
  /** `held` was read from the phone at this start: the game may still come back (not kept on the phone). */
  restored: boolean;
  /** Put away for this run (APP_UPDATE.allowPracticeWhenBlocked; not kept on the phone). */
  dismissed: boolean;
}

/** The answer of a check, as the store reads it. */
export interface CheckResponse {
  status: number;
  text?: () => Promise<string>;
}
export type CheckFetch = (
  url: string,
  init: { method: 'GET'; headers: Record<string, string>; signal?: AbortSignal },
) => Promise<CheckResponse>;

export interface AppUpdateDeps {
  /** This app's version and platform (config/appVersion.ts appIdentity). */
  identity: () => AppIdentity;
  /** The game server's HTTP address. */
  server: () => string;
  /** The check's fetch; null: no check runs. */
  fetch: CheckFetch | null;
  /** An online game is being played now (screens/update/useAppUpdateGate.ts sets the game store's). */
  liveGame: () => boolean;
  settings: AppUpdateSettings;
  track: (name: 'app_update_required', props: AppUpdateRequiredProps) => void;
}

/**
 * Under Jest (NODE_ENV 'test') no check runs unless a test sets a fetch: no test reaches for a real server by
 * accident (net/connectivity.ts does the same).
 */
const defaultDeps = (): AppUpdateDeps => ({
  identity: appIdentity,
  server: () => httpBaseUrl(),
  fetch: process.env.NODE_ENV === 'test' ? null : appFetch,
  liveGame: () => false,
  settings: APP_UPDATE,
  track: (name, props) => track(name, { ...props }),
});

let deps: AppUpdateDeps = defaultDeps();
let running: Promise<AppVersionCheck> | null = null;
/** `app_update_required` went out in this run. */
let reported = false;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/**
 * A verdict as this file writes it, still in force for this app on this server; else null. A record of another
 * server, a minimum this app now meets (it was updated), an app that does not know its version, junk: null.
 */
export function verdictInForce(
  saved: unknown,
  identity: AppIdentity,
  server: string,
): AppUpdateVerdict | null {
  if (!isRecord(saved) || saved.server !== server) return null;
  // An app that is not judged (no version, or one below FIRST_GATED_APP_VERSION: it sends none) holds none.
  const version = judgedVersionOf(identity);
  if (version === null) return null;
  // The same reading as the server's answer: a minimum of three numbers, an https link or none.
  const body = appTooOldOf(APP_TOO_OLD_STATUS, { ...saved, error: 'appTooOld' });
  if (!body || !isAppTooOld(version, body.minVersion)) return null;
  return { minVersion: body.minVersion, storeUrl: body.storeUrl, server };
}

/** Synchronous, so the verdict is there before the first render (auth/pendingInvite.ts does the same). */
const syncStorage: StateStorage = {
  getItem: (name) => Storage.getItemSync(name),
  setItem: (name, value) => Storage.setItemSync(name, value),
  removeItem: (name) => void Storage.removeItemSync(name),
};

export const APP_UPDATE_STORE_KEY = 'app-update';

const savedVerdict = (saved: unknown): AppUpdateVerdict | null => {
  try {
    return verdictInForce(isRecord(saved) ? saved.verdict : null, deps.identity(), deps.server());
  } catch {
    return null;
  }
};

const NOTHING: AppUpdateState = { verdict: null, held: false, restored: false, dismissed: false };

export const useAppUpdate = create<AppUpdateState>()(
  persist((): AppUpdateState => ({ ...NOTHING }), {
    name: APP_UPDATE_STORE_KEY,
    version: 1,
    storage: createJSONStorage(() => syncStorage),
    partialize: ({ verdict, held }) => ({ verdict, held }),
    merge: (saved, current) => {
      const verdict = savedVerdict(saved);
      // Still waiting for a game when the app was closed: that game may come back at this start.
      const held = verdict !== null && isRecord(saved) && saved.held === true;
      return { ...current, verdict, held, restored: held, dismissed: false };
    },
  }),
);

/** The verdict whose screen is up now: one in force, not waiting for a game's end, not put away for the run. */
export const shownVerdict = (s: AppUpdateState): AppUpdateVerdict | null =>
  s.held || s.dismissed ? null : s.verdict;

const liveGame = (): boolean => {
  try {
    return deps.settings.deferDuringOnlineGame && deps.liveGame();
  } catch {
    return false;
  }
};

/**
 * This app as the store judges it (deps.identity: config/appVersion.ts appIdentity on the phone), so "הגרסה שלך"
 * and the store links on the screen come from the very identity the verdict was compared with. Never throws:
 * unknown → nulls.
 */
export function appUpdateIdentity(): AppIdentity {
  try {
    return deps.identity();
  } catch {
    return { version: null, platform: null };
  }
}

/**
 * The game server answered 426 with its minimum (any HTTP call, or the check). Believed only when that minimum
 * is above this app's own version; returns whether it was.
 */
export function reportAppTooOld(body: Pick<AppTooOldBody, 'minVersion' | 'storeUrl'>): boolean {
  let identity: AppIdentity;
  let server: string;
  try {
    identity = deps.identity();
    server = deps.server();
  } catch {
    return false;
  }
  const version = judgedVersionOf(identity);
  if (version === null || !isAppVersion(body.minVersion)) return false;
  if (compareAppVersions(body.minVersion, version) <= 0) return false;
  const { verdict, held } = useAppUpdate.getState();
  // Already up: it stays up. Already waiting: it keeps waiting. New: it waits only for a game being played.
  const holds = verdict === null ? liveGame() : held;
  const same =
    verdict !== null &&
    verdict.minVersion === body.minVersion &&
    verdict.storeUrl === body.storeUrl &&
    verdict.server === server;
  if (same && holds === held) return true;
  useAppUpdate.setState({
    verdict: { minVersion: body.minVersion, storeUrl: body.storeUrl, server },
    held: holds,
  });
  return true;
}

/** The server takes this app (again): the minimum was lowered or removed. */
export function clearAppUpdate(): void {
  const { verdict, held, restored, dismissed } = useAppUpdate.getState();
  if (verdict !== null || held || restored || dismissed) useAppUpdate.setState({ ...NOTHING });
}

/** The game a verdict waited for is over (or did not come back at the start): its screen shows. */
export function releaseAppUpdateHold(): void {
  const { held, restored } = useAppUpdate.getState();
  if (held || restored) useAppUpdate.setState({ held: false, restored: false });
}

/**
 * "המשך לאימון" (APP_UPDATE.allowPracticeWhenBlocked, rooms spec §20.9): the screen goes for this run. Does
 * nothing while the setting is off. The verdict stays (on the phone too): the next start shows the screen.
 */
export function dismissAppUpdate(): void {
  if (!deps.settings.allowPracticeWhenBlocked) return;
  const { verdict, dismissed } = useAppUpdate.getState();
  if (verdict !== null && !dismissed) useAppUpdate.setState({ dismissed: true });
}

/** Whether the screen offers "המשך לאימון" (APP_UPDATE.allowPracticeWhenBlocked). */
export const practiceWhenBlocked = (): boolean => deps.settings.allowPracticeWhenBlocked;

/** What a check found: the app is too old, it is taken, or nothing could be learnt (nothing changed). */
export type AppVersionCheck = 'tooOld' | 'ok' | 'unknown';

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

async function ask(fetchFn: CheckFetch): Promise<AppVersionCheck> {
  const identity = deps.identity();
  const headers = appVersionHeadersOf(identity);
  // An app that is not judged (no version, or one below FIRST_GATED_APP_VERSION) asks nothing; nothing changes.
  if (judgedVersionOf(identity) === null || Object.keys(headers).length === 0) return 'unknown';
  const controller = typeof AbortController === 'undefined' ? null : new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller?.abort();
      resolve(null);
    }, deps.settings.checkTimeoutMs);
  });
  try {
    const answer = (async () => {
      const res = await fetchFn(`${deps.server()}${APP_VERSION_CHECK_PATH}`, {
        method: 'GET',
        headers: { 'cache-control': 'no-cache', ...headers },
        signal: controller?.signal,
      });
      if (res.status >= 200 && res.status < 300) {
        // The switches ride along (HealthReport.features): read here, once, with the check's own answer.
        const text = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
        reportServerFeatures(parseJson(text));
        return { status: res.status, body: null };
      }
      if (res.status !== APP_TOO_OLD_STATUS) return { status: res.status, body: null };
      const text = typeof res.text === 'function' ? await res.text() : '';
      return { status: res.status, body: appTooOldOf(res.status, parseJson(text)) };
    })();
    const got = await Promise.race([answer.catch(() => null), late]);
    if (got === null) return 'unknown';
    if (got.status >= 200 && got.status < 300) {
      clearAppUpdate();
      return 'ok';
    }
    if (got.body === null) return 'unknown';
    if (reportAppTooOld(got.body)) return 'tooOld';
    // A 426 whose minimum this app meets: the server's minimum is not above it.
    clearAppUpdate();
    return 'ok';
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Asks the game server whether this app is still new enough (a check already running is shared). Never throws;
 * 'unknown' (no answer, an error, no check in this build) changes nothing.
 */
export function checkAppVersion(): Promise<AppVersionCheck> {
  if (running) return running;
  const fetchFn = deps.fetch;
  if (!fetchFn) return Promise.resolve('unknown');
  const attempt: Promise<AppVersionCheck> = ask(fetchFn)
    .catch((): AppVersionCheck => 'unknown')
    .then((result) => {
      if (running === attempt) running = null;
      return result;
    });
  running = attempt;
  return attempt;
}

/** The "update required" screen is up: one `app_update_required` per run. */
export function noteUpdateScreenShown(minVersion: string): void {
  if (reported || !isAppVersion(minVersion)) return;
  reported = true;
  try {
    deps.track('app_update_required', { shown: true, min: minVersion });
  } catch {
    // analytics never breaks the screen
  }
}

/** What the store works with (screens/update/useAppUpdateGate.ts: the game store's `liveGame`; tests: theirs). */
export function setAppUpdateDeps(next: Partial<AppUpdateDeps>): void {
  deps = { ...deps, ...next };
}

/** Tests: the default deps again (with `next` over them), nothing running, the run's report not yet sent. */
export function resetAppUpdate(next: Partial<AppUpdateDeps> = {}): void {
  deps = { ...defaultDeps(), ...next };
  running = null;
  reported = false;
  useAppUpdate.setState({ ...NOTHING });
}

/** Tests: reads the phone's record again, as a start does. */
export const rehydrateAppUpdate = (): void => void useAppUpdate.persist.rehydrate();

// The app's calls say which app this is, and their 426 lands here (net/appFetch.ts). The SDK's 426 has no body:
// the check asks for it.
setAppVersionWiring({
  identity: () => deps.identity(),
  onTooOld: (body) => void reportAppTooOld(body),
  onSignal: () => void checkAppVersion(),
});
