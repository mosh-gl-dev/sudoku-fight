import {
  APP_PLATFORM_HEADER,
  APP_VERSION_HEADER,
  type AppPlatform,
  appTooOldOf,
} from '@sudoku-fight/protocol';
import { eq } from 'drizzle-orm';

import { serverSettings } from '../db/schema';
import { createTestDb, quietLog, type TestDb } from '../testing';
import {
  AppVersionGate,
  appVersionVerdict,
  BadAppVersionError,
  dbMinAppVersionStore,
  isAppVersionGated,
  judgeAppVersion,
  MIN_APP_VERSION_SETTING,
  MIN_APP_VERSION_TTL_MS,
  type MinAppVersionRecord,
  MinAppVersionUnreadError,
  type MinAppVersionStore,
} from './gate';

/**
 * "The app is too old" on the server (rooms spec §3.5, §16.3, §19.1–19.2) [R46]: off unless a minimum is set,
 * kept per platform in server_settings and changed with no restart, and failing open on anything missing,
 * unreadable or broken.
 */

const T0 = Date.UTC(2026, 10, 26, 12);

class MemoryStore implements MinAppVersionStore {
  record: MinAppVersionRecord | null = null;
  reads = 0;
  writes = 0;
  failing = false;
  /** Set: reads (writes) wait for it. */
  readGate: Promise<void> | null = null;
  writeGate: Promise<void> | null = null;
  async read() {
    this.reads++;
    // What the database held when the read started.
    const record = this.record;
    if (this.readGate) await this.readGate;
    if (this.failing) throw new Error('db down');
    return record;
  }
  async write(record: MinAppVersionRecord) {
    this.writes++;
    if (this.writeGate) await this.writeGate;
    this.record = record;
  }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

function setup(floor?: Partial<Record<AppPlatform, string | null>>) {
  let now = T0;
  const store = new MemoryStore();
  const errors: string[] = [];
  const gate = new AppVersionGate({
    store,
    now: () => now,
    log: { error: (message) => errors.push(message) },
    ...(floor === undefined ? null : { floor }),
  });
  return { gate, store, errors, advance: (ms: number) => (now += ms) };
}

const stored = (
  android: string | null,
  ios: string | null,
  by = 'admin@example.com',
): MinAppVersionRecord => ({
  min: { android, ios },
  updatedAt: T0 - 1000,
  updatedBy: by,
});

describe('AppVersionGate', () => {
  it('no stored row and no floor: no minimum, on either platform (the default: nobody is refused)', async () => {
    const { gate, store } = setup();
    expect(gate.minFor('android')).toBeNull();
    expect(gate.minFor('ios')).toBeNull();
    expect(await gate.state()).toEqual({
      min: { android: null, ios: null },
      floor: { android: null, ios: null },
      effective: { android: null, ios: null },
      updatedAt: null,
      updatedBy: null,
    });
    expect(gate.minFor('android')).toBeNull();
    expect(store.writes).toBe(0);
  });

  it('a stored row is read and used per platform', async () => {
    const { gate, store } = setup();
    store.record = stored('1.3.0', null);
    expect(await gate.state()).toEqual({
      min: { android: '1.3.0', ios: null },
      floor: { android: null, ios: null },
      effective: { android: '1.3.0', ios: null },
      updatedAt: T0 - 1000,
      updatedBy: 'admin@example.com',
    });
    expect(gate.minFor('android')).toBe('1.3.0');
    expect(gate.minFor('ios')).toBeNull();
  });

  it('the floor of the settings and the admin value: the higher wins, per platform', async () => {
    const { gate, store } = setup({ android: '1.5.0', ios: '1.2.0' });
    // Before anything is read, the floor already holds.
    expect(gate.minFor('android')).toBe('1.5.0');
    store.record = stored('1.4.0', '1.10.0');
    const state = await gate.state();
    expect(state.min).toEqual({ android: '1.4.0', ios: '1.10.0' });
    expect(state.floor).toEqual({ android: '1.5.0', ios: '1.2.0' });
    expect(state.effective).toEqual({ android: '1.5.0', ios: '1.10.0' });
    expect([gate.minFor('android'), gate.minFor('ios')]).toEqual(['1.5.0', '1.10.0']);
  });

  it('a floor that is not a version counts as none', () => {
    const { gate } = setup({ android: 'latest', ios: '' });
    expect([gate.minFor('android'), gate.minFor('ios')]).toEqual([null, null]);
  });

  it('set() takes effect at once in this process, per platform, and says who and when', async () => {
    const { gate, store, advance } = setup();
    advance(500);
    expect(await gate.set('android', '1.3.0', 'admin@example.com')).toEqual({
      min: { android: '1.3.0', ios: null },
      floor: { android: null, ios: null },
      effective: { android: '1.3.0', ios: null },
      updatedAt: T0 + 500,
      updatedBy: 'admin@example.com',
    });
    expect(gate.minFor('android')).toBe('1.3.0');
    expect(gate.minFor('ios')).toBeNull();
    expect(store.record?.min).toEqual({ android: '1.3.0', ios: null });

    // The other platform keeps its value.
    await gate.set('ios', '1.2.5', 'admin@example.com');
    expect(store.record?.min).toEqual({ android: '1.3.0', ios: '1.2.5' });

    // Lowering and clearing let apps in again at once.
    await gate.set('android', '1.2.0', 'admin@example.com');
    expect(gate.minFor('android')).toBe('1.2.0');
    await gate.set('android', null, 'admin@example.com');
    expect(gate.minFor('android')).toBeNull();
    expect(gate.minFor('ios')).toBe('1.2.5');
  });

  it('set() keeps the other platform as it is stored now, not as it was read a while ago', async () => {
    const { gate, store } = setup();
    await gate.state();
    // Another machine set iOS meanwhile.
    store.record = stored(null, '1.4.0', 'other@example.com');
    await gate.set('android', '1.3.0', 'admin@example.com');
    expect(store.record.min).toEqual({ android: '1.3.0', ios: '1.4.0' });
  });

  it('set() with the stored value never read (the database failing) writes nothing: the other platform stays', async () => {
    const { gate, store, errors } = setup();
    store.record = stored('1.3.0', '1.4.0');
    store.failing = true;
    await expect(gate.set('android', '1.3.1', 'admin@example.com')).rejects.toBeInstanceOf(
      MinAppVersionUnreadError,
    );
    expect(store.writes).toBe(0);
    expect(store.record.min).toEqual({ android: '1.3.0', ios: '1.4.0' });
    expect(errors.length).toBeGreaterThan(0);
    // The database is back: the same set() keeps iOS.
    store.failing = false;
    await gate.set('android', '1.3.1', 'admin@example.com');
    expect(store.record.min).toEqual({ android: '1.3.1', ios: '1.4.0' });
  });

  it('set() after one good read goes on when a later read fails (the last value read is kept)', async () => {
    const { gate, store, advance } = setup();
    store.record = stored(null, '1.4.0');
    await gate.state();
    store.failing = true;
    advance(MIN_APP_VERSION_TTL_MS);
    await gate.set('android', '1.3.0', 'admin@example.com');
    expect(store.record.min).toEqual({ android: '1.3.0', ios: '1.4.0' });
  });

  it('set() refuses anything that is not a version, and writes nothing', async () => {
    const { gate, store } = setup();
    for (const bad of ['', '1.2', 'latest', '1.2.0-beta', ' 1.2.0', '01.2.0'])
      await expect(gate.set('android', bad, 'a@b.c')).rejects.toBeInstanceOf(BadAppVersionError);
    await expect(gate.set('web' as AppPlatform, '1.2.0', 'a@b.c')).rejects.toBeInstanceOf(BadAppVersionError);
    expect(store.writes).toBe(0);
    expect(gate.minFor('android')).toBeNull();
  });

  it('a read that started before a set() finished does not overwrite it', async () => {
    const store = new MemoryStore();
    // ttlMs 0: every minFor() starts a read.
    const gate = new AppVersionGate({ store, now: () => T0, log: quietLog(), ttlMs: 0 });
    let releaseWrite = () => {};
    let releaseRead = () => {};
    store.writeGate = new Promise<void>((resolve) => (releaseWrite = resolve));
    const setting = gate.set('android', '1.3.0', 'admin@example.com');
    await settle(); // set() has read, and waits in its write
    store.readGate = new Promise<void>((resolve) => (releaseRead = resolve));
    expect(gate.minFor('android')).toBeNull(); // starts a read of the old value ("no row"), which waits
    await settle();
    releaseWrite();
    await setting;
    expect(gate.minFor('android')).toBe('1.3.0');
    releaseRead(); // the old read lands after the set
    await settle();
    expect(gate.minFor('android')).toBe('1.3.0');
  });

  it('a value changed elsewhere (another machine) shows after the TTL, read in the background', async () => {
    const { gate, store, advance } = setup();
    await gate.state();
    expect(store.reads).toBe(1);
    store.record = stored('1.3.0', null);

    // Within the TTL: the value in memory, no read.
    advance(MIN_APP_VERSION_TTL_MS - 1);
    expect(gate.minFor('android')).toBeNull();
    expect(store.reads).toBe(1);

    // After it: this call still answers from memory, and starts one read.
    advance(1);
    expect(gate.minFor('android')).toBeNull();
    expect(gate.minFor('android')).toBeNull();
    await settle();
    expect(store.reads).toBe(2);
    expect(gate.minFor('android')).toBe('1.3.0');
  });

  it('a failed read keeps the last value and is logged; before the first read nobody is refused', async () => {
    const { gate, store, errors, advance } = setup();
    store.failing = true;
    expect(gate.minFor('android')).toBeNull();
    await settle();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/could not be read/);
    expect(gate.minFor('android')).toBeNull();
    // state() does not throw either.
    advance(MIN_APP_VERSION_TTL_MS);
    expect((await gate.state()).effective).toEqual({ android: null, ios: null });

    store.failing = false;
    store.record = stored('1.3.0', null);
    advance(MIN_APP_VERSION_TTL_MS);
    await gate.state();
    expect(gate.minFor('android')).toBe('1.3.0');

    // The database goes away again: the last value stays.
    store.failing = true;
    advance(MIN_APP_VERSION_TTL_MS);
    expect(gate.minFor('android')).toBe('1.3.0');
    await settle();
    expect(gate.minFor('android')).toBe('1.3.0');
  });

  it('a store that throws before it returns a promise (a database not open yet) refuses nobody', async () => {
    const errors: string[] = [];
    const gate = new AppVersionGate({
      store: {
        read: () => {
          throw new Error('The database is not open yet');
        },
        write: () => Promise.resolve(),
      },
      now: () => T0,
      log: { error: (m) => errors.push(m) },
    });
    expect(() => gate.minFor('android')).not.toThrow();
    expect(gate.minFor('android')).toBeNull();
    await expect(gate.state()).resolves.toMatchObject({ effective: { android: null, ios: null } });
    expect(errors.length).toBeGreaterThan(0);
  });

  it('a log that throws does not make a failed read worse', async () => {
    const gate = new AppVersionGate({
      store: { read: () => Promise.reject(new Error('db down')), write: () => Promise.resolve() },
      now: () => T0,
      log: {
        error: () => {
          throw new Error('the log is down too');
        },
      },
    });
    await expect(gate.state()).resolves.toMatchObject({ effective: { android: null, ios: null } });
  });

  it('a junk stored value is treated as no minimum', async () => {
    const { gate, store } = setup();
    store.record = { min: { android: 'latest', ios: 7 } as never, updatedAt: T0, updatedBy: null };
    expect((await gate.state()).min).toEqual({ android: null, ios: null });
    expect(gate.minFor('android')).toBeNull();
  });
});

describe('dbMinAppVersionStore (server_settings)', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  }, 30_000);
  beforeEach(() => t.reset());
  afterAll(() => t.close());

  it('no row: null; a written record is read back, one row under its key', async () => {
    const store = dbMinAppVersionStore(() => t.db);
    expect(await store.read()).toBeNull();
    await store.write({
      min: { android: '1.3.0', ios: null },
      updatedAt: T0,
      updatedBy: 'admin@example.com',
    });
    expect(await store.read()).toEqual({
      min: { android: '1.3.0', ios: null },
      updatedAt: T0,
      updatedBy: 'admin@example.com',
    });
    await store.write({ min: { android: null, ios: '2.0.0' }, updatedAt: T0 + 5, updatedBy: 'password' });
    expect(await t.db.select().from(serverSettings)).toEqual([
      expect.objectContaining({
        key: MIN_APP_VERSION_SETTING,
        value: { android: null, ios: '2.0.0' },
        updatedBy: 'password',
      }),
    ]);
    expect(MIN_APP_VERSION_SETTING).toBe('min_app_version');
  });

  it.each([
    ['a string', '"1.3.0"'],
    ['a number', '13'],
    ['an array', '["1.3.0"]'],
    ['other keys', '{"min":"1.3.0"}'],
    ['junk versions', '{"android":"latest","ios":"1.2"}'],
    ['a number for a version', '{"android":130}'],
  ])('a stored value that is %s is no minimum', async (_what, json) => {
    await t.db
      .insert(serverSettings)
      .values({ key: MIN_APP_VERSION_SETTING, value: JSON.parse(json) as unknown, updatedAt: new Date(T0) });
    const gate = new AppVersionGate({ store: dbMinAppVersionStore(t.db), now: () => T0, log: quietLog() });
    expect((await gate.state()).effective).toEqual({ android: null, ios: null });
  });

  it('one good platform next to a junk one: the good one holds', async () => {
    await t.db.insert(serverSettings).values({
      key: MIN_APP_VERSION_SETTING,
      value: { android: '1.3.0', ios: 'soon' },
      updatedAt: new Date(T0),
    });
    const gate = new AppVersionGate({ store: dbMinAppVersionStore(t.db), now: () => T0, log: quietLog() });
    expect((await gate.state()).effective).toEqual({ android: '1.3.0', ios: null });
  });

  it('the gate over the database: set, read by another gate (another machine), cleared', async () => {
    const a = new AppVersionGate({ store: dbMinAppVersionStore(t.db), now: () => T0, log: quietLog() });
    const b = new AppVersionGate({ store: dbMinAppVersionStore(t.db), now: () => T0, log: quietLog() });
    await a.set('android', '1.3.0', 'admin@example.com');
    expect((await b.state()).effective.android).toBe('1.3.0');
    await a.set('android', null, 'admin@example.com');
    const [row] = await t.db
      .select()
      .from(serverSettings)
      .where(eq(serverSettings.key, MIN_APP_VERSION_SETTING));
    expect(row?.value).toEqual({ android: null, ios: null });
  });
});

// ---- which requests are judged, and the answer ---------------------------------------------------------------

/** A gate with fixed minimums, counting how often it is asked. */
function fixed(min: Partial<Record<AppPlatform, string | null>>) {
  let asked = 0;
  return {
    minFor: (platform: AppPlatform) => {
      asked++;
      return min[platform] ?? null;
    },
    asked: () => asked,
  };
}

const VERSION = APP_VERSION_HEADER.toLowerCase();
const PLATFORM = APP_PLATFORM_HEADER.toLowerCase();
const STORES = { android: 'https://play.google.com/store/apps/details?id=com.mosheg.sudokufight', ios: null };

const request = (method: string, url: string, headers: Record<string, string | string[]> = {}) => ({
  method,
  url,
  headers,
});
const from = (version: string, platform = 'android') => ({ [VERSION]: version, [PLATFORM]: platform });

/** [method, path, refused when too old] */
const PATHS: [string, string, boolean][] = [
  ['GET', '/health', true],
  ['HEAD', '/health', true],
  ['GET', '/health?x=1', true],
  ['GET', '/v1/me', true],
  ['PATCH', '/v1/me', true],
  ['DELETE', '/v1/me', true],
  ['POST', '/v1/users', true],
  ['GET', '/v1/names/available?name=x', true],
  ['GET', '/v1/me/games', true],
  ['GET', '/v1/games/abc/replay', true],
  ['GET', '/v1/leaderboard', true],
  ['PUT', '/v1/me/levels', true],
  ['POST', '/v1/reports', true],
  // The retired routes of 1.0.4 (a bare 404 behind it) and the rooms' reads are judged as every /v1 route.
  ['POST', '/v1/rooms', true],
  ['POST', '/v1/rooms/join', true],
  ['GET', '/v1/rooms/mine', true],
  ['GET', '/v1/rooms/visited', true],
  ['DELETE', '/v1/rooms/mine/bans/abc', true],
  // The settings of A2 too.
  ['PATCH', '/v1/rooms/mine', true],
  ['POST', '/v1/rooms/mine/code', true],
  // Judged by the rooms router itself (a player of the room's running game gets back in) [R77].
  ['POST', '/v1/rooms/mine/enter', false],
  ['POST', '/v1/rooms/code/join', false],
  ['POST', '/v1/rooms/code/join/', false],
  ['POST', '/v1/rooms/back', false],
  ['POST', '/v1/rooms/visited/join', false],
  // Phase B: the entry from the list too; the list itself is judged by the guard.
  ['POST', '/v1/rooms/public/join', false],
  ['GET', '/v1/rooms/public', true],
  ['GET', '/v1/rooms/code/join', true],
  ['GET', '/v1/anything/new', true],
  ['GET', '/V1/Me', true],
  ['POST', '/matchmake/joinOrCreate/matchmaking', true],
  ['POST', '/matchmake/create/game', true],
  ['POST', '/matchmake/join/game', true],
  ['POST', '/matchmake/joinOrCreate/echo', true],
  // Never refused: the usage reports, a return to a running game, and everything a browser opens.
  ['POST', '/v1/events', false],
  ['POST', '/v1/events/', false],
  ['POST', '/v1/events?x=1', false],
  ['POST', '/V1/Events', false],
  ['POST', '/matchmake/reconnect/abc123', false],
  // The way back into a running game: the ranked resume after the app was killed, a retry by the room's id.
  ['POST', '/matchmake/joinById/abc123', false],
  ['GET', '/matchmake/joinOrCreate/matchmaking', false],
  ['POST', '/matchmake/somethingNew/game', false],
  ['POST', '/matchmake/', false],
  ['OPTIONS', '/matchmake/joinOrCreate/matchmaking', false],
  ['OPTIONS', '/v1/me', false],
  ['POST', '/health', false],
  ['GET', '/', false],
  ['GET', '/admin', false],
  ['GET', '/admin/api/overview', false],
  ['POST', '/admin/api/app-version/min', false],
  ['GET', '/r/123456', false],
  ['GET', '/legal/privacy', false],
  ['GET', '/.well-known/assetlinks.json', false],
  ['GET', '/dev/metrics', false],
  ['GET', '/v10/me', false],
  ['GET', '/healthz', false],
  ['GET', '/matchmaker', false],
];

describe('isAppVersionGated: an allow-list of paths', () => {
  it.each(PATHS)('%s %s → %s', (method, url, gated) => {
    expect(isAppVersionGated(method, url)).toBe(gated);
  });

  it('a request line without a method or a path is not judged', () => {
    expect(isAppVersionGated(undefined, undefined)).toBe(false);
    expect(isAppVersionGated('GET', undefined)).toBe(false);
  });

  it('an absolute-form target is read by its path', () => {
    expect(isAppVersionGated('GET', 'http://example.com/v1/me')).toBe(true);
    expect(isAppVersionGated('POST', 'http://example.com/v1/events')).toBe(false);
  });
});

describe('appVersionVerdict', () => {
  it.each(PATHS)('an old app on %s %s: refused %s', (method, url, gated) => {
    const verdict = appVersionVerdict(
      request(method, url, from('1.2.0')),
      fixed({ android: '1.3.0' }),
      STORES,
    );
    if (gated)
      expect(verdict).toEqual({
        error: 'appTooOld',
        message: 'appTooOld: minimum 1.3.0',
        minVersion: '1.3.0',
        storeUrl: STORES.android,
      });
    else expect(verdict).toBeNull();
  });

  it.each(PATHS)('no minimum set: %s %s passes, whatever the app says', (method, url) => {
    for (const version of ['0.0.1', '1.2.0', '99.0.0'])
      expect(appVersionVerdict(request(method, url, from(version)), fixed({}), STORES)).toBeNull();
  });

  it.each([
    ['no headers at all (an app before 1.2.0, a browser, a health check)', {}],
    ['a platform without a version', { [PLATFORM]: 'android' }],
    ['a version without a platform', { [VERSION]: '1.0.0' }],
    ['an unknown platform', { [VERSION]: '1.0.0', [PLATFORM]: 'web' }],
    ['a version of two numbers', { [VERSION]: '1.0', [PLATFORM]: 'android' }],
    ['a version with a suffix', { [VERSION]: '1.0.0-beta', [PLATFORM]: 'android' }],
    ['an empty version', { [VERSION]: '', [PLATFORM]: 'android' }],
    ['junk', { [VERSION]: 'DROP TABLE', [PLATFORM]: 'android' }],
  ])('%s passes on every path, and the gate is not even asked', (_what, headers) => {
    const gate = fixed({ android: '9.9.9', ios: '9.9.9' });
    for (const [method, url] of PATHS)
      expect(appVersionVerdict(request(method, url, headers), gate, STORES)).toBeNull();
    expect(gate.asked()).toBe(0);
  });

  it('the minimum itself and above pass; one patch below is refused', () => {
    const gate = fixed({ android: '1.10.0' });
    const on = (version: string) => appVersionVerdict(request('GET', '/health', from(version)), gate, STORES);
    expect(on('1.10.0')).toBeNull();
    expect(on('1.10.1')).toBeNull();
    expect(on('2.0.0')).toBeNull();
    expect(on('1.9.9')?.minVersion).toBe('1.10.0');
    expect(on('1.2.0')?.minVersion).toBe('1.10.0');
  });

  it('each platform against its own minimum, with its own store link (null when unset)', () => {
    const gate = fixed({ android: '1.3.0', ios: '1.5.0' });
    const on = (version: string, platform: string) =>
      appVersionVerdict(request('GET', '/v1/me', from(version, platform)), gate, STORES);
    expect(on('1.4.0', 'android')).toBeNull();
    expect(on('1.4.0', 'ios')).toMatchObject({ minVersion: '1.5.0', storeUrl: null });
    expect(on('1.2.0', 'Android')).toMatchObject({ minVersion: '1.3.0', storeUrl: STORES.android });
    // A platform without a minimum is never refused.
    expect(
      appVersionVerdict(request('GET', '/v1/me', from('0.0.1', 'ios')), fixed({ android: '9.0.0' })),
    ).toBeNull();
    // No store links given at all.
    expect(appVersionVerdict(request('GET', '/v1/me', from('1.0.0')), gate)?.storeUrl).toBeNull();
  });

  it('a repeated version header: the first counts', () => {
    const gate = fixed({ android: '1.3.0' });
    expect(
      appVersionVerdict(
        request('GET', '/health', { [VERSION]: ['1.2.0', '9.9.9'], [PLATFORM]: 'android' }),
        gate,
      )?.minVersion,
    ).toBe('1.3.0');
  });

  it('a gate that hands back junk refuses nobody', () => {
    const junk = { minFor: () => 'latest' };
    expect(appVersionVerdict(request('GET', '/health', from('1.0.0')), junk)).toBeNull();
  });

  it("the answer is what the app's own reading takes (protocol appTooOldOf)", () => {
    const body = appVersionVerdict(
      request('GET', '/health', from('1.2.0')),
      fixed({ android: '1.3.0' }),
      STORES,
    );
    expect(appTooOldOf(426, JSON.parse(JSON.stringify(body)))).toEqual(body);
  });
});

describe('judgeAppVersion (a route that decides itself: the room entries) [R77]', () => {
  it('judges the headers alone, on any path; no version or no minimum: null', () => {
    const gate = fixed({ android: '1.3.0' });
    const on = (headers: Record<string, string>) =>
      judgeAppVersion(request('POST', '/v1/rooms/code/join', headers), gate, STORES);
    expect(on(from('1.2.0'))).toMatchObject({
      error: 'appTooOld',
      minVersion: '1.3.0',
      storeUrl: STORES.android,
    });
    expect(on(from('1.3.0'))).toBeNull();
    expect(on({})).toBeNull();
    expect(on({ [VERSION]: '1.2', [PLATFORM]: 'android' })).toBeNull();
    expect(judgeAppVersion(request('POST', '/v1/rooms/code/join', from('1.2.0')), fixed({}))).toBeNull();
    // appVersionVerdict leaves that path to its router.
    expect(appVersionVerdict(request('POST', '/v1/rooms/code/join', from('1.2.0')), gate)).toBeNull();
  });
});
