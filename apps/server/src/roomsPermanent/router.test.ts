import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { roomBanPath, type RoomsError, ROOMS_PATHS, visitedRoomPath } from '@sudoku-fight/protocol';
import express from 'express';

import { call } from '../testing/accounts';
import { fakeClock } from '../testing/clock';
import { createTestDb, type TestDb } from '../testing/db';
import { addAccounts } from '../testing/ranked';
import { testTokens, type TestTokens } from '../testing/tokens';
import { createRoomsLimiters } from './limits';
import { createRoomsRouter } from './router';
import { DEFAULT_ROOMS_LIMITS, type RoomsLimits } from './rules';
import type { EntryRequest, RoomsCaller, RoomsRefusal, RoomsService } from './service';

/**
 * The rooms routes' rate limits over HTTP (rooms spec §8.7) [S15]: the per-IP count of codes that did not open
 * (only a code's `notOpen` counts; past 30 an hour, an hour with no code joins: 429 with Retry-After; oldCode,
 * badRequest, other refusals and the visited/back routes are never counted or blocked), and the buckets of every
 * route. The service is a stand-in that answers by the code; the router, its order of checks and the limiters
 * are the real ones, on PGlite accounts and real tokens.
 */

const MISS = 'WX23WX'; // a code no room has: notOpen, counted
const FULL = 'K7M4QX'; // a full room: roomFull, not counted
const ROOM_ID = '00000000-0000-4000-8000-000000000001';
const HOUR = 3_600_000;
const NAMES = ['ana', 'ben', 'cy', 'dan'] as const;

let t: TestDb;
let tokens: TestTokens;
const clock = fakeClock();

beforeAll(async () => {
  [t, tokens] = await Promise.all([createTestDb(), testTokens()]);
  await addAccounts(
    t.db,
    NAMES.map((id) => ({ id })),
  );
}, 30_000);
afterAll(async () => {
  await t.close();
});

const refusal = (error: RoomsRefusal['error'], countsAsMiss: boolean): RoomsRefusal => ({
  ok: false,
  error,
  message: error,
  countsAsMiss,
});

interface Served {
  url: string;
  entered: EntryRequest[];
  close(): Promise<void>;
}

async function serve(limits: RoomsLimits): Promise<Served> {
  const entered: EntryRequest[] = [];
  const rooms = {
    limiters: createRoomsLimiters(clock.now, limits),
    enter: (_caller: RoomsCaller, req: EntryRequest) => {
      entered.push(req);
      if (req.route === 'code')
        return Promise.resolve(refusal(req.code === MISS ? 'notOpen' : 'roomFull', req.code === MISS));
      return Promise.resolve(refusal('notOpen', false));
    },
    liveRoomIdOfOwner: () => null,
    liveRoomIdOfCode: () => null,
    playsInGame: () => false,
    myRoom: () => Promise.resolve({ room: null }),
    bans: () => Promise.resolve({ bans: [], banCount: 0, maxBans: 100 }),
    liftBan: () => Promise.resolve(),
    visited: () => Promise.resolve({ rooms: [], max: 20 }),
    removeVisited: () => Promise.resolve(),
  } as unknown as RoomsService;
  const app = express();
  app.use(
    createRoomsRouter({
      db: t.db,
      now: clock.now,
      tokens: tokens.verifier(clock.now),
      rooms,
      floodLimit: { limit: 10_000, windowMs: 60_000 },
    }),
  );
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    entered,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

const tokenOf = (id: string) => tokens.sign({ uid: `uid-${id}`, email: `${id}@example.com` }, clock.now());

async function ask(s: Served, id: string, method: string, path: string, body?: unknown) {
  return call<RoomsError>(s.url, method, path, {
    token: await tokenOf(id),
    ...(body === undefined ? {} : { body }),
    headers: { connection: 'close' },
  });
}

const codeJoin = (s: Served, id: string, code: string) => ask(s, id, 'POST', ROOMS_PATHS.codeJoin, { code });

/** Big buckets for everything but the one a test is about. */
const only = (o: Partial<RoomsLimits>): RoomsLimits => ({
  ...(Object.fromEntries(
    Object.entries(DEFAULT_ROOMS_LIMITS).map(([k, rule]) => [k, { ...rule, limit: 10_000 }]),
  ) as unknown as RoomsLimits),
  ...o,
});

describe('S15 the codes that did not open, per IP, through the routes', () => {
  let s: Served;
  beforeAll(async () => {
    s = await serve(only({ codeMissesPerIp: DEFAULT_ROOMS_LIMITS.codeMissesPerIp }));
  });
  afterAll(() => s.close());

  it('only a code’s notOpen counts; the 31st code join from the IP is 429 for an hour; visited and back go on', async () => {
    // Not counted: a full room, an old code, a bad code, a visited row's notOpen, back.
    for (let i = 0; i < 5; i++) expect((await codeJoin(s, 'ana', FULL)).status).toBe(409);
    for (let i = 0; i < 3; i++) expect((await codeJoin(s, 'ana', '123456')).body.error).toBe('oldCode');
    for (let i = 0; i < 3; i++)
      expect((await codeJoin(s, 'ana', 'ABCDEF')).body).toMatchObject({ field: 'code' });
    for (let i = 0; i < 3; i++)
      expect((await ask(s, 'ana', 'POST', ROOMS_PATHS.visitedJoin, { roomId: ROOM_ID })).status).toBe(404);
    // 30 misses over two accounts of one IP (the count is per IP): each answered notOpen.
    for (let i = 0; i < 30; i++) {
      const r = await codeJoin(s, i % 2 === 0 ? 'ana' : 'ben', MISS);
      expect([i, r.status, r.body.error]).toEqual([i, 404, 'notOpen']);
    }
    // The next code join, any code and any account of that IP: 429 with Retry-After, never looked up.
    const looked = s.entered.length;
    for (const [id, code] of [
      ['ana', FULL],
      ['cy', MISS],
    ] as const) {
      const r = await codeJoin(s, id, code);
      expect([r.status, r.body.error, r.body.rooms]).toEqual([429, 'tooManyRequests', true]);
      expect(r.body.retryAfterSec).toBe(3600);
      expect(r.headers.get('retry-after')).toBe('3600');
    }
    expect(s.entered).toHaveLength(looked);
    // The other entries are not blocked; an old code is still told it is old.
    expect((await ask(s, 'cy', 'POST', ROOMS_PATHS.visitedJoin, { roomId: ROOM_ID })).status).toBe(404);
    expect((await ask(s, 'cy', 'POST', ROOMS_PATHS.back, { roomId: ROOM_ID })).status).toBe(404);
    expect((await codeJoin(s, 'cy', '123456')).status).toBe(410);
    // An hour later: code joins are looked up again.
    clock.advance(HOUR);
    expect((await codeJoin(s, 'dan', FULL)).status).toBe(409);
  });
});

describe('S15 the buckets of §8.7 on every route (429 with Retry-After)', () => {
  let s: Served;
  beforeEach(async () => {
    clock.advance(2 * HOUR);
    s = await serve(DEFAULT_ROOMS_LIMITS);
  });
  afterEach(() => s.close());

  const tooMany = (r: { status: number; body: RoomsError; headers: Headers }) => {
    expect([r.status, r.body.error, r.body.rooms]).toEqual([429, 'tooManyRequests', true]);
    expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
  };

  it('joins: 20 in 10 minutes per account, 60 per IP (code, back and visited share them)', async () => {
    for (let i = 0; i < 20; i++) {
      const path = [ROOMS_PATHS.codeJoin, ROOMS_PATHS.back, ROOMS_PATHS.visitedJoin][i % 3]!;
      const body = path === ROOMS_PATHS.codeJoin ? { code: FULL } : { roomId: ROOM_ID };
      expect((await ask(s, 'ana', 'POST', path, body)).status).not.toBe(429);
    }
    tooMany(await codeJoin(s, 'ana', FULL));
    tooMany(await ask(s, 'ana', 'POST', ROOMS_PATHS.back, { roomId: ROOM_ID }));
    // Other accounts of the IP: 40 more, then the IP's 60 are used.
    for (const id of ['ben', 'cy'])
      for (let i = 0; i < 20; i++) expect((await codeJoin(s, id, FULL)).status).toBe(409);
    tooMany(await codeJoin(s, 'dan', FULL));
  });

  it('mine/enter: 30 an hour per account', async () => {
    for (let i = 0; i < 30; i++)
      expect((await ask(s, 'ana', 'POST', ROOMS_PATHS.mineEnter, {})).status).not.toBe(429);
    tooMany(await ask(s, 'ana', 'POST', ROOMS_PATHS.mineEnter, {}));
    expect((await ask(s, 'ben', 'POST', ROOMS_PATHS.mineEnter, {})).status).not.toBe(429);
  });

  it('"חדרים שהייתי בהם": 30 a minute per account, read and remove together', async () => {
    for (let i = 0; i < 15; i++) {
      expect((await ask(s, 'ana', 'GET', ROOMS_PATHS.visited)).status).toBe(200);
      expect((await ask(s, 'ana', 'DELETE', visitedRoomPath(ROOM_ID))).status).toBe(204);
    }
    tooMany(await ask(s, 'ana', 'GET', ROOMS_PATHS.visited));
    tooMany(await ask(s, 'ana', 'DELETE', visitedRoomPath(ROOM_ID)));
    clock.advance(60_000);
    expect((await ask(s, 'ana', 'GET', ROOMS_PATHS.visited)).status).toBe(200);
  });

  it('"חסומים": 20 in 10 minutes per account, read and lift together', async () => {
    for (let i = 0; i < 10; i++) {
      expect((await ask(s, 'ana', 'GET', ROOMS_PATHS.mineBans)).status).toBe(200);
      expect((await ask(s, 'ana', 'DELETE', roomBanPath('ben'))).status).toBe(204);
    }
    tooMany(await ask(s, 'ana', 'GET', ROOMS_PATHS.mineBans));
    tooMany(await ask(s, 'ana', 'DELETE', roomBanPath('ben')));
    expect((await ask(s, 'ben', 'GET', ROOMS_PATHS.mineBans)).status).toBe(200);
  });
});
