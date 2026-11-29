import type { IncomingHttpHeaders } from 'node:http';

import {
  APP_PLATFORM_HEADER,
  APP_PLATFORMS,
  APP_VERSION_HEADER,
  type AppPlatform,
  appPlatformOf,
  type AppTooOldBody,
  appTooOldBody,
  higherAppVersion,
  isAppTooOld,
  isAppVersion,
  ROOMS_PATHS,
  TELEMETRY_PATH,
} from '@sudoku-fight/protocol';
import { eq } from 'drizzle-orm';

import type { Db } from '../db';
import { serverSettings } from '../db/schema';
import { pathnameOf } from '../http/cors';
import type { GameRoomLog } from '../rooms/GameRoom';

/**
 * "The app is too old" on the server (rooms spec §3.5, §16.3, §19; the contract: protocol appVersion.ts)
 * [R46, R54]: the lowest app version this server takes, per platform, and the answer for a request below it.
 *
 * OFF BY DEFAULT, AND FAILING OPEN. Nobody is refused unless a minimum is set for the request's platform, and
 * the request itself says a version below it:
 * - no row in server_settings and no MIN_APP_VERSION_* (the default everywhere) → no minimum → no 426, ever;
 * - a request without X-App-Version (every app before 1.2.0, a browser, Fly's health check, the QA agent), with
 *   a version that is not three numbers, or without a known X-App-Platform → passes, and the database is not
 *   even asked;
 * - the minimum not read yet, or a read that failed → the last value read (none before the first), and the
 *   failure is logged; a stored value that is not a version → none;
 * - anything this code throws while judging a request → the request passes (http/guard.ts catches it).
 *
 * Where the minimum is kept (two levels, the higher wins per platform):
 * - the admin site's value: one row of server_settings (key MIN_APP_VERSION_SETTING, value
 *   `{ "android": "1.2.0" | null, "ios": "1.2.0" | null }`), changed with no restart or deploy (admin/appVersion.ts,
 *   an admin_audit row each time). set() takes effect at once in this process; another machine sees it within
 *   MIN_APP_VERSION_TTL_MS, read in the background by the first gated request after that.
 * - the floor: MIN_APP_VERSION_ANDROID / MIN_APP_VERSION_IOS of the server's settings (config.appVersion), unset
 *   by default. The way to raise the minimum when the admin site cannot be used; a deploy changes it.
 *
 * Which requests are judged (appVersionVerdict; an allow-list, so a path nobody thought of is never refused):
 * - GET /health: the app's own check (at start, on every return to the foreground);
 * - everything under /v1, before sign-in and rate limits, EXCEPT POST /v1/events: the usage reports must still
 *   arrive (`app_update_required`, and installs.app_version, which shows who is stuck on an old version); and
 *   EXCEPT the room entries (POST /v1/rooms/mine/enter, code/join, back, visited/join, public/join), which the rooms
 *   router judges itself (roomsPermanent/router.ts, judgeAppVersion): a player of the room's running game gets a
 *   ticket back into it (the way back to its game), anyone else gets the 426;
 * - POST /matchmake/{create,join,joinOrCreate}/…: a new game or seat.
 * Never: /matchmake/reconnect/…, /matchmake/joinById/… and every WebSocket upgrade: the ways back into a running
 * game (a dropped connection, the ranked game the app rejoins after its process was killed: the room gives the
 * seat back to its own account only), or into a seat reserved before the minimum was raised (a room's waiting
 * room and its game are entered with seat reservations over the WebSocket: never judged). A game goes on to its
 * end [R77]. Also never: /admin, /legal, /r/…, /.well-known, /dev (browsers' paths); OPTIONS.
 */

/** server_settings.key of the minimum app version. */
export const MIN_APP_VERSION_SETTING = 'min_app_version';

/** How long a value read from the database is used before it is read again (ms). */
export const MIN_APP_VERSION_TTL_MS = 10_000;

/** A version per platform; null: none. */
export type AppVersions = Record<AppPlatform, string | null>;

export const NO_APP_VERSIONS: AppVersions = { android: null, ios: null };

/** What is stored: the admin site's minimums, who changed them last and when. */
export interface MinAppVersionRecord {
  min: AppVersions;
  /** Epoch ms. */
  updatedAt: number;
  /** The admin's address (server_settings.updated_by), or null. */
  updatedBy: string | null;
}

/** Where the minimum is kept (dbMinAppVersionStore: server_settings). */
export interface MinAppVersionStore {
  /** The stored minimums, or null when none was ever set. */
  read(): Promise<MinAppVersionRecord | null>;
  write(record: MinAppVersionRecord): Promise<void>;
}

/** The gate as the admin site shows it. */
export interface AppVersionGateState {
  /** The admin site's value. */
  min: AppVersions;
  /** MIN_APP_VERSION_ANDROID / MIN_APP_VERSION_IOS. */
  floor: AppVersions;
  /** What is enforced: the higher of the two. */
  effective: AppVersions;
  updatedAt: number | null;
  updatedBy: string | null;
}

/** set() with something that is not a version of three numbers (or null). */
export class BadAppVersionError extends Error {
  constructor(value: unknown) {
    super(`Not an app version (three numbers, e.g. 1.2.0): ${String(value).slice(0, 40)}`);
    this.name = 'BadAppVersionError';
  }
}

/**
 * set() before this process ever read the stored minimum (the database failed every read so far): writing then
 * would put the other platform's minimum back to "none". Nothing is written; the admin tries again.
 */
export class MinAppVersionUnreadError extends Error {
  constructor() {
    super('The stored minimum could not be read, so nothing was changed. Try again in a moment.');
    this.name = 'MinAppVersionUnreadError';
  }
}

export interface AppVersionGateOptions {
  store: MinAppVersionStore;
  now: () => number;
  log: Pick<GameRoomLog, 'error'>;
  /** config.appVersion?.floor; absent: none. A value that is not a version counts as none. */
  floor?: Partial<AppVersions>;
  ttlMs?: number;
}

/** Only versions pass; anything else is "none". */
const versionOrNull = (value: unknown): string | null => (isAppVersion(value) ? value : null);

const cleanVersions = (value: unknown): AppVersions => {
  const v = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  return { android: versionOrNull(v.android), ios: versionOrNull(v.ios) };
};

export class AppVersionGate {
  private readonly store: MinAppVersionStore;
  private readonly now: () => number;
  private readonly log: Pick<GameRoomLog, 'error'>;
  private readonly ttlMs: number;
  private readonly floor: AppVersions;
  private record: MinAppVersionRecord | null = null;
  /** When the value in memory was read (null: never). */
  private readAt: number | null = null;
  private reading: Promise<void> | null = null;
  /** A read of the store succeeded at least once (set() needs it: the other platform's value). */
  private readOnce = false;
  /** Bumped by set(): a read that started before a set() does not overwrite it. */
  private version = 0;

  constructor(options: AppVersionGateOptions) {
    this.store = options.store;
    this.now = options.now;
    this.log = options.log;
    this.ttlMs = options.ttlMs ?? MIN_APP_VERSION_TTL_MS;
    this.floor = cleanVersions(options.floor);
  }

  /**
   * The minimum enforced for this platform now, or null for none (synchronous: every gated request). The last
   * value read; an old one is read again in the background.
   */
  minFor(platform: AppPlatform): string | null {
    if (this.readAt === null || this.now() - this.readAt >= this.ttlMs) void this.load();
    return higherAppVersion(this.floor[platform], this.record?.min[platform] ?? null);
  }

  /** Reads the stored minimum now (the admin site's GET; and at start, so the first requests know it). */
  async state(): Promise<AppVersionGateState> {
    await this.load();
    return this.describe();
  }

  /**
   * Sets one platform's minimum (the admin site's POST); null clears it. In effect at once in this process.
   * Throws BadAppVersionError for anything that is not three numbers, before anything is written; and
   * MinAppVersionUnreadError, writing nothing, when the stored value was never read (it would erase the other
   * platform's minimum).
   */
  async set(platform: AppPlatform, version: string | null, by: string | null): Promise<AppVersionGateState> {
    if (!APP_PLATFORMS.includes(platform)) throw new BadAppVersionError(platform);
    if (version !== null && !isAppVersion(version)) throw new BadAppVersionError(version);
    // The other platform's value as it is stored now, not as it was read a while ago.
    await this.load();
    if (!this.readOnce) throw new MinAppVersionUnreadError();
    const record: MinAppVersionRecord = {
      min: { ...(this.record?.min ?? NO_APP_VERSIONS), [platform]: version },
      updatedAt: this.now(),
      updatedBy: by,
    };
    await this.store.write(record);
    this.readOnce = true;
    this.version++;
    this.record = record;
    this.readAt = this.now();
    return this.describe();
  }

  private describe(): AppVersionGateState {
    const min = this.record?.min ?? NO_APP_VERSIONS;
    return {
      min: { ...min },
      floor: { ...this.floor },
      effective: {
        android: higherAppVersion(this.floor.android, min.android),
        ios: higherAppVersion(this.floor.ios, min.ios),
      },
      updatedAt: this.record?.updatedAt ?? null,
      updatedBy: this.record?.updatedBy ?? null,
    };
  }

  /** One read at a time; a failed one keeps the last value, is logged, and is tried again after ttlMs. Never rejects. */
  private load(): Promise<void> {
    if (this.reading) return this.reading;
    const version = this.version;
    // The store may throw before it returns a promise (a database not open yet): inside the chain, so it is caught.
    const reading = Promise.resolve()
      .then(() => this.store.read())
      .then(
        (record) => {
          this.readOnce = true;
          if (this.version === version)
            this.record = record === null ? null : { ...record, min: cleanVersions(record.min) };
        },
        (error: unknown) => {
          try {
            this.log.error('[appVersion] the minimum could not be read; keeping the last value', error);
          } catch {
            // The log itself failed: the last value stays, like after any failed read.
          }
        },
      )
      .finally(() => {
        this.readAt = this.now();
        this.reading = null;
      });
    this.reading = reading;
    return reading;
  }
}

/** The minimum in server_settings: one row, `{ "android": …, "ios": … }`. */
export function dbMinAppVersionStore(db: Db | (() => Db)): MinAppVersionStore {
  const database = typeof db === 'function' ? db : () => db;
  return {
    async read() {
      const [row] = await database()
        .select({
          value: serverSettings.value,
          updatedAt: serverSettings.updatedAt,
          updatedBy: serverSettings.updatedBy,
        })
        .from(serverSettings)
        .where(eq(serverSettings.key, MIN_APP_VERSION_SETTING));
      if (row === undefined) return null;
      // Anything but a version of three numbers is "none".
      return { min: cleanVersions(row.value), updatedAt: row.updatedAt.getTime(), updatedBy: row.updatedBy };
    },
    async write({ min, updatedAt, updatedBy }) {
      const at = new Date(updatedAt);
      const value = cleanVersions(min);
      await database()
        .insert(serverSettings)
        .values({ key: MIN_APP_VERSION_SETTING, value, updatedAt: at, updatedBy })
        .onConflictDoUpdate({ target: serverSettings.key, set: { value, updatedAt: at, updatedBy } });
    },
  };
}

// ---- judging a request ------------------------------------------------------------------------------------------

/**
 * The Colyseus matchmaking calls that open a game or take a new seat (lower case). `reconnect` and `joinById`
 * are not: they are the way back into a game already running (rankedResume.ts, remoteGameHost's retry). The app
 * reaches every new seat through a gated call first (the ranked queue's joinOrCreate, the room entries).
 */
const GATED_MATCHMAKE_METHODS: ReadonlySet<string> = new Set(['create', 'join', 'joinorcreate']);

/** Judged by the rooms router itself, after sign-in (a player of the room's running game passes). */
const ROOM_ENTRY_PATHS: ReadonlySet<string> = new Set([
  ROOMS_PATHS.mineEnter,
  ROOMS_PATHS.codeJoin,
  ROOMS_PATHS.back,
  ROOMS_PATHS.visitedJoin,
  // Phase B (stage 20): the entry from the public list.
  ROOMS_PATHS.publicJoin,
]);

/**
 * Whether a too-old app is refused on this method and path (see the list at the top). An allow-list: anything
 * not named here passes.
 */
export function isAppVersionGated(method: string | undefined, url: string | undefined): boolean {
  const verb = (method ?? 'GET').toUpperCase();
  if (verb === 'OPTIONS') return false;
  const path = pathnameOf(url ?? '/');
  if (path === '/health') return verb === 'GET' || verb === 'HEAD';
  if (path === '/v1' || path.startsWith('/v1/')) {
    // The usage reports always arrive, whatever the version. A room entry is judged by its router.
    const bare = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
    if (ROOM_ENTRY_PATHS.has(bare) && verb === 'POST') return false;
    return bare !== TELEMETRY_PATH;
  }
  if (path.startsWith('/matchmake/')) {
    return verb === 'POST' && GATED_MATCHMAKE_METHODS.has(path.split('/')[2] ?? '');
  }
  return false;
}

/** What the verdict needs of the gate. */
export type AppVersionMinimums = Pick<AppVersionGate, 'minFor'>;

/** What the verdict needs of a request (node's IncomingMessage has them). */
export interface JudgedRequest {
  method?: string | undefined;
  url?: string | undefined;
  headers: IncomingHttpHeaders;
}

const VERSION_HEADER = APP_VERSION_HEADER.toLowerCase();
const PLATFORM_HEADER = APP_PLATFORM_HEADER.toLowerCase();

/**
 * The answer for a request from an app that is too old (status 426, protocol AppTooOldBody), or null when the
 * request goes on as usual. The headers are read first: a request without a version and a platform never
 * reaches the gate (so it never reads the database).
 */
export function appVersionVerdict(
  req: JudgedRequest,
  gate: AppVersionMinimums,
  storeUrls?: Partial<AppVersions>,
): AppTooOldBody | null {
  if (!hasAppVersion(req)) return null;
  if (!isAppVersionGated(req.method, req.url)) return null;
  return judgeAppVersion(req, gate, storeUrls);
}

const hasAppVersion = (req: Pick<JudgedRequest, 'headers'>): boolean => {
  const raw = req.headers[VERSION_HEADER];
  return (
    isAppVersion(Array.isArray(raw) ? raw[0] : raw) && appPlatformOf(req.headers[PLATFORM_HEADER]) !== null
  );
};

/**
 * appVersionVerdict without the path list: for a route that decides itself whether the request is one to refuse
 * (roomsPermanent/router.ts, the room entries: not for a player of the room's running game). Null: not too old.
 */
export function judgeAppVersion(
  req: Pick<JudgedRequest, 'headers'>,
  gate: AppVersionMinimums,
  storeUrls?: Partial<AppVersions>,
): AppTooOldBody | null {
  const raw = req.headers[VERSION_HEADER];
  const version = Array.isArray(raw) ? raw[0] : raw;
  if (!isAppVersion(version)) return null;
  const platform = appPlatformOf(req.headers[PLATFORM_HEADER]);
  if (platform === null) return null;
  const min = gate.minFor(platform);
  if (!isAppTooOld(version, min) || min === null) return null;
  return appTooOldBody(min, storeUrls?.[platform] ?? null);
}
