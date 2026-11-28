import {
  APP_PLATFORM_HEADER,
  APP_VERSION_HEADER,
  appTooOldBody,
  type AppTooOldBody,
  compareAppVersions,
  FIRST_GATED_APP_VERSION,
} from '@sudoku-fight/protocol';

import {
  type AppIdentity,
  appVersionHeaders,
  appVersionHeadersOf,
  judgedVersionOf,
  setAppVersionWiring,
  signalAppTooOld,
  withAppVersion,
} from '../appFetch';

/**
 * "The app is too old", the app's side of the wire (rooms spec §16.3, protocol appVersion.ts; phase-0 plan tests
 * 39–41): every request says which app this is, an answer that is not the gate's 426 passes untouched, and the
 * gate's 426 is heard while its caller still reads it like any other refusal.
 */

interface Init {
  method: string;
  headers?: Record<string, string>;
  body?: string;
}
interface Res {
  status: number;
  headers: { get(name: string): string | null };
  text?: () => Promise<string>;
}

const ME: AppIdentity = { version: '1.2.0', platform: 'android' };
const NO_HEADERS = { get: () => null };

function wire(identity: AppIdentity | (() => AppIdentity) = ME) {
  const onTooOld = jest.fn<void, [AppTooOldBody]>();
  const onSignal = jest.fn<void, []>();
  setAppVersionWiring({
    identity: typeof identity === 'function' ? identity : () => identity,
    onTooOld,
    onSignal,
  });
  return { onTooOld, onSignal };
}

const answering = (res: Res) => jest.fn<Promise<Res>, [string, Init]>(async () => res);
const json = (status: number, body: unknown): Res => ({
  status,
  headers: NO_HEADERS,
  text: async () => JSON.stringify(body),
});

afterEach(() => setAppVersionWiring(null));

describe('the two headers', () => {
  it('both, exactly as the protocol names them', () => {
    expect(appVersionHeadersOf(ME)).toEqual({ 'X-App-Version': '1.2.0', 'X-App-Platform': 'android' });
    expect(appVersionHeadersOf({ version: '10.0.3', platform: 'ios' })).toEqual({
      [APP_VERSION_HEADER]: '10.0.3',
      [APP_PLATFORM_HEADER]: 'ios',
    });
  });

  it('none when the app does not know its version or its platform, or the version is not three numbers', () => {
    expect(appVersionHeadersOf(null)).toEqual({});
    expect(appVersionHeadersOf({ version: null, platform: 'android' })).toEqual({});
    expect(appVersionHeadersOf({ version: '1.2.0', platform: null })).toEqual({});
    for (const version of ['1.2', '1.2.0-beta', 'v1.2.0', ' 1.2.0', '1.2.0 ', '', '01.2.0'])
      expect({ version, headers: appVersionHeadersOf({ version, platform: 'ios' }) }).toEqual({
        version,
        headers: {},
      });
  });

  it('none below FIRST_GATED_APP_VERSION (a build that still says 1.1.0 is never judged), from it on both', () => {
    expect(FIRST_GATED_APP_VERSION).toBe('1.2.0');
    for (const version of ['0.0.1', '1.0.4', '1.1.0', '1.1.99'])
      expect({ version, headers: appVersionHeadersOf({ version, platform: 'android' }) }).toEqual({
        version,
        headers: {},
      });
    for (const version of ['1.2.0', '1.2.1', '1.10.0', '2.0.0'])
      expect(judgedVersionOf({ version, platform: 'android' })).toBe(version);
    expect(judgedVersionOf({ version: '1.1.0', platform: 'android' })).toBeNull();
    expect(judgedVersionOf({ version: '1.2.0', platform: null })).toBeNull();
  });

  it('the version this tree builds (app.json) is judged only once it is FIRST_GATED_APP_VERSION or above', () => {
    const built = (require('../../../app.json') as { expo: { version: string } }).expo.version;
    const headers = appVersionHeadersOf({ version: built, platform: 'android' });
    if (compareAppVersions(built, FIRST_GATED_APP_VERSION) < 0) expect(headers).toEqual({});
    else expect(headers).toEqual({ [APP_VERSION_HEADER]: built, [APP_PLATFORM_HEADER]: 'android' });
  });

  it('none without a wiring, and none when the identity can not be read', () => {
    expect(appVersionHeaders()).toEqual({});
    wire(() => {
      throw new Error('no native module');
    });
    expect(appVersionHeaders()).toEqual({});
    wire();
    expect(appVersionHeaders()).toEqual({ 'X-App-Version': '1.2.0', 'X-App-Platform': 'android' });
  });
});

describe('withAppVersion', () => {
  it('adds both headers to every request and keeps the caller’s own', async () => {
    wire();
    const inner = answering(json(200, { ok: true }));
    const init: Init = {
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
      body: '{}',
    };
    await withAppVersion(inner)('https://game.example/v1/me', init);
    expect(inner).toHaveBeenCalledWith('https://game.example/v1/me', {
      method: 'POST',
      body: '{}',
      headers: {
        Authorization: 'Bearer t',
        'Content-Type': 'application/json',
        'X-App-Version': '1.2.0',
        'X-App-Platform': 'android',
      },
    });
    // The caller's own init is not changed.
    expect(init.headers).toEqual({ Authorization: 'Bearer t', 'Content-Type': 'application/json' });
  });

  it('a request without headers gets the two; an app that does not know its version sends none', async () => {
    wire();
    const inner = answering(json(200, {}));
    await withAppVersion(inner)('u', { method: 'GET' });
    expect(inner.mock.calls[0]![1].headers).toEqual({
      'X-App-Version': '1.2.0',
      'X-App-Platform': 'android',
    });

    wire({ version: null, platform: 'android' });
    await withAppVersion(inner)('u', { method: 'GET', headers: { Accept: 'application/json' } });
    expect(inner.mock.calls[1]![1].headers).toEqual({ Accept: 'application/json' });
  });

  it('any answer but a 426 comes back as it is, unread', async () => {
    const { onTooOld, onSignal } = wire();
    for (const status of [200, 204, 400, 401, 404, 429, 500, 503]) {
      const text = jest.fn(async () => '{"error":"appTooOld","minVersion":"9.9.9","storeUrl":null}');
      const res: Res = { status, headers: NO_HEADERS, text };
      await expect(withAppVersion(answering(res))('u', { method: 'GET' })).resolves.toBe(res);
      expect(text).not.toHaveBeenCalled();
    }
    expect(onTooOld).not.toHaveBeenCalled();
    expect(onSignal).not.toHaveBeenCalled();
  });

  it('a failed request fails as before', async () => {
    wire();
    const failing = (_url: string, _init: Init): Promise<Res> =>
      Promise.reject(new TypeError('Network request failed'));
    await expect(withAppVersion(failing)('u', { method: 'GET' })).rejects.toThrow('Network request failed');
  });

  it('the gate’s 426 is reported once, and its caller still reads the same status, headers and body', async () => {
    const { onTooOld, onSignal } = wire();
    const body = appTooOldBody(
      '1.3.0',
      'https://play.google.com/store/apps/details?id=com.mosheg.sudokufight',
    );
    const headers = { get: (name: string) => (name.toLowerCase() === 'retry-after' ? '7' : null) };
    const text = jest.fn(async () => JSON.stringify(body));
    const res = await withAppVersion(answering({ status: 426, headers, text }))('u', { method: 'GET' });

    expect(onTooOld).toHaveBeenCalledTimes(1);
    expect(onTooOld).toHaveBeenCalledWith(body);
    expect(onSignal).not.toHaveBeenCalled();
    // The body was read once from the network; the caller reads it as often as it likes.
    expect(text).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(426);
    expect(res.headers.get('Retry-After')).toBe('7');
    expect(JSON.parse(await res.text!())).toEqual(body);
    expect(JSON.parse(await res.text!())).toEqual(body);
    expect((res as unknown as { ok: boolean }).ok).toBe(false);
    await expect((res as unknown as { json(): Promise<unknown> }).json()).resolves.toEqual(body);
  });

  it('a 426 that is not the gate’s (a proxy’s page, another error, junk) is only a hint, never a verdict', async () => {
    const { onTooOld, onSignal } = wire();
    const foreign: Res[] = [
      { status: 426, headers: NO_HEADERS, text: async () => '<html>Upgrade Required</html>' },
      json(426, { error: 'upgradeRequired', minVersion: '1.3.0' }),
      json(426, { error: 'appTooOld', minVersion: 'soon' }),
      json(426, { error: 'appTooOld' }),
      { status: 426, headers: NO_HEADERS, text: async () => '' },
      { status: 426, headers: NO_HEADERS, text: () => Promise.reject(new Error('body lost')) },
      // No way to read a body at all.
      { status: 426, headers: NO_HEADERS },
    ];
    for (const res of foreign) {
      const got = await withAppVersion(answering(res))('u', { method: 'GET' });
      expect(got.status).toBe(426);
    }
    expect(onTooOld).not.toHaveBeenCalled();
    expect(onSignal).toHaveBeenCalledTimes(foreign.length);
  });

  it('a store link that is not https is dropped before anyone hears it', async () => {
    const { onTooOld } = wire();
    await withAppVersion(
      answering(
        json(426, { error: 'appTooOld', minVersion: '1.3.0', storeUrl: 'http://evil.example/app.apk' }),
      ),
    )('u', { method: 'GET' });
    expect(onTooOld).toHaveBeenCalledWith(appTooOldBody('1.3.0', null));
  });

  it('a listener that throws never breaks the call that met the 426', async () => {
    setAppVersionWiring({
      identity: () => ME,
      onTooOld: () => {
        throw new Error('store broke');
      },
      onSignal: () => {
        throw new Error('check broke');
      },
    });
    const res = await withAppVersion(answering(json(426, appTooOldBody('1.3.0', null))))('u', {
      method: 'GET',
    });
    expect(res.status).toBe(426);
    expect(() => signalAppTooOld()).not.toThrow();
  });

  it('without a wiring: no headers, and a 426 is nobody’s business', async () => {
    const inner = answering(json(426, appTooOldBody('1.3.0', null)));
    const res = await withAppVersion(inner)('u', { method: 'GET', headers: { Accept: '*/*' } });
    expect(inner.mock.calls[0]![1].headers).toEqual({ Accept: '*/*' });
    expect(res.status).toBe(426);
    expect(() => signalAppTooOld()).not.toThrow();
  });
});
