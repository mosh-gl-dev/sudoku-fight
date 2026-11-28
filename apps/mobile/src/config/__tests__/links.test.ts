import { ROOMS_APP_SCHEME, ROOMS_PATHS, roomCodeAppLink, roomCodeLink } from '@sudoku-fight/protocol';

import { LINKS_UI, linkHost, OLD_LINK_PATH, ROOM_PATHS, ROOM_ROUTE, roomLinkOf, roomPath } from '../links';
import { serverEndpoint } from '../server';

/** Room links on the phone (rooms spec 3.3, 3.5; 1.0.4's D87, D88) [M11]. */

const STAGING = 'sudoku-fight-staging.fly.dev';

describe('LINKS_UI (each a setting, read where it is named)', () => {
  it('a pending invite waits 60 minutes (the current room is kept by the server’s own hold: CurrentRoom.until)', () => {
    expect(LINKS_UI.pendingInviteTtlMs).toBe(60 * 60 * 1000);
    expect(Object.keys(LINKS_UI)).toEqual(['pendingInviteTtlMs']);
  });
});

describe('the room route', () => {
  it('/room/<code>, and ?leave=1 once the player agreed to leave the room this phone is in (9.7)', () => {
    expect(roomPath('K7M4QX')).toBe('/room/K7M4QX');
    expect(roomPath('C5D8G2', { leaveRoom: true })).toBe('/room/C5D8G2?leave=1');
    expect(ROOM_ROUTE).toBe('/room/[code]');
  });

  it('only for a canonical code (a bug, not an input)', () => {
    for (const bad of ['123456', 'K7M4Q', 'k7m4qx', 'K7M 4QX', 'CDFGHJ', ''])
      expect(() => roomPath(bad)).toThrow(RangeError);
  });

  it('the room screens, as the gate names paths', () => {
    expect(ROOM_PATHS).toEqual(['room/[code]', 'room', 'friends/room']);
  });

  it('an old link opens "הצטרף עם קוד" with its own line', () => {
    expect(OLD_LINK_PATH).toBe('/friends/join?old=1');
  });
});

describe('roomLinkOf: what a URL the app was opened with says', () => {
  it("a link to this app's server, https or http, any port, any case: the room's canonical code", () => {
    expect(roomLinkOf(roomCodeLink(STAGING, 'K7M4QX'), STAGING)).toEqual({ kind: 'room', code: 'K7M4QX' });
    expect(roomLinkOf(`https://${STAGING}/r/c5d8g2?utm=wa#x`, STAGING)).toEqual({
      kind: 'room',
      code: 'C5D8G2',
    });
    expect(roomLinkOf('http://192.168.1.20:2567/r/K7M4QX', '192.168.1.20')).toEqual({
      kind: 'room',
      code: 'K7M4QX',
    });
    expect(roomLinkOf(`HTTPS://SUDOKU-FIGHT-STAGING.FLY.DEV/r/k7m4qx`, STAGING)).toEqual({
      kind: 'room',
      code: 'K7M4QX',
    });
  });

  it("the app's own scheme, and a bare path: the code, whatever the server", () => {
    expect(roomLinkOf(roomCodeAppLink('K7M4QX'), STAGING)).toEqual({ kind: 'room', code: 'K7M4QX' });
    expect(roomLinkOf(`${ROOMS_APP_SCHEME}:///room/K7M4QX`, STAGING)).toEqual({
      kind: 'room',
      code: 'K7M4QX',
    });
    expect(roomLinkOf('/r/K7M4QX', STAGING)).toEqual({ kind: 'room', code: 'K7M4QX' });
    expect(roomLinkOf('/room/K7M4QX', STAGING)).toEqual({ kind: 'room', code: 'K7M4QX' });
  });

  it('M11: a link of before the permanent room (six digits): oldRoom, never a call', () => {
    expect(roomLinkOf(`https://${STAGING}/r/123456`, STAGING)).toEqual({ kind: 'oldRoom' });
    expect(roomLinkOf(`${ROOMS_APP_SCHEME}://room/654321`, STAGING)).toEqual({ kind: 'oldRoom' });
  });

  it("another server's room link, or a segment that is no code: a bad room link (Home)", () => {
    for (const url of [
      'https://sudokufight.app/r/K7M4QX',
      'https://evil.example/r/K7M4QX',
      `https://${STAGING}/r/K7M4Q`,
      `https://${STAGING}/r/K7M4QXX`,
      `https://${STAGING}/r/CDFGHJ`,
      `https://${STAGING}/r/`,
      `https://${STAGING}/r`,
      `${ROOMS_APP_SCHEME}://room/12345`,
      `${ROOMS_APP_SCHEME}://room`,
      '/room/',
    ])
      expect([url, roomLinkOf(url, STAGING)]).toEqual([url, { kind: 'badRoom' }]);
  });

  it('anything else stays as it is (the dev client, the app opened from its icon, other routes)', () => {
    for (const url of [
      'sudokufight:///',
      'sudokufight://',
      '/',
      '/leaderboard',
      'sudokufight://results/abc',
      `https://${STAGING}/privacy`,
      `https://${STAGING}/rooms/K7M4QX`,
      'exp+sudoku-fight://expo-development-client/?url=http%3A%2F%2F192.168.1.20%3A8081',
      '/roomy/K7M4QX',
    ])
      expect([url, roomLinkOf(url, STAGING)]).toEqual([url, { kind: 'other' }]);
  });

  it("the links' host is this app's server (EXPO_PUBLIC_SERVER_HOST), by default", () => {
    expect(linkHost()).toBe(serverEndpoint.hostname);
    expect(linkHost({ hostname: STAGING, port: 443, secure: true })).toBe(STAGING);
    expect(roomLinkOf(roomCodeLink(serverEndpoint.hostname, 'K7M4QX'))).toEqual({
      kind: 'room',
      code: 'K7M4QX',
    });
  });

  it("the server's link route is the one these links have", () => {
    expect(ROOMS_PATHS.link).toBe('/r/:code');
  });
});
