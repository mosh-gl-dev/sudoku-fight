/**
 * "The app is too old" (rooms spec §3.5, §16.3, §19; work plan stage 16) [R46, R54]: the app says which version
 * it is on every call, and a server whose minimum is above it answers `appTooOld` instead of the route's answer.
 * The app then shows the "update required" screen in place of everything else.
 *
 * The app sends, on every HTTP request to the game server and on every Colyseus `/matchmake/*` request:
 *   X-App-Version:  <major>.<minor>.<patch>   (three numbers, e.g. 1.2.0: parseAppVersion)
 *   X-App-Platform: android | ios
 * Nothing is added to WebSocket frames or to join options, and PROTOCOL_VERSION stays as it is. (React Native's
 * WebSocket drops custom headers of the upgrade request, so nothing here may depend on them.)
 *
 * The server's answer for a version below the minimum of that platform:
 *   HTTP 426, Cache-Control: no-store, JSON AppTooOldBody
 *   { "error": "appTooOld", "message": "appTooOld: minimum 1.2.0", "minVersion": "1.2.0", "storeUrl": "https://…" | null }
 * on GET /health (APP_VERSION_CHECK_PATH: the app's own check, at start and on every return to the foreground),
 * on everything under /v1 but POST /v1/events (the usage reports still arrive, `app_update_required` among them),
 * and on POST /matchmake/{create,join,joinOrCreate,joinById}/… (the Colyseus SDK turns it into
 * MatchMakeError("appTooOld: minimum …", 426) and drops the body: isAppTooOldSignal, then ask the check path
 * for the body). Never on /matchmake/reconnect/… or a WebSocket upgrade: a game that is running, or a seat
 * already reserved, is not cut by a minimum raised meanwhile.
 *
 * Off by default, and failing open everywhere:
 * - no minimum set on the server (the default) → nobody is ever answered 426;
 * - no version header (every app before FIRST_GATED_APP_VERSION, a browser, a health check), a version that does
 *   not parse, or no platform → never too old;
 * - the app, on its side, believes a 426 only when its body is an AppTooOldBody whose `minVersion` is above the
 *   app's own version (appTooOldOf, then compareAppVersions), so a proxy's 426 or a server bug cannot lock out an
 *   app that is new enough.
 */

/** Request headers (HTTP header names are case-insensitive; Node lower-cases them). */
export const APP_VERSION_HEADER = 'X-App-Version';
export const APP_PLATFORM_HEADER = 'X-App-Platform';

/** The platforms a minimum is kept for. */
export const APP_PLATFORMS = ['android', 'ios'] as const;
export type AppPlatform = (typeof APP_PLATFORMS)[number];

/** The `error` of the answer, and the start of its `message`. */
export const APP_TOO_OLD = 'appTooOld';
/** The HTTP status of the answer. */
export const APP_TOO_OLD_STATUS = 426;

/**
 * The first app version that sends its version and knows the "update required" screen. Older apps (1.0.4–1.1.0)
 * send no header, so no minimum ever reaches them: they can only be replaced by hand.
 */
export const FIRST_GATED_APP_VERSION = '1.2.0';

/** Where the app asks "am I too old?": GET, with the two headers. 200 → no; 426 AppTooOldBody → yes. */
export const APP_VERSION_CHECK_PATH = '/health';

/** The body of the 426. */
export interface AppTooOldBody {
  error: typeof APP_TOO_OLD;
  /** `appTooOld: minimum <minVersion>`: what the Colyseus SDK keeps of the answer. */
  message: string;
  /** The lowest version the server takes from this platform. */
  minVersion: string;
  /** The store page of this platform (https), or null when the server has none set. */
  storeUrl: string | null;
}

/** A version as three numbers. */
export type AppVersionParts = readonly [major: number, minor: number, patch: number];

/** Three numbers of at most 5 digits each, no leading zeros, nothing before or after. */
const VERSION = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;

/** "1.2.0" → [1, 2, 0]; anything else (not a string, "1.2", "1.2.0-beta", " 1.2.0", "v1.2.0") → null. */
export function parseAppVersion(version: unknown): AppVersionParts | null {
  if (typeof version !== 'string') return null;
  const m = VERSION.exec(version);
  return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Whether this is a version as the header and the minimum take it. */
export const isAppVersion = (version: unknown): version is string => parseAppVersion(version) !== null;

/**
 * −1 when `a` is older than `b`, 1 when newer, 0 when the same: by numbers, so 1.10.0 is above 1.9.9. Both must
 * parse (parseAppVersion); one that does not counts as 0.0.0.
 */
export function compareAppVersions(a: string, b: string): -1 | 0 | 1 {
  const x = parseAppVersion(a) ?? [0, 0, 0];
  const y = parseAppVersion(b) ?? [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * The one rule: a version is too old only when it parses, a minimum is set and parses, and the version is below
 * it. No minimum, no version, or junk in either → not too old.
 */
export function isAppTooOld(version: unknown, min: unknown): boolean {
  if (!isAppVersion(version) || !isAppVersion(min)) return false;
  return compareAppVersions(version, min) < 0;
}

/** The higher of two minimums; null (none) is below everything. */
export function higherAppVersion(a: string | null, b: string | null): string | null {
  if (a === null || !isAppVersion(a)) return b !== null && isAppVersion(b) ? b : null;
  if (b === null || !isAppVersion(b)) return a;
  return compareAppVersions(a, b) >= 0 ? a : b;
}

/** The platform of an X-App-Platform header (any case; the first of a repeated header); else null. */
export function appPlatformOf(header: unknown): AppPlatform | null {
  const value: unknown = Array.isArray(header) ? header[0] : header;
  if (typeof value !== 'string') return null;
  const platform = value.trim().toLowerCase();
  return (APP_PLATFORMS as readonly string[]).includes(platform) ? (platform as AppPlatform) : null;
}

/** The body the server answers with. */
export function appTooOldBody(minVersion: string, storeUrl: string | null): AppTooOldBody {
  return { error: APP_TOO_OLD, message: `${APP_TOO_OLD}: minimum ${minVersion}`, minVersion, storeUrl };
}

/**
 * Reads an HTTP answer: the AppTooOldBody of a 426 whose JSON says `error: "appTooOld"` with a `minVersion` that
 * parses; anything else (another status, no body, a proxy's page, a junk version) → null. A `storeUrl` that is
 * not an https URL becomes null. The caller still compares `minVersion` with its own version before it acts.
 */
export function appTooOldOf(status: number, body: unknown): AppTooOldBody | null {
  if (status !== APP_TOO_OLD_STATUS || typeof body !== 'object' || body === null) return null;
  const { error, minVersion, storeUrl } = body as Record<string, unknown>;
  if (error !== APP_TOO_OLD || !isAppVersion(minVersion)) return null;
  return appTooOldBody(minVersion, isHttpsUrl(storeUrl) ? storeUrl : null);
}

function isHttpsUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 500 && /^https:\/\/[^\s/?#]+(?:[/?#]\S*)?$/.test(value);
}

/**
 * A matchmaking error of the Colyseus SDK (MatchMakeError `code` and `message`) that may be the 426: the SDK
 * keeps only the status and the message. It carries no minimum or store link, so it is only a hint: ask
 * APP_VERSION_CHECK_PATH for the body, and act on that.
 */
export function isAppTooOldSignal(code: unknown, message: unknown): boolean {
  return code === APP_TOO_OLD_STATUS || (typeof message === 'string' && message.startsWith(APP_TOO_OLD));
}

// ---------------------------------------------------------------------------------------------------------
// GET /health's answer (APP_VERSION_CHECK_PATH): the app already asks it at start and on every return to the
// foreground, so the server's switches the app must know ride along (rooms spec §10.1, stage 20).

/**
 * What this server has on now, for the app:
 * - `roomsPublic` (phase B, `rooms.public` in server_settings; ROOMS_PUBLIC_DEFAULT): the public rooms. Off: the
 *   app shows the four tabs of phase A, and no public setting anywhere.
 */
export interface ServerFeatures {
  roomsPublic: boolean;
}

/** GET /health → 200. */
export interface HealthReport {
  ok: true;
  engine: string;
  protocol: number;
  features: ServerFeatures;
}

/** Every switch off: an answer with no `features`, or one the app can't read. */
export const NO_SERVER_FEATURES: ServerFeatures = { roomsPublic: false };

/** The features of a /health answer; anything but an explicit true is off. */
export function readServerFeatures(body: unknown): ServerFeatures {
  if (typeof body !== 'object' || body === null) return { ...NO_SERVER_FEATURES };
  const features = (body as { features?: unknown }).features;
  if (typeof features !== 'object' || features === null) return { ...NO_SERVER_FEATURES };
  return { roomsPublic: (features as { roomsPublic?: unknown }).roomsPublic === true };
}
