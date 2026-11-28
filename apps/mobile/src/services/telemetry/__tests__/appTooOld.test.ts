import {
  APP_VERSION_HEADER,
  appTooOldBody,
  TELEMETRY_EVENT_GENERATION,
  TELEMETRY_EVENT_NAMES,
  type TelemetryBatch,
  type TelemetryEvent,
} from '@sudoku-fight/protocol';
import { Platform } from 'react-native';

import { appIdentity, ownAppVersion } from '../../../config/appVersion';
import { appVersionHeadersOf, setAppVersionWiring, withAppVersion } from '../../../net/appFetch';
import {
  type BatchMeta,
  buildBatches,
  cleanAppVersion,
  isTelemetryEventName,
  sanitizeEvent,
} from '../batching';
import { TelemetryQueue } from '../queue';
import { type FetchLike, TelemetrySender } from '../sender';
import { uuidV4 } from '../uuid';

/**
 * The usage reports and "the app is too old" (rooms spec §18.1, §16.3; phase-0 plan tests 48 and 54, the
 * verifier's corrections 1 and 2):
 * - `app_update_required {shown, min}` is an event the app can send, in a batch of its own generation, so a
 *   server from before it refuses only that batch;
 * - the server never answers 426 on POST /v1/events; should a wrongly set up one do it, nothing is lost: the
 *   queue is kept and tried again later;
 * - each batch's `appVersion` is the version the X-App-Version header carries (config/appVersion.ts
 *   ownAppVersion), which is what the admin site's installs-by-version counts.
 */

// The installed app's version, as a build's native side says it.
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.2.0' }));

const NOW = Date.UTC(2026, 10, 27, 12);
const URL = 'http://server.test:2567/v1/events';
const META: BatchMeta = {
  installId: '7d8f1d8e-2f0a-4c55-9a3b-0c6a2b9d4e11',
  platform: 'android',
  appVersion: '1.2.0',
};

const event = (name: TelemetryEvent['name'], props: TelemetryEvent['props'] = {}): TelemetryEvent => ({
  id: uuidV4(),
  name,
  props,
  t: NOW - 1000,
});

const timers = {
  setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
  clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

beforeEach(() => jest.useFakeTimers({ now: NOW }));
afterEach(() => {
  jest.useRealTimers();
  setAppVersionWiring(null);
});

describe('app_update_required', () => {
  it('is an event of the contract, with its two props kept as they are', () => {
    expect(TELEMETRY_EVENT_NAMES).toContain('app_update_required');
    expect(isTelemetryEventName('app_update_required')).toBe(true);
    const e = event('app_update_required', { shown: true, min: '1.3.0' });
    expect(sanitizeEvent(e)).toEqual(e);
  });

  it('goes in a batch of its own generation: an older server’s refusal never takes other events with it', () => {
    const mine = TELEMETRY_EVENT_GENERATION.app_update_required;
    expect(mine).toBeGreaterThan(TELEMETRY_EVENT_GENERATION.app_open);
    const events = [
      event('app_open'),
      event('app_update_required', { shown: true, min: '1.3.0' }),
      event('screen_view', { screen: '/' }),
    ];
    const { batches, rejected } = buildBatches(events, META);
    expect(rejected).toEqual([]);
    expect(batches.map((b) => b.events.map((e) => e.name))).toEqual([
      ['app_open'],
      ['app_update_required'],
      ['screen_view'],
    ]);
    for (const batch of batches) expect(batch.appVersion).toBe('1.2.0');
  });
});

describe('a 426 on POST /v1/events (a wrongly set up server: the path is exempt)', () => {
  it('keeps every event and backs off, like any answer that is not a verdict on the batch', async () => {
    const queue = new TelemetryQueue();
    queue.append(event('app_open'));
    queue.append(event('app_update_required', { shown: true, min: '1.3.0' }));
    const sent: TelemetryBatch[] = [];
    let status = 426;
    const fetch: FetchLike = async (_url, init) => {
      sent.push(JSON.parse(init.body) as TelemetryBatch);
      return {
        status,
        headers: { get: () => null },
        text: async () => (status === 426 ? JSON.stringify(appTooOldBody('1.3.0', null)) : ''),
      };
    };
    const sender = new TelemetrySender({
      url: URL,
      queue,
      meta: () => META,
      fetch,
      now: () => Date.now(),
      random: () => 0.5,
      timers,
    });
    const first = await sender.flush();
    expect(first).toMatchObject({ sent: 0, dropped: 0 });
    expect(first?.waitingUntil).toBeGreaterThan(NOW);
    expect(queue.size).toBe(2);
    expect(sent).toHaveLength(1);

    // Later the server is right again: everything arrives, the screen's event too.
    status = 202;
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(queue.size).toBe(0);
    expect(sent.flatMap((b) => b.events.map((e) => e.name))).toEqual(
      expect.arrayContaining(['app_open', 'app_update_required']),
    );
    sender.stop();
  });

  it('through the app’s fetch: the request carries the version, and the sender still reads the answer', async () => {
    const heard = jest.fn();
    setAppVersionWiring({
      identity: () => ({ version: '1.2.0', platform: 'android' }),
      onTooOld: heard,
      onSignal: jest.fn(),
    });
    const queue = new TelemetryQueue();
    queue.append(event('app_open'));
    const seen: Record<string, string>[] = [];
    const inner: FetchLike = async (_url, init) => {
      seen.push(init.headers);
      return {
        status: 426,
        headers: { get: () => null },
        text: async () => JSON.stringify(appTooOldBody('1.3.0', null)),
      };
    };
    const sender = new TelemetrySender({
      url: URL,
      queue,
      meta: () => META,
      fetch: withAppVersion(inner),
      now: () => Date.now(),
      random: () => 0.5,
      timers,
    });
    await sender.flush();
    expect(seen[0]).toMatchObject({
      'content-type': 'application/json',
      'X-App-Version': '1.2.0',
      'X-App-Platform': 'android',
    });
    expect(heard).toHaveBeenCalledWith(appTooOldBody('1.3.0', null));
    expect(queue.size).toBe(1);
    sender.stop();
  });
});

describe('one version for the header and the reports', () => {
  it('ownAppVersion is the installed app’s, read once, and is what both carry', () => {
    expect(ownAppVersion()).toBe('1.2.0');
    expect(ownAppVersion()).toBe(ownAppVersion());
    expect(appIdentity()).toEqual({ version: '1.2.0', platform: Platform.OS });
    const headers = appVersionHeadersOf(appIdentity());
    expect(headers[APP_VERSION_HEADER]).toBe('1.2.0');
    expect(cleanAppVersion(ownAppVersion())).toBe(headers[APP_VERSION_HEADER]);
  });

  it('on a platform the server keeps no minimum for, the app has no platform to send', () => {
    const real = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    try {
      expect(appIdentity().platform).toBeNull();
      expect(appVersionHeadersOf(appIdentity())).toEqual({});
    } finally {
      Object.defineProperty(Platform, 'OS', { value: real, configurable: true });
    }
  });
});
