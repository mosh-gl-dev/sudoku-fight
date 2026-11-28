import { appTooOldBody } from '@sudoku-fight/protocol';
import Storage from 'expo-sqlite/kv-store';

import { APP_UPDATE } from '../../config/appUpdate';
import { type AppIdentity, appVersionHeaders, signalAppTooOld, withAppVersion } from '../../net/appFetch';
import {
  APP_UPDATE_STORE_KEY,
  type AppUpdateDeps,
  type CheckFetch,
  type CheckResponse,
  checkAppVersion,
  clearAppUpdate,
  dismissAppUpdate,
  noteUpdateScreenShown,
  practiceWhenBlocked,
  rehydrateAppUpdate,
  releaseAppUpdateHold,
  reportAppTooOld,
  resetAppUpdate,
  shownVerdict,
  useAppUpdate,
  verdictInForce,
} from '../appUpdate';

/**
 * "The app is too old" on the phone (rooms spec §3.5, §16.3, §16.9, §19; phase-0 plan tests 42–48): what makes a
 * verdict, what keeps it through a restart, what takes it away, and that nothing but a server's own minimum above
 * this app can ever put the screen up.
 */

jest.mock('../../services/analytics', () => ({ track: jest.fn() }));
// The installed app, for the one test that reads this build's own identity (the others pass theirs).
let mockNativeVersion = '1.1.0';
jest.mock('expo-application', () => ({
  get nativeApplicationVersion() {
    return mockNativeVersion;
  },
}));

const SERVER = 'https://game.example:443';
const ME: AppIdentity = { version: '1.2.0', platform: 'android' };
const PLAY = 'https://play.google.com/store/apps/details?id=com.mosheg.sudokufight';

const answer = (status: number, body?: unknown): CheckResponse => ({
  status,
  text: async () => (body === undefined ? '' : JSON.stringify(body)),
});

function setUp(next: Partial<AppUpdateDeps> = {}) {
  const track = jest.fn();
  resetAppUpdate({ identity: () => ME, server: () => SERVER, track, ...next });
  return { track };
}

const saved = () => JSON.parse(Storage.getItemSync(APP_UPDATE_STORE_KEY) ?? 'null') as unknown;
/** What an earlier run left on the phone. */
const leave = (verdict: unknown) =>
  Storage.setItemSync(APP_UPDATE_STORE_KEY, JSON.stringify({ state: { verdict }, version: 1 }));

beforeEach(() => {
  Storage.removeItemSync(APP_UPDATE_STORE_KEY);
  setUp();
});

afterEach(() => {
  jest.useRealTimers();
  resetAppUpdate();
});

describe('off by default', () => {
  it('nothing is required, nothing is kept, and under Jest no check reaches for a server', async () => {
    resetAppUpdate();
    expect(useAppUpdate.getState()).toEqual({
      verdict: null,
      held: false,
      restored: false,
      dismissed: false,
    });
    expect(shownVerdict(useAppUpdate.getState())).toBeNull();
    await expect(checkAppVersion()).resolves.toBe('unknown');
    expect(useAppUpdate.getState().verdict).toBeNull();
  });

  it('the defaults: a check waits 5 s, asks again every minute while the screen is up, and a game is not cut', () => {
    expect(APP_UPDATE).toEqual({
      checkTimeoutMs: 5000,
      recheckMs: 60_000,
      deferDuringOnlineGame: true,
      heldAtStartMs: 60_000,
      allowPracticeWhenBlocked: false,
    });
  });
});

describe('reportAppTooOld', () => {
  it('a minimum above this app sets the verdict and keeps it on the phone', () => {
    expect(reportAppTooOld(appTooOldBody('1.3.0', PLAY))).toBe(true);
    const verdict = { minVersion: '1.3.0', storeUrl: PLAY, server: SERVER };
    expect(useAppUpdate.getState()).toEqual({ verdict, held: false, restored: false, dismissed: false });
    expect(shownVerdict(useAppUpdate.getState())).toEqual(verdict);
    expect(saved()).toEqual({ state: { verdict, held: false }, version: 1 });
  });

  it('by numbers: 1.10.0 is above 1.9.9', () => {
    setUp({ identity: () => ({ version: '1.9.9', platform: 'ios' }) });
    expect(reportAppTooOld(appTooOldBody('1.10.0', null))).toBe(true);
    setUp({ identity: () => ({ version: '1.10.0', platform: 'ios' }) });
    expect(reportAppTooOld(appTooOldBody('1.9.9', null))).toBe(false);
    expect(useAppUpdate.getState().verdict).toBeNull();
  });

  it('a minimum this app meets is ignored: a server bug or a proxy can not lock out an app new enough', () => {
    for (const min of ['1.2.0', '1.1.9', '0.9.0', '1.0.4'])
      expect({ min, believed: reportAppTooOld(appTooOldBody(min, PLAY)) }).toEqual({ min, believed: false });
    expect(useAppUpdate.getState().verdict).toBeNull();
    expect(saved()).toEqual({ state: { verdict: null, held: false }, version: 1 });
  });

  it('junk is ignored: a minimum that is not three numbers', () => {
    for (const min of ['', '2', '2.0', 'v2.0.0', '2.0.0-beta', '99999999.0.0'])
      expect({ min, believed: reportAppTooOld({ minVersion: min, storeUrl: null }) }).toEqual({
        min,
        believed: false,
      });
    expect(useAppUpdate.getState().verdict).toBeNull();
  });

  it('an app that does not know its version is never told it is too old', () => {
    for (const version of [null, '', '1.2', '1.2.0-dev', 'dev']) {
      setUp({ identity: () => ({ version, platform: 'android' }) });
      expect({ version, believed: reportAppTooOld(appTooOldBody('99.0.0', PLAY)) }).toEqual({
        version,
        believed: false,
      });
      expect(useAppUpdate.getState().verdict).toBeNull();
    }
    setUp({
      identity: () => {
        throw new Error('no native module');
      },
    });
    expect(reportAppTooOld(appTooOldBody('99.0.0', PLAY))).toBe(false);
  });

  it('a later answer with another minimum or link replaces the verdict; the same one changes nothing', () => {
    reportAppTooOld(appTooOldBody('1.3.0', null));
    const first = useAppUpdate.getState().verdict;
    reportAppTooOld(appTooOldBody('1.3.0', null));
    expect(useAppUpdate.getState().verdict).toBe(first);
    reportAppTooOld(appTooOldBody('1.4.0', PLAY));
    expect(useAppUpdate.getState().verdict).toEqual({ minVersion: '1.4.0', storeUrl: PLAY, server: SERVER });
  });
});

describe('a start with a verdict on the phone', () => {
  const VERDICT = { minVersion: '1.3.0', storeUrl: PLAY, server: SERVER };

  it('the same app on the same server: required at once, with no network', () => {
    leave(VERDICT);
    rehydrateAppUpdate();
    // Synchronous: read before anything is drawn.
    expect(useAppUpdate.getState()).toEqual({
      verdict: VERDICT,
      held: false,
      restored: false,
      dismissed: false,
    });
  });

  it('at import, before the first render (a cold start)', () => {
    leave({ minVersion: '99.0.0', storeUrl: null, server: 'http://localhost:2567' });
    jest.isolateModules(() => {
      // The module's own defaults: this build's version (app.json) against this build's server.
      // A build that is judged (from FIRST_GATED_APP_VERSION on; app.json may still say less before its bump).
      mockNativeVersion = '1.2.0';
      const fresh = jest.requireActual<typeof import('../appUpdate')>('../appUpdate');
      expect(fresh.useAppUpdate.getState()).toEqual({
        verdict: { minVersion: '99.0.0', storeUrl: null, server: 'http://localhost:2567' },
        held: false,
        restored: false,
        dismissed: false,
      });
      expect(fresh.appUpdateIdentity().version).toBe('1.2.0');
    });
    mockNativeVersion = '1.1.0';
  });

  it('the app was updated to the minimum or above: the verdict is gone, with no network', () => {
    for (const version of ['1.3.0', '1.3.1', '2.0.0']) {
      leave(VERDICT);
      setUp({ identity: () => ({ version, platform: 'android' }), fetch: null });
      leave(VERDICT);
      rehydrateAppUpdate();
      expect({ version, state: useAppUpdate.getState() }).toEqual({
        version,
        state: { verdict: null, held: false, restored: false, dismissed: false },
      });
    }
  });

  it('updated, but still below the minimum: still required', () => {
    setUp({ identity: () => ({ version: '1.2.5', platform: 'android' }) });
    leave(VERDICT);
    rehydrateAppUpdate();
    expect(useAppUpdate.getState().verdict).toEqual(VERDICT);
  });

  it('a verdict of another game server says nothing about this one', () => {
    leave({ ...VERDICT, server: 'https://staging.example:443' });
    rehydrateAppUpdate();
    expect(useAppUpdate.getState().verdict).toBeNull();
  });

  it('an app that does not know its version holds no verdict', () => {
    setUp({ identity: () => ({ version: null, platform: 'android' }) });
    leave(VERDICT);
    rehydrateAppUpdate();
    expect(useAppUpdate.getState().verdict).toBeNull();
  });

  it('junk on the phone is nothing: never a lock-out', () => {
    for (const junk of [
      'x',
      42,
      [],
      {},
      { minVersion: '1.3', server: SERVER },
      { minVersion: 'soon', storeUrl: null, server: SERVER },
      { minVersion: '1.3.0' },
      { minVersion: '1.3.0', server: null },
    ]) {
      leave(junk);
      rehydrateAppUpdate();
      expect({ junk, verdict: useAppUpdate.getState().verdict }).toEqual({ junk, verdict: null });
    }
    Storage.setItemSync(APP_UPDATE_STORE_KEY, '{not json');
    rehydrateAppUpdate();
    expect(useAppUpdate.getState().verdict).toBeNull();
  });

  it('a kept store link that is not https is dropped, the verdict stays', () => {
    expect(verdictInForce({ ...VERDICT, storeUrl: 'http://evil.example/app.apk' }, ME, SERVER)).toEqual({
      ...VERDICT,
      storeUrl: null,
    });
  });
});

describe('checkAppVersion', () => {
  const fetching = (res: CheckResponse | (() => Promise<CheckResponse>)) =>
    jest.fn<ReturnType<CheckFetch>, Parameters<CheckFetch>>(
      typeof res === 'function' ? res : async () => res,
    );

  it('asks GET /health of the game server, with the app’s version and platform', async () => {
    const fetch = fetching(answer(200, {}));
    setUp({ fetch });
    await expect(checkAppVersion()).resolves.toBe('ok');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(`${SERVER}/health`, {
      method: 'GET',
      headers: { 'cache-control': 'no-cache', 'X-App-Version': '1.2.0', 'X-App-Platform': 'android' },
      signal: expect.anything(),
    });
  });

  it('426 with a minimum above this app: required, with the minimum and the store link', async () => {
    setUp({ fetch: fetching(answer(426, appTooOldBody('1.3.0', PLAY))) });
    await expect(checkAppVersion()).resolves.toBe('tooOld');
    expect(useAppUpdate.getState().verdict).toEqual({ minVersion: '1.3.0', storeUrl: PLAY, server: SERVER });
  });

  it('200 clears a verdict: the minimum was lowered or removed', async () => {
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    setUp({ fetch: fetching(answer(200, {})) });
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    expect(useAppUpdate.getState().verdict).not.toBeNull();
    await expect(checkAppVersion()).resolves.toBe('ok');
    expect(useAppUpdate.getState()).toEqual({
      verdict: null,
      held: false,
      restored: false,
      dismissed: false,
    });
    expect(saved()).toEqual({ state: { verdict: null, held: false }, version: 1 });
  });

  it('426 with a minimum this app meets also clears it (lowered to this version)', async () => {
    setUp({ fetch: fetching(answer(426, appTooOldBody('1.2.0', PLAY))) });
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    await expect(checkAppVersion()).resolves.toBe('ok');
    expect(useAppUpdate.getState().verdict).toBeNull();
  });

  it.each([
    ['a network error', () => Promise.reject(new TypeError('Network request failed'))],
    ['a server error', async () => answer(503, { error: 'unavailable' })],
    ['a bad gateway', async () => answer(502)],
    ['too many requests', async () => answer(429)],
    ['not found', async () => answer(404)],
    ['a 426 that is not the gate’s', async () => answer(426, { error: 'upgradeRequired' })],
    ['a 426 with no body', async () => ({ status: 426 })],
    [
      'a body that can not be read',
      async () => ({ status: 426, text: () => Promise.reject(new Error('x')) }),
    ],
  ] as [string, () => Promise<CheckResponse>][])(
    '%s neither sets nor clears a verdict',
    async (_name, respond) => {
      setUp({ fetch: fetching(respond) });
      await expect(checkAppVersion()).resolves.toBe('unknown');
      expect(useAppUpdate.getState().verdict).toBeNull();

      reportAppTooOld(appTooOldBody('1.3.0', PLAY));
      await expect(checkAppVersion()).resolves.toBe('unknown');
      expect(useAppUpdate.getState().verdict).toEqual({
        minVersion: '1.3.0',
        storeUrl: PLAY,
        server: SERVER,
      });
    },
  );

  it('gives up after the time limit, aborts the request, and changes nothing', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    setUp({
      fetch: (_url, init) => {
        signal = init.signal;
        return new Promise(() => undefined);
      },
    });
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    const pending = checkAppVersion();
    jest.advanceTimersByTime(APP_UPDATE.checkTimeoutMs);
    await expect(pending).resolves.toBe('unknown');
    expect(signal?.aborted).toBe(true);
    expect(useAppUpdate.getState().verdict).not.toBeNull();
  });

  it('an app that does not know its version or platform asks nothing', async () => {
    for (const identity of [
      { version: null, platform: 'android' as const },
      { version: '1.2', platform: 'ios' as const },
      { version: '1.2.0', platform: null },
    ]) {
      const fetch = fetching(answer(426, appTooOldBody('99.0.0', PLAY)));
      setUp({ identity: () => identity, fetch });
      await expect(checkAppVersion()).resolves.toBe('unknown');
      expect(fetch).not.toHaveBeenCalled();
      expect(useAppUpdate.getState().verdict).toBeNull();
    }
  });

  it('a check already running is shared', async () => {
    let finish!: (res: CheckResponse) => void;
    const fetch = fetching(() => new Promise<CheckResponse>((resolve) => (finish = resolve)));
    setUp({ fetch });
    const first = checkAppVersion();
    const second = checkAppVersion();
    expect(second).toBe(first);
    await Promise.resolve();
    finish(answer(200));
    await expect(first).resolves.toBe('ok');
    void checkAppVersion();
    expect(fetch).toHaveBeenCalledTimes(2);
    finish(answer(200));
  });

  it('never throws, whatever the fetch or the deps do', async () => {
    setUp({
      fetch: () => {
        throw new Error('sync failure');
      },
    });
    await expect(checkAppVersion()).resolves.toBe('unknown');
    setUp({
      fetch: fetching(answer(200)),
      server: () => {
        throw new Error('no server');
      },
    });
    await expect(checkAppVersion()).resolves.toBe('unknown');
  });
});

describe('during an online game', () => {
  it('a verdict waits for the game’s end: kept on the phone, its screen not yet up', () => {
    let playing = true;
    setUp({ liveGame: () => playing });
    expect(reportAppTooOld(appTooOldBody('1.3.0', PLAY))).toBe(true);
    const verdict = { minVersion: '1.3.0', storeUrl: PLAY, server: SERVER };
    expect(useAppUpdate.getState()).toEqual({ verdict, held: true, restored: false, dismissed: false });
    expect(shownVerdict(useAppUpdate.getState())).toBeNull();
    expect(saved()).toEqual({ state: { verdict, held: true }, version: 1 });

    // More answers during the game keep it waiting.
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    reportAppTooOld(appTooOldBody('1.4.0', PLAY));
    expect(useAppUpdate.getState().held).toBe(true);

    // The game is over.
    playing = false;
    releaseAppUpdateHold();
    expect(shownVerdict(useAppUpdate.getState())).toEqual({ ...verdict, minVersion: '1.4.0' });
  });

  it('a screen already up stays up when a game somehow counts as running', () => {
    let playing = false;
    setUp({ liveGame: () => playing });
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    playing = true;
    reportAppTooOld(appTooOldBody('1.4.0', PLAY));
    expect(useAppUpdate.getState().held).toBe(false);
  });

  it('with the setting off, it shows at once', () => {
    setUp({ liveGame: () => true, settings: { ...APP_UPDATE, deferDuringOnlineGame: false } });
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    expect(useAppUpdate.getState().held).toBe(false);
  });

  it('a probe that throws defers nothing', () => {
    setUp({
      liveGame: () => {
        throw new Error('no game store');
      },
    });
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    expect(useAppUpdate.getState().held).toBe(false);
  });

  it('the wait is kept on the phone: a start after the app was closed in the game is `restored` [R77]', () => {
    setUp({ liveGame: () => true });
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    rehydrateAppUpdate();
    const verdict = { minVersion: '1.3.0', storeUrl: PLAY, server: SERVER };
    expect(useAppUpdate.getState()).toEqual({ verdict, held: true, restored: true, dismissed: false });
    expect(shownVerdict(useAppUpdate.getState())).toBeNull();
    // Released (the game did not come back, or it ended): the screen, and the phone says so.
    releaseAppUpdateHold();
    expect(useAppUpdate.getState()).toEqual({ verdict, held: false, restored: false, dismissed: false });
    expect(saved()).toEqual({ state: { verdict, held: false }, version: 1 });
    rehydrateAppUpdate();
    expect(useAppUpdate.getState().held).toBe(false);
  });

  it('a wait on the phone without a verdict in force (updated since, junk) is nothing; an older record has none', () => {
    Storage.setItemSync(
      APP_UPDATE_STORE_KEY,
      JSON.stringify({
        state: { verdict: { minVersion: '1.2.0', storeUrl: null, server: SERVER }, held: true },
        version: 1,
      }),
    );
    rehydrateAppUpdate();
    expect(useAppUpdate.getState()).toEqual({
      verdict: null,
      held: false,
      restored: false,
      dismissed: false,
    });
    Storage.setItemSync(
      APP_UPDATE_STORE_KEY,
      JSON.stringify({ state: { verdict: null, held: 'yes' }, version: 1 }),
    );
    rehydrateAppUpdate();
    expect(useAppUpdate.getState()).toEqual({
      verdict: null,
      held: false,
      restored: false,
      dismissed: false,
    });
  });

  it('a lowered minimum clears a waiting one', () => {
    setUp({ liveGame: () => true });
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    useAppUpdate.setState({ held: true, restored: true });
    clearAppUpdate();
    expect(useAppUpdate.getState()).toEqual({
      verdict: null,
      held: false,
      restored: false,
      dismissed: false,
    });
  });
});

describe('below FIRST_GATED_APP_VERSION (a build that still says 1.1.0): never judged', () => {
  it('no verdict from an answer, none kept from the phone, no check asked', async () => {
    const fetch = jest.fn();
    setUp({ identity: () => ({ version: '1.1.0', platform: 'android' }), fetch });
    expect(reportAppTooOld(appTooOldBody('1.3.0', PLAY))).toBe(false);
    expect(useAppUpdate.getState().verdict).toBeNull();
    leave({ minVersion: '1.3.0', storeUrl: PLAY, server: SERVER });
    rehydrateAppUpdate();
    expect(useAppUpdate.getState().verdict).toBeNull();
    expect(
      verdictInForce(
        { minVersion: '1.3.0', storeUrl: null, server: SERVER },
        { version: '1.1.0', platform: 'android' },
        SERVER,
      ),
    ).toBeNull();
    await expect(checkAppVersion()).resolves.toBe('unknown');
    expect(fetch).not.toHaveBeenCalled();
    expect(appVersionHeaders()).toEqual({});
  });
});

describe('"המשך לאימון" (APP_UPDATE.allowPracticeWhenBlocked; rooms spec §20.9)', () => {
  it('off by default: the screen can not be put away', () => {
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    expect(practiceWhenBlocked()).toBe(false);
    dismissAppUpdate();
    expect(useAppUpdate.getState().dismissed).toBe(false);
    expect(shownVerdict(useAppUpdate.getState())).not.toBeNull();
  });

  it('on: put away for this run only; the verdict stays on the phone, and a 200 still clears it', () => {
    setUp({ settings: { ...APP_UPDATE, allowPracticeWhenBlocked: true } });
    expect(practiceWhenBlocked()).toBe(true);
    dismissAppUpdate(); // nothing to put away yet
    expect(useAppUpdate.getState().dismissed).toBe(false);
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    dismissAppUpdate();
    expect(shownVerdict(useAppUpdate.getState())).toBeNull();
    // Another 426 (an online try) does not bring it back in this run.
    reportAppTooOld(appTooOldBody('1.3.0', PLAY));
    expect(shownVerdict(useAppUpdate.getState())).toBeNull();
    expect(saved()).toEqual({
      state: { verdict: { minVersion: '1.3.0', storeUrl: PLAY, server: SERVER }, held: false },
      version: 1,
    });
    // The next start shows it again.
    rehydrateAppUpdate();
    expect(shownVerdict(useAppUpdate.getState())).not.toBeNull();
    dismissAppUpdate();
    clearAppUpdate();
    expect(useAppUpdate.getState()).toEqual({
      verdict: null,
      held: false,
      restored: false,
      dismissed: false,
    });
  });
});

describe('app_update_required', () => {
  it('once per run, with the minimum, however often the screen comes up', () => {
    const { track } = setUp();
    noteUpdateScreenShown('1.3.0');
    noteUpdateScreenShown('1.3.0');
    noteUpdateScreenShown('1.4.0');
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('app_update_required', { shown: true, min: '1.3.0' });
  });

  it('never with a minimum the server would refuse (its whole batch with it), and never throws', () => {
    const { track } = setUp();
    noteUpdateScreenShown('soon');
    expect(track).not.toHaveBeenCalled();
    setUp({
      track: () => {
        throw new Error('analytics broke');
      },
    });
    expect(() => noteUpdateScreenShown('1.3.0')).not.toThrow();
  });
});

describe('the wiring of the app’s calls (net/appFetch.ts)', () => {
  it('every call carries this app’s version, and a 426 on any of them is the verdict', async () => {
    expect(appVersionHeaders()).toEqual({ 'X-App-Version': '1.2.0', 'X-App-Platform': 'android' });
    const body = appTooOldBody('1.3.0', PLAY);
    const call = withAppVersion(async (_url: string, _init: { headers?: Record<string, string> }) =>
      answer(426, body),
    );
    const res = await call(`${SERVER}/v1/me`, {});
    expect(useAppUpdate.getState().verdict).toEqual({ minVersion: '1.3.0', storeUrl: PLAY, server: SERVER });
    // And the caller still reads the refusal.
    expect(JSON.parse(await res.text!())).toEqual(body);
  });

  it('a 426 below this app’s version on a call is not believed', async () => {
    const call = withAppVersion(async (_url: string, _init: { headers?: Record<string, string> }) =>
      answer(426, appTooOldBody('1.0.0', PLAY)),
    );
    await call(`${SERVER}/v1/me`, {});
    expect(useAppUpdate.getState().verdict).toBeNull();
  });

  it('the SDK’s 426 has no body: the hint runs the check, which decides', async () => {
    const fetch = jest.fn<ReturnType<CheckFetch>, Parameters<CheckFetch>>(async () =>
      answer(426, appTooOldBody('1.3.0', null)),
    );
    setUp({ fetch });
    signalAppTooOld();
    expect(fetch).toHaveBeenCalledTimes(1);
    await checkAppVersion();
    expect(useAppUpdate.getState().verdict).toEqual({ minVersion: '1.3.0', storeUrl: null, server: SERVER });
  });

  it('a hint with a server that takes this app changes nothing', async () => {
    const fetch = jest.fn<ReturnType<CheckFetch>, Parameters<CheckFetch>>(async () => answer(200));
    setUp({ fetch });
    signalAppTooOld();
    await checkAppVersion();
    expect(useAppUpdate.getState().verdict).toBeNull();
  });
});
