import { Client } from '@colyseus/sdk';
import { APP_TOO_OLD_STATUS, appTooOldBody, type AppTooOldBody } from '@sudoku-fight/protocol';

import { type AppIdentity, setAppVersionWiring } from '../appFetch';
import { checkHealth } from '../connectivity';
import { friendsProblemOf, OnlineError, onlineErrorOf } from '../errors';
import { createMatchmakingConnector, MatchmakingFailure, matchmakingFailureOf } from '../matchmaking';
import { createOnlineClient, type SdkClientLike } from '../onlineClient';
import { createSdkClient } from '../sdkClient';

/**
 * "The app is too old" on the app's ways to the game server (rooms spec §16.3; phase-0 plan tests 51, 52 and the
 * verifier's corrections 3 and 4): the Colyseus SDK turns the gate's 426 into MatchMakeError("appTooOld: minimum
 * 1.3.0", 426) and drops the body, so the app recognises it first, before it reads anything off the message,
 * and asks its own check for the minimum; a 426 on the connection check is not "no connection"; and every SDK
 * client carries the app's version.
 */

// The SDK itself does not load under jest-expo (msgpackr is ESM only), as in onlineClient.test.ts: what the app
// hands it is checked here, and that the real SDK puts those headers on its /matchmake requests (and gets the 426)
// is apps/server/test/appVersion.contract.test.ts's.
jest.mock('@colyseus/sdk', () => ({ Client: jest.fn() }));

const sdkError = (message: string, code?: number | string) =>
  Object.assign(new Error(message), code === undefined ? {} : { code });

const ME: AppIdentity = { version: '1.2.0', platform: 'android' };

function wire() {
  const onTooOld = jest.fn<void, [AppTooOldBody]>();
  const onSignal = jest.fn<void, []>();
  setAppVersionWiring({ identity: () => ME, onTooOld, onSignal });
  return { onTooOld, onSignal };
}

afterEach(() => setAppVersionWiring(null));

describe('onlineErrorOf', () => {
  it('the SDK’s 426 is appTooOld, and it asks for the check (the body was lost)', () => {
    const { onSignal, onTooOld } = wire();
    const e = onlineErrorOf(sdkError('appTooOld: minimum 1.3.0', 426));
    expect(e).toBeInstanceOf(OnlineError);
    expect(e.code).toBe('appTooOld');
    expect(e.status).toBe(426);
    expect(e.supportCode).toBe('appTooOld-426');
    expect(onSignal).toHaveBeenCalledTimes(1);
    // Never a verdict from here: the message carries no store link, and the check decides.
    expect(onTooOld).not.toHaveBeenCalled();
    // Mapped once: an OnlineError passed again is kept as it is, with no second hint.
    expect(onlineErrorOf(e)).toBe(e);
    expect(onSignal).toHaveBeenCalledTimes(1);
  });

  it('by the status alone, or by the message alone', () => {
    const { onSignal } = wire();
    expect(onlineErrorOf(sdkError('Upgrade Required', 426)).code).toBe('appTooOld');
    expect(onlineErrorOf(sdkError('appTooOld: minimum 1.3.0')).code).toBe('appTooOld');
    expect(onlineErrorOf(sdkError('appTooOld: minimum 1.3.0', 'ERR')).code).toBe('appTooOld');
    expect(onSignal).toHaveBeenCalledTimes(3);
  });

  it('before the message is read: a 426 whose words look like another refusal is still appTooOld', () => {
    wire();
    for (const message of [
      'room "ABC234" not found',
      'room "ABC234" is locked',
      'room "ABC234" has been disposed.',
      'reconnection token invalid or expired.',
      'gameStarted: the game in this room has started',
      'fetch failed',
    ])
      expect({ message, code: onlineErrorOf(sdkError(message, 426)).code }).toEqual({
        message,
        code: 'appTooOld',
      });
  });

  it('nobody listening: still mapped, nothing thrown', () => {
    expect(onlineErrorOf(sdkError('appTooOld: minimum 1.3.0', 426)).code).toBe('appTooOld');
    setAppVersionWiring({
      identity: () => ME,
      onTooOld: () => undefined,
      onSignal: () => {
        throw new Error('check broke');
      },
    });
    expect(onlineErrorOf(sdkError('appTooOld: minimum 1.3.0', 426)).code).toBe('appTooOld');
  });

  it('every older mapping is as it was, with no hint', () => {
    const { onSignal } = wire();
    const cases: [unknown, string][] = [
      [sdkError('gameStarted: the game in this room has started', 526), 'gameStarted'],
      [sdkError('unauthenticated: Sign-in required', 525), 'unauthenticated'],
      [sdkError('room "ABC234" not found', 522), 'notFound'],
      [sdkError('room "ABC234" is locked', 522), 'roomFull'],
      [sdkError('room "ABC234" has been disposed.', 522), 'roomGone'],
      [sdkError('reconnection token invalid or expired.', 524), 'tokenExpired'],
      [sdkError('something odd', 523), 'unknown'],
      [new TypeError('Network request failed'), 'network'],
      [sdkError('', 1006), 'network'],
      [sdkError('Bad Gateway', 502), 'network'],
      [sdkError('Bad Request', 400), 'unknown'],
      [sdkError('Too Many Requests', 429), 'unknown'],
      // A message that only mentions the word is not the gate's.
      [sdkError('this appTooOld thing', 400), 'unknown'],
    ];
    for (const [error, code] of cases) expect(onlineErrorOf(error).code).toBe(code);
    expect(onSignal).not.toHaveBeenCalled();
  });

  it('another try can not get past it, and a friends screen reads it as a general failure for the moment', () => {
    const e = new OnlineError('appTooOld', 'appTooOld: minimum 1.3.0', 426);
    expect(friendsProblemOf(e)).toBe('internal');
  });
});

describe('the online client and matchmaking', () => {
  const tooOld = () => Promise.reject(sdkError('appTooOld: minimum 1.3.0', APP_TOO_OLD_STATUS));

  it('joining or creating a room on a server that no longer takes this app: OnlineError appTooOld, and the check', async () => {
    const { onSignal } = wire();
    const sdk: SdkClientLike = {
      auth: { token: undefined },
      create: tooOld,
      joinById: tooOld,
      reconnect: tooOld,
      consumeSeatReservation: tooOld,
    };
    const client = createOnlineClient({
      sdk,
      identity: async () => ({ kind: 'dev', devUserId: 'u1', name: 'Dana' }),
    });
    await expect(client.join('ABC234')).rejects.toMatchObject({
      name: 'OnlineError',
      code: 'appTooOld',
      status: 426,
    });
    expect(onSignal).toHaveBeenCalledTimes(1);
  });

  it('matchmaking: the search fails with the 426 in its support code, and the check runs once', async () => {
    const { onSignal } = wire();
    const failure = matchmakingFailureOf(sdkError('appTooOld: minimum 1.3.0', 426));
    expect(failure).toBeInstanceOf(MatchmakingFailure);
    // No failure code of its own (its text would live in the match screens' strings): the "update required"
    // screen takes the app's place as soon as the check answers.
    expect(failure.code).toBe('unknown');
    expect(failure.status).toBe(426);
    expect(failure.supportCode).toBe('unknown-426');
    expect(onSignal).toHaveBeenCalledTimes(1);

    const connector = createMatchmakingConnector({
      sdk: { auth: { token: undefined }, joinOrCreate: tooOld },
      token: async () => 'id-token',
    });
    await expect(connector.join('normal-2p')).rejects.toMatchObject({ code: 'unknown', status: 426 });
    expect(onSignal).toHaveBeenCalledTimes(2);
  });

  it('the server’s own matchmaking refusals are as they were', () => {
    const { onSignal } = wire();
    expect(matchmakingFailureOf(sdkError('queueClosed: 3 players later', 4215)).code).toBe('queueClosed');
    expect(matchmakingFailureOf(new TypeError('Network request failed')).code).toBe('network');
    expect(onSignal).not.toHaveBeenCalled();
  });
});

describe('the SDK client', () => {
  beforeEach(() => jest.mocked(Client).mockClear());

  it('carries the app’s version and platform (the SDK puts its headers on its /matchmake requests)', () => {
    wire();
    const endpoint = { hostname: 'game.example', port: 443, secure: true };
    createSdkClient(endpoint);
    expect(Client).toHaveBeenCalledWith(endpoint, {
      headers: { 'X-App-Version': '1.2.0', 'X-App-Platform': 'android' },
    });
  });

  it('an app that does not know its version sends none (and is never refused)', () => {
    createSdkClient('ws://localhost:2567');
    expect(Client).toHaveBeenCalledWith('ws://localhost:2567', { headers: {} });
  });
});

describe('the connection check', () => {
  it('a 426 is an answer: there is a connection, and the update screen says the rest', async () => {
    await expect(
      checkHealth({ url: 'x', fetch: async () => ({ ok: false, status: APP_TOO_OLD_STATUS }) }),
    ).resolves.toBe(true);
    // Any other refusal is still "no connection", as before.
    await expect(checkHealth({ url: 'x', fetch: async () => ({ ok: false, status: 503 }) })).resolves.toBe(
      false,
    );
    await expect(checkHealth({ url: 'x', fetch: async () => ({ ok: false }) })).resolves.toBe(false);
  });

  it('asks with the caller’s own headers (the app’s version is added by the app’s fetch)', async () => {
    const seen: Record<string, string>[] = [];
    await checkHealth({
      url: 'x',
      fetch: async (_url, init) => {
        seen.push(init.headers ?? {});
        return { ok: true, status: 200 };
      },
    });
    expect(seen).toEqual([{ 'cache-control': 'no-cache' }]);
  });

  it('the gate’s body on the default fetch reaches the listener (Home’s check every 10 s is a version check too)', async () => {
    const { onTooOld } = wire();
    const body = appTooOldBody('1.3.0', null);
    const realFetch = global.fetch;
    const calls: { url: string; headers: Record<string, string> }[] = [];
    global.fetch = (async (url: string, init: { headers: Record<string, string> }) => {
      calls.push({ url, headers: init.headers });
      return { ok: false, status: 426, headers: { get: () => null }, text: async () => JSON.stringify(body) };
    }) as unknown as typeof fetch;
    try {
      await expect(checkHealth({ url: 'https://game.example/health' })).resolves.toBe(true);
    } finally {
      global.fetch = realFetch;
    }
    expect(calls).toEqual([
      {
        url: 'https://game.example/health',
        headers: { 'cache-control': 'no-cache', 'X-App-Version': '1.2.0', 'X-App-Platform': 'android' },
      },
    ]);
    expect(onTooOld).toHaveBeenCalledWith(body);
  });
});
