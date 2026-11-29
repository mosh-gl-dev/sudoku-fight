import Storage from 'expo-sqlite/kv-store';

import type { AppIdentity } from '../../net/appFetch';
import { type CheckResponse, checkAppVersion, resetAppUpdate } from '../appUpdate';
import {
  featuresNow,
  rehydrateServerFeatures,
  reportServerFeatures,
  resetServerFeatures,
  roomsPublicNow,
  SERVER_FEATURES_STORE_KEY,
  setServerFeaturesDeps,
  useServerFeatures,
} from '../serverFeatures';

jest.mock('../../services/analytics', () => ({ track: jest.fn() }));

/**
 * M24 (rooms spec 10.1, DEC-4; stage 20): the server's switches on the phone. `features` rides on the version
 * check's GET /health (at the start and each return to the foreground); off until heard; kept per server (a
 * record of another server is off); anything unreadable is off.
 */

const SERVER = 'https://game.example:443';
const ME: AppIdentity = { version: '1.2.0', platform: 'android' };
const answer = (status: number, body?: unknown): CheckResponse => ({
  status,
  text: async () => (body === undefined ? '' : JSON.stringify(body)),
});

beforeEach(() => {
  Storage.removeItemSync(SERVER_FEATURES_STORE_KEY);
  resetServerFeatures({ server: () => SERVER });
});
afterAll(() => {
  resetServerFeatures();
  resetAppUpdate();
});

describe('M24 the server’s features', () => {
  it('off until the server says so', () => {
    expect(featuresNow()).toEqual({ roomsPublic: false });
    expect(roomsPublicNow()).toBe(false);
  });

  it('the health check’s 200 carries them; the next one can turn them off', async () => {
    const fetch = jest.fn(async () =>
      answer(200, { ok: true, engine: 'x', protocol: 1, features: { roomsPublic: true } }),
    );
    resetAppUpdate({ identity: () => ME, server: () => SERVER, fetch, track: jest.fn() });
    expect(await checkAppVersion()).toBe('ok');
    expect(roomsPublicNow()).toBe(true);
    fetch.mockImplementation(async () => answer(200, { ok: true, features: { roomsPublic: false } }));
    await checkAppVersion();
    expect(roomsPublicNow()).toBe(false);
  });

  it('a health answer without features, or one that can’t be read, is off', () => {
    reportServerFeatures({ features: { roomsPublic: true } });
    expect(roomsPublicNow()).toBe(true);
    reportServerFeatures({ ok: true });
    expect(roomsPublicNow()).toBe(false);
    reportServerFeatures({ features: { roomsPublic: true } });
    reportServerFeatures('junk');
    expect(roomsPublicNow()).toBe(false);
    reportServerFeatures({ features: { roomsPublic: 'yes' } });
    expect(roomsPublicNow()).toBe(false);
  });

  it('no answer changes nothing', async () => {
    reportServerFeatures({ features: { roomsPublic: true } });
    resetAppUpdate({
      identity: () => ME,
      server: () => SERVER,
      fetch: async () => {
        throw new Error('offline');
      },
      track: jest.fn(),
    });
    expect(await checkAppVersion()).toBe('unknown');
    expect(roomsPublicNow()).toBe(true);
  });

  it('kept on the phone per server: another server’s record is off', () => {
    reportServerFeatures({ features: { roomsPublic: true } });
    const saved = Storage.getItemSync(SERVER_FEATURES_STORE_KEY);
    expect(saved).toContain('"roomsPublic":true');
    // A new start reads it back (what the store holds now is forgotten, the phone's record is not).
    useServerFeatures.setState({ server: null, features: { roomsPublic: false } });
    Storage.setItemSync(SERVER_FEATURES_STORE_KEY, saved!);
    rehydrateServerFeatures();
    expect(roomsPublicNow()).toBe(true);
    // The app pointed at another server.
    setServerFeaturesDeps({ server: () => 'https://other.example' });
    expect(roomsPublicNow()).toBe(false);
  });
});
