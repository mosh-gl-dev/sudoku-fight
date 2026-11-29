/**
 * Phase B, the public rooms, on the real server (stage 20; docs/05-ROOMS-SPEC.md §4, §5.5, §7.2, §8, §10, §13.3,
 * §16.3, §16.8, §18.2; 19.7 S53–S61): Colyseus + Express + an in-memory PGlite on one port, Firebase-style tokens
 * of real accounts, and SDK clients that do what the app does.
 *
 * Its own file: Colyseus's matchmaker is one per process (one per Jest worker). The switch `rooms.public` is on
 * (as on staging) unless a test turns it; "עדיין כאן?" runs on short times here (publicIdleMs 4 s, 1 s to answer);
 * the rate limits are out of the way but for the rooms joined from the list (LIST_JOINS different rooms an hour).
 */
import type { AddressInfo } from 'node:net';

import { Client, type Room as SdkRoom } from '@colyseus/sdk';
import {
  ACCOUNT_PATHS,
  ADMIN_API_PREFIX,
  ADMIN_ROOMS_METRICS_PATH,
  ADMIN_ROOMS_PATH,
  ADMIN_ROOMS_PUBLIC_SWITCH_PATH,
  ADMIN_SANCTIONS_PATH,
  type AdminOverview,
  type AdminRooms,
  type AdminRoomsMetrics,
  type AdminRoomsPublicSwitchResult,
  type AdminSanctionResult,
  type AdminSanctions,
  adminSanctionExtendPath,
  adminSanctionLiftPath,
  adminUserPublicBlockPath,
  adminUserSanctionsPath,
  type Me,
  type MyRoomResponse,
  type PublicRoomsResponse,
  publicRoomsPath,
  readPublicRooms,
  readRoomTicket,
  ROOM_SERVER_MESSAGE_TYPES,
  type RoomsError,
  type RoomServerMessage,
  type RoomStateMessage,
  type RoomTicket,
  ROOMS_PATHS,
  type VisitedRoomsResponse,
} from '@sudoku-fight/protocol';
import { and, eq, sql } from 'drizzle-orm';

import { createAppServer } from '../src/app';
import {
  adminAudit,
  roomListStrikes,
  rooms,
  roomVisits,
  serverSamples,
  userBlocks,
  users,
  userSanctions,
  xp,
} from '../src/db/schema';
import { dbRoomsPublicSwitchStore, RoomsPublicSwitch } from '../src/roomsPermanent/publicSwitch';
import { DEFAULT_ROOMS_LIMITS, type RoomsLimits } from '../src/roomsPermanent/rules';
import { createTestDb, NEARLY_DONE, quietLog, testConfig, testPuzzles, type TestDb } from '../src/testing';
import { call, fighter } from '../src/testing/accounts';
import { signedInAdmin } from '../src/testing/admin';
import { addPuzzles } from '../src/testing/ranked';
import { testTokens, type TestTokens } from '../src/testing/tokens';

const DAY = 86_400_000;
const IDLE_MS = 4000;
const ANSWER_MS = 1000;
const LIST_JOINS = 4;

/** name → [level's XP, verified email, account age]. */
const PEOPLE: Record<string, { xp: number; verified?: false; ageMs?: number }> = {
  Ana: { xp: 700 },
  Bo: { xp: 700 },
  Cy: { xp: 300 },
  Dan: { xp: 300 },
  Eli: { xp: 300 },
  Fay: { xp: 700 },
  Gil: { xp: 700 },
  Hod: { xp: 700 },
  Low: { xp: 50 },
  Una: { xp: 700, verified: false },
  New: { xp: 300, ageMs: 3_600_000 },
  Ira: { xp: 700 },
  Jon: { xp: 700 },
  Kai: { xp: 300 },
  Lev: { xp: 700 },
  Mia: { xp: 300 },
};

let t: TestDb;
let tokens: TestTokens;
let server: ReturnType<typeof createAppServer>;
let publicSwitch: RoomsPublicSwitch;
let url = '';
let adminCookie = '';
const log = quietLog();

interface Account {
  token: string;
  me: Me;
}
const accounts = new Map<string, Account>();

beforeAll(async () => {
  t = await createTestDb();
  await addPuzzles(t.db, [NEARLY_DONE], { gameType: 'fast' });
  await addPuzzles(t.db, [{ ...NEARLY_DONE, id: 'nearly-done-normal' }], { gameType: 'normal' });
  tokens = await testTokens();
  publicSwitch = new RoomsPublicSwitch({
    defaultOn: true,
    store: dbRoomsPublicSwitchStore(t.db),
    now: Date.now,
    log,
  });
  server = createAppServer({
    gracefullyShutdown: false,
    config: testConfig({ nodeEnv: 'production' }),
    db: t,
    tokens: tokens.verifier(Date.now, { devTokens: false }),
    game: { puzzles: testPuzzles, log, closeAfterGameMs: 400 },
    rooms: {
      countdownMs: 150,
      gameJoinMs: 3000,
      limits: {
        ...(Object.fromEntries(
          Object.entries(DEFAULT_ROOMS_LIMITS).map(([k, rule]) => [k, { ...rule, limit: 10_000 }]),
        ) as unknown as RoomsLimits),
        listJoins: { ...DEFAULT_ROOMS_LIMITS.listJoins, limit: LIST_JOINS },
      },
      floodLimit: { limit: 10_000, windowMs: 60_000 },
      rules: { publicIdleMs: IDLE_MS, idleAnswerMs: ANSWER_MS },
      publicSwitch,
      sampleEveryMs: 0,
    },
  });
  await server.listen(0);
  url = `http://127.0.0.1:${(server.transport.server!.address() as AddressInfo).port}`;
  for (const [name, p] of Object.entries(PEOPLE)) {
    const token = await tokens.sign(
      { uid: `fb-${name}`, email: `${name.toLowerCase()}@example.com`, emailVerified: p.verified !== false },
      Date.now(),
    );
    const res = await call<Me>(url, 'POST', ACCOUNT_PATHS.users, {
      token,
      body: fighter({ displayName: `${name}_Pub`, avatarId: 'noam', country: 'IL' }),
      headers: { connection: 'close' },
    });
    expect(res.status).toBe(201);
    accounts.set(name, { token, me: res.body });
    await t.db.insert(xp).values({ userId: res.body.id, xp: p.xp, level: 1 });
    await t.db
      .update(users)
      .set({ createdAt: new Date(Date.now() - (p.ageMs ?? 2 * DAY)) })
      .where(eq(users.id, res.body.id));
  }
  adminCookie = (await signedInAdmin(url)).cookie;
}, 60_000);

afterAll(async () => {
  await server.gracefullyShutdown(false);
  server.transport.server?.closeAllConnections();
  await t.close();
  await new Promise((r) => setTimeout(r, 1100));
});

const account = (name: string): Account => accounts.get(name)!;
const idOf = (name: string): string => account(name).me.id;

const send = <T>(method: string, name: string | null, path: string, body?: unknown) =>
  call<T>(url, method, path, {
    ...(name === null ? {} : { token: account(name).token }),
    ...(body === undefined ? {} : { body }),
    headers: { connection: 'close' },
  });

async function admin<T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const res = await fetch(`${url}${ADMIN_API_PREFIX}${path}`, {
    method,
    headers: { cookie: adminCookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, body: (text === '' ? null : JSON.parse(text)) as T };
}

async function ticket(name: string, path: string, body: object = {}): Promise<RoomTicket> {
  const res = await send<RoomTicket>('POST', name, path, body);
  if (res.status !== 200) throw new Error(`${path} as ${name}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

async function refusal(name: string, path: string, body: object): Promise<[number, RoomsError]> {
  const res = await send<RoomsError>('POST', name, path, body);
  return [res.status, res.body];
}

const list = async (name: string, query: Parameters<typeof publicRoomsPath>[0] = {}) => {
  const res = await send<PublicRoomsResponse>('GET', name, publicRoomsPath(query));
  return { status: res.status, body: res.body };
};

class Member {
  readonly messages: RoomServerMessage[] = [];
  left: number | null = null;
  private readonly waiters = new Set<() => void>();

  constructor(
    readonly room: SdkRoom,
    readonly name: string,
  ) {
    room.reconnection.enabled = false;
    for (const type of ROOM_SERVER_MESSAGE_TYPES)
      room.onMessage(type, (m: RoomServerMessage) => {
        this.messages.push(m);
        this.notify();
      });
    room.onLeave((code: number) => {
      this.left = code;
      this.notify();
    });
  }

  static async enter(name: string, t: RoomTicket): Promise<Member> {
    const client = new Client(url);
    client.auth.token = account(name).token;
    const m = new Member(await client.consumeSeatReservation(t.reservation), name);
    await m.stateWhere((s) => s.me === idOf(name), 'the first roomState');
    return m;
  }

  get state(): RoomStateMessage | undefined {
    return this.of('roomState').at(-1);
  }

  of<T extends RoomServerMessage['type']>(type: T): Extract<RoomServerMessage, { type: T }>[] {
    return this.messages.filter((m): m is Extract<RoomServerMessage, { type: T }> => m.type === type);
  }

  send(type: string, payload: unknown = {}): void {
    this.room.send(type, payload);
  }

  until<T>(find: () => T | undefined | null | false, what: string, ms = 5000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const check = () => {
        const found = find();
        if (!found) return;
        done();
        resolve(found);
      };
      const timer = setTimeout(() => {
        done();
        reject(new Error(`${this.name}: no ${what} within ${ms} ms`));
      }, ms);
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(check);
      };
      this.waiters.add(check);
      check();
    });
  }

  stateWhere(test: (s: RoomStateMessage) => boolean, what: string, ms = 5000): Promise<RoomStateMessage> {
    return this.until(
      () => {
        const s = this.state;
        return s !== undefined && test(s) ? s : undefined;
      },
      what,
      ms,
    );
  }

  async leaveRoom(): Promise<void> {
    if (this.left !== null) return;
    this.send('leave');
    await this.until(() => this.left !== null, 'the connection to close');
  }

  private notify(): void {
    for (const w of [...this.waiters]) w();
  }
}

/** The owner's room, open and public (its settings first). */
async function publicRoom(owner: string, settings: object = {}): Promise<Member> {
  const patched = await send<MyRoomResponse>('PATCH', owner, ROOMS_PATHS.mine, {
    visibility: 'public',
    ...settings,
  });
  if (patched.status === 404) {
    // No row yet: the first entry makes it, then the settings.
    const m = await Member.enter(owner, await ticket(owner, ROOMS_PATHS.mineEnter));
    expect((await send('PATCH', owner, ROOMS_PATHS.mine, { visibility: 'public', ...settings })).status).toBe(
      200,
    );
    await m.stateWhere((s) => s.visibility === 'public', 'public');
    return m;
  }
  expect(patched.status).toBe(200);
  const m = await Member.enter(owner, await ticket(owner, ROOMS_PATHS.mineEnter));
  await m.stateWhere((s) => s.visibility === 'public', 'public');
  return m;
}

const roomIdOf = (m: Member) => m.state!.roomId;

async function leaveAll(...members: Member[]): Promise<void> {
  for (const m of members) await m.leaveRoom().catch(() => undefined);
}

describe('[S60] the switch `rooms.public`: GET /health, the admin site, at once', () => {
  it('on (as on staging); off from the admin site: four tabs at the next /health, the list 503, the room private', async () => {
    const health = async () =>
      (await fetch(`${url}/health`)).json() as Promise<{ features: { roomsPublic: boolean } }>;
    expect((await health()).features).toEqual({ roomsPublic: true });
    const ana = await publicRoom('Ana');
    expect((await admin<{ on: boolean }>('GET', ADMIN_ROOMS_PUBLIC_SWITCH_PATH)).body).toMatchObject({
      on: true,
      defaultOn: true,
    });

    const off = await admin<AdminRoomsPublicSwitchResult>('PUT', ADMIN_ROOMS_PUBLIC_SWITCH_PATH, {
      on: false,
    });
    expect(off.status).toBe(200);
    expect(off.body.switch).toMatchObject({ on: false, updatedBy: 'password' });
    expect(off.body.audit).toMatchObject({ action: 'roomsPublicSwitch', details: { from: true, to: false } });
    expect((await health()).features).toEqual({ roomsPublic: false });
    // The live public room: private at once, nobody out, its owner told; its row keeps the choice.
    await ana.stateWhere((s) => s.visibility === 'private', 'private');
    await ana.until(() => ana.of('roomNotice').find((n) => n.notice === 'privateSwitchOff'), 'the notice');
    const [row] = await t.db
      .select({ v: rooms.visibility })
      .from(rooms)
      .where(eq(rooms.ownerId, idOf('Ana')));
    expect(row?.v).toBe('public');
    expect(await list('Bo')).toMatchObject({ status: 503, body: { error: 'notAvailable', rooms: true } });
    expect(await refusal('Bo', ROOMS_PATHS.publicJoin, { roomId: roomIdOf(ana) })).toEqual([
      503,
      expect.objectContaining({ error: 'notAvailable' }),
    ]);
    // "פתח לציבור" says why it can't; PATCH public is refused.
    const mine = await send<MyRoomResponse>('GET', 'Ana', ROOMS_PATHS.mine);
    expect(mine.body.room?.publicCheck).toMatchObject({ ok: false, missing: 'switchOff' });
    expect(await send<RoomsError>('PATCH', 'Ana', ROOMS_PATHS.mine, { visibility: 'public' })).toMatchObject({
      status: 503,
      body: { error: 'notAvailable' },
    });
    // The same again: nothing written.
    expect(
      (await admin<AdminRoomsPublicSwitchResult>('PUT', ADMIN_ROOMS_PUBLIC_SWITCH_PATH, { on: false })).body
        .audit,
    ).toBeNull();

    // On again: the stored choice is back.
    expect((await admin('PUT', ADMIN_ROOMS_PUBLIC_SWITCH_PATH, { on: true })).status).toBe(200);
    await ana.stateWhere((s) => s.visibility === 'public', 'public again');
    expect((await health()).features).toEqual({ roomsPublic: true });
    expect((await admin('PUT', ADMIN_ROOMS_PUBLIC_SWITCH_PATH, { on: 'yes' })).status).toBe(400);
    await leaveAll(ana);
  });
});

describe('[S55] the settings: visibility, gate, settledOnly, language (PATCH mine, GET mine)', () => {
  it('opening to the public is checked: the level, the email; then the room is public with its gate', async () => {
    // Level 1 (50 XP): levelTooLow, needing 3.
    await ticket('Low', ROOMS_PATHS.mineEnter)
      .then((tk) => Member.enter('Low', tk))
      .then((m) => m.leaveRoom());
    expect(await send<RoomsError>('PATCH', 'Low', ROOMS_PATHS.mine, { visibility: 'public' })).toMatchObject({
      status: 403,
      body: { error: 'levelTooLow', need: { level: 3 }, rooms: true },
    });
    const low = await send<MyRoomResponse>('GET', 'Low', ROOMS_PATHS.mine);
    expect(low.body.room?.publicCheck).toEqual({
      ok: false,
      missing: 'level',
      xp: 50,
      needXp: 600,
      level: 1,
      needLevel: 3,
    });
    // No verified email.
    await ticket('Una', ROOMS_PATHS.mineEnter)
      .then((tk) => Member.enter('Una', tk))
      .then((m) => m.leaveRoom());
    expect(await send<RoomsError>('PATCH', 'Una', ROOMS_PATHS.mine, { visibility: 'public' })).toMatchObject({
      status: 403,
      body: { error: 'emailNotVerified' },
    });
    // A private room's other settings are taken from everyone.
    expect((await send('PATCH', 'Low', ROOMS_PATHS.mine, { gate: { fast: { min: 1100 } } })).status).toBe(
      200,
    );

    const fay = await publicRoom('Fay', { gate: { normal: { min: 1100, max: 1400 } }, settledOnly: true });
    expect(fay.state).toMatchObject({
      visibility: 'public',
      gate: [{ gameType: 'normal', min: 1100, max: 1400 }],
    });
    const mine = (await send<MyRoomResponse>('GET', 'Fay', ROOMS_PATHS.mine)).body.room!;
    expect(mine).toMatchObject({
      visibility: 'public',
      gate: { normal: { min: 1100, max: 1400 } },
      settledOnly: true,
      language: null,
      publicCheck: { ok: true, missing: null, xp: 700, level: 3 },
    });
    // A bad gate: 400 field gate, nothing changed.
    expect(
      await send<RoomsError>('PATCH', 'Fay', ROOMS_PATHS.mine, {
        gate: { normal: { min: 1500, max: 1400 } },
      }),
    ).toMatchObject({
      status: 400,
      body: { error: 'badRequest', field: 'gate' },
    });
    // The language: explicit, then automatic (the app's language of the owner's entry).
    expect((await send('PATCH', 'Fay', ROOMS_PATHS.mine, { language: 'ru' })).status).toBe(200);
    await fay.stateWhere((s) => s.language === 'ru', 'ru');
    expect((await send('PATCH', 'Fay', ROOMS_PATHS.mine, { language: null })).status).toBe(200);
    await leaveAll(fay);
    const again = await Member.enter(
      'Fay',
      await ticket('Fay', ROOMS_PATHS.mineEnter, { appLanguage: 'pt-BR' }),
    );
    expect(again.state).toMatchObject({ visibility: 'public', language: 'pt-BR' });
    // Back to private: nobody goes, the room says so to everyone.
    expect((await send('PATCH', 'Fay', ROOMS_PATHS.mine, { visibility: 'private' })).status).toBe(200);
    await again.stateWhere((s) => s.visibility === 'private', 'private');
    await leaveAll(again);
  });

  it('DEC-20: an owner below the conditions opens a public room private, told why, on every route, after a retry', async () => {
    const bo = await publicRoom('Bo');
    const boCode = bo.state!.code!;
    await leaveAll(bo);
    const rowOf = async () =>
      (
        await t.db
          .select({ v: rooms.visibility })
          .from(rooms)
          .where(eq(rooms.ownerId, idOf('Bo')))
      )[0]?.v;
    await t.db
      .update(xp)
      .set({ xp: 50 })
      .where(eq(xp.userId, idOf('Bo')));
    try {
      // Bo sits in Gil's room: "כנס לחדר" is refused (inRoom), and that refusal writes nothing.
      const gil = await publicRoom('Gil');
      const boInGil = await Member.enter(
        'Bo',
        await ticket('Bo', ROOMS_PATHS.codeJoin, { code: gil.state!.code! }),
      );
      expect(await refusal('Bo', ROOMS_PATHS.mineEnter, {})).toEqual([
        409,
        expect.objectContaining({ error: 'inRoom' }),
      ]);
      expect(await rowOf()).toBe('public');
      // The retry, by the room's own code (not `mine`): the reset is said, and the room opens private.
      const tk = await ticket('Bo', ROOMS_PATHS.codeJoin, { code: boCode, leaveRoom: true });
      expect(tk.visibilityReset).toBe('level');
      expect(tk.room.visibility).toBe('private');
      expect(await rowOf()).toBe('private');
      // Strangers don't see it in the list.
      const back = await Member.enter('Bo', tk);
      expect(back.state?.visibility).toBe('private');
      expect((await list('Kai')).body.rooms.map((c) => c.roomId)).not.toContain(roomIdOf(back));
      await leaveAll(back, boInGil, gil);
    } finally {
      await t.db
        .update(xp)
        .set({ xp: 700 })
        .where(eq(xp.userId, idOf('Bo')));
    }
  });
});

describe('[S53][S54][S56] the list and the entry from it', () => {
  it('GET public: the active rooms for me, a card without a code, blocks and kicks hide, pages, not my own', async () => {
    const bo = await publicRoom('Bo', { tagline: 'forFun' });
    const gil = await publicRoom('Gil');
    const page = await list('Cy');
    expect(page.status).toBe(200);
    expect(readPublicRooms(page.body)).not.toBeNull();
    const card = page.body.rooms.find((c) => c.roomId === roomIdOf(bo));
    expect(card).toMatchObject({
      owner: { name: 'Bo_Pub', rating: 1200 },
      tagline: 'forFun',
      members: 1,
      maxMembers: 4,
      seats: [true, false, false, false],
      phase: 'waiting',
      state: 'open',
      gate: [],
      playedTogether: false,
    });
    expect(JSON.stringify(page.body)).not.toContain(bo.state!.code!);
    // Not my own room.
    expect((await list('Bo')).body.rooms.map((c) => c.roomId)).not.toContain(roomIdOf(bo));
    // A page of one, and the next.
    const first = await list('Cy', { limit: 1 });
    expect(first.body.rooms).toHaveLength(1);
    expect(first.body.nextCursor).not.toBeNull();
    const second = await list('Cy', { limit: 1, cursor: first.body.nextCursor! });
    expect(second.body.rooms[0]?.roomId).not.toBe(first.body.rooms[0]?.roomId);
    expect((await send<RoomsError>('GET', 'Cy', `${ROOMS_PATHS.publicList}?cursor=nope`)).body).toMatchObject(
      {
        error: 'badRequest',
        field: 'query',
      },
    );
    // A block either way with anyone inside hides the room.
    await t.db.insert(userBlocks).values({ blockerId: idOf('Gil'), blockedId: idOf('Cy') });
    expect((await list('Cy')).body.rooms.map((c) => c.roomId)).not.toContain(roomIdOf(gil));
    await t.db.delete(userBlocks).where(eq(userBlocks.blockerId, idOf('Gil')));
    expect((await list('Cy')).body.rooms.map((c) => c.roomId)).toContain(roomIdOf(gil));
    // The search by the owner's name.
    expect((await list('Cy', { q: 'gil' })).body.rooms.map((c) => c.roomId)).toEqual([roomIdOf(gil)]);
    expect((await list('Cy', { q: 'gil', type: 'fast' })).body.rooms).toEqual([]);
    await leaveAll(bo, gil);
  });

  it('public/join: each account condition, the gate with its body, then in as `list` with a visit row', async () => {
    const hod = await publicRoom('Hod', { gate: { fast: { min: 1250 } } });
    const roomId = roomIdOf(hod);
    expect(await refusal('Low', ROOMS_PATHS.publicJoin, { roomId })).toEqual([
      403,
      expect.objectContaining({ error: 'levelTooLow', need: { level: 2 } }),
    ]);
    expect(await refusal('Una', ROOMS_PATHS.publicJoin, { roomId })).toEqual([
      403,
      expect.objectContaining({ error: 'emailNotVerified' }),
    ]);
    expect(await refusal('New', ROOMS_PATHS.publicJoin, { roomId })).toEqual([
      403,
      expect.objectContaining({ error: 'accountTooNew' }),
    ]);
    // Dan has no fast rating: 1200 < 1250.
    expect(await refusal('Dan', ROOMS_PATHS.publicJoin, { roomId })).toEqual([
      403,
      expect.objectContaining({
        error: 'gateRefused',
        gate: { gameType: 'fast', min: 1250, max: null, rating: 1200, more: 0 },
      }),
    ]);
    // The card shows it gated, with the same reason.
    const gated = (await list('Dan')).body.rooms.find((c) => c.roomId === roomId);
    expect(gated).toMatchObject({ state: 'gated', refusal: { gameType: 'fast', rating: 1200 } });
    // A room no one has: notOpen.
    expect(
      (await refusal('Dan', ROOMS_PATHS.publicJoin, { roomId: 'c0ffee00-0000-4000-8000-0000000000ff' }))[1]
        .error,
    ).toBe('notOpen');

    expect((await send('PATCH', 'Hod', ROOMS_PATHS.mine, { gate: {} })).status).toBe(200);
    const tk = await ticket('Dan', ROOMS_PATHS.publicJoin, { roomId });
    expect(readRoomTicket(tk)).not.toBeNull();
    expect(tk.room).toMatchObject({ roomId, visibility: 'public' });
    const dan = await Member.enter('Dan', tk);
    // [S56] A list entrant never gets the code; the owner's copy says how Dan came in.
    expect(dan.state?.code).toBeUndefined();
    const hodView = await hod.stateWhere((s) => s.members.length === 2, 'Dan in');
    expect(hodView.members.find((m) => m.id === idOf('Dan'))?.via).toBe('list');
    expect(hodView.code).toBeDefined();
    const [visit] = await t.db
      .select({ via: roomVisits.via })
      .from(roomVisits)
      .where(and(eq(roomVisits.userId, idOf('Dan')), eq(roomVisits.roomId, roomId)));
    expect(visit?.via).toBe('list');
    // In "חדרים שהייתי בהם", and so no longer in the list below it.
    expect((await list('Dan')).body.rooms.map((c) => c.roomId)).not.toContain(roomId);
    const visited = await send<VisitedRoomsResponse>('GET', 'Dan', ROOMS_PATHS.visited);
    expect(visited.body.rooms.find((r) => r.roomId === roomId)).toMatchObject({ via: 'list', state: 'open' });

    // [S56] After a lost connection and `back` with the ticket: still no code.
    const back = dan.state!.back;
    void dan.room.leave(false);
    await hod.stateWhere((s) => s.members.find((m) => m.id === idOf('Dan'))?.presence === 'away', 'Dan away');
    const danAgain = await Member.enter('Dan', await ticket('Dan', ROOMS_PATHS.back, { roomId, back }));
    expect(danAgain.state?.code).toBeUndefined();
    // The owner goes private: Dan stays, still without the code; the list row of Dan is closed now.
    expect((await send('PATCH', 'Hod', ROOMS_PATHS.mine, { visibility: 'private' })).status).toBe(200);
    const priv = await danAgain.stateWhere((s) => s.visibility === 'private', 'private');
    expect(priv.code).toBeUndefined();
    await leaveAll(danAgain, hod);
    expect(
      (await send<VisitedRoomsResponse>('GET', 'Dan', ROOMS_PATHS.visited)).body.rooms.find(
        (r) => r.roomId === roomId,
      )?.state,
    ).toBe('closed');
  });

  it('[S54] different rooms joined from the list are counted (12 an hour; LIST_JOINS here): 429, a room again is free', async () => {
    const owners = ['Bo', 'Gil', 'Hod', 'Lev'];
    expect(owners).toHaveLength(LIST_JOINS);
    const open: Member[] = [];
    for (const owner of owners) {
      const room = await publicRoom(owner);
      open.push(room);
      const kai = await Member.enter(
        'Kai',
        await ticket('Kai', ROOMS_PATHS.publicJoin, { roomId: roomIdOf(room) }),
      );
      await leaveAll(kai);
    }
    const jon = await publicRoom('Jon');
    const res = await send<RoomsError>('POST', 'Kai', ROOMS_PATHS.publicJoin, { roomId: roomIdOf(jon) });
    expect([res.status, res.body.error]).toEqual([429, 'tooManyRequests']);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(3000);
    // A room joined within the hour again: not one more.
    const first = roomIdOf(open[0]!);
    const again = await Member.enter('Kai', await ticket('Kai', ROOMS_PATHS.publicJoin, { roomId: first }));
    expect(again.state?.roomId).toBe(first);
    await leaveAll(again, jon, ...open);
  });
});

describe('[S57] "עדיין כאן?" end to end (short times on this server)', () => {
  it('asked, answered: public; asked, silence: private, the owner told, and the list drops the room', async () => {
    const ira = await publicRoom('Ira');
    const roomId = roomIdOf(ira);
    const asked = await ira.until(() => ira.of('idleCheck')[0], 'idleCheck', IDLE_MS + 3000);
    expect(asked.deadline).toBeGreaterThan(Date.now() - 500);
    ira.send('stillHere');
    await new Promise((r) => setTimeout(r, ANSWER_MS + 300));
    expect(ira.state?.visibility).toBe('public');
    expect(ira.of('roomNotice')).toEqual([]);
    // The second question, unanswered.
    await ira.until(() => ira.of('idleCheck')[1], 'the second idleCheck', IDLE_MS + 3000);
    await ira.until(
      () => ira.of('roomNotice').find((n) => n.notice === 'privateIdle'),
      'privateIdle',
      ANSWER_MS + 3000,
    );
    await ira.stateWhere((s) => s.visibility === 'private', 'private');
    expect((await list('Kai')).body.rooms.map((c) => c.roomId)).not.toContain(roomId);
    await new Promise((r) => setTimeout(r, 100));
    const [row] = await t.db.select({ v: rooms.visibility }).from(rooms).where(eq(rooms.id, roomId));
    expect(row?.v).toBe('private');
    await leaveAll(ira);
  }, 20_000);

  it('a question the room closed itself (a guest went) is taken back: idleCheck null, the room stays public', async () => {
    const fay = await publicRoom('Fay');
    const cy = await Member.enter('Cy', await ticket('Cy', ROOMS_PATHS.codeJoin, { code: fay.state!.code! }));
    await fay.until(() => fay.of('idleCheck')[0], 'idleCheck', IDLE_MS + 3000);
    await cy.leaveRoom();
    const closed = await fay.until(
      () => fay.of('idleCheck').find((m) => m.deadline === null),
      'idleCheck null',
      ANSWER_MS,
    );
    expect(closed).toEqual({ type: 'idleCheck', deadline: null });
    await new Promise((r) => setTimeout(r, ANSWER_MS + 300));
    expect(fay.of('roomNotice')).toEqual([]);
    expect(fay.state?.visibility).toBe('public');
    await leaveAll(fay);
  }, 20_000);
});

describe("[S58] the public-rooms blocks: an admin's, lifted, extended; the automatic one of [R52], lifted with its strikes", () => {
  it('an admin blocks an owner: the live public room goes private at once; refused everywhere; lift and extend', async () => {
    const jon = await publicRoom('Jon');
    const blocked = await admin<AdminSanctionResult>('POST', adminUserPublicBlockPath(idOf('Jon')), {
      durationMs: 7 * DAY,
      reason: 'spam',
    });
    expect(blocked.status).toBe(200);
    expect(blocked.body.sanction).toMatchObject({
      kind: 'publicRooms',
      auto: false,
      by: 'password',
      active: true,
    });
    expect(blocked.body.audit).toMatchObject({
      action: 'publicRoomsBlock',
      targetUserId: idOf('Jon'),
      details: { sanctionId: blocked.body.sanction.id },
    });
    expect(JSON.stringify(blocked.body.audit)).not.toContain('spam');
    await jon.stateWhere((s) => s.visibility === 'private', 'private');
    await jon.until(() => jon.of('roomNotice').find((n) => n.notice === 'privateBlocked'), 'privateBlocked');
    expect(await send<RoomsError>('PATCH', 'Jon', ROOMS_PATHS.mine, { visibility: 'public' })).toMatchObject({
      status: 403,
      body: { error: 'publicRoomsBlocked' },
    });
    expect((await send<MyRoomResponse>('GET', 'Jon', ROOMS_PATHS.mine)).body.room?.publicCheck).toMatchObject(
      {
        missing: 'blocked',
        blockedUntil: expect.any(Number),
      },
    );
    // A second one while it is in force: 409.
    expect(
      (await admin('POST', adminUserPublicBlockPath(idOf('Jon')), { durationMs: null, reason: 'x' })).status,
    ).toBe(409);
    // Joining from the list is refused too.
    const lev = await publicRoom('Lev');
    expect(await refusal('Jon', ROOMS_PATHS.publicJoin, { roomId: roomIdOf(lev) })).toEqual([
      403,
      expect.objectContaining({ error: 'publicRoomsBlocked' }),
    ]);
    const extended = await admin<AdminSanctionResult>(
      'POST',
      adminSanctionExtendPath(blocked.body.sanction.id),
      {
        durationMs: null,
      },
    );
    expect(extended.body.sanction.until).toBeNull();
    expect(extended.body.audit).toMatchObject({ action: 'sanctionExtend', details: { to: null } });
    const sanctions = await admin<AdminSanctions>('GET', adminUserSanctionsPath(idOf('Jon')));
    expect(sanctions.body.sanctions).toHaveLength(1);
    const lifted = await admin<AdminSanctionResult>(
      'POST',
      adminSanctionLiftPath(blocked.body.sanction.id),
      {},
    );
    expect(lifted.body.sanction).toMatchObject({ active: false, liftedAt: expect.any(Number) });
    expect((await admin('POST', adminSanctionLiftPath(blocked.body.sanction.id), {})).status).toBe(409);
    expect((await send('PATCH', 'Jon', ROOMS_PATHS.mine, { visibility: 'public' })).status).toBe(200);
    // A bad duration, a reason too long: 400.
    expect(
      (await admin('POST', adminUserPublicBlockPath(idOf('Jon')), { durationMs: 5, reason: 'x' })).status,
    ).toBe(400);
    expect(
      (
        await admin('POST', adminUserPublicBlockPath(idOf('Jon')), {
          durationMs: null,
          reason: 'x'.repeat(301),
        })
      ).status,
    ).toBe(400);
    await leaveAll(jon, lev);
  });

  it('[R52] 3 different owners take out a guest who came from the list: blocked 7 days, in the review list', async () => {
    const guest = 'Mia';
    for (const owner of ['Ana', 'Bo', 'Gil']) {
      const room = await publicRoom(owner);
      const mia = await Member.enter(
        guest,
        await ticket(guest, ROOMS_PATHS.publicJoin, { roomId: roomIdOf(room) }),
      );
      await room.stateWhere((s) => s.members.length === 2, 'Mia in');
      room.send('kick', { playerId: idOf(guest), kind: 'kick' });
      await mia.until(() => mia.of('roomClosed')[0], 'kicked');
      await leaveAll(room);
    }
    const open = await admin<AdminSanctions>('GET', `${ADMIN_SANCTIONS_PATH}?auto=1&open=1`);
    const auto = open.body.sanctions.find((s) => s.userId === idOf(guest));
    expect(auto).toMatchObject({ kind: 'publicRooms', auto: true, by: null, active: true });
    expect(auto!.until! - Date.now()).toBeGreaterThan(7 * DAY - 60_000);
    const room = await publicRoom('Hod');
    expect(await refusal(guest, ROOMS_PATHS.publicJoin, { roomId: roomIdOf(room) })).toEqual([
      403,
      expect.objectContaining({ error: 'publicRoomsBlocked' }),
    ]);
    // Code and link stay open to the blocked player.
    const byCode = await Member.enter(
      guest,
      await ticket(guest, ROOMS_PATHS.codeJoin, { code: room.state!.code! }),
    );
    expect(byCode.state).toMatchObject({ roomId: roomIdOf(room), code: room.state!.code });
    await leaveAll(byCode, room);
    expect(
      await t.db
        .select()
        .from(userSanctions)
        .where(eq(userSanctions.userId, idOf(guest))),
    ).toHaveLength(1);

    // An admin lifts it (judged unfair): the strikes go with it, so the next kick from the list is a first strike.
    expect((await admin('POST', adminSanctionLiftPath(auto!.id), {})).status).toBe(200);
    expect(
      await t.db
        .select()
        .from(roomListStrikes)
        .where(eq(roomListStrikes.userId, idOf(guest))),
    ).toEqual([]);
    const lev = await publicRoom('Lev');
    const mia = await Member.enter(
      guest,
      await ticket(guest, ROOMS_PATHS.publicJoin, { roomId: roomIdOf(lev) }),
    );
    await lev.stateWhere((s) => s.members.length === 2, 'Mia in');
    lev.send('kick', { playerId: idOf(guest), kind: 'kick' });
    await mia.until(() => mia.of('roomClosed')[0], 'kicked');
    await leaveAll(lev);
    const strikes = () =>
      t.db
        .select()
        .from(roomListStrikes)
        .where(eq(roomListStrikes.userId, idOf(guest)));
    for (let i = 0; i < 40 && (await strikes()).length === 0; i++)
      await new Promise((r) => setTimeout(r, 50));
    expect(await strikes()).toHaveLength(1);
    const after = await t.db
      .select()
      .from(userSanctions)
      .where(eq(userSanctions.userId, idOf(guest)));
    expect(after).toHaveLength(1);
    expect(after[0]?.liftedAt).not.toBeNull();
  });
});

describe('[S59] the admin site: the rooms page, the metrics, the overview', () => {
  it('rows show the gate and the language, never a code; the overview counts private and public; metrics', async () => {
    const ana = await publicRoom('Ana', { gate: { hard: { max: 1400 } }, language: 'he' });
    const page = await admin<AdminRooms>('GET', `${ADMIN_ROOMS_PATH}?days=3`);
    const row = page.body.sessions.find((r) => r.roomId === roomIdOf(ana));
    expect(row).toMatchObject({
      visibility: 'public',
      gate: [{ gameType: 'hard', min: null, max: 1400 }],
      language: 'he',
    });
    expect(page.body.counts.publicOpen).toBeGreaterThanOrEqual(1);
    expect(page.body.publicSwitch).toMatchObject({ on: true });
    expect(page.body.connections).toMatchObject({ hardLimit: 1000, total: expect.any(Number) });
    expect(JSON.stringify(page.body)).not.toContain(ana.state!.code!);
    const overview = await admin<AdminOverview>('GET', '/overview?days=3');
    expect(overview.body.rooms).toMatchObject({ publicOpen: expect.any(Number), publicSwitch: true });
    expect(overview.body.rooms!.publicOpen).toBeGreaterThanOrEqual(1);

    const now = Date.now();
    await t.db.insert(serverSamples).values([
      {
        at: new Date(now - 60_000),
        connections: 31,
        roomMembers: 4,
        publicRooms: 2,
        privateSessions2plus: 1,
        queue: 3,
      },
      {
        at: new Date(now - 30_000),
        connections: 12,
        roomMembers: 2,
        publicRooms: 1,
        privateSessions2plus: 0,
        queue: 1,
      },
    ]);
    const metrics = await admin<AdminRoomsMetrics>('GET', `${ADMIN_ROOMS_METRICS_PATH}?days=7`);
    expect(metrics.status).toBe(200);
    expect(metrics.body.yardstick).toMatchObject({ needPeak: 30, needSessions: 20, needDays: 7, met: false });
    expect(metrics.body.yardstick.perDay).toHaveLength(7);
    expect(metrics.body.yardstick.perDay.at(-1)?.peak).toBe(31);
    expect(metrics.body.lastSample).toMatchObject({ connections: 12, publicRooms: 1, queue: 1 });
    expect(metrics.body.metrics.gatedRooms).toBeGreaterThanOrEqual(1);
    expect(metrics.body.metrics.publicMedianPeak).toBe(2);
    expect((await admin('GET', `${ADMIN_ROOMS_METRICS_PATH}?days=0`)).status).toBe(400);
    await leaveAll(ana);
    // Every audit row of this file: no code, no name.
    const audit = await t.db.select().from(adminAudit);
    expect(JSON.stringify(audit)).not.toMatch(/_Pub/);
    expect((await t.db.execute(sql`select 1`)) !== undefined).toBe(true);
  });
});
