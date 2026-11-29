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
import { encodeCursor } from './publicList';
import { createRoomsRouter, parsePatchMine, parsePublicQuery } from './router';
import { DEFAULT_ROOMS_LIMITS, type RoomsLimits } from './rules';
import type { EntryRequest, RoomsCaller, RoomsRefusal, RoomsService } from './service';

/**
 * The rooms routes' rate limits over HTTP (rooms spec §8.7) [S15]: the per-IP count of codes that did not open
 * (only a code's `notOpen` counts; past 30 an hour, an hour with no code joins: 429 with Retry-After;
 * badRequest (six digits too, D167), other refusals and the visited/back routes are never counted or blocked), and the buckets of every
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

/** What PATCH /v1/rooms/mine passed to the service. */
const patched: [string, unknown][] = [];
/** What GET /v1/rooms/public passed to the service (phase B). */
const listed: unknown[] = [];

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
    // A2, B: the settings (updateMine, stage 20). "החלף קוד" answers the cap for 'cy', a 404 for 'dan' (no room).
    updateMine: (caller: RoomsCaller, patch: unknown) => {
      patched.push([caller.userId, patch]);
      return Promise.resolve({ ok: true, room: { room: null } });
    },
    // B: the list answers what it was asked, so the test reads the parsed query.
    publicList: (_caller: RoomsCaller, query: unknown) => {
      listed.push(query);
      return Promise.resolve({ ok: true, list: { rooms: [], nextCursor: null, total: 0 } });
    },
    rotateCode: (userId: string) =>
      Promise.resolve(
        userId === 'cy'
          ? { ...refusal('tooManyRequests', false), cap: 'codeRotations', retryAfterMs: 3 * 24 * HOUR + 1 }
          : userId === 'dan'
            ? refusal('notOpen', false)
            : { ok: true, room: { room: null } },
      ),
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
    // Not counted: a full room, six digits (S27′: a plain badRequest, D167), a bad code, a visited row's notOpen.
    for (let i = 0; i < 5; i++) expect((await codeJoin(s, 'ana', FULL)).status).toBe(409);
    for (let i = 0; i < 3; i++)
      expect((await codeJoin(s, 'ana', '234567')).body).toMatchObject({ error: 'badRequest', field: 'code' });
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
    // The other entries are not blocked; a body that is no code is still told so (it is read first).
    expect((await ask(s, 'cy', 'POST', ROOMS_PATHS.visitedJoin, { roomId: ROOM_ID })).status).toBe(404);
    expect((await ask(s, 'cy', 'POST', ROOMS_PATHS.back, { roomId: ROOM_ID })).status).toBe(404);
    expect((await codeJoin(s, 'cy', '123456')).status).toBe(400);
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

  it('[S53] the public list shares that bucket: 30 a minute per account with "חדרים שהייתי בהם"', async () => {
    for (let i = 0; i < 20; i++)
      expect((await ask(s, 'ana', 'GET', ROOMS_PATHS.publicList)).status).toBe(200);
    for (let i = 0; i < 10; i++) expect((await ask(s, 'ana', 'GET', ROOMS_PATHS.visited)).status).toBe(200);
    tooMany(await ask(s, 'ana', 'GET', ROOMS_PATHS.publicList));
    tooMany(await ask(s, 'ana', 'GET', ROOMS_PATHS.visited));
    expect((await ask(s, 'ben', 'GET', ROOMS_PATHS.publicList)).status).toBe(200);
    clock.advance(60_000);
    expect((await ask(s, 'ana', 'GET', ROOMS_PATHS.publicList)).status).toBe(200);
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

  it('[S38] the settings (A2) share that bucket: PATCH mine and POST mine/code; its 429 has no `cap`', async () => {
    for (let i = 0; i < 10; i++) {
      expect((await ask(s, 'ana', 'PATCH', ROOMS_PATHS.mine, { tagline: 'quiet' })).status).toBe(200);
      expect((await ask(s, 'ana', 'POST', ROOMS_PATHS.mineCode)).status).toBe(200);
    }
    for (const r of [
      await ask(s, 'ana', 'PATCH', ROOMS_PATHS.mine, { tagline: null }),
      await ask(s, 'ana', 'POST', ROOMS_PATHS.mineCode),
      await ask(s, 'ana', 'GET', ROOMS_PATHS.mineBans),
    ]) {
      tooMany(r);
      expect(r.body.cap).toBeUndefined();
    }
  });
});

describe('[S38] the settings routes (A2): bodies, the cap, no room', () => {
  let s: Served;
  beforeAll(async () => {
    s = await serve(only({}));
  });
  afterAll(() => s.close());
  beforeEach(() => {
    patched.splice(0);
  });

  it('PATCH mine takes `{ tagline }`, one of the six or null; other keys are left out', async () => {
    for (const tagline of ['everyoneWelcome', 'serious', 'forFun', 'beginners', 'fastOnly', 'quiet', null]) {
      const r = await ask(s, 'ana', 'PATCH', ROOMS_PATHS.mine, { tagline, extra: 1 });
      expect([tagline, r.status, r.headers.get('cache-control')]).toEqual([tagline, 200, 'no-store']);
    }
    expect(patched.map(([, p]) => p)).toEqual([
      { tagline: 'everyoneWelcome' },
      { tagline: 'serious' },
      { tagline: 'forFun' },
      { tagline: 'beginners' },
      { tagline: 'fastOnly' },
      { tagline: 'quiet' },
      { tagline: null },
    ]);
  });

  it.each([
    ['a tagline that is none', { tagline: 'party' }],
    ['a tagline in another case', { tagline: 'ForFun' }],
    ['a number', { tagline: 3 }],
    ['the words of a tagline', { tagline: 'בשביל הכיף' }],
  ])('PATCH mine with %s: 400 badRequest, field tagline; nothing asked of the service', async (_w, body) => {
    const r = await ask(s, 'ana', 'PATCH', ROOMS_PATHS.mine, body);
    expect([r.status, r.body]).toEqual([
      400,
      expect.objectContaining({ error: 'badRequest', field: 'tagline', rooms: true }),
    ]);
    expect(patched).toEqual([]);
  });

  it('PATCH mine with a body that is not an object: 400, field body', async () => {
    const r = await ask(s, 'ana', 'PATCH', ROOMS_PATHS.mine, ['quiet']);
    expect([r.status, r.body.field]).toEqual([400, 'body']);
  });

  it('"החלף קוד" past the cap: 429 with `cap: codeRotations` and the Retry-After of the oldest leaving the window', async () => {
    const r = await ask(s, 'cy', 'POST', ROOMS_PATHS.mineCode);
    expect([r.status, r.body.error, r.body.rooms, r.body.cap]).toEqual([
      429,
      'tooManyRequests',
      true,
      'codeRotations',
    ]);
    expect(r.body.retryAfterSec).toBe(3 * 24 * 3600 + 1);
    expect(r.headers.get('retry-after')).toBe(String(3 * 24 * 3600 + 1));
    // No room yet: 404 notOpen.
    const none = await ask(s, 'dan', 'POST', ROOMS_PATHS.mineCode);
    expect([none.status, none.body.error, none.body.rooms]).toEqual([404, 'notOpen', true]);
  });
});

describe('[S53][S55] phase B (stage 20): the query of the list, the body of the settings and of public/join', () => {
  let s: Served;
  beforeAll(async () => {
    s = await serve(only({}));
  });
  afterAll(() => s.close());
  beforeEach(() => {
    patched.splice(0);
    listed.splice(0);
  });

  it('PATCH mine: any of tagline, visibility, gate (canonical), settledOnly, language; none of them is 400 body', () => {
    expect(
      parsePatchMine({ visibility: 'public', gate: { hard: { max: 1400 }, fast: { min: 1100 } } }),
    ).toEqual({
      ok: true,
      value: { visibility: 'public', gate: { fast: { min: 1100 }, hard: { max: 1400 } } },
    });
    expect(parsePatchMine({ settledOnly: true, language: null, tagline: null })).toEqual({
      ok: true,
      value: { settledOnly: true, language: null, tagline: null },
    });
    expect(parsePatchMine({ language: 'pt-BR' })).toEqual({ ok: true, value: { language: 'pt-BR' } });
    for (const [body, field] of [
      [{}, 'body'],
      [{ extra: 1 }, 'body'],
      [{ visibility: 'friends' }, 'visibility'],
      [{ gate: { fast: { min: 1400, max: 1100 } } }, 'gate'],
      [{ gate: { fast: { min: 1260 } } }, 'gate'],
      [{ gate: { insane: { min: 1100 } } }, 'gate'],
      [{ settledOnly: 'yes' }, 'settledOnly'],
      [{ language: 'xx' }, 'language'],
      [{ language: 'pt' }, 'language'],
    ] as const)
      expect([body, parsePatchMine(body)]).toEqual([body, expect.objectContaining({ ok: false, field })]);
  });

  it('PATCH mine over HTTP: the parsed patch reaches the service; a bad gate is 400 field gate, nothing asked', async () => {
    const ok = await ask(s, 'ana', 'PATCH', ROOMS_PATHS.mine, { visibility: 'public', gate: {} });
    expect(ok.status).toBe(200);
    expect(patched).toEqual([['ana', { visibility: 'public', gate: {} }]]);
    const bad = await ask(s, 'ana', 'PATCH', ROOMS_PATHS.mine, { gate: { normal: { max: 750 } } });
    expect([bad.status, bad.body.error, bad.body.field, bad.body.rooms]).toEqual([
      400,
      'badRequest',
      'gate',
      true,
    ]);
    expect(patched).toHaveLength(1);
  });

  it('the query of the list: each parameter once and well formed; a short search searches nothing', () => {
    const key = [2, 30, '00000000-0000-4000-8000-000000000009'] as const;
    expect(parsePublicQuery({})).toEqual({ ok: true, value: { after: null, limit: 20 } });
    expect(
      parsePublicQuery({
        type: 'fast',
        q: '  Da ',
        lang: 'zh-Hant',
        joinable: '1',
        together: 'true',
        cursor: encodeCursor(key),
        limit: '60',
      }),
    ).toEqual({
      ok: true,
      value: {
        type: 'fast',
        q: 'Da',
        lang: 'zh-Hant',
        joinable: true,
        together: true,
        after: key,
        limit: 60,
      },
    });
    expect(parsePublicQuery({ q: ' d ' })).toEqual({ ok: true, value: { after: null, limit: 20 } });
    expect(parsePublicQuery({ joinable: '0' })).toEqual({ ok: true, value: { after: null, limit: 20 } });
    for (const bad of [
      { type: 'insane' },
      { lang: 'pt' },
      { joinable: 'yes' },
      { cursor: 'not-a-cursor' },
      { cursor: Buffer.from('[1,2]').toString('base64url') },
      { limit: '0' },
      { limit: '61' },
      { limit: '1e1' },
      { q: 'x'.repeat(65) },
      { type: ['fast', 'hard'] },
    ])
      expect([bad, parsePublicQuery(bad)]).toEqual([
        bad,
        expect.objectContaining({ ok: false, field: 'query' }),
      ]);
  });

  it('GET public over HTTP: no-store, the query parsed, a bad one 400 field query', async () => {
    const r = await ask(s, 'ana', 'GET', `${ROOMS_PATHS.publicList}?type=hard&limit=5`);
    expect([r.status, r.headers.get('cache-control'), r.body]).toEqual([
      200,
      'no-store',
      { rooms: [], nextCursor: null, total: 0 },
    ]);
    expect(listed).toEqual([{ type: 'hard', after: null, limit: 5 }]);
    const bad = await ask(s, 'ana', 'GET', `${ROOMS_PATHS.publicList}?lang=klingon`);
    expect([bad.status, bad.body.field, bad.body.rooms]).toEqual([400, 'query', true]);
    // No token: 401, as every room route.
    const anon = await fetch(`${s.url}${ROOMS_PATHS.publicList}`, { headers: { connection: 'close' } });
    expect(anon.status).toBe(401);
  });

  it('POST public/join: a room id and the common fields of an entry; it reaches the service as the route `list`', async () => {
    const r = await ask(s, 'ana', 'POST', ROOMS_PATHS.publicJoin, { roomId: ROOM_ID, leaveRoom: true });
    expect([r.status, r.body.error]).toEqual([404, 'notOpen']);
    expect(s.entered.at(-1)).toEqual({ route: 'list', roomId: ROOM_ID, leaveRoom: true });
    const bad = await ask(s, 'ana', 'POST', ROOMS_PATHS.publicJoin, { roomId: 'K7M4QX' });
    expect([bad.status, bad.body.field]).toEqual([400, 'roomId']);
  });

  it('mine/enter takes the language of the app (one of the 19); another is 400 field appLanguage', async () => {
    await ask(s, 'ana', 'POST', ROOMS_PATHS.mineEnter, { appLanguage: 'he' });
    expect(s.entered.at(-1)).toEqual({ route: 'mine', leaveRoom: false, appLanguage: 'he' });
    const bad = await ask(s, 'ana', 'POST', ROOMS_PATHS.mineEnter, { appLanguage: 'klingon' });
    expect([bad.status, bad.body.field]).toEqual([400, 'appLanguage']);
  });
});
