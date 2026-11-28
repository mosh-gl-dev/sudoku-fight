import {
  APP_PLATFORM_HEADER,
  APP_TOO_OLD_STATUS,
  APP_VERSION_HEADER,
  type AppPlatform,
  type AppTooOldBody,
  appTooOldOf,
  compareAppVersions,
  FIRST_GATED_APP_VERSION,
  isAppVersion,
} from '@sudoku-fight/protocol';

/**
 * "The app is too old" (rooms spec §3.5, §16.3, §19; work plan stage 16; protocol appVersion.ts) [R46, R54], the
 * app's side of the wire: every HTTP request to the game server says which app this is (X-App-Version and
 * X-App-Platform), and a 426 that names a minimum above this app is passed on to whoever listens
 * (state/appUpdate.ts, which shows the "update required" screen).
 *
 * This file is the one place the app calls `fetch` for the game server (src/__tests__/appVersionSites.test.ts
 * holds every other file to it), and net/sdkClient.ts the one place it makes a Colyseus client.
 *
 * Pure: no React Native or Expo imports, so the server's tests can run it against the real server. Who the app
 * is and who listens come in through setAppVersionWiring (state/appUpdate.ts does it on the phone, as
 * net/identity.ts takes the account's identity). Without a wiring nothing is added and nothing is reported.
 *
 * Failing open, always: no version or platform known, a version that is not three numbers, or one below
 * FIRST_GATED_APP_VERSION → no headers at all (the server then never answers 426); a 426 whose body is not the gate's → passed on untouched; a listener
 * that throws → the answer still reaches its caller.
 */

/** This app, as the game server is told it. */
export interface AppIdentity {
  /** The installed app's version ("1.2.0"); null when it is not known. */
  version: string | null;
  /** android or ios; null on any other platform. */
  platform: AppPlatform | null;
}

export interface AppVersionWiring {
  identity: () => AppIdentity;
  /** The game server answered 426 with its minimum (the listener still compares it with its own version). */
  onTooOld: (body: AppTooOldBody) => void;
  /**
   * A 426 whose body could not be read here (the Colyseus SDK keeps only the status and the message, protocol
   * isAppTooOldSignal): a hint only, the listener asks the check path for the body.
   */
  onSignal: () => void;
}

let wiring: AppVersionWiring | null = null;

/** Who the app is and who hears a 426 (null: nobody, as before a wiring was set). */
export function setAppVersionWiring(next: AppVersionWiring | null): void {
  wiring = next;
}

/**
 * The version by which this app is judged, or null when it is not judged at all: a version of three numbers, a
 * known platform, and FIRST_GATED_APP_VERSION or above. Below it the app says nothing, as every app before the
 * mechanism did: the admin site counts those installs as "sends no version, never refused" (AppVersionPage
 * isSilent), so a build from this code that still says 1.1.0 (before `npm run version:bump`) must not be the
 * exception the admin's numbers do not see.
 */
export function judgedVersionOf(identity: AppIdentity | null): string | null {
  if (!identity || !isAppVersion(identity.version) || identity.platform === null) return null;
  return compareAppVersions(identity.version, FIRST_GATED_APP_VERSION) < 0 ? null : identity.version;
}

/**
 * The two headers of an identity: both, or none (the server judges only a request that has both, so half of
 * them says nothing). None below FIRST_GATED_APP_VERSION (judgedVersionOf).
 */
export function appVersionHeadersOf(identity: AppIdentity | null): Record<string, string> {
  const version = judgedVersionOf(identity);
  if (version === null || !identity?.platform) return {};
  return { [APP_VERSION_HEADER]: version, [APP_PLATFORM_HEADER]: identity.platform };
}

/** This app's two headers (none without a wiring, or when the app does not know its version). */
export function appVersionHeaders(): Record<string, string> {
  try {
    return appVersionHeadersOf(wiring?.identity() ?? null);
  } catch {
    return {};
  }
}

/** A 426 without a readable body: tells the listener to ask the check path. Never throws. */
export function signalAppTooOld(): void {
  try {
    wiring?.onSignal();
  } catch {
    // the gate must never break the call that met it
  }
}

function reportAppTooOld(body: AppTooOldBody): void {
  try {
    wiring?.onTooOld(body);
  } catch {
    // as above
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** What withAppVersion needs of a request and of an answer; each caller's own types are narrower or wider. */
interface WithHeaders {
  headers?: Record<string, string>;
}
interface Answer {
  status: number;
  headers?: unknown;
  text?: () => Promise<string>;
}

/**
 * `fetchFn` with the app's version on every request, and its 426 heard:
 * - the caller's headers stay, the app's two are added;
 * - any answer but a 426 is returned as it came;
 * - a 426: its body is read once here, the gate's (appTooOldOf) is reported, and the caller gets an answer of
 *   the same status and headers whose text() (and json()) give that same body, so it handles the refusal as it
 *   handles any other. A 426 that has no text() is only a hint (signalAppTooOld).
 */
export function withAppVersion<I extends WithHeaders, R extends Answer>(
  fetchFn: (url: string, init: I) => Promise<R>,
): (url: string, init: I) => Promise<R> {
  return async (url, init) => {
    const answer = await fetchFn(url, { ...init, headers: { ...init.headers, ...appVersionHeaders() } });
    if (answer.status !== APP_TOO_OLD_STATUS) return answer;
    if (typeof answer.text !== 'function') {
      signalAppTooOld();
      return answer;
    }
    let text = '';
    try {
      text = await answer.text();
    } catch {
      // no body: the status alone is a hint
    }
    const body = appTooOldOf(answer.status, parseJson(text));
    if (body) reportAppTooOld(body);
    else signalAppTooOld();
    // A body is read once: the caller gets it again from here (Response.clone is not relied on in React Native).
    const again = {
      ok: false,
      status: answer.status,
      headers: answer.headers,
      text: () => Promise.resolve(text),
      json: () => Promise.resolve(parseJson(text)),
    };
    return again as unknown as R;
  };
}

/** What the app's HTTP calls pass to fetch. */
export interface AppFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

/** The app's way to the game server over HTTP: `fetch`, with the app's version on it and the gate's 426 heard. */
export const appFetch: (url: string, init: AppFetchInit) => Promise<Response> = withAppVersion(
  (url: string, init: AppFetchInit) => fetch(url, init),
);
