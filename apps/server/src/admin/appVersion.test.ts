import {
  ADMIN_API_PREFIX,
  ADMIN_APP_VERSION_MIN_PATH,
  ADMIN_APP_VERSION_PATH,
  type AdminAppVersion,
  type AdminAppVersionResult,
  type AdminAuditEntry,
  type AdminPage,
  type AppPlatform,
} from '@sudoku-fight/protocol';

import { AppVersionGate, dbMinAppVersionStore, MIN_APP_VERSION_SETTING } from '../appVersion/gate';
import { NO_FRIENDS_LINKS, DEFAULT_FRIENDS_LIMITS } from '../config';
import { adminAudit, installs, serverSettings } from '../db/schema';
import { type AdminClient, signedInAdmin } from '../testing/admin';
import { fakeClock } from '../testing/clock';
import {
  TEST_ADMIN_EMAIL,
  TEST_ADMIN_PASSWORD,
  TEST_SESSION_SECRET,
  testConfig,
  testGoogleAdmin,
} from '../testing/config';
import { createTestDb, type TestDb } from '../testing/db';
import { startHttp, type TestHttp } from '../testing/http';
import { testTokens, type TestTokens } from '../testing/tokens';

/**
 * "The app is too old" on the admin site (rooms spec §3.5, §16.3, §22; work plan stage 16) [R46]: reading the
 * minimum, the floor and what is enforced; setting and clearing it with no restart; who may; the audit log; and
 * the installs by version that say how many a new minimum would refuse.
 * Now: 2026-11-26 12:00 UTC.
 */

const NOW = Date.UTC(2026, 10, 26, 12);
const DAY = 24 * 60 * 60 * 1000;
const PLAY = 'https://play.google.com/store/apps/details?id=com.mosheg.sudokufight';

let t: TestDb;
let tokens: TestTokens;
const servers: TestHttp[] = [];

interface Served {
  url: string;
  gate: AppVersionGate;
  writes: () => number;
}

/** The admin API over this database, with the server's gate (counting its writes). */
async function serve({
  google = false,
  floor,
  ownGate = true,
}: {
  google?: boolean;
  floor?: Partial<Record<AppPlatform, string | null>>;
  /** false: no gate is handed in, as on a server wired without one. */
  ownGate?: boolean;
} = {}): Promise<Served> {
  const clock = fakeClock(NOW);
  const store = dbMinAppVersionStore(() => t.db);
  let writes = 0;
  const gate = new AppVersionGate({
    store: {
      read: () => store.read(),
      write: (record) => {
        writes++;
        return store.write(record);
      },
    },
    now: clock.now,
    log: { error: () => {} },
    ...(floor === undefined ? null : { floor }),
  });
  const http = await startHttp({
    config: testConfig({
      ...(google
        ? {
            admin: {
              enabled: true,
              password: TEST_ADMIN_PASSWORD,
              devPassword: false,
              google: testGoogleAdmin(),
              sessionSecret: TEST_SESSION_SECRET,
            },
          }
        : null),
      friends: {
        links: { ...NO_FRIENDS_LINKS, storeUrls: { android: PLAY, ios: null } },
        limits: DEFAULT_FRIENDS_LIMITS,
      },
    }),
    db: t.db,
    now: clock.now,
    tokens: tokens.verifier(clock.now),
    adminSiteDir: null,
    ...(ownGate ? { appVersionGate: gate } : null),
  });
  servers.push(http);
  return { url: http.url, gate, writes: () => writes };
}

async function post(base: string, cookie: string, body: string, type = 'application/json') {
  const res = await fetch(`${base}${ADMIN_API_PREFIX}${ADMIN_APP_VERSION_MIN_PATH}`, {
    method: 'POST',
    headers: { cookie, 'content-type': type },
    body,
  });
  const text = await res.text();
  return {
    status: res.status,
    body: (text === '' ? null : JSON.parse(text)) as AdminAppVersionResult & { error?: string },
  };
}
const setMin = (base: string, cookie: string, platform: string, version: string | null) =>
  post(base, cookie, JSON.stringify({ platform, version }));

async function googleCookie(url: string): Promise<string> {
  const idToken = await tokens.sign(
    { uid: 'google-uid-1', email: TEST_ADMIN_EMAIL, provider: 'google.com' },
    NOW,
  );
  const res = await fetch(`${url}${ADMIN_API_PREFIX}/login/google`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (res.status !== 204) throw new Error(`Google sign-in: ${res.status}`);
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

const NOTHING: AdminAppVersion = {
  min: { android: null, ios: null },
  floor: { android: null, ios: null },
  effective: { android: null, ios: null },
  storeUrls: { android: PLAY, ios: null },
  changedAt: null,
  changedBy: null,
  firstGatedVersion: '1.2.0',
  activeDays: 7,
  installs: [],
};

let served: Served;
let admin: AdminClient;

beforeAll(async () => {
  [t, tokens] = await Promise.all([createTestDb(), testTokens()]);
}, 30_000);
beforeEach(async () => {
  await t.reset();
  served = await serve();
  admin = await signedInAdmin(served.url);
});
afterEach(async () => {
  for (const s of servers.splice(0)) await s.close();
});
afterAll(() => t.close());

describe('GET /admin/api/app-version', () => {
  it('a fresh server: no minimum, no floor, nothing enforced, no installs', async () => {
    const res = await admin.get<AdminAppVersion>(ADMIN_APP_VERSION_PATH);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(NOTHING);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('the minimum, the floor of the settings, and the higher of the two per platform', async () => {
    const { url } = await serve({ floor: { android: '1.5.0', ios: '1.2.0' } });
    const signed = await signedInAdmin(url);
    await setMin(url, signed.cookie, 'android', '1.4.0');
    await setMin(url, signed.cookie, 'ios', '1.10.0');
    expect((await signed.get<AdminAppVersion>(ADMIN_APP_VERSION_PATH)).body).toMatchObject({
      min: { android: '1.4.0', ios: '1.10.0' },
      floor: { android: '1.5.0', ios: '1.2.0' },
      effective: { android: '1.5.0', ios: '1.10.0' },
      changedAt: NOW,
      changedBy: 'password',
    });
  });

  it('the installs seen in the last 7 days, by platform and version, the most first', async () => {
    const install = (
      id: number,
      platform: 'android' | 'ios' | 'web',
      appVersion: string,
      seenAgoMs: number,
    ) => ({
      id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
      platform,
      appVersion,
      firstSeen: new Date(NOW - 30 * DAY),
      lastSeen: new Date(NOW - seenAgoMs),
    });
    await t.db.insert(installs).values([
      install(1, 'android', '1.1.0', 0),
      install(2, 'android', '1.1.0', DAY),
      install(3, 'android', '1.1.0', 7 * DAY), // exactly 7 days ago: still in
      install(4, 'android', '1.2.0', 2 * DAY),
      install(5, 'android', '1.2.0', 6 * DAY),
      install(6, 'ios', '1.2.0', 3 * DAY),
      install(7, 'web', '0.1.0', DAY),
      install(8, 'android', '1.0.4', 7 * DAY + 1), // just past the window
      install(9, 'ios', '1.0.4', 40 * DAY),
    ]);
    const res = await admin.get<AdminAppVersion>(ADMIN_APP_VERSION_PATH);
    expect(res.body.installs).toEqual([
      { platform: 'android', version: '1.1.0', count: 3 },
      { platform: 'android', version: '1.2.0', count: 2 },
      { platform: 'ios', version: '1.2.0', count: 1 },
      { platform: 'web', version: '0.1.0', count: 1 },
    ]);
    expect(res.body.activeDays).toBe(7);
  });

  it('needs a session', async () => {
    const res = await fetch(`${served.url}${ADMIN_API_PREFIX}${ADMIN_APP_VERSION_PATH}`);
    expect(res.status).toBe(401);
  });
});

describe('POST /admin/api/app-version/min', () => {
  it('sets a platform’s minimum: in effect at once in the gate, kept in server_settings, logged', async () => {
    const res = await setMin(served.url, admin.cookie, 'android', '1.3.0');
    expect(res.status).toBe(200);
    expect(res.body.appVersion).toEqual({
      ...NOTHING,
      min: { android: '1.3.0', ios: null },
      effective: { android: '1.3.0', ios: null },
      changedAt: NOW,
      changedBy: 'password',
    });
    expect(res.body.audit).toMatchObject({
      adminEmail: 'password',
      action: 'minAppVersion',
      targetUserId: null,
      details: { platform: 'android', from: null, to: '1.3.0' },
      createdAt: NOW,
    });
    // The very gate the HTTP guard asks: no restart, no wait.
    expect(served.gate.minFor('android')).toBe('1.3.0');
    expect(served.gate.minFor('ios')).toBeNull();
    expect(await t.db.select().from(serverSettings)).toEqual([
      expect.objectContaining({
        key: MIN_APP_VERSION_SETTING,
        value: { android: '1.3.0', ios: null },
        updatedBy: 'password',
      }),
    ]);
  });

  it('raises, lowers and clears (null), each change logged with from and to; the other platform is kept', async () => {
    await setMin(served.url, admin.cookie, 'android', '1.3.0');
    await setMin(served.url, admin.cookie, 'ios', '1.2.0');
    const raised = await setMin(served.url, admin.cookie, 'android', '1.10.0');
    expect(raised.body.appVersion.min).toEqual({ android: '1.10.0', ios: '1.2.0' });
    const lowered = await setMin(served.url, admin.cookie, 'android', '1.2.5');
    expect(lowered.body.appVersion.effective).toEqual({ android: '1.2.5', ios: '1.2.0' });
    expect(served.gate.minFor('android')).toBe('1.2.5');
    const cleared = await setMin(served.url, admin.cookie, 'android', null);
    expect(cleared.body.appVersion.min).toEqual({ android: null, ios: '1.2.0' });
    expect(served.gate.minFor('android')).toBeNull();
    expect(served.gate.minFor('ios')).toBe('1.2.0');

    const log = await admin.get<AdminPage<AdminAuditEntry>>('/audit');
    expect(log.body.items.map((e) => [e.action, e.details])).toEqual([
      ['minAppVersion', { platform: 'android', from: '1.2.5', to: null }],
      ['minAppVersion', { platform: 'android', from: '1.10.0', to: '1.2.5' }],
      ['minAppVersion', { platform: 'android', from: '1.3.0', to: '1.10.0' }],
      ['minAppVersion', { platform: 'ios', from: null, to: '1.2.0' }],
      ['minAppVersion', { platform: 'android', from: null, to: '1.3.0' }],
    ]);
  });

  it('the same value again changes nothing: no write, no audit entry', async () => {
    await setMin(served.url, admin.cookie, 'android', '1.3.0');
    expect(served.writes()).toBe(1);
    const again = await setMin(served.url, admin.cookie, 'android', '1.3.0');
    expect([again.status, again.body.audit]).toEqual([200, null]);
    expect(again.body.appVersion.min.android).toBe('1.3.0');
    // Clearing what was never set is nothing either.
    const nothing = await setMin(served.url, admin.cookie, 'ios', null);
    expect([nothing.status, nothing.body.audit]).toEqual([200, null]);
    expect(served.writes()).toBe(1);
    expect(await t.db.select().from(adminAudit)).toHaveLength(1);
  });

  it.each([
    ['a version of two numbers', '{"platform":"android","version":"1.3"}', 'application/json'],
    ['a version with a suffix', '{"platform":"android","version":"1.3.0-beta"}', 'application/json'],
    ['a version with a "v"', '{"platform":"android","version":"v1.3.0"}', 'application/json'],
    ['a version with spaces', '{"platform":"android","version":" 1.3.0 "}', 'application/json'],
    ['an empty version', '{"platform":"android","version":""}', 'application/json'],
    ['a number for a version', '{"platform":"android","version":13}', 'application/json'],
    ['no version', '{"platform":"android"}', 'application/json'],
    ['an unknown platform', '{"platform":"web","version":"1.3.0"}', 'application/json'],
    ['a platform in capitals', '{"platform":"Android","version":"1.3.0"}', 'application/json'],
    ['no platform', '{"version":"1.3.0"}', 'application/json'],
    ['both platforms at once', '{"android":"1.3.0","ios":"1.3.0"}', 'application/json'],
    ['another field', '{"platform":"android","version":"1.3.0","force":true}', 'application/json'],
    ['an empty body', '{}', 'application/json'],
    ['not JSON', 'platform=android&version=1.3.0', 'application/x-www-form-urlencoded'],
  ])('refuses %s (400), and sets nothing', async (_what, body, type) => {
    const res = await post(served.url, admin.cookie, body, type);
    expect([res.status, res.body.error]).toEqual([400, 'badRequest']);
    expect(served.writes()).toBe(0);
    expect(served.gate.minFor('android')).toBeNull();
    expect(await t.db.select().from(adminAudit)).toEqual([]);
  });

  it('needs a session (401), and a Google one where Google sign-in is offered (403); Google is named in the log', async () => {
    const both = await serve({ google: true });
    expect((await setMin(both.url, '', 'android', '1.3.0')).status).toBe(401);
    const byPassword = await signedInAdmin(both.url);
    expect((await byPassword.get(ADMIN_APP_VERSION_PATH)).status).toBe(200);
    const refused = await setMin(both.url, byPassword.cookie, 'android', '1.3.0');
    expect([refused.status, refused.body.error]).toEqual([403, 'googleRequired']);
    expect([both.writes(), both.gate.minFor('android')]).toEqual([0, null]);

    const done = await setMin(both.url, await googleCookie(both.url), 'android', '1.3.0');
    expect(done.status).toBe(200);
    expect(done.body.appVersion.changedBy).toBe(TEST_ADMIN_EMAIL);
    expect(done.body.audit).toMatchObject({ adminEmail: TEST_ADMIN_EMAIL, action: 'minAppVersion' });
    expect(both.gate.minFor('android')).toBe('1.3.0');
  });

  it('the floor is not changed here: a minimum below it is kept, and the floor still holds', async () => {
    const floored = await serve({ floor: { android: '1.5.0' } });
    const signed = await signedInAdmin(floored.url);
    const res = await setMin(floored.url, signed.cookie, 'android', '1.3.0');
    expect(res.body.appVersion).toMatchObject({
      min: { android: '1.3.0', ios: null },
      floor: { android: '1.5.0', ios: null },
      effective: { android: '1.5.0', ios: null },
    });
    expect(floored.gate.minFor('android')).toBe('1.5.0');
  });

  it('a server wired without the gate: the admin API keeps the minimum in the database all the same', async () => {
    const bare = await serve({ ownGate: false });
    const signed = await signedInAdmin(bare.url);
    expect((await signed.get<AdminAppVersion>(ADMIN_APP_VERSION_PATH)).body).toEqual(NOTHING);
    const res = await setMin(bare.url, signed.cookie, 'ios', '1.4.0');
    expect(res.body.appVersion.effective).toEqual({ android: null, ios: '1.4.0' });
    // Another gate on the same database (the guard's, or another machine's) reads it.
    expect((await bare.gate.state()).effective).toEqual({ android: null, ios: '1.4.0' });
  });

  it('any other method or path there is 404', async () => {
    const put = await fetch(`${served.url}${ADMIN_API_PREFIX}${ADMIN_APP_VERSION_MIN_PATH}`, {
      method: 'PUT',
      headers: { cookie: admin.cookie, 'content-type': 'application/json' },
      body: '{"platform":"android","version":"1.3.0"}',
    });
    expect(put.status).toBe(404);
    expect((await admin.get(`${ADMIN_APP_VERSION_PATH}/floor`)).status).toBe(404);
    expect(served.writes()).toBe(0);
  });
});
