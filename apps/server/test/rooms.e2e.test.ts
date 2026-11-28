/**
 * The permanent rooms of phase A1 on the real server (docs/05-ROOMS-SPEC.md v0.4 §16.3, §16.4א; 19.5 S17–S24,
 * S26, S27, S31, S32): Colyseus + Express + an in-memory PGlite on one port, Firebase-style tokens of real accounts,
 * and SDK clients that do what the app does: a POST of /v1/rooms/… for a RoomTicket, `consumeSeatReservation` into
 * the waiting room (`room`), and on `gameTicket` into the game (`roomGame`).
 *
 * Its own file: Colyseus's matchmaker is one per process (one per Jest worker). The server update (S25) and the
 * connection budget (S14, S28) are in rooms.restart.e2e.test.ts.
 */
import type { AddressInfo } from 'node:net';

import { Client, type Room as SdkRoom } from '@colyseus/sdk';
import type { ClientAction, GameEvent, GameEventType } from '@sudoku-fight/engine';
import {
  ACCOUNT_PATHS,
  ADMIN_API_PREFIX,
  FRIENDS_PATHS,
  isRoomCode,
  MATCHMAKING_ROOM_NAME,
  type Me,
  MODERATION_PATHS,
  type MyRoomResponse,
  ROOM_GAME_NAME,
  ROOM_LOBBY_NAME,
  ROOM_SERVER_MESSAGE_TYPES,
  roomBanPath,
  type RoomBansResponse,
  type RoomsError,
  type RoomServerMessage,
  type RoomStateMessage,
  type RoomTicket,
  ROOMS_PATHS,
  SERVER_MESSAGE_TYPES,
  type ServerMessage,
  type VisitedRoomsResponse,
  visitedRoomPath,
} from '@sudoku-fight/protocol';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';

import { createAppServer } from '../src/app';
import { DEFAULT_PRACTICE_XP_DAILY_CAP } from '../src/config';
import {
  gamePlayers,
  games,
  opponentHistory,
  practiceResults,
  ratings,
  roomBans,
  roomCodesRetired,
  rooms,
  roomSessions,
  roomVisits,
  users,
  xp as xpTotals,
} from '../src/db/schema';
import {
  createTestDb,
  digitAt,
  NEARLY_DONE,
  quietLog,
  testConfig,
  testPuzzles,
  type TestDb,
} from '../src/testing';
import { call, fighter } from '../src/testing/accounts';
import { signedInAdmin } from '../src/testing/admin';
import { DEFAULT_ROOMS_LIMITS, type RoomsLimits } from '../src/roomsPermanent/rules';
import { RoomsService } from '../src/roomsPermanent/service';
import { addPuzzles } from '../src/testing/ranked';
import { testTokens, type TestTokens } from '../src/testing/tokens';

const COUNTDOWN_MS = 150;
const MIN = 60_000;
const NAMES = [
  'Ana',
  'Ben',
  'Cy',
  'Dan',
  'Eve',
  'Fay',
  'Gus',
  'Hal',
  'Ivy',
  'Jo',
  'Kim',
  'Lea',
  'Max',
  'Ned',
  'Oz',
];

let t: TestDb;
let tokens: TestTokens;
let server: ReturnType<typeof createAppServer>;
let url = '';
let adminCookie = '';
const log = quietLog();
/** The server's clock: real time, moved on by a test (never while a game runs). */
let skew = 0;
const now = () => Date.now() + skew;

interface Account {
  token: string;
  me: Me;
}
const accounts = new Map<string, Account>();

beforeAll(async () => {
  t = await createTestDb();
  await addPuzzles(t.db, [NEARLY_DONE], { gameType: 'fast' });
  await addPuzzles(t.db, [{ ...NEARLY_DONE, id: 'nearly-done-normal' }], { gameType: 'normal' });
  await addPuzzles(t.db, [{ ...NEARLY_DONE, id: 'nearly-done-hard' }], { gameType: 'hard' });
  tokens = await testTokens();
  server = createAppServer({
    gracefullyShutdown: false,
    config: testConfig({ nodeEnv: 'production' }),
    db: t,
    now,
    tokens: tokens.verifier(Date.now, { devTokens: false }),
    game: { puzzles: testPuzzles, log, closeAfterGameMs: 400, now },
    // Many entries from one address in a few minutes: the limits of §8.7 have their own tests (S15).
    rooms: {
      countdownMs: COUNTDOWN_MS,
      gameJoinMs: 3000,
      limits: Object.fromEntries(
        Object.entries(DEFAULT_ROOMS_LIMITS).map(([k, rule]) => [k, { ...rule, limit: 10_000 }]),
      ) as unknown as RoomsLimits,
      floodLimit: { limit: 10_000, windowMs: 60_000 },
    },
  });
  await server.listen(0);
  url = `http://127.0.0.1:${(server.transport.server!.address() as AddressInfo).port}`;
  for (const name of NAMES) {
    const token = await tokens.sign(
      { uid: `fb-${name}`, email: `${name.toLowerCase()}@example.com`, emailVerified: true },
      Date.now(),
    );
    const res = await call<Me>(url, 'POST', ACCOUNT_PATHS.users, {
      token,
      body: fighter({ displayName: `${name}_Pal`, avatarId: 'noam', country: 'IL' }),
      headers: { connection: 'close' },
    });
    expect(res.status).toBe(201);
    accounts.set(name, { token, me: res.body });
  }
  adminCookie = (await signedInAdmin(url)).cookie;
}, 60_000);

afterAll(async () => {
  await server.gracefullyShutdown(false);
  server.transport.server?.closeAllConnections();
  await t.close();
  await new Promise((r) => setTimeout(r, 1100));
});

afterEach(() => {
  skew = 0;
});

const account = (name: string): Account => accounts.get(name)!;
const idOf = (name: string): string => account(name).me.id;

function sdk(name?: string): Client {
  const client = new Client(url);
  if (name !== undefined) client.auth.token = account(name).token;
  return client;
}

const send = <T>(method: string, name: string | null, path: string, body?: unknown) =>
  call<T>(url, method, path, {
    ...(name === null ? {} : { token: account(name).token }),
    ...(body === undefined ? {} : { body }),
    headers: { connection: 'close' },
  });

async function ticket(name: string, path: string, body: object = {}): Promise<RoomTicket> {
  const res = await send<RoomTicket>('POST', name, path, body);
  if (res.status !== 200) throw new Error(`${path} as ${name}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

const enterMine = (name: string, body: object = {}) => ticket(name, ROOMS_PATHS.mineEnter, body);
const byCode = (name: string, code: string, body: object = {}) =>
  ticket(name, ROOMS_PATHS.codeJoin, { code, ...body });

async function refusal(name: string, path: string, body: object): Promise<[number, RoomsError]> {
  const res = await send<RoomsError>('POST', name, path, body);
  return [res.status, res.body];
}

async function until<T>(find: () => Promise<T | undefined | null>, what: string, ms = 5000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) {
    const found = await find();
    if (found !== undefined && found !== null) return found;
  }
  throw new Error(`no ${what} within ${ms} ms`);
}

/** Waits for a condition on messages a connection collects. */
class Listener<M> {
  readonly messages: M[] = [];
  left: number | null = null;
  private readonly waiters = new Set<() => void>();

  constructor(readonly name: string) {}

  push(m: M): void {
    this.messages.push(m);
    this.notify();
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

  notify(): void {
    for (const w of [...this.waiters]) w();
  }
}

/** A connection to a room's waiting room and everything it received. */
class Member extends Listener<RoomServerMessage> {
  constructor(
    readonly room: SdkRoom,
    name: string,
  ) {
    super(name);
    room.reconnection.enabled = false;
    for (const type of ROOM_SERVER_MESSAGE_TYPES)
      room.onMessage(type, (m: RoomServerMessage) => this.push(m));
    room.onLeave((code: number) => {
      this.left = code;
      this.notify();
    });
  }

  static async enter(name: string, t: RoomTicket): Promise<Member> {
    const m = new Member(await sdk(name).consumeSeatReservation(t.reservation), name);
    await m.stateWhere((s) => s.me === idOf(name), 'the first roomState');
    return m;
  }

  get id(): string {
    return idOf(this.name);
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

  stateWhere(test: (s: RoomStateMessage) => boolean, what: string): Promise<RoomStateMessage> {
    return this.until(() => {
      const s = this.state;
      return s !== undefined && test(s) ? s : undefined;
    }, what);
  }

  closed(): Promise<string> {
    return this.until(() => this.of('roomClosed')[0]?.reason, 'roomClosed');
  }

  refused(n = 0): Promise<string> {
    return this.until(() => this.of('commandRefused')[n]?.reason, 'commandRefused');
  }

  /** The newest gameTicket, as a connection to the game room. */
  async play(n = 0): Promise<Player> {
    const t = await this.until(() => this.of('gameTicket')[n], 'gameTicket');
    expect(t.reservation.name).toBe(ROOM_GAME_NAME);
    return new Player(await sdk(this.name).consumeSeatReservation(t.reservation), this.name);
  }

  memberOf(name: string) {
    return this.state?.members.find((m) => m.id === idOf(name));
  }

  async leaveRoom(): Promise<void> {
    if (this.left !== null) return;
    this.send('leave');
    await this.until(() => this.left !== null, 'the connection to close');
  }
}

/** A connection to a room's game. */
class Player extends Listener<ServerMessage> {
  private seq = 0;

  constructor(
    readonly room: SdkRoom,
    name: string,
  ) {
    super(name);
    room.reconnection.enabled = false;
    for (const type of SERVER_MESSAGE_TYPES) room.onMessage(type, (m: ServerMessage) => this.push(m));
    room.onLeave((code: number) => {
      this.left = code;
      this.notify();
    });
  }

  get events(): GameEvent[] {
    return this.messages.flatMap((m) => (m.type === 'events' ? m.events : []));
  }

  act(action: ClientAction): void {
    this.room.send(action.type, { ...action, clientSeq: ++this.seq });
  }

  event<T extends GameEventType>(type: T, ms = 6000): Promise<Extract<GameEvent, { type: T }>> {
    return this.until(
      () => this.events.find((e): e is Extract<GameEvent, { type: T }> => e.type === type),
      type,
      ms,
    );
  }

  /** NEARLY_DONE: four digits to the end of the board. */
  async finish(): Promise<void> {
    await this.event('gameStarted');
    for (const cell of [0, 13, 40, 80]) {
      this.act({ type: 'select', cell });
      await this.until(() => this.events.some((e) => e.type === 'cellLocked' && e.cell === cell), 'the lock');
      this.act({ type: 'place', cell, digit: digitAt(NEARLY_DONE, cell) });
      await this.until(
        () => this.events.some((e) => e.type === 'placedCorrect' && e.cell === cell),
        'the digit',
      );
    }
    await this.event('gameOver');
  }
}

async function leaveAll(...members: Member[]): Promise<void> {
  for (const m of members) await m.leaveRoom().catch(() => undefined);
}

/** An owner in their room and guests in by its code. */
async function roomOf(
  owner: string,
  ...guests: string[]
): Promise<{ code: string; roomId: string; members: Member[] }> {
  const o = await Member.enter(owner, await enterMine(owner));
  const code = o.state!.code!;
  const members = [o];
  for (const g of guests) members.push(await Member.enter(g, await byCode(g, code)));
  await o.stateWhere((s) => s.members.length === guests.length + 1, 'everyone in');
  return { code, roomId: o.state!.roomId, members };
}

const NOT_OPEN = { error: 'notOpen', rooms: true, message: 'this room is not open' };

describe('the permanent rooms (A1) on the real server', () => {
  it('[S17][S18] mine/enter makes the room and its code once; GET mine; every route wants a live account; bad bodies', async () => {
    // Before the first entry: no room.
    expect((await send<MyRoomResponse>('GET', 'Jo', ROOMS_PATHS.mine)).body).toEqual({ room: null });

    const first = await enterMine('Ana');
    expect(first.reservation.name).toBe(ROOM_LOBBY_NAME);
    expect(first.room).toMatchObject({
      owner: { name: 'Ana_Pal', avatarId: 'noam', country: 'IL' },
      gameType: 'normal',
      members: 1,
      maxMembers: 4,
      phase: 'waiting',
    });
    const ana = await Member.enter('Ana', first);
    const code = ana.state!.code!;
    expect(isRoomCode(code)).toBe(true);
    // The ticket never carries the code (§16.3).
    expect(JSON.stringify(first)).not.toContain(code);
    expect(first.room.roomId).toBe(ana.state!.roomId);
    expect(ana.state).toMatchObject({ ownerId: ana.id, me: ana.id, phase: 'waiting', locked: false });

    // The second entry: the same room and code, the same session (one per room).
    const again = await enterMine('Ana');
    expect(again.room.roomId).toBe(first.room.roomId);
    const second = await Member.enter('Ana', again);
    expect(await ana.closed()).toBe('otherDevice');
    expect(second.state?.code).toBe(code);
    const rows = await t.db.select().from(rooms).where(eq(rooms.ownerId, ana.id));
    expect(rows.map((r) => r.code)).toEqual([code]);
    expect(rows[0]!.lastOpenedAt).not.toBeNull();
    expect(
      (await t.db.select().from(roomSessions).where(eq(roomSessions.roomId, first.room.roomId))).length,
    ).toBe(1);

    expect((await send<MyRoomResponse>('GET', 'Ana', ROOMS_PATHS.mine)).body).toEqual({
      room: { code, gameType: 'normal', open: true, members: 1, maxMembers: 4 },
    });

    // No token: 401 with rooms: true, on every route.
    const routes: [string, string, unknown?][] = [
      ['POST', ROOMS_PATHS.mineEnter, {}],
      ['GET', ROOMS_PATHS.mine],
      ['GET', ROOMS_PATHS.mineBans],
      ['DELETE', roomBanPath(idOf('Ben'))],
      ['POST', ROOMS_PATHS.codeJoin, { code }],
      ['POST', ROOMS_PATHS.back, { roomId: first.room.roomId }],
      ['GET', ROOMS_PATHS.visited],
      ['POST', ROOMS_PATHS.visitedJoin, { roomId: first.room.roomId }],
      ['DELETE', visitedRoomPath(first.room.roomId)],
    ];
    for (const [method, path, body] of routes) {
      const res = await send<RoomsError>(method, null, path, body);
      expect({ path, status: res.status, body: res.body }).toMatchObject({
        path,
        status: 401,
        body: { error: 'unauthorized', rooms: true },
      });
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    // A sign-in with no account: 404 notRegistered.
    const stranger = await tokens.sign(
      { uid: 'fb-nobody', email: 'n@example.com', emailVerified: true },
      Date.now(),
    );
    const res = await call<RoomsError>(url, 'POST', ROOMS_PATHS.codeJoin, {
      token: stranger,
      body: { code },
      headers: { connection: 'close' },
    });
    expect([res.status, res.body.error, res.body.rooms]).toEqual([404, 'notRegistered', true]);

    // Bodies that can't be read: 400 with the field.
    const bad: [string, string, unknown, string][] = [
      ['POST', ROOMS_PATHS.mineEnter, { leaveRoom: 'yes' }, 'leaveRoom'],
      ['POST', ROOMS_PATHS.mineEnter, { interferenceKinds: 'freeze' }, 'interferenceKinds'],
      ['POST', ROOMS_PATHS.codeJoin, { code: 123 }, 'code'],
      ['POST', ROOMS_PATHS.codeJoin, {}, 'code'],
      ['POST', ROOMS_PATHS.codeJoin, { code: 'ABCDEF' }, 'code'],
      ['POST', ROOMS_PATHS.back, { roomId: 'x' }, 'roomId'],
      ['POST', ROOMS_PATHS.back, { roomId: first.room.roomId, back: 7 }, 'back'],
      ['POST', ROOMS_PATHS.visitedJoin, { roomId: 'NOPE' }, 'roomId'],
      ['DELETE', visitedRoomPath('not-a-room'), undefined, 'roomId'],
      ['DELETE', roomBanPath('bad id!'), undefined, 'playerId'],
    ];
    for (const [method, path, body, field] of bad) {
      const r = await send<RoomsError>(method, 'Ben', path, body);
      expect({ path, status: r.status, body: r.body }).toMatchObject({
        path,
        status: 400,
        body: { error: 'badRequest', rooms: true, field },
      });
    }
    const notJson = await call<RoomsError>(url, 'POST', ROOMS_PATHS.codeJoin, {
      token: account('Ben').token,
      raw: '{"code":',
      headers: { connection: 'close' },
    });
    expect([notJson.status, notJson.body]).toEqual([
      400,
      expect.objectContaining({ rooms: true, field: 'body' }),
    ]);

    // A suspended account: 403 suspended at the door.
    await t.db
      .update(users)
      .set({ suspendedAt: new Date() })
      .where(eq(users.id, idOf('Hal')));
    expect((await refusal('Hal', ROOMS_PATHS.mineEnter, {}))[1].error).toBe('suspended');
    expect(await refusal('Hal', ROOMS_PATHS.codeJoin, { code })).toEqual([
      403,
      expect.objectContaining({ error: 'suspended', rooms: true }),
    ]);
    await t.db
      .update(users)
      .set({ suspendedAt: null })
      .where(eq(users.id, idOf('Hal')));

    await leaveAll(second);
    expect((await send<MyRoomResponse>('GET', 'Ana', ROOMS_PATHS.mine)).body.room).toMatchObject({
      code,
      open: false,
      members: 0,
    });
  });

  it('[S26][S27] the 1.0.4 routes answer a bare 404; six digits are an old code (410); a code in any form', async () => {
    for (const [path, body] of [
      [FRIENDS_PATHS.rooms, {}],
      [FRIENDS_PATHS.join, { code: '123456' }],
    ] as const) {
      const res = await send<{ error: string; rooms?: true }>('POST', 'Ben', path, body);
      expect(res.status).toBe(404);
      expect(res.body.rooms).toBeUndefined();
    }
    for (const code of ['123456', '123 456', '٠١٢٣٤٥']) {
      expect(await refusal('Ben', ROOMS_PATHS.codeJoin, { code })).toEqual([
        410,
        expect.objectContaining({ error: 'oldCode', rooms: true }),
      ]);
    }
    const { code, members } = await roomOf('Cy');
    // Lower case, a space, a dash: the same room.
    const spelled = `${code.slice(0, 3).toLowerCase()} ${code.slice(3, 4)}-${code.slice(4).toLowerCase()}`;
    const ben = await Member.enter('Ben', await byCode('Ben', spelled));
    expect(ben.state?.code).toBe(code);
    await leaveAll(ben, ...members);
  });

  it('[S20] a game from the room: tickets, GO, gameOver back to waiting; a second game; stored with room_id, unrated', async () => {
    const { roomId, members } = await roomOf('Dan', 'Eve');
    const [dan, eve] = members as [Member, Member];
    // The owner's lamp is lit; a guest's is not; start needs two.
    expect(dan.memberOf('Dan')?.ready).toBe(true);
    expect(dan.memberOf('Eve')?.ready).toBe(false);
    dan.send('start');
    expect(await dan.refused()).toBe('notEnoughPlayers');
    eve.send('start');
    expect(await eve.refused()).toBe('notOwner');
    eve.send('setReady', { ready: true });
    await dan.stateWhere((s) => s.members.every((m) => m.ready), 'both lamps lit');
    dan.send('setGameType', { gameType: 'fast' });
    await eve.stateWhere((s) => s.gameType === 'fast', 'the game type');
    const ratingsBefore = await t.db.select().from(ratings);
    // Dan practised today up to 5 XP short of the day's cap [D81a]: the room's games may give him 5 more.
    await t.db.insert(practiceResults).values({
      userId: dan.id,
      id: 's20-practice',
      mode: 'solo',
      gameType: 'fast',
      outcome: 'won',
      correct: 1,
      endedAt: new Date(now()),
      xp: DEFAULT_PRACTICE_XP_DAILY_CAP - 5,
    });

    for (const round of [0, 1]) {
      if (round === 1) eve.send('setReady', { ready: true });
      if (round === 1)
        await dan.stateWhere((s) => s.phase === 'waiting' && s.members.every((m) => m.ready), 'lit again');
      dan.send('start');
      const [pd, pe] = await Promise.all([dan.play(round), eve.play(round)]);
      const counting = await eve.stateWhere((s) => s.game?.startsAt != null, 'the countdown on the table');
      expect(counting.phase).toBe('starting');
      expect(counting.game?.players).toEqual([dan.id, eve.id]);
      await dan.stateWhere((s) => s.phase === 'playing', 'playing');
      expect(dan.memberOf('Eve')?.presence).toBe('inGame');
      // Nobody new during the game is refused a seat for it (one game per session): a newcomer waits.
      dan.send('start');
      expect(await dan.refused(round === 0 ? 1 : 2)).toBe('gameRunning');
      await Promise.all([pd.finish(), pe.event('gameOver')]);
      const after = await dan.stateWhere((s) => s.phase === 'waiting', 'waiting again');
      expect(after.members.find((m) => m.id === eve.id)).toMatchObject({ ready: false });
      expect(after.members.find((m) => m.id === dan.id)?.ready).toBe(true);
      await pd.room.leave();
      await dan.stateWhere(
        (s) => s.members.find((m) => m.id === dan.id)?.presence === 'here',
        'Dan at the table',
      );
      await pe.room.leave();
    }

    const stored = await until(async () => {
      const rows = await t.db
        .select()
        .from(games)
        .where(and(eq(games.roomId, roomId), isNotNull(games.endedAt)));
      return rows.length === 2 ? rows : null;
    }, 'two games of the room, stored');
    for (const g of stored)
      expect(g).toMatchObject({ mode: 'friends', gameType: 'fast', playerCount: 2, roomPublic: false });
    expect(await t.db.select().from(ratings)).toEqual(ratingsBefore);
    // XP inside the day's practice cap: Dan won both, but only the 5 left of his day were paid.
    const seats = await t.db
      .select()
      .from(gamePlayers)
      .where(
        inArray(
          gamePlayers.gameId,
          stored.map((g) => g.id),
        ),
      );
    expect(seats).toHaveLength(4);
    for (const seat of seats) expect(typeof seat.xp).toBe('number');
    const xpOf = (id: string) => seats.filter((s) => s.userId === id).reduce((n, s) => n + (s.xp ?? 0), 0);
    expect(xpOf(dan.id)).toBe(5);
    expect(xpOf(eve.id)).toBeLessThanOrEqual(DEFAULT_PRACTICE_XP_DAILY_CAP);
    const [danXp] = await t.db.select().from(xpTotals).where(eq(xpTotals.userId, dan.id));
    expect(danXp?.xp).toBe(5);
    const met = await t.db.select().from(opponentHistory).where(eq(opponentHistory.userId, eve.id));
    expect(met.map((r) => r.opponentId)).toContain(dan.id);

    // The owner closes the room: the guest is told, and the session's row says so.
    await dan.leaveRoom();
    expect(await eve.closed()).toBe('ownerLeft');
    const session = await until(
      async () =>
        (
          await t.db
            .select()
            .from(roomSessions)
            .where(and(eq(roomSessions.roomId, roomId), isNotNull(roomSessions.closedAt)))
        )[0],
      'the closed session',
    );
    expect(session).toMatchObject({ closeReason: 'ownerLeft', games: 2, peakMembers: 2, wasPublic: false });
  });

  it('[S20] a player whose connection dropped while the game opened gets its gameTicket when it reconnects', async () => {
    const { members } = await roomOf('Gus', 'Hal');
    const [gus, hal] = members as [Member, Member];
    hal.send('setReady', { ready: true });
    await gus.stateWhere((s) => s.members.every((m) => m.ready), 'both lamps lit');
    // The game room opens slowly; Hal's connection drops meanwhile (held: a manual reconnection).
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const slow = jest.spyOn(RoomsService.prototype, 'startGame');
    slow.mockImplementationOnce(async function (
      this: RoomsService,
      ...args: Parameters<RoomsService['startGame']>
    ) {
      await gate;
      slow.mockRestore();
      return this.startGame(...args);
    });
    try {
      gus.send('start');
      await gus.stateWhere((s) => s.phase === 'starting', 'starting');
      const token = hal.room.reconnectionToken;
      const seen = gus.of('roomState').length;
      void hal.room.leave(false);
      await gus.until(() => gus.of('roomState').length > seen, 'the drop, at the table');
      open();
      const pg = await gus.play();
      expect(hal.of('gameTicket')).toEqual([]);
      // Back on the held connection: its seat in the game, without a new entry.
      const back = new Member(await sdk('Hal').reconnect(token), 'Hal');
      const ph = await back.play();
      await Promise.all([pg.finish(), ph.event('gameOver')]);
      expect(back.of('gameTicket')).toHaveLength(1);
      await Promise.all([pg, ph].map((p) => p.room.leave().catch(() => undefined)));
      await leaveAll(back);
    } finally {
      slow.mockRestore();
      // Gus's room closes with him, whatever happened above.
      await leaveAll(gus);
    }
  });

  it('[S21] kick and ban end to end: the row, roomClosed kicked, the visit gone, notOpen; lifted; a kick ends after 24 h', async () => {
    const { code, roomId, members } = await roomOf('Fay', 'Gus');
    const [fay, gus] = members as [Member, Member];
    expect(await t.db.select().from(roomVisits).where(eq(roomVisits.userId, gus.id))).toHaveLength(1);

    // A guest can't take anyone out.
    gus.send('kick', { playerId: fay.id, kind: 'kick' });
    expect(await gus.refused()).toBe('notOwner');
    // Never the owner.
    fay.send('kick', { playerId: fay.id, kind: 'ban' });
    expect(await fay.refused()).toBe('badCommand');

    fay.send('kick', { playerId: gus.id, kind: 'kick' });
    expect(await gus.closed()).toBe('kicked');
    await fay.stateWhere((s) => s.members.length === 1, 'Gus out');
    const [row] = await t.db.select().from(roomBans).where(eq(roomBans.roomId, roomId));
    expect(row).toMatchObject({ userId: gus.id, kind: 'kick', via: 'code' });
    expect(row!.until!.getTime() - row!.createdAt.getTime()).toBe(24 * 60 * MIN);
    expect(await t.db.select().from(roomVisits).where(eq(roomVisits.userId, gus.id))).toEqual([]);
    expect(await refusal('Gus', ROOMS_PATHS.codeJoin, { code })).toEqual([404, NOT_OPEN]);

    // "חסומים": the owner's list; lifting lets him in by code again.
    const bans = await send<RoomBansResponse>('GET', 'Fay', ROOMS_PATHS.mineBans);
    expect(bans.body).toMatchObject({ banCount: 0, maxBans: 100 });
    expect(bans.body.bans).toEqual([
      expect.objectContaining({ playerId: gus.id, kind: 'kick', name: 'Gus_Pal' }),
    ]);
    expect((await send('DELETE', 'Fay', roomBanPath(gus.id))).status).toBe(204);
    expect((await send('DELETE', 'Fay', roomBanPath(gus.id))).status).toBe(204);
    const gus2 = await Member.enter('Gus', await byCode('Gus', code));

    // A ban: for good; the owner's list counts it.
    fay.send('kick', { playerId: gus.id, kind: 'ban' });
    expect(await gus2.closed()).toBe('kicked');
    expect((await send<RoomBansResponse>('GET', 'Fay', ROOMS_PATHS.mineBans)).body).toMatchObject({
      banCount: 1,
      bans: [expect.objectContaining({ kind: 'ban', until: null })],
    });
    expect((await refusal('Gus', ROOMS_PATHS.codeJoin, { code }))[0]).toBe(404);
    // Someone who left this session ("היו כאן במפגש הזה"): a kick from left[].
    const hal = await Member.enter('Hal', await byCode('Hal', code));
    await hal.leaveRoom();
    const left = await fay.stateWhere(
      (s) => (s.left ?? []).some((l) => l.id === idOf('Hal')),
      'Hal in left[]',
    );
    expect(left.left?.[0]).toEqual({ id: idOf('Hal'), name: 'Hal_Pal', avatarId: 'noam' });
    fay.send('kick', { playerId: idOf('Hal'), kind: 'kick' });
    await until(
      async () =>
        (
          await t.db
            .select()
            .from(roomBans)
            .where(eq(roomBans.userId, idOf('Hal')))
        )[0],
      'Hal kicked from left[]',
    );
    expect((await refusal('Hal', ROOMS_PATHS.codeJoin, { code }))[0]).toBe(404);

    // A kick ends after 24 hours (the clock moved on; nothing else changed).
    skew = 24 * 60 * MIN + MIN;
    const halAgain = await Member.enter('Hal', await byCode('Hal', code));
    expect(halAgain.state?.code).toBe(code);
    skew = 0;
    expect((await send('DELETE', 'Fay', roomBanPath(gus.id))).status).toBe(204);
    await leaveAll(halAgain, gus2, fay);
  });

  it('[S22] rooms I was in: in by code, out, the row (no code), back with one tap and the code shown, removed', async () => {
    const { roomId, members } = await roomOf('Ivy', 'Jo');
    const [ivy, jo] = members as [Member, Member];
    await jo.leaveRoom();
    await ivy.stateWhere((s) => s.members.length === 1, 'Jo out');

    const list = await send<VisitedRoomsResponse>('GET', 'Jo', ROOMS_PATHS.visited);
    expect(list.status).toBe(200);
    expect(list.body).toEqual({
      max: 20,
      rooms: [
        {
          roomId,
          owner: { name: 'Ivy_Pal', avatarId: 'noam', country: 'IL' },
          state: 'open',
          members: 1,
          maxMembers: 4,
          via: 'code',
          lastVisitAt: expect.any(Number),
        },
      ],
    });
    expect(JSON.stringify(list.body)).not.toContain(ivy.state!.code!);
    // The owner's own room is never in the owner's list.
    expect((await send<VisitedRoomsResponse>('GET', 'Ivy', ROOMS_PATHS.visited)).body.rooms).toEqual([]);

    // One tap: no code in the body, and the code shown inside (a `code` row).
    const back = await Member.enter('Jo', await ticket('Jo', ROOMS_PATHS.visitedJoin, { roomId }));
    expect(back.state?.code).toBe(ivy.state!.code);
    await back.leaveRoom();

    expect((await send('DELETE', 'Jo', visitedRoomPath(roomId))).status).toBe(204);
    expect((await send('DELETE', 'Jo', visitedRoomPath(roomId))).status).toBe(204);
    expect((await send<VisitedRoomsResponse>('GET', 'Jo', ROOMS_PATHS.visited)).body.rooms).toEqual([]);
    // No row: notOpen (and someone else's room id tells nothing more).
    expect(await refusal('Jo', ROOMS_PATHS.visitedJoin, { roomId })).toEqual([404, NOT_OPEN]);
    expect(await refusal('Kim', ROOMS_PATHS.visitedJoin, { roomId })).toEqual([404, NOT_OPEN]);

    // The owner gone: the row says closed, with no count.
    await byCode('Jo', ivy.state!.code!)
      .then((t) => Member.enter('Jo', t))
      .then((m) => m.leaveRoom());
    await ivy.leaveRoom();
    const closed = await send<VisitedRoomsResponse>('GET', 'Jo', ROOMS_PATHS.visited);
    expect(closed.body.rooms[0]).toMatchObject({ roomId, state: 'closed', members: null });
  });

  it('[S19][S32] one answer (notOpen) for everything closed to the caller; the visited state per viewer', async () => {
    // A closed room: Kim's, made and left.
    const kimRoom = await roomOf('Kim');
    await leaveAll(...kimRoom.members);
    const answers: [string, [number, RoomsError]][] = [];
    answers.push(['no such code', await refusal('Lea', ROOMS_PATHS.codeJoin, { code: 'WX23WX' })]);
    answers.push(['a closed room', await refusal('Lea', ROOMS_PATHS.codeJoin, { code: kimRoom.code })]);

    // Max's room: locked, a kick, a ban, a block by someone inside.
    const { code, roomId, members } = await roomOf('Max', 'Ned', 'Oz');
    const [max, ned, oz] = members as [Member, Member, Member];
    // Lea was here (her visit row), and left.
    const lea = await Member.enter('Lea', await byCode('Lea', code));
    await lea.leaveRoom();

    max.send('setLocked', { locked: true });
    await ned.stateWhere((s) => s.locked, 'locked');
    answers.push(['a locked room', await refusal('Kim', ROOMS_PATHS.codeJoin, { code })]);
    max.send('setLocked', { locked: false });
    await ned.stateWhere((s) => !s.locked, 'unlocked');

    max.send('kick', { playerId: oz.id, kind: 'kick' });
    expect(await oz.closed()).toBe('kicked');
    answers.push(['a kick', await refusal('Oz', ROOMS_PATHS.codeJoin, { code })]);
    max.send('kick', { playerId: oz.id, kind: 'ban' });
    await until(
      async () =>
        (
          await t.db
            .select()
            .from(roomBans)
            .where(and(eq(roomBans.userId, oz.id), eq(roomBans.kind, 'ban')))
        )[0],
      'the ban',
    );
    answers.push(['a ban', await refusal('Oz', ROOMS_PATHS.codeJoin, { code })]);

    // Ned, inside, blocks Lea game-wide: she gets the same answer, and her row says closed.
    expect((await send('POST', 'Ned', MODERATION_PATHS.blocks, { playerId: idOf('Lea') })).status).toBe(201);
    answers.push(['a block by someone inside', await refusal('Lea', ROOMS_PATHS.codeJoin, { code })]);
    answers.push(['a block, by the row', await refusal('Lea', ROOMS_PATHS.visitedJoin, { roomId })]);
    const leaList = await send<VisitedRoomsResponse>('GET', 'Lea', ROOMS_PATHS.visited);
    expect(leaList.body.rooms.find((r) => r.roomId === roomId)).toMatchObject({
      state: 'closed',
      members: null,
    });

    for (const [what, answer] of answers) expect({ what, answer }).toEqual({ what, answer: [404, NOT_OPEN] });

    // The other way: Jo blocks Ned (inside). Jo's row shows the real state, and the entry says cantJoin.
    const jo = await Member.enter('Jo', await byCode('Jo', code));
    await jo.leaveRoom();
    expect((await send('POST', 'Jo', MODERATION_PATHS.blocks, { playerId: ned.id })).status).toBe(201);
    const joList = await send<VisitedRoomsResponse>('GET', 'Jo', ROOMS_PATHS.visited);
    expect(joList.body.rooms.find((r) => r.roomId === roomId)).toMatchObject({ state: 'open', members: 2 });
    expect(await refusal('Jo', ROOMS_PATHS.visitedJoin, { roomId })).toEqual([
      403,
      expect.objectContaining({ error: 'cantJoin', rooms: true }),
    ]);
    expect((await refusal('Jo', ROOMS_PATHS.codeJoin, { code }))[1].error).toBe('cantJoin');

    // A block between two members inside: the blocked one is out, told only "removed".
    const kim = await Member.enter('Kim', await byCode('Kim', code));
    expect((await send('POST', 'Kim', MODERATION_PATHS.blocks, { playerId: ned.id })).status).toBe(201);
    expect(await ned.closed()).toBe('removed');
    await leaveAll(kim, max);
  });

  it('[S31] back: a held seat after 20 minutes (the ticket expired), locked and full; a ticket not mine; kicked while away', async () => {
    const { code, roomId, members } = await roomOf('Ana', 'Ben', 'Cy', 'Dan');
    const [ana, ben] = members as [Member, Member];
    const ticketOfBen = ben.state!.back;
    // A lost connection: Ben is away, his place held.
    void ben.room.leave(false);
    await ana.stateWhere((s) => s.members.find((m) => m.id === ben.id)?.presence === 'away', 'Ben away');
    ana.send('setLocked', { locked: true });
    await ana.stateWhere((s) => s.locked, 'locked');
    // Full (4 of 4) and locked: a newcomer can't; Ben, 20 minutes later (his 10-minute ticket ran out), can.
    expect((await refusal('Eve', ROOMS_PATHS.codeJoin, { code }))[0]).toBe(404);
    skew = 20 * MIN;
    const benBack = await Member.enter(
      'Ben',
      await ticket('Ben', ROOMS_PATHS.back, { roomId, back: ticketOfBen }),
    );
    expect(benBack.state?.members.map((m) => m.id)).toEqual(members.map((m) => m.id));
    expect(benBack.state?.code).toBe(code);
    skew = 0;

    // Someone else's ticket, or this one for another room: notOpen.
    expect(await refusal('Eve', ROOMS_PATHS.back, { roomId, back: benBack.state!.back })).toEqual([
      404,
      NOT_OPEN,
    ]);
    const other = await roomOf('Fay');
    expect(
      await refusal('Ben', ROOMS_PATHS.back, { roomId: other.roomId, back: benBack.state!.back }),
    ).toEqual([404, NOT_OPEN]);
    await leaveAll(...other.members);

    // Taken out while away: `kicked` from back in this session; after it closes, notOpen.
    void benBack.room.leave(false);
    await ana.stateWhere(
      (s) => s.members.find((m) => m.id === ben.id)?.presence === 'away',
      'Ben away again',
    );
    ana.send('kick', { playerId: ben.id, kind: 'kick' });
    await ana.stateWhere((s) => !s.members.some((m) => m.id === ben.id), 'Ben out');
    expect(await refusal('Ben', ROOMS_PATHS.back, { roomId })).toEqual([
      403,
      expect.objectContaining({ error: 'kicked', rooms: true }),
    ]);
    const ticketOfCy = members[2]!.state!.back;
    await leaveAll(...members.slice(2), ana);
    expect(await refusal('Ben', ROOMS_PATHS.back, { roomId })).toEqual([404, NOT_OPEN]);
    expect((await send('DELETE', 'Ana', roomBanPath(ben.id))).status).toBe(204);

    // The owner closed the room (not a server update), reopens and locks it: a ticket of the earlier session
    // brings no one back, whether its holder was taken out or left on purpose (only a server update's does).
    const reopened = await Member.enter('Ana', await enterMine('Ana'));
    reopened.send('setLocked', { locked: true });
    await reopened.stateWhere((s) => s.locked, 'locked again');
    expect(await refusal('Ben', ROOMS_PATHS.back, { roomId, back: ticketOfBen })).toEqual([404, NOT_OPEN]);
    expect(await refusal('Cy', ROOMS_PATHS.back, { roomId, back: ticketOfCy })).toEqual([404, NOT_OPEN]);
    expect(reopened.state?.members.map((m) => m.id)).toEqual([ana.id]);
    await leaveAll(reopened);
  });

  it('[S12] one place per account: room against room, and against the ranked queue; nothing freed without leaveRoom', async () => {
    const eveRoom = await roomOf('Eve', 'Fay');
    const gusRoom = await roomOf('Gus');
    // Eve owns a room with a guest in it: Gus's room asks first.
    const [status, body] = await refusal('Eve', ROOMS_PATHS.codeJoin, { code: gusRoom.code });
    expect(status).toBe(409);
    expect(body).toMatchObject({
      error: 'inRoom',
      rooms: true,
      place: { kind: 'room', role: 'owner', guests: 1 },
      target: { name: 'Gus_Pal' },
    });
    // Nothing was freed.
    expect(eveRoom.members[1]!.state?.members).toHaveLength(2);
    // With leaveRoom: Eve's room closes (Fay is told), and Eve is in Gus's.
    const eve = await Member.enter('Eve', await byCode('Eve', gusRoom.code, { leaveRoom: true }));
    expect(await eveRoom.members[1]!.closed()).toBe('closed');
    expect(eve.state?.ownerId).toBe(idOf('Gus'));

    // The ranked queue: Eve (a guest) is refused inRoom, then leaves the room for it.
    const queue = sdk('Eve');
    const refused = await queue.joinOrCreate(MATCHMAKING_ROOM_NAME, { queueKey: 'fast-2p' }).then(
      () => null,
      (e: unknown) => e as { message?: string },
    );
    expect(refused?.message).toMatch(/^inRoom: this account is in a room \(guest, 0 guests\)/);
    const searching = await queue.joinOrCreate(MATCHMAKING_ROOM_NAME, {
      queueKey: 'fast-2p',
      leaveRoom: true,
    });
    let searchOver = false;
    searching.onLeave(() => {
      searchOver = true;
    });
    await gusRoom.members[0]!.stateWhere((s) => s.members.length === 1, 'Eve out of the room');
    // In the queue: a room entry asks first (place: queue), then takes her out of it.
    expect((await refusal('Eve', ROOMS_PATHS.codeJoin, { code: gusRoom.code }))[1]).toMatchObject({
      error: 'inRoom',
      place: { kind: 'queue' },
    });
    const eveAgain = await Member.enter('Eve', await byCode('Eve', gusRoom.code, { leaveRoom: true }));
    await until(() => Promise.resolve(searchOver ? true : null), 'the search to end');
    await leaveAll(eveAgain, ...gusRoom.members);

    // Two entries within a ticket's life (two devices, a retry): both answered, but the place is taken when a
    // connection comes in, so the later connection is refused and its seat freed.
    const a = await roomOf('Ivy');
    const b = await roomOf('Jo');
    const toA = await byCode('Fay', a.code);
    const toB = await byCode('Fay', b.code);
    const fay = await Member.enter('Fay', toA);
    await expect(sdk('Fay').consumeSeatReservation(toB.reservation)).rejects.toThrow(/inRoom/);
    expect(b.members[0]!.state?.members).toHaveLength(1);
    expect(fay.state?.members.map((m) => m.id)).toEqual([idOf('Ivy'), idOf('Fay')]);
    await fay.leaveRoom();
    // The ranked queue in that window: the room's connection is refused too.
    const toBAgain = await byCode('Fay', b.code);
    const search = await sdk('Fay').joinOrCreate(MATCHMAKING_ROOM_NAME, { queueKey: 'fast-2p' });
    await expect(sdk('Fay').consumeSeatReservation(toBAgain.reservation)).rejects.toThrow(/inRoom/);
    await search.leave();
    // Out of the queue: the room takes Fay again.
    const fayInB = await Member.enter(
      'Fay',
      await until(() => byCode('Fay', b.code).catch(() => null), 'an entry once out of the queue'),
    );
    expect(fayInB.state?.ownerId).toBe(idOf('Jo'));
    await leaveAll(fayInB, ...a.members, ...b.members);
  });

  it('[S24] suspension: at the door, and in a room game (the guest finishes, then goes; the owner: closing for good)', async () => {
    const { members } = await roomOf('Kim', 'Lea', 'Max');
    const [kim, lea, max] = members as [Member, Member, Member];
    lea.send('setReady', { ready: true });
    max.send('setReady', { ready: true });
    await kim.stateWhere((s) => s.members.every((m) => m.ready), 'all lit');
    kim.send('start');
    const [pk, pl, pm] = await Promise.all([kim.play(), lea.play(), max.play()]);
    await kim.stateWhere((s) => s.phase === 'playing', 'playing');
    await pk.event('gameStarted');

    const suspend = (name: string) =>
      fetch(`${url}${ADMIN_API_PREFIX}/users/${idOf(name)}/suspend`, {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json', connection: 'close' },
        body: '{}',
      });
    // A guest in the game: still in it, out at gameOver.
    expect((await suspend('Max')).status).toBe(200);
    // The owner in the game: the room closes at its end, whatever comes.
    expect((await suspend('Kim')).status).toBe(200);
    expect(await kim.closed()).toBe('closed');
    await lea.stateWhere((s) => s.closing, 'closing');
    // The suspended guest is still at the table, in the game, until gameOver.
    expect(lea.memberOf('Max')?.presence).toBe('inGame');
    expect(max.of('roomClosed')).toEqual([]);
    expect(max.left).toBeNull();
    expect((await refusal('Kim', ROOMS_PATHS.mineEnter, {}))[1].error).toBe('suspended');

    await pk.finish();
    await Promise.all([pl.event('gameOver'), pm.event('gameOver')]);
    expect(await max.closed()).toBe('closed');
    expect(await lea.closed()).toBe('closed');
    for (const name of ['Kim', 'Max'])
      await t.db
        .update(users)
        .set({ suspendedAt: null })
        .where(eq(users.id, idOf(name)));
    await Promise.all([pk, pl, pm].map((p) => p.room.leave().catch(() => undefined)));
  });

  it('[S23] account deletion: an owner (the room goes, its code retires) and a guest (its rows go); games stay', async () => {
    // Oz is in Ana's list of bans, and in "rooms I was in" of Ana's room.
    const ana = await roomOf('Ana', 'Oz');
    ana.members[0]!.send('kick', { playerId: idOf('Oz'), kind: 'ban' });
    await until(
      async () =>
        (
          await t.db
            .select()
            .from(roomBans)
            .where(and(eq(roomBans.userId, idOf('Oz')), eq(roomBans.roomId, ana.roomId)))
        )[0],
      'the ban in Ana’s room',
    );
    await leaveAll(...ana.members);
    await t.db
      .insert(roomVisits)
      .values({ userId: idOf('Oz'), roomId: ana.roomId, via: 'code', lastVisitAt: new Date() });
    const { code, roomId, members } = await roomOf('Ned', 'Oz');
    const [ned, oz] = members as [Member, Member];
    // A game in the room, stored with its room_id.
    oz.send('setReady', { ready: true });
    await ned.stateWhere((s) => s.members.every((m) => m.ready), 'both lamps lit');
    ned.send('start');
    const [pn, po] = await Promise.all([ned.play(), oz.play()]);
    await Promise.all([pn.finish(), po.event('gameOver')]);
    await ned.stateWhere((s) => s.phase === 'waiting', 'waiting again');
    const [played] = await until(async () => {
      const rows = await t.db
        .select()
        .from(games)
        .where(and(eq(games.roomId, roomId), isNotNull(games.endedAt)));
      return rows.length === 1 ? rows : null;
    }, 'the room game, stored');
    await Promise.all([pn, po].map((p) => p.room.leave().catch(() => undefined)));

    // The owner deletes the account: the guest is told "closed"; the room, its rows and its code go.
    const fresh = await tokens.sign(
      { uid: 'fb-Ned', email: 'ned@example.com', emailVerified: true },
      Date.now(),
    );
    const del = await call(url, 'DELETE', ACCOUNT_PATHS.me, {
      token: fresh,
      headers: { connection: 'close' },
    });
    expect(del.status).toBe(204);
    expect(await oz.closed()).toBe('closed');
    await ned.until(() => ned.left !== null, 'the owner out');
    expect(await t.db.select().from(rooms).where(eq(rooms.id, roomId))).toEqual([]);
    expect(await t.db.select().from(roomSessions).where(eq(roomSessions.roomId, roomId))).toEqual([]);
    expect(await t.db.select().from(roomCodesRetired).where(eq(roomCodesRetired.code, code))).toEqual([
      { code, retiredAt: expect.any(Date), reason: 'deleted' },
    ]);
    expect(await refusal('Oz', ROOMS_PATHS.codeJoin, { code })).toEqual([404, NOT_OPEN]);
    // The game stays (both players' history), no longer linked to the room that is gone.
    expect(await t.db.select().from(games).where(eq(games.id, played!.id))).toEqual([
      expect.objectContaining({ id: played!.id, roomId: null, endedAt: expect.any(Date) }),
    ]);

    // The guest deletes: its ban and visit rows go, in others' rooms too.
    const ozToken = await tokens.sign(
      { uid: 'fb-Oz', email: 'oz@example.com', emailVerified: true },
      Date.now(),
    );
    expect(
      (await call(url, 'DELETE', ACCOUNT_PATHS.me, { token: ozToken, headers: { connection: 'close' } }))
        .status,
    ).toBe(204);
    expect(
      await t.db
        .select()
        .from(roomBans)
        .where(eq(roomBans.userId, idOf('Oz'))),
    ).toEqual([]);
    expect(
      await t.db
        .select()
        .from(roomVisits)
        .where(eq(roomVisits.userId, idOf('Oz'))),
    ).toEqual([]);
  });

  it('logged nothing unexpected', () => {
    expect(log.errors).toEqual([]);
  });
});
