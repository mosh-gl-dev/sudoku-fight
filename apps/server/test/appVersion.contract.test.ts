/**
 * The contract of "the app is too old" between the app's own code and this server (rooms spec §3.5, §16.3,
 * §19; work plan stage 16; phase-0 plan tests 35–38) [R46, R54]: the app's real wire code (apps/mobile/src/net:
 * appFetch.ts, sdkClient.ts, errors.ts, onlineClient.ts, matchmaking.ts, and its account API client; pure
 * TypeScript, the very code the phone runs) against the real server (Colyseus + Express + an in-memory PGlite).
 *
 * - The app's fetch says which app it is; below the minimum set on the admin site, any of its calls hears the
 *   gate's 426 with the minimum and the store link, and the caller still reads the refusal as before.
 * - The app's Colyseus client says it too: joining a room or the ranked queue fails as OnlineError 'appTooOld'
 *   (the SDK keeps no body), the hint goes out, and the check path (GET /health, through the app's fetch) gives
 *   the minimum and the link.
 * - At exactly the minimum, and with no minimum at all (the default), everything passes, and nothing is heard.
 *
 * The phone's store (state/appUpdate.ts) needs Expo, so here the wiring is a recorder; its rules (believe only a
 * minimum above the app's own version) are the mobile tests'.
 */
import type { AddressInfo } from 'node:net';

import {
  ACCOUNT_PATHS,
  ADMIN_API_PREFIX,
  ADMIN_APP_VERSION_MIN_PATH,
  APP_VERSION_CHECK_PATH,
  type AppPlatform,
  type AppTooOldBody,
  devToken,
} from '@sudoku-fight/protocol';

// The app's code (pure TypeScript, no React Native): what the phone runs.
import { AccountApiError, createAccountApi } from '../../mobile/src/api/accountApi';
import {
  type AppFetchInit,
  type AppIdentity,
  setAppVersionWiring,
  withAppVersion,
} from '../../mobile/src/net/appFetch';
import { OnlineError } from '../../mobile/src/net/errors';
import { createMatchmakingConnector, MatchmakingFailure } from '../../mobile/src/net/matchmaking';
import { createOnlineClient } from '../../mobile/src/net/onlineClient';
import { createSdkClient } from '../../mobile/src/net/sdkClient';
import { createAppServer } from '../src/app';
import { DEFAULT_FRIENDS_LIMITS, NO_FRIENDS_LINKS } from '../src/config';
import { createTestDb, quietLog, signedInAdmin, testConfig, type TestDb } from '../src/testing';

const PLAY = 'https://play.google.com/store/apps/details?id=com.mosheg.sudokufight';

let t: TestDb;
let server: ReturnType<typeof createAppServer>;
let base = '';
let cookie = '';
let endpoint: { hostname: string; port: number; secure: boolean };

/** What the app's wiring heard (the phone's store in the app). */
let identity: AppIdentity = { version: null, platform: null };
let heard: AppTooOldBody[] = [];
let hints = 0;

/** The app's fetch over Node's (on the phone: React Native's; appFetch.ts wraps it the same way). */
const appFetch = withAppVersion((url: string, init: AppFetchInit) => fetch(url, init));

/** The app's own check (state/appUpdate.ts checkAppVersion): GET /health through the app's fetch. */
async function check(): Promise<number> {
  return (await appFetch(`${base}${APP_VERSION_CHECK_PATH}`, { method: 'GET' })).status;
}

async function setMin(platform: AppPlatform, version: string | null): Promise<void> {
  const res = await fetch(`${base}${ADMIN_API_PREFIX}${ADMIN_APP_VERSION_MIN_PATH}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', connection: 'close' },
    body: JSON.stringify({ platform, version }),
  });
  if (res.status !== 200) throw new Error(`setting the minimum: ${res.status} ${await res.text()}`);
}

const accountApi = () =>
  createAccountApi({
    baseUrl: base,
    getToken: () => Promise.resolve(null),
    fetch: appFetch,
    timeoutMs: 5000,
  });

const failureOf = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => null,
    (e: unknown) => e,
  );

/** Lets a hint's check (fired and not awaited) land. */
const settle = async () => {
  for (let i = 0; i < 50 && hints > 0 && heard.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
};

beforeAll(async () => {
  t = await createTestDb();
  server = createAppServer({
    gracefullyShutdown: false,
    db: t,
    config: testConfig({
      friends: {
        links: { ...NO_FRIENDS_LINKS, storeUrls: { android: PLAY, ios: null } },
        limits: DEFAULT_FRIENDS_LIMITS,
      },
    }),
    game: { log: quietLog(), closeAfterGameMs: 500 },
  });
  await server.listen(0);
  const port = (server.transport.server!.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;
  endpoint = { hostname: '127.0.0.1', port, secure: false };
  cookie = (await signedInAdmin(base)).cookie;
}, 60_000);

beforeEach(() => {
  heard = [];
  hints = 0;
  identity = { version: '1.2.0', platform: 'android' };
  setAppVersionWiring({
    identity: () => identity,
    onTooOld: (body) => void heard.push(body),
    onSignal: () => {
      hints++;
      void check();
    },
  });
});

afterEach(async () => {
  setAppVersionWiring(null);
  await setMin('android', null);
});

afterAll(async () => {
  await server.gracefullyShutdown(false);
  server.transport.server?.closeAllConnections();
  // Colyseus leaves ~1 s matchmaker timers that are not unref'd; let them run out.
  await new Promise((r) => setTimeout(r, 1100));
  await t.close();
});

describe('no minimum set (the default)', () => {
  it('every way in passes for any version, and nothing is heard', async () => {
    for (const version of ['0.0.1', '1.2.0', '99.0.0']) {
      identity = { version, platform: 'android' };
      expect(await check()).toBe(200);
      await expect(accountApi().nameAvailable('Dana_77')).resolves.toMatchObject({ available: true });
      await (await createSdkClient(endpoint).joinOrCreate('echo')).leave();
    }
    expect({ heard, hints }).toEqual({ heard: [], hints: 0 });
  });
});

describe('an app below the minimum', () => {
  beforeEach(() => setMin('android', '1.3.0'));

  it('35: the account API: the gate’s 426 is heard with the minimum and the link; the caller reads it as before', async () => {
    const error = await failureOf(accountApi().nameAvailable('Dana_77'));
    expect(error).toBeInstanceOf(AccountApiError);
    expect(error).toMatchObject({ status: 426 });
    expect(heard).toEqual([
      { error: 'appTooOld', message: 'appTooOld: minimum 1.3.0', minVersion: '1.3.0', storeUrl: PLAY },
    ]);
    expect(hints).toBe(0);
    // Any /v1 route says the same: the signed-in ones too, before their sign-in is read.
    heard = [];
    expect((await appFetch(`${base}${ACCOUNT_PATHS.me}`, { method: 'GET' })).status).toBe(426);
    expect(heard).toEqual([expect.objectContaining({ minVersion: '1.3.0', storeUrl: PLAY })]);
  });

  it('36: the online client (createSdkClient): OnlineError appTooOld, and the check gets the minimum', async () => {
    const client = createOnlineClient({
      endpoint,
      identity: () => Promise.resolve({ kind: 'dev', devUserId: 'too-old-1', name: 'Old' }),
    });
    const error = await failureOf(client.create({}));
    expect(error).toBeInstanceOf(OnlineError);
    expect(error).toMatchObject({ code: 'appTooOld', status: 426 });
    expect(hints).toBe(1);
    await settle();
    expect(heard).toEqual([expect.objectContaining({ minVersion: '1.3.0', storeUrl: PLAY })]);
  });

  it('37: the matchmaking connector: the search fails with the 426, and the check gets the minimum', async () => {
    const connector = createMatchmakingConnector({
      sdk: createSdkClient(endpoint),
      token: () => Promise.resolve(devToken('too-old-2')),
    });
    const error = await failureOf(connector.join('fast-2p'));
    expect(error).toBeInstanceOf(MatchmakingFailure);
    expect((error as MatchmakingFailure).supportCode).toBe('unknown-426');
    expect(hints).toBe(1);
    await settle();
    expect(heard).toEqual([expect.objectContaining({ minVersion: '1.3.0' })]);
  });

  it('an app that does not know its version sends none, and is never refused', async () => {
    identity = { version: null, platform: 'android' };
    expect(await check()).toBe(200);
    await expect(accountApi().nameAvailable('Dana_77')).resolves.toMatchObject({ available: true });
    await (await createSdkClient(endpoint).joinOrCreate('echo')).leave();
    expect({ heard, hints }).toEqual({ heard: [], hints: 0 });
  });
});

describe('38: an app at exactly the minimum', () => {
  it('passes everywhere, and nothing is heard', async () => {
    await setMin('android', '1.3.0');
    identity = { version: '1.3.0', platform: 'android' };
    expect(await check()).toBe(200);
    await expect(accountApi().nameAvailable('Dana_77')).resolves.toMatchObject({ available: true });
    await (await createSdkClient(endpoint).joinOrCreate('echo')).leave();
    const connector = createMatchmakingConnector({
      sdk: createSdkClient(endpoint),
      token: () => Promise.resolve(devToken('at-min-1')),
    });
    // The queue may still refuse this development account for its own reasons; never for its version.
    const joined = await connector.join('fast-2p').then(
      async (search) => {
        await search.leave(true);
        return null;
      },
      (e: unknown) => e as MatchmakingFailure,
    );
    expect(joined?.status ?? null).not.toBe(426);
    expect({ heard, hints }).toEqual({ heard: [], hints: 0 });
  });
});
