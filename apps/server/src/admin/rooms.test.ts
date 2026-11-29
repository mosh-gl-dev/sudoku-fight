import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  ADMIN_API_PREFIX,
  ADMIN_ROOMS_PATH,
  type AdminOverview,
  type AdminRoomActionResult,
  adminRoomClosePath,
  type AdminRoomDetail,
  type AdminRooms,
  type AdminRoomSessionRow,
  adminRoomOfOwnerPath,
  adminRoomPrivatePath,
} from '@sudoku-fight/protocol';
import { eq, sql } from 'drizzle-orm';
import express from 'express';

import {
  adminAudit,
  games,
  puzzles,
  roomBans,
  roomCodesRetired,
  rooms,
  roomSessions,
  roomVisits,
  users,
} from '../db/schema';
import { jsonErrorHandler } from '../http/errors';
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
import { testTokens, type TestTokens } from '../testing/tokens';
import type { RoomsView } from './rooms';
import { createAdminRouter } from './router';

/**
 * [S30] The read-only "חדרים" page (phase A1; rooms spec §16.8, §16.7): GET /admin/api/rooms with the live
 * sessions from the rooms service (a stand-in here), never a code; the games played in rooms and the sessions
 * opened per day, from the database; GET /admin/api/rooms/owner/:id for one player's room. And the overview's
 * ranked games, which leave the rooms' games out. Now: 2026-10-09 12:00 UTC = 15:00 in Jerusalem.
 */

const NOW = Date.UTC(2026, 9, 9, 12);
const MIN = 60_000;
const ROOM_A = '0f6c4bde-6a51-4c3f-9a51-6f3c7b2e1a01';
const ROOM_B = '0f6c4bde-6a51-4c3f-9a51-6f3c7b2e1a02';

const ROWS: (AdminRoomSessionRow & { code?: string })[] = [
  {
    roomId: ROOM_A,
    sessionId: 's-old',
    ownerId: 'u-ben',
    ownerName: 'Ben',
    visibility: 'private',
    phase: 'playing',
    locked: true,
    closing: false,
    members: 4,
    away: 1,
    maxMembers: 4,
    inVoice: null,
    games: 2,
    openedAt: NOW - 90 * MIN,
    gameStartedAt: NOW - 20 * MIN,
    // Whatever else the service may hold is not passed on: the code above all.
    code: 'K7M4QX',
  },
];

/** What the actions asked of the service (the real one has its tests in rooms.e2e.test.ts). */
const calls: string[] = [];
const stub: RoomsView & { suspended(userId: string): void } = {
  adminSessions: () => ROWS.map((r) => ({ ...r })),
  adminCounts: () => ({ open: 1, waiting: 0, playing: 1, members: 4 }),
  connections: () => ({ used: 8, budget: 400 }),
  adminSessionOf: (roomId) => (roomId === ROOM_A ? { ...ROWS[0]! } : null),
  // Room A plays: "closing" at its end; any other room has no live session.
  adminClose: (roomId) => {
    calls.push(`close ${roomId}`);
    return roomId === ROOM_A ? { before: { ...ROWS[0]! }, after: { ...ROWS[0]!, closing: true } } : null;
  },
  roomVisibilityChanged: (roomId, visibility) => {
    calls.push(`visibility ${roomId} ${visibility}`);
  },
  suspended: () => undefined,
};

let t: TestDb;
const servers: Server[] = [];
let withRooms: AdminClient;
let withoutRooms: AdminClient;
let withRoomsUrl: string;

let tokens: TestTokens;

async function serve(view: typeof stub | undefined, google = false): Promise<string> {
  const clock = fakeClock(NOW);
  const app = express();
  app.use(
    createAdminRouter({
      config: testConfig(
        google
          ? {
              admin: {
                enabled: true,
                password: TEST_ADMIN_PASSWORD,
                devPassword: false,
                google: testGoogleAdmin(),
                sessionSecret: TEST_SESSION_SECRET,
              },
            }
          : {},
      ),
      db: t.db,
      now: clock.now,
      tokens: tokens.verifier(clock.now),
      log: () => {},
      ...(view === undefined ? null : { rooms: view }),
    }),
  );
  app.use(jsonErrorHandler);
  const server = createServer(app);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

beforeAll(async () => {
  t = await createTestDb();
  tokens = await testTokens();
  withRoomsUrl = await serve(stub);
  [withRooms, withoutRooms] = await Promise.all([
    signedInAdmin(withRoomsUrl),
    serve(undefined).then((url) => signedInAdmin(url)),
  ]);
}, 30_000);
afterAll(async () => {
  for (const s of servers) {
    s.closeAllConnections();
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  await t.close();
});

beforeEach(async () => {
  await t.reset();
  const user = (id: string, displayName: string) => ({
    id,
    firebaseUid: `fb-${id}`,
    displayName,
    displayNameKey: displayName.toLowerCase(),
  });
  await t.db.insert(users).values([user('u-ben', 'Ben'), user('u-ana', 'Ana'), user('u-cy', 'Cy')]);
  await t.db.insert(rooms).values([
    { id: ROOM_A, ownerId: 'u-ben', code: 'K7M4QX', createdAt: new Date(NOW - 3 * 24 * 60 * MIN) },
    { id: ROOM_B, ownerId: 'u-ana', code: 'C2D3F4', gameType: 'hard' },
  ]);
  await t.db.insert(puzzles).values({
    id: 'p1',
    givens: '0'.repeat(81),
    solution: '1'.repeat(81),
    gameType: 'fast',
    givensCount: 0,
    source: 'test',
    pool: 'ranked',
  });
  const game = (id: string, mode: string, startedAt: string, roomId: string | null = null) => ({
    id,
    mode,
    gameType: 'fast',
    playerCount: 2,
    puzzleId: 'p1',
    rules: {},
    startedAt: new Date(startedAt),
    roomId,
    roomPublic: roomId === null ? null : false,
  });
  await t.db.insert(games).values([
    // 23:30 UTC on the 8th is 02:30 on the 9th in Jerusalem.
    game('f1', 'friends', '2026-10-08T23:30:00Z', ROOM_A),
    game('f2', 'friends', '2026-10-09T09:00:00Z', ROOM_A),
    game('f3', 'friends', '2026-10-07T12:00:00Z', ROOM_B),
    game('f4', 'friends', '2026-09-01T12:00:00Z', ROOM_B), // before the window
    game('f5', 'friends', '2026-10-09T10:00:00Z'), // a 1.0.4 friends room: no permanent room
    game('g1', 'ranked', '2026-10-09T08:00:00Z'),
    game('g2', 'ranked', '2026-10-07T08:00:00Z'),
  ]);
  const session = (id: string, roomId: string, openedAt: string, closed: boolean) => ({
    id,
    roomId,
    openedAt: new Date(openedAt),
    closedAt: closed ? new Date(Date.parse(openedAt) + 30 * MIN) : null,
    closeReason: closed ? 'ownerLeft' : null,
    peakMembers: 3,
    games: 1,
  });
  await t.db
    .insert(roomSessions)
    .values([
      session('s1', ROOM_A, '2026-10-07T10:00:00Z', true),
      session('s2', ROOM_A, '2026-10-08T10:00:00Z', true),
      session('s-old', ROOM_A, '2026-10-09T10:30:00Z', false),
    ]);
  await t.db.insert(roomBans).values([
    { roomId: ROOM_A, userId: 'u-ana', kind: 'ban', via: 'code' },
    { roomId: ROOM_A, userId: 'u-cy', kind: 'kick', via: 'code', until: new Date(NOW + 60 * MIN) },
  ]);
  await t.db
    .insert(roomVisits)
    .values([{ userId: 'u-cy', roomId: ROOM_A, via: 'code', lastVisitAt: new Date(NOW - MIN) }]);
});

const SESSION_KEYS = [
  'away',
  'closing',
  'gameStartedAt',
  'games',
  // Phase B (stage 20): the gate's summary and the room's language.
  'gate',
  'inVoice',
  'language',
  'locked',
  'maxMembers',
  'members',
  'openedAt',
  'ownerId',
  'ownerName',
  'phase',
  'roomId',
  'sessionId',
  'visibility',
];

describe(`GET ${ADMIN_API_PREFIX}${ADMIN_ROOMS_PATH} [S30]`, () => {
  it('the live sessions without codes; counts and the budget; games in rooms and sessions per day', async () => {
    const res = await withRooms.get<AdminRooms>(ADMIN_ROOMS_PATH, { days: 3 });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.body.counts).toEqual({ open: 1, waiting: 0, playing: 1, members: 4, rooms: 2 });
    expect(res.body.connections).toEqual({ used: 8, budget: 400 });
    expect(res.body.sessions.map((r) => [r.roomId, r.phase, r.members, r.away, r.ownerName])).toEqual([
      [ROOM_A, 'playing', 4, 1, 'Ben'],
    ]);
    for (const row of res.body.sessions) expect(Object.keys(row).sort()).toEqual(SESSION_KEYS);
    expect(JSON.stringify(res.body)).not.toContain('K7M4QX');
    // The 7th, 8th and 9th in Jerusalem: f3, none, f1 and f2 (f5 is a 1.0.4 room's; ranked games are not here).
    expect(res.body.days).toBe(3);
    expect(res.body.gamesPerDay).toEqual([
      { day: '2026-10-07', count: 1 },
      { day: '2026-10-08', count: 0 },
      { day: '2026-10-09', count: 2 },
    ]);
    expect(res.body.sessionsPerDay).toEqual([
      { day: '2026-10-07', count: 1 },
      { day: '2026-10-08', count: 1 },
      { day: '2026-10-09', count: 1 },
    ]);
  });

  it('defaults to 30 days, and refuses a bad window', async () => {
    const res = await withRooms.get<AdminRooms>(ADMIN_ROOMS_PATH);
    expect(res.body.days).toBe(30);
    expect(res.body.gamesPerDay).toHaveLength(30);
    expect(res.body.gamesPerDay.reduce((sum, d) => sum + d.count, 0)).toBe(3);
    for (const days of ['0', 'x', '100000']) {
      const bad = await withRooms.get(ADMIN_ROOMS_PATH, { days });
      expect([days, bad.status]).toEqual([days, 400]);
    }
  });

  it('a server without the rooms: no live session; the history still', async () => {
    const res = await withoutRooms.get<AdminRooms>(ADMIN_ROOMS_PATH, { days: 3 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      counts: { open: 0, waiting: 0, playing: 0, members: 0, rooms: 2 },
      connections: { used: 0, budget: 400 },
      sessions: [],
      days: 3,
    });
    expect(res.body.gamesPerDay.map((d) => d.count)).toEqual([1, 0, 2]);
  });

  it('needs an admin session', async () => {
    const res = await fetch(`${withRoomsUrl}${ADMIN_API_PREFIX}${ADMIN_ROOMS_PATH}`);
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: 'unauthorized' });
  });
});

describe('GET /admin/api/rooms/owner/:playerId [S30]', () => {
  it("one player's room: its counts and sessions, the live one; never the code", async () => {
    const res = await withRooms.get<AdminRoomDetail>(adminRoomOfOwnerPath('u-ben'));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      roomId: ROOM_A,
      ownerId: 'u-ben',
      ownerName: 'Ben',
      gameType: 'normal',
      visibility: 'private',
      bans: 1,
      kicks: 1,
      visits: 1,
      live: { roomId: ROOM_A, sessionId: 's-old' },
    });
    expect(res.body.sessions.map((s) => [s.sessionId, s.closeReason])).toEqual([
      ['s-old', null],
      ['s2', 'ownerLeft'],
      ['s1', 'ownerLeft'],
    ]);
    expect(JSON.stringify(res.body)).not.toContain('K7M4QX');
  });

  it('a room with no live session; a player with no room: 404', async () => {
    const ana = await withRooms.get<AdminRoomDetail>(adminRoomOfOwnerPath('u-ana'));
    expect(ana.body).toMatchObject({ roomId: ROOM_B, gameType: 'hard', live: null, sessions: [] });
    expect((await withRooms.get(adminRoomOfOwnerPath('u-cy'))).status).toBe(404);
  });
});

describe('the detail in A2: the tagline and the rotations in 30 days, never a code [S41]', () => {
  it('counts the rotations of the last 30 days only; shows the tagline', async () => {
    await t.db.update(rooms).set({ tagline: 'forFun' }).where(eq(rooms.id, ROOM_A));
    const retired = (code: string, daysAgo: number, roomId: string | null = ROOM_A) => ({
      code,
      retiredAt: new Date(NOW - daysAgo * 24 * 60 * MIN),
      reason: 'rotated' as const,
      roomId,
    });
    await t.db
      .insert(roomCodesRetired)
      .values([
        retired('CD2345', 1),
        retired('CD2346', 29),
        retired('CD2347', 31),
        retired('CD2348', 2, null),
      ]);
    const res = await withRooms.get<AdminRoomDetail>(adminRoomOfOwnerPath('u-ben'));
    expect(res.body).toMatchObject({ tagline: 'forFun', codeRotations30d: 2 });
    expect(JSON.stringify(res.body)).not.toMatch(/K7M4QX|CD234/);
    const ana = await withRooms.get<AdminRoomDetail>(adminRoomOfOwnerPath('u-ana'));
    expect(ana.body).toMatchObject({ tagline: null, codeRotations30d: 0 });
  });
});

/** A POST of a room action with the session's cookie. */
async function act(url: string, cookie: string, path: string, body = '{}', type = 'application/json') {
  const res = await fetch(`${url}${ADMIN_API_PREFIX}${path}`, {
    method: 'POST',
    headers: { cookie, 'content-type': type },
    body,
  });
  const text = await res.text();
  return {
    status: res.status,
    body: (text === '' ? null : JSON.parse(text)) as AdminRoomActionResult & { error?: string },
  };
}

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

describe('POST /admin/api/rooms/:roomId/close and /private (A2) [S41]', () => {
  beforeEach(() => {
    calls.splice(0);
  });

  it('close: asks the service, answers the session now, and writes one audit row without the code or names', async () => {
    const res = await act(withRoomsUrl, withRooms.cookie, adminRoomClosePath(ROOM_A));
    expect(res.status).toBe(200);
    expect(calls).toEqual([`close ${ROOM_A}`]);
    expect(res.body).toMatchObject({
      live: { roomId: ROOM_A, closing: true },
      visibility: 'private',
      audit: {
        adminEmail: 'password',
        action: 'roomClose',
        targetUserId: 'u-ben',
        details: { roomId: ROOM_A, sessionId: 's-old', phase: 'playing', members: 4 },
      },
    });
    expect(Object.keys(res.body.live!).sort()).toEqual(SESSION_KEYS);
    const rows = await t.db.select().from(adminAudit);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toMatch(/K7M4QX|Ben/);
    expect(JSON.stringify(res.body)).not.toContain('K7M4QX');
  });

  it('close of a room with no live session, an unknown room or not a room id: 404, nothing written', async () => {
    for (const path of [
      adminRoomClosePath(ROOM_B),
      adminRoomClosePath('0f6c4bde-6a51-4c3f-9a51-6f3c7b2e1aff'),
      adminRoomClosePath('K7M4QX'),
    ]) {
      const res = await act(withRoomsUrl, withRooms.cookie, path);
      expect([path, res.status, res.body.error]).toEqual([path, 404, 'notFound']);
    }
    // No live session: the service is not asked to close anything.
    expect(calls).toEqual([]);
    expect(await t.db.select().from(adminAudit)).toEqual([]);
    // A server without the rooms: never live.
    const bare = await serveAgain();
    expect((await act(bare.url, bare.cookie, adminRoomClosePath(ROOM_A))).status).toBe(404);
  });

  it('close: the audit row first; no row written, no close (500); a session gone meanwhile, no row (404)', async () => {
    // The audit table cannot be written: the room is not closed.
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await t.db.execute(sql`ALTER TABLE admin_audit RENAME TO admin_audit_away`);
    try {
      const res = await act(withRoomsUrl, withRooms.cookie, adminRoomClosePath(ROOM_A));
      expect(res.status).toBe(500);
    } finally {
      await t.db.execute(sql`ALTER TABLE admin_audit_away RENAME TO admin_audit`);
      quiet.mockRestore();
    }
    expect(calls).toEqual([]);
    // The session closed between the check and the close: the row is rolled back.
    const adminClose = stub.adminClose;
    stub.adminClose = (roomId) => {
      calls.push(`close ${roomId}`);
      return null;
    };
    try {
      const res = await act(withRoomsUrl, withRooms.cookie, adminRoomClosePath(ROOM_A));
      expect([res.status, res.body.error]).toEqual([404, 'notFound']);
    } finally {
      stub.adminClose = adminClose;
    }
    expect(calls).toEqual([`close ${ROOM_A}`]);
    expect(await t.db.select().from(adminAudit)).toEqual([]);
  });

  it('private on a public room: the row, the live session, one audit row with where it came from', async () => {
    await t.db.update(rooms).set({ visibility: 'public' }).where(eq(rooms.id, ROOM_A));
    const res = await act(withRoomsUrl, withRooms.cookie, adminRoomPrivatePath(ROOM_A));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      visibility: 'private',
      live: { roomId: ROOM_A },
      audit: { action: 'roomPrivate', targetUserId: 'u-ben', details: { roomId: ROOM_A, from: 'public' } },
    });
    expect(calls).toEqual([`visibility ${ROOM_A} private`]);
    expect((await t.db.select().from(rooms).where(eq(rooms.id, ROOM_A)))[0]?.visibility).toBe('private');
    // Again: already private, nothing written, no audit row, the session not touched.
    const again = await act(withRoomsUrl, withRooms.cookie, adminRoomPrivatePath(ROOM_A));
    expect([again.status, again.body.audit, again.body.visibility]).toEqual([200, null, 'private']);
    expect(calls).toHaveLength(1);
    expect(await t.db.select().from(adminAudit)).toHaveLength(1);
    // A room that is not there: 404.
    expect(
      (await act(withRoomsUrl, withRooms.cookie, adminRoomPrivatePath(ROOM_A.replace('01', 'ff')))).status,
    ).toBe(404);
  });

  it('wants a JSON {} body (400), a session (401), and a Google one where Google sign-in is offered (403)', async () => {
    for (const [body, type] of [
      ['{"force":true}', 'application/json'],
      ['x=1', 'application/x-www-form-urlencoded'],
    ] as const) {
      const res = await act(withRoomsUrl, withRooms.cookie, adminRoomClosePath(ROOM_A), body, type);
      expect([res.status, res.body.error]).toEqual([400, 'badRequest']);
    }
    expect((await act(withRoomsUrl, '', adminRoomClosePath(ROOM_A))).status).toBe(401);
    const google = await serve(stub, true);
    const byPassword = await signedInAdmin(google);
    for (const path of [adminRoomClosePath(ROOM_A), adminRoomPrivatePath(ROOM_A)]) {
      const refused = await act(google, byPassword.cookie, path);
      expect([path, refused.status, refused.body.error]).toEqual([path, 403, 'googleRequired']);
    }
    expect(calls).toEqual([]);
    expect(await t.db.select().from(adminAudit)).toEqual([]);
    const done = await act(google, await googleCookie(google), adminRoomClosePath(ROOM_A));
    expect(done.status).toBe(200);
    expect(done.body.audit).toMatchObject({ adminEmail: TEST_ADMIN_EMAIL, action: 'roomClose' });
  });
});

/** A server without the rooms, signed in. */
async function serveAgain(): Promise<{ url: string; cookie: string }> {
  const url = await serve(undefined);
  return { url, cookie: (await signedInAdmin(url)).cookie };
}

describe('GET /admin/api/overview with games in rooms', () => {
  it('its ranked games leave the rooms games out, in the total and per day', async () => {
    const res = await withRooms.get<AdminOverview>('/overview', { days: 3 });
    expect(res.status).toBe(200);
    expect(res.body.totals.games).toBe(2);
    expect(res.body.gamesPerDay).toEqual([
      { day: '2026-10-07', count: 1 },
      { day: '2026-10-08', count: 0 },
      { day: '2026-10-09', count: 1 },
    ]);
  });
});
