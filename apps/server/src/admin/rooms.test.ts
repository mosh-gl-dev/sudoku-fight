import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  ADMIN_API_PREFIX,
  ADMIN_ROOMS_PATH,
  type AdminOverview,
  type AdminRoomDetail,
  type AdminRooms,
  type AdminRoomSessionRow,
  adminRoomOfOwnerPath,
} from '@sudoku-fight/protocol';
import express from 'express';

import { games, puzzles, roomBans, rooms, roomSessions, roomVisits, users } from '../db/schema';
import { jsonErrorHandler } from '../http/errors';
import { type AdminClient, signedInAdmin } from '../testing/admin';
import { fakeClock } from '../testing/clock';
import { testConfig } from '../testing/config';
import { createTestDb, type TestDb } from '../testing/db';
import { testTokens } from '../testing/tokens';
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

const stub: RoomsView & { suspended(userId: string): void } = {
  adminSessions: () => ROWS.map((r) => ({ ...r })),
  adminCounts: () => ({ open: 1, waiting: 0, playing: 1, members: 4 }),
  connections: () => ({ used: 8, budget: 400 }),
  adminSessionOf: (roomId) => (roomId === ROOM_A ? { ...ROWS[0]! } : null),
  suspended: () => undefined,
};

let t: TestDb;
const servers: Server[] = [];
let withRooms: AdminClient;
let withoutRooms: AdminClient;
let withRoomsUrl: string;

async function serve(view: typeof stub | undefined): Promise<string> {
  const tokens = await testTokens();
  const clock = fakeClock(NOW);
  const app = express();
  app.use(
    createAdminRouter({
      config: testConfig(),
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
  'inVoice',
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
