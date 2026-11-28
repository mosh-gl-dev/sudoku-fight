import {
  ADMIN_APP_VERSION_ACTIVE_DAYS,
  ADMIN_APP_VERSION_MIN_PATH,
  ADMIN_APP_VERSION_PATH,
  ADMIN_AUDIT_ACTIONS,
  APP_PLATFORM_HEADER,
  APP_PLATFORMS,
  APP_TOO_OLD,
  APP_TOO_OLD_STATUS,
  APP_VERSION_CHECK_PATH,
  APP_VERSION_HEADER,
  appPlatformOf,
  appTooOldBody,
  appTooOldOf,
  compareAppVersions,
  FIRST_GATED_APP_VERSION,
  higherAppVersion,
  isAppTooOld,
  isAppTooOldSignal,
  isAppVersion,
  parseAppVersion,
  PROTOCOL_VERSION,
  TELEMETRY_EVENT_GENERATION,
  ROOM_EVENT_NAMES,
  TELEMETRY_EVENT_NAMES,
  TELEMETRY_PATH,
} from './index';

/**
 * "The app is too old" (rooms spec §3.5, §16.3, §19.1; work plan stage 16) [R46, R54]: the wire contract, the
 * version comparison, and the rule that anything missing or unreadable is never "too old".
 */

describe('the contract of "the app is too old"', () => {
  it('pins the header names, the status, the error code, the check path and the first gated version', () => {
    expect([APP_VERSION_HEADER, APP_PLATFORM_HEADER]).toEqual(['X-App-Version', 'X-App-Platform']);
    expect([APP_TOO_OLD, APP_TOO_OLD_STATUS]).toEqual(['appTooOld', 426]);
    expect(APP_VERSION_CHECK_PATH).toBe('/health');
    expect(FIRST_GATED_APP_VERSION).toBe('1.2.0');
    expect(parseAppVersion(FIRST_GATED_APP_VERSION)).toEqual([1, 2, 0]);
    expect(APP_PLATFORMS).toEqual(['android', 'ios']);
  });

  it('adds nothing to the WebSocket protocol: its version stays 1, and the usage reports keep their path', () => {
    expect(PROTOCOL_VERSION).toBe(1);
    expect(TELEMETRY_PATH).toBe('/v1/events');
  });

  it('the admin API: its two paths, the audit action, and the window of the installs', () => {
    expect([ADMIN_APP_VERSION_PATH, ADMIN_APP_VERSION_MIN_PATH]).toEqual([
      '/app-version',
      '/app-version/min',
    ]);
    expect(ADMIN_AUDIT_ACTIONS).toContain('minAppVersion');
    expect(new Set(ADMIN_AUDIT_ACTIONS).size).toBe(ADMIN_AUDIT_ACTIONS.length);
    expect(ADMIN_APP_VERSION_ACTIVE_DAYS).toBe(7);
  });

  it('the event `app_update_required` is one of the reported events, in generation 4 (with the rooms of A1)', () => {
    expect(TELEMETRY_EVENT_NAMES).toContain('app_update_required');
    expect(TELEMETRY_EVENT_GENERATION.app_update_required).toBe(4);
    expect(TELEMETRY_EVENT_NAMES.filter((n) => TELEMETRY_EVENT_GENERATION[n] === 4)).toEqual([
      'app_update_required',
      ...ROOM_EVENT_NAMES,
    ]);
  });
});

describe('parseAppVersion', () => {
  it('reads three numbers', () => {
    expect(parseAppVersion('1.2.0')).toEqual([1, 2, 0]);
    expect(parseAppVersion('0.0.0')).toEqual([0, 0, 0]);
    expect(parseAppVersion('10.20.30')).toEqual([10, 20, 30]);
    expect(parseAppVersion('99999.99999.99999')).toEqual([99999, 99999, 99999]);
  });

  it.each([
    ['two parts', '1.2'],
    ['four parts', '1.2.0.1'],
    ['a suffix', '1.2.0-beta'],
    ['a build number', '1.2.0+45'],
    ['empty', ''],
    ['spaces around', ' 1.2.0 '],
    ['a space inside', '1. 2.0'],
    ['a prefix', 'v1.2.0'],
    ['a leading zero', '1.02.0'],
    ['a six-digit part', '1.100000.0'],
    ['a negative part', '1.-2.0'],
    ['letters', 'a.b.c'],
    ['a number', 120],
    ['a float', 1.2],
    ['an array', ['1.2.0']],
    ['an object', { version: '1.2.0' }],
    ['null', null],
    ['undefined', undefined],
    ['a line break after', '1.2.0\n'],
  ])('refuses %s', (_what, value) => {
    expect(parseAppVersion(value)).toBeNull();
    expect(isAppVersion(value)).toBe(false);
  });
});

describe('compareAppVersions', () => {
  it('compares by numbers, not by text: 1.10.0 is above 1.9.9', () => {
    expect(compareAppVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareAppVersions('1.9.9', '1.10.0')).toBe(-1);
    expect(compareAppVersions('2.0.0', '10.0.0')).toBe(-1);
  });

  it('the same version is 0', () => {
    expect(compareAppVersions('1.2.0', '1.2.0')).toBe(0);
  });

  it('major beats minor beats patch', () => {
    expect(compareAppVersions('2.0.0', '1.99.99')).toBe(1);
    expect(compareAppVersions('1.3.0', '1.2.99')).toBe(1);
    expect(compareAppVersions('1.2.1', '1.2.0')).toBe(1);
    expect(compareAppVersions('1.2.0', '1.2.1')).toBe(-1);
  });
});

describe('isAppTooOld: only a readable version below a readable minimum', () => {
  it('below the minimum is too old; the minimum itself and above are not', () => {
    expect(isAppTooOld('1.1.0', '1.2.0')).toBe(true);
    expect(isAppTooOld('1.2.0', '1.2.0')).toBe(false);
    expect(isAppTooOld('1.2.1', '1.2.0')).toBe(false);
    expect(isAppTooOld('1.9.9', '1.10.0')).toBe(true);
  });

  it('no minimum: nobody is too old', () => {
    for (const version of ['0.0.1', '1.1.0', '99.0.0']) {
      expect(isAppTooOld(version, null)).toBe(false);
      expect(isAppTooOld(version, undefined)).toBe(false);
    }
  });

  it('a missing or unreadable version is never too old (an app before 1.2.0, a browser, a health check)', () => {
    for (const version of [undefined, null, '', '1.2', 'v1.0.0', '1.0.0-beta', 100, ['1.0.0'], {}])
      expect(isAppTooOld(version, '9.9.9')).toBe(false);
  });

  it('an unreadable minimum refuses nobody', () => {
    for (const min of ['', '2', 'latest', '1.2.0 ', 2, {}]) expect(isAppTooOld('1.0.0', min)).toBe(false);
  });
});

describe('higherAppVersion', () => {
  it('the higher of two; none (null) is below everything; junk counts as none', () => {
    expect(higherAppVersion('1.2.0', '1.10.0')).toBe('1.10.0');
    expect(higherAppVersion('1.10.0', '1.2.0')).toBe('1.10.0');
    expect(higherAppVersion('1.2.0', null)).toBe('1.2.0');
    expect(higherAppVersion(null, '1.2.0')).toBe('1.2.0');
    expect(higherAppVersion(null, null)).toBeNull();
    expect(higherAppVersion('junk', '1.2.0')).toBe('1.2.0');
    expect(higherAppVersion('1.2.0', 'junk')).toBe('1.2.0');
    expect(higherAppVersion('junk', 'more junk')).toBeNull();
  });
});

describe('appPlatformOf', () => {
  it('android and ios, in any case, with spaces around; the first of a repeated header', () => {
    expect(appPlatformOf('android')).toBe('android');
    expect(appPlatformOf('ios')).toBe('ios');
    expect(appPlatformOf('Android')).toBe('android');
    expect(appPlatformOf(' IOS ')).toBe('ios');
    expect(appPlatformOf(['ios', 'android'])).toBe('ios');
  });

  it('anything else is no platform', () => {
    for (const value of ['web', 'windows', '', 'android,ios', undefined, null, 1, [], {}])
      expect(appPlatformOf(value)).toBeNull();
  });
});

describe('appTooOldOf: what the app believes of an answer', () => {
  const BODY = appTooOldBody('1.3.0', 'https://play.google.com/store/apps/details?id=com.mosheg.sudokufight');

  it('the body the server sends', () => {
    expect(BODY).toEqual({
      error: 'appTooOld',
      message: 'appTooOld: minimum 1.3.0',
      minVersion: '1.3.0',
      storeUrl: 'https://play.google.com/store/apps/details?id=com.mosheg.sudokufight',
    });
    expect(appTooOldBody('1.3.0', null).storeUrl).toBeNull();
  });

  it('reads a 426 with that body, as it came over the wire', () => {
    expect(appTooOldOf(426, JSON.parse(JSON.stringify(BODY)))).toEqual(BODY);
    expect(appTooOldOf(426, { error: 'appTooOld', minVersion: '2.0.0' })).toEqual({
      error: 'appTooOld',
      message: 'appTooOld: minimum 2.0.0',
      minVersion: '2.0.0',
      storeUrl: null,
    });
  });

  it('only status 426: the same body on a 200, 400, 403 or 500 means nothing', () => {
    for (const status of [200, 204, 400, 401, 403, 404, 429, 500, 503])
      expect(appTooOldOf(status, BODY)).toBeNull();
  });

  it('a 426 without that body means nothing (a proxy, another server, a bug)', () => {
    for (const body of [
      null,
      undefined,
      '',
      'Upgrade Required',
      [],
      {},
      { error: 'upgradeRequired', minVersion: '1.3.0' },
      { error: 'appTooOld' },
      { error: 'appTooOld', minVersion: 'latest' },
      { error: 'appTooOld', minVersion: 13 },
      { message: 'appTooOld: minimum 1.3.0', minVersion: '1.3.0' },
    ])
      expect(appTooOldOf(426, body)).toBeNull();
  });

  it('a store link that is not https becomes null; the answer still counts', () => {
    for (const storeUrl of [
      'http://play.google.com/store/apps/details?id=x',
      'market://details?id=x',
      'javascript:alert(1)',
      'https://',
      'https://a b.example',
      '',
      42,
      { url: 'https://a.example' },
      `https://a.example/${'x'.repeat(600)}`,
    ])
      expect(appTooOldOf(426, { ...BODY, storeUrl })).toEqual({ ...BODY, storeUrl: null });
    expect(appTooOldOf(426, { ...BODY, storeUrl: 'https://apps.apple.com/app/id123' })?.storeUrl).toBe(
      'https://apps.apple.com/app/id123',
    );
  });
});

describe('isAppTooOldSignal: the Colyseus SDK keeps only the status and the message', () => {
  it('status 426, or a message that starts with the code', () => {
    expect(isAppTooOldSignal(426, 'appTooOld: minimum 1.3.0')).toBe(true);
    expect(isAppTooOldSignal(426, undefined)).toBe(true);
    expect(isAppTooOldSignal(undefined, 'appTooOld: minimum 1.3.0')).toBe(true);
    expect(isAppTooOldSignal(0, 'appTooOld')).toBe(true);
  });

  it('other matchmaking errors are not it', () => {
    expect(isAppTooOldSignal(4212, 'room "x" not found')).toBe(false);
    expect(isAppTooOldSignal(401, 'unauthorized')).toBe(false);
    expect(isAppTooOldSignal('426', 'is locked')).toBe(false);
    expect(isAppTooOldSignal(undefined, undefined)).toBe(false);
    expect(isAppTooOldSignal(500, 'the app is not appTooOld')).toBe(false);
  });
});
