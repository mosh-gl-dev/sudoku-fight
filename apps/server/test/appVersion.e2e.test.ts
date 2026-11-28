/**
 * "The app is too old" on the real server (Colyseus + Express + an in-memory PGlite, one port), end to end
 * (rooms spec §3.5, §16.3, §19.1–19.2; work plan stage 16) [R46, R54]:
 * - no minimum set (the default): nobody is refused, whatever version an app says;
 * - a minimum set on the admin site takes effect at once, with no restart: an app below it gets 426 `appTooOld`
 *   on GET /health, on a route of every /v1 router and on a new matchmaking seat (the Colyseus SDK sees
 *   MatchMakeError 426); lowering or clearing it lets the app in again at once;
 * - an app that sends no version (1.0.4–1.1.0), a browser and a health check are answered exactly as before;
 * - the usage reports (POST /v1/events) still arrive from an app that is too old;
 * - a running game survives a minimum raised in its middle: a dropped player reconnects and the game ends;
 *   a seat reserved before the raise is still taken; joinById (the ranked resume after the app was killed) is
 *   never refused for the version [R77];
 * - the browser's paths (/admin, /r/…, /legal, /.well-known) do not care about the headers;
 * - the floor of the server's settings (MIN_APP_VERSION_IOS here) holds from the start, and the admin site
 *   cannot go below it.
 */
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import { matchMaker } from '@colyseus/core';
import { Client } from '@colyseus/sdk';
import {
  ACCOUNT_PATHS,
  ADMIN_API_PREFIX,
  ADMIN_APP_VERSION_MIN_PATH,
  ADMIN_APP_VERSION_PATH,
  type AdminAppVersion,
  APP_PLATFORM_HEADER,
  APP_VERSION_CHECK_PATH,
  APP_VERSION_HEADER,
  type AppPlatform,
  appTooOldOf,
  devToken,
  FRIENDS_PATHS,
  ROOMS_PATHS,
  HISTORY_PATHS,
  isAppTooOldSignal,
  MATCHMAKING_ROOM_NAME,
  MODERATION_PATHS,
  PROGRESS_PATHS,
  TELEMETRY_PATH,
  type TelemetryBatch,
} from '@sudoku-fight/protocol';
import { eq } from 'drizzle-orm';

import { createAppServer } from '../src/app';
import { MIN_APP_VERSION_SETTING } from '../src/appVersion/gate';
import { DEFAULT_FRIENDS_LIMITS, NO_FRIENDS_LINKS } from '../src/config';
import { adminAudit, installs, serverSettings } from '../src/db/schema';
import { bankPuzzleSource } from '../src/game/puzzles';
import type { GameRoom } from '../src/rooms/GameRoom';
import { createTestDb, quietLog, signedInAdmin, testConfig, type TestDb } from '../src/testing';
import { FakeClient, type FakeClientOptions, type FakeResync } from '../src/testing/fakeClient';

const PLAY = 'https://play.google.com/store/apps/details?id=com.mosheg.sudokufight';
const IOS_FLOOR = '1.1.0';

let t: TestDb;
let server: ReturnType<typeof createAppServer>;
let base = '';
let cookie = '';
const fakes = new Set<FakeClient>();

/** The two headers of an app from 1.2.0 on. */
const app = (version: string, platform: AppPlatform = 'android'): Record<string, string> => ({
  [APP_VERSION_HEADER]: version,
  [APP_PLATFORM_HEADER]: platform,
});

interface Answer {
  status: number;
  body: unknown;
  cacheControl: string | null;
}

async function send(
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: unknown,
): Promise<Answer> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body === undefined ? null : { 'content-type': 'application/json' }),
      connection: 'close',
      ...headers,
    },
    ...(body === undefined ? null : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json: unknown = text;
  if ((res.headers.get('content-type') ?? '').includes('json') && text !== '') json = JSON.parse(text);
  return { status: res.status, body: json, cacheControl: res.headers.get('cache-control') };
}

/** Sets (or clears) a platform's minimum on the admin site, as an admin does. */
async function setMin(platform: AppPlatform, version: string | null): Promise<AdminAppVersion> {
  const res = await fetch(`${base}${ADMIN_API_PREFIX}${ADMIN_APP_VERSION_MIN_PATH}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', connection: 'close' },
    body: JSON.stringify({ platform, version }),
  });
  if (res.status !== 200) throw new Error(`setting the minimum: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { appVersion: AdminAppVersion }).appVersion;
}

const TOKEN = { authorization: `Bearer ${devToken('too-old-tester')}` };

/** One request of every kind an app makes over HTTP: [name, method, path, extra headers, body]. */
const APP_REQUESTS: [string, string, string, Record<string, string>, unknown?][] = [
  ['the check path', 'GET', APP_VERSION_CHECK_PATH, {}],
  ['accounts: me', 'GET', ACCOUNT_PATHS.me, TOKEN],
  ['accounts: a free name', 'GET', `${ACCOUNT_PATHS.namesAvailable}?name=Dana_77`, {}],
  ['accounts: register', 'POST', ACCOUNT_PATHS.users, {}, {}],
  ['history: my games', 'GET', HISTORY_PATHS.myGames, TOKEN],
  ['progress: the leaderboard', 'GET', PROGRESS_PATHS.leaderboard, {}],
  ['progress: my levels', 'GET', PROGRESS_PATHS.myLevels, TOKEN],
  ['moderation: my blocks', 'GET', MODERATION_PATHS.blocks, TOKEN],
  ['moderation: a report', 'POST', MODERATION_PATHS.reports, {}, {}],
  // The retired routes of 1.0.4 (a bare 404 behind the gate), and the permanent rooms (A1): an entry judges the
  // version itself (only a player of the room's running game passes), the reads are judged as every /v1 route.
  ['rooms: the retired create', 'POST', FRIENDS_PATHS.rooms, {}, {}],
  ['rooms: the retired join', 'POST', FRIENDS_PATHS.join, {}, { code: '000000' }],
  ['rooms: enter mine', 'POST', ROOMS_PATHS.mineEnter, TOKEN, {}],
  ['rooms: join by code', 'POST', ROOMS_PATHS.codeJoin, {}, { code: 'K7M4QX' }],
  ['rooms: back', 'POST', ROOMS_PATHS.back, TOKEN, { roomId: '0f6c4bde-6a51-4c3f-9a51-6f3c7b2e1a01' }],
  ['rooms: my room', 'GET', ROOMS_PATHS.mine, TOKEN],
  ['rooms: visited', 'GET', ROOMS_PATHS.visited, TOKEN],
  ['a /v1 path that is no route', 'GET', '/v1/nothing-here', {}],
  ['matchmaking: a new seat', 'POST', '/matchmake/joinOrCreate/echo', {}, {}],
  ['matchmaking: the ranked queue', 'POST', `/matchmake/joinOrCreate/${MATCHMAKING_ROOM_NAME}`, {}, {}],
];

/** What a browser, a health check and the QA agent open: [name, method, path]. */
const BROWSER_REQUESTS: [string, string, string][] = [
  ['the admin API', 'GET', `${ADMIN_API_PREFIX}/session`],
  ['the admin sign-in methods', 'GET', `${ADMIN_API_PREFIX}/auth/methods`],
  ['the admin site', 'GET', '/admin/'],
  ['a room link', 'GET', '/r/K7M4QX'],
  ['an old room link', 'GET', '/r/123456'],
  ['the privacy policy', 'GET', '/legal/privacy'],
  ['the terms', 'GET', '/legal/terms'],
  ['the Android app links', 'GET', FRIENDS_PATHS.assetLinks],
  ['the dev metrics', 'GET', '/dev/metrics'],
];

const answersOf = async (headers: Record<string, string>) => {
  const answers: Record<string, Answer> = {};
  for (const [name, method, path, extra, body] of APP_REQUESTS)
    answers[name] = await send(method, path, { ...extra, ...headers }, body);
  return answers;
};

beforeAll(async () => {
  t = await createTestDb();
  let draws = 0;
  server = createAppServer({
    gracefullyShutdown: false,
    db: t,
    config: testConfig({
      friends: {
        links: { ...NO_FRIENDS_LINKS, storeUrls: { android: PLAY, ios: null } },
        limits: DEFAULT_FRIENDS_LIMITS,
      },
      // Android: nothing set, as on every server by default. iOS: a floor from the settings.
      appVersion: { floor: { android: null, ios: IOS_FLOOR } },
    }),
    game: {
      puzzles: bankPuzzleSource({ nodeEnv: 'test', random: (n) => (draws++ * 7919) % n }),
      log: quietLog(),
      closeAfterGameMs: 1000,
    },
  });
  await server.listen(0);
  base = `http://127.0.0.1:${(server.transport.server!.address() as AddressInfo).port}`;
  cookie = (await signedInAdmin(base)).cookie;
}, 60_000);

afterEach(async () => {
  await setMin('android', null);
  await setMin('ios', null);
});

afterAll(async () => {
  await Promise.all([...fakes].map((c) => c.stop()));
  await server.gracefullyShutdown(false);
  server.transport.server?.closeAllConnections();
  // Colyseus leaves ~1 s matchmaker timers that are not unref'd; let them run out.
  await new Promise((r) => setTimeout(r, 1100));
  await t.close();
});

describe('no minimum set (the default)', () => {
  it('nothing is stored, and nobody is refused: any version, on every path', async () => {
    expect(
      await t.db.select().from(serverSettings).where(eq(serverSettings.key, MIN_APP_VERSION_SETTING)),
    ).toEqual([]);
    for (const version of ['0.0.1', '1.0.4', '1.2.0', '99.0.0']) {
      const answers = await answersOf(app(version));
      for (const [name, a] of Object.entries(answers))
        expect({ version, name, status: a.status === 426 }).toEqual({ version, name, status: false });
    }
    expect((await send('GET', APP_VERSION_CHECK_PATH, app('0.0.1'))).status).toBe(200);
  });

  it('the admin site shows it: nothing set for Android, nothing enforced', async () => {
    const state = await send('GET', `${ADMIN_API_PREFIX}${ADMIN_APP_VERSION_PATH}`, { cookie });
    expect(state.status).toBe(200);
    expect(state.body).toMatchObject({
      min: { android: null, ios: null },
      floor: { android: null, ios: IOS_FLOOR },
      effective: { android: null, ios: IOS_FLOOR },
      storeUrls: { android: PLAY, ios: null },
      changedAt: null,
      firstGatedVersion: '1.2.0',
    });
  });
});

describe('a minimum set on the admin site', () => {
  it('an app below it gets 426 appTooOld on the check path, on every /v1 router and on a new seat', async () => {
    await setMin('android', '1.3.0');
    const answers = await answersOf(app('1.2.0'));
    for (const [name, a] of Object.entries(answers)) {
      expect({ name, status: a.status, cacheControl: a.cacheControl }).toEqual({
        name,
        status: 426,
        cacheControl: 'no-store',
      });
      expect(a.body).toEqual({
        error: 'appTooOld',
        message: 'appTooOld: minimum 1.3.0',
        minVersion: '1.3.0',
        storeUrl: PLAY,
      });
      // What the app's own reading takes.
      expect(appTooOldOf(a.status, a.body)).toEqual(a.body);
    }
  });

  it('the Colyseus SDK with the headers: MatchMakeError 426 "appTooOld…"; at the minimum it gets its seat', async () => {
    await setMin('android', '1.3.0');
    const { hostname, port } = new URL(base);
    const endpoint = { hostname, port: Number(port), secure: false };

    const old = new Client(endpoint, { headers: app('1.2.9') });
    for (const join of [
      () => old.joinOrCreate(MATCHMAKING_ROOM_NAME, {}),
      () => old.joinOrCreate('echo'),
      () => old.create('game', {}),
    ]) {
      const error = await join().then(
        () => null,
        (e: unknown) => e as { code?: unknown; message?: unknown },
      );
      expect(error).toMatchObject({ code: 426, message: 'appTooOld: minimum 1.3.0' });
      expect(isAppTooOldSignal(error?.code, error?.message)).toBe(true);
    }

    // joinById is the way back into a running game (the ranked resume after the app was killed) [R77]: never
    // refused for the version; the room itself decides (here: there is no such room).
    const back = await old.joinById('nosuchroom').then(
      () => null,
      (e: unknown) => e as { code?: unknown; message?: unknown },
    );
    expect(back).not.toBeNull();
    expect(back?.code).not.toBe(426);
    expect(isAppTooOldSignal(back?.code, back?.message)).toBe(false);

    for (const version of ['1.3.0', '1.3.1', '2.0.0']) {
      const room = await new Client(endpoint, { headers: app(version) }).joinOrCreate('echo');
      await room.leave();
    }
    // An app that says nothing (before 1.2.0) is not refused either.
    await (await new Client(endpoint).joinOrCreate('echo')).leave();
  });

  it('exactly as before for an app that sends no version, a new enough one, and the other platform', async () => {
    const before = {
      none: await answersOf({}),
      enough: await answersOf(app('1.3.0')),
      ios: await answersOf(app('1.2.0', 'ios')),
      junk: await answersOf({ [APP_VERSION_HEADER]: 'one point two', [APP_PLATFORM_HEADER]: 'android' }),
      noPlatform: await answersOf({ [APP_VERSION_HEADER]: '1.0.0' }),
    };
    await setMin('android', '1.3.0');
    const after = {
      none: await answersOf({}),
      enough: await answersOf(app('1.3.0')),
      ios: await answersOf(app('1.2.0', 'ios')),
      junk: await answersOf({ [APP_VERSION_HEADER]: 'one point two', [APP_PLATFORM_HEADER]: 'android' }),
      noPlatform: await answersOf({ [APP_VERSION_HEADER]: '1.0.0' }),
    };
    // A seat reservation carries a new session id each time: there, the status and the keys must match.
    const shape = (answers: Record<string, Answer>) =>
      Object.fromEntries(
        Object.entries(answers).map(([name, a]) => [
          name,
          name.startsWith('matchmaking:') && a.status === 200
            ? { status: a.status, keys: Object.keys(a.body as object).sort() }
            : { status: a.status, body: a.body },
        ]),
      );
    for (const who of ['none', 'enough', 'ios', 'junk', 'noPlatform'] as const) {
      expect({ who, answers: shape(after[who]) }).toEqual({ who, answers: shape(before[who]) });
      for (const a of Object.values(after[who])) expect(a.status).not.toBe(426);
    }
  });

  it('takes effect with no restart: raised, lowered and cleared, each at once', async () => {
    const check = async (version: string) => (await send('GET', APP_VERSION_CHECK_PATH, app(version))).status;
    expect(await check('1.2.0')).toBe(200);

    await setMin('android', '1.2.1');
    expect([await check('1.2.0'), await check('1.2.1')]).toEqual([426, 200]);

    await setMin('android', '1.10.0');
    expect([await check('1.2.1'), await check('1.9.9'), await check('1.10.0')]).toEqual([426, 426, 200]);

    // Lowered: the app the raise shut out is let in again on its next check.
    await setMin('android', '1.2.0');
    expect([await check('1.2.0'), await check('1.1.9')]).toEqual([200, 426]);

    await setMin('android', null);
    expect([await check('1.1.9'), await check('0.0.1')]).toEqual([200, 200]);

    // Each change is in the audit log, with from and to.
    const log = await t.db.select().from(adminAudit);
    expect(log.filter((e) => e.action === 'minAppVersion').map((e) => e.details)).toEqual(
      expect.arrayContaining([
        { platform: 'android', from: null, to: '1.2.1' },
        { platform: 'android', from: '1.2.1', to: '1.10.0' },
        { platform: 'android', from: '1.10.0', to: '1.2.0' },
        { platform: 'android', from: '1.2.0', to: null },
      ]),
    );
  });

  it('the usage reports still arrive from an app that is too old, and say which version it is', async () => {
    await setMin('android', '1.3.0');
    const installId = randomUUID();
    const batch: TelemetryBatch = {
      installId,
      platform: 'android',
      appVersion: '1.2.0',
      events: [
        { id: randomUUID(), name: 'app_open', props: {}, t: Date.now() },
        {
          id: randomUUID(),
          name: 'app_update_required',
          props: { shown: true, min: '1.3.0' },
          t: Date.now(),
        },
      ],
    };
    // Refused everywhere else…
    expect((await send('GET', APP_VERSION_CHECK_PATH, app('1.2.0'))).status).toBe(426);
    // …but not here.
    const res = await send('POST', TELEMETRY_PATH, app('1.2.0'), batch);
    expect(res).toMatchObject({ status: 202, body: { accepted: 2, duplicates: 0 } });
    const [install] = await t.db.select().from(installs).where(eq(installs.id, installId));
    expect(install).toMatchObject({ platform: 'android', appVersion: '1.2.0' });
    // The admin site counts it among the installs a minimum would refuse.
    const state = await send('GET', `${ADMIN_API_PREFIX}${ADMIN_APP_VERSION_PATH}`, { cookie });
    expect((state.body as AdminAppVersion).installs).toContainEqual({
      platform: 'android',
      version: '1.2.0',
      count: 1,
    });
  });

  it("the browser's paths do not care: the same answers with and without an old app's headers", async () => {
    const plain: Record<string, number> = {};
    for (const [name, method, path] of BROWSER_REQUESTS) plain[name] = (await send(method, path)).status;
    await setMin('android', '9.9.9');
    await setMin('ios', '9.9.9');
    for (const platform of ['android', 'ios'] as const) {
      for (const [name, method, path] of BROWSER_REQUESTS) {
        const status = (await send(method, path, app('0.0.1', platform))).status;
        expect({ name, platform, status }).toEqual({ name, platform, status: plain[name] });
        expect(status).not.toBe(426);
      }
    }
    // The admin can still sign in and lower it, from a browser that sends nothing.
    expect((await setMin('android', null)).effective.android).toBeNull();
  });
});

describe('the floor of the server’s settings (MIN_APP_VERSION_IOS)', () => {
  it('holds from the start with nothing stored, and the admin site cannot go below it', async () => {
    const check = async (version: string) =>
      (await send('GET', APP_VERSION_CHECK_PATH, app(version, 'ios'))).status;
    expect([await check('1.0.9'), await check(IOS_FLOOR), await check('1.2.0')]).toEqual([426, 200, 200]);
    const refused = await send('GET', ACCOUNT_PATHS.me, { ...TOKEN, ...app('1.0.9', 'ios') });
    // No store link is set for iOS: the app falls back to its own.
    expect(refused).toMatchObject({ status: 426, body: { minVersion: IOS_FLOOR, storeUrl: null } });

    expect((await setMin('ios', '1.0.0')).effective.ios).toBe(IOS_FLOOR);
    expect(await check('1.0.9')).toBe(426);
    expect((await setMin('ios', '1.4.0')).effective.ios).toBe('1.4.0');
    expect([await check('1.2.0'), await check('1.4.0')]).toEqual([426, 200]);
    // Android has no floor and no minimum: untouched.
    expect((await send('GET', APP_VERSION_CHECK_PATH, app('0.0.1'))).status).toBe(200);
  });
});

describe('a minimum raised while people play', () => {
  /** Fifty times a person's pace, a ping every 400 ms. */
  const QUICK: Partial<FakeClientOptions> = {
    thinkScale: 0.02,
    botConfig: { lingerShare: 0 },
    pingEveryMs: 400,
  };

  async function connect(options: Omit<FakeClientOptions, 'url'>): Promise<FakeClient> {
    const client = await FakeClient.connect({ url: base.replace('http', 'ws'), ...QUICK, ...options });
    fakes.add(client);
    return client;
  }

  const nextResync = (client: FakeClient) =>
    new Promise<FakeResync>((resolve) => {
      const off = client.onUpdate((u) => {
        if (u.kind !== 'resynced') return;
        off();
        resolve(u.resync);
      });
    });

  it('a player of a running game drops and comes back with the reconnection token; the game ends as usual', async () => {
    const headers = app('1.2.0');
    // Both are in, on 1.2.0, before any minimum. Ana's connection will drop 0.8 s into the game, for 1 s.
    const ana = await connect({
      name: 'Ana',
      seed: 11,
      headers,
      create: { rules: { softGraceMs: 3000, graceMs: 3000, interferenceMs: 300 } },
      trouble: { dropAfterMs: 800, dropForMs: 1000 },
    });
    const room = matchMaker.getLocalRoomById(ana.code) as GameRoom;
    const ben = await connect({ name: 'Ben', seed: 22, headers, code: ana.code });
    expect(room.currentGame).toBeDefined();
    const back = nextResync(ana);

    // The minimum goes above them while they play.
    await setMin('android', '1.3.0');
    expect((await send('GET', APP_VERSION_CHECK_PATH, headers)).status).toBe(426);

    const resync = await back;
    expect(resync.via).toBe('reconnect');
    // Still too old for anything new, at that very moment.
    expect((await send('POST', '/matchmake/joinOrCreate/echo', headers, {})).status).toBe(426);

    const [a, b] = await Promise.all([ana.done, ben.done]);
    expect([a.outcome, b.outcome]).toEqual(['over', 'over']);
    expect([a.error, b.error]).toEqual([null, null]);
    expect(a.resyncs).toHaveLength(1);
  }, 60_000);

  it('a seat reserved before the raise is still taken (the WebSocket upgrade is never judged)', async () => {
    const headers = app('1.2.0');
    const reservation = await send('POST', '/matchmake/joinOrCreate/echo', headers, {});
    expect(reservation.status).toBe(200);

    await setMin('android', '1.3.0');
    expect((await send('POST', '/matchmake/joinOrCreate/echo', headers, {})).status).toBe(426);

    const { hostname, port } = new URL(base);
    const client = new Client({ hostname, port: Number(port), secure: false }, { headers });
    const room = await client.consumeSeatReservation(reservation.body as never);
    const pong = new Promise<{ t: number }>((resolve) => room.onMessage('pong', resolve));
    room.send('ping', { t: 7 });
    expect((await pong).t).toBe(7);
    await room.leave();
  });
});
