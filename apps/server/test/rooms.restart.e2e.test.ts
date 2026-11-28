/**
 * The permanent rooms across a server update, and the rooms' connection budget (docs/05-ROOMS-SPEC.md v0.4 §15,
 * §16.7; 19.5 S14, S25, S28): two server processes in a row on one database (the second one as the update
 * brings it up), with the same ROOMS_BACK_SECRET.
 *
 * - [S25] An update: every session is told `serverRestart` and closes (its row says so); the rooms stay. The owner
 *   opens the room again, and a guest comes back with the return ticket of the earlier session; for 90 s the
 *   guests' seats are kept for such tickets (a newcomer gets roomFull meanwhile).
 * - [S14][S28] The budget (each member counts as 2 connections): a new entry past it gets 503 roomsBusy; a held
 *   seat comes back, a game starts, and the ranked queue takes a search, budget or not.
 *
 * Its own file: Colyseus's matchmaker is one per process (one per Jest worker).
 */
import type { AddressInfo } from 'node:net';

import { Client, type Room as SdkRoom } from '@colyseus/sdk';
import {
  ACCOUNT_PATHS,
  MATCHMAKING_ROOM_NAME,
  type Me,
  ROOM_SERVER_MESSAGE_TYPES,
  type RoomsError,
  type RoomServerMessage,
  type RoomStateMessage,
  type RoomTicket,
  ROOMS_PATHS,
} from '@sudoku-fight/protocol';
import { eq } from 'drizzle-orm';

import { createAppServer } from '../src/app';
import { roomSessions } from '../src/db/schema';
import { DEFAULT_ROOMS_LIMITS } from '../src/roomsPermanent/rules';
import { createTestDb, NEARLY_DONE, quietLog, testConfig, testPuzzles, type TestDb } from '../src/testing';
import { call, fighter } from '../src/testing/accounts';
import { addPuzzles } from '../src/testing/ranked';
import { testTokens, type TestTokens } from '../src/testing/tokens';

const SECRET = 'rooms-back-secret-for-the-restart-test-0123456789';
const NAMES = ['Ana', 'Ben', 'Cy', 'Dan', 'Eve'];

let t: TestDb;
let tokens: TestTokens;
let server: ReturnType<typeof createAppServer>;
let url = '';
const log = quietLog();
const accounts = new Map<string, { token: string; me: Me }>();

/** A server on the test database: the same secret each time; `budget` connections for the rooms. */
async function start(budget: number): Promise<void> {
  server = createAppServer({
    gracefullyShutdown: false,
    config: testConfig({
      nodeEnv: 'production',
      rooms: { backSecret: SECRET, limits: DEFAULT_ROOMS_LIMITS, maxConnections: budget },
    }),
    db: t,
    tokens: tokens.verifier(Date.now, { devTokens: false }),
    game: { puzzles: testPuzzles, log, closeAfterGameMs: 400 },
    rooms: { countdownMs: 150, gameJoinMs: 3000 },
  });
  await server.listen(0);
  url = `http://127.0.0.1:${(server.transport.server!.address() as AddressInfo).port}`;
}

async function stop(): Promise<void> {
  await server.gracefullyShutdown(false);
  server.transport.server?.closeAllConnections();
}

beforeAll(async () => {
  t = await createTestDb();
  await addPuzzles(t.db, [{ ...NEARLY_DONE, id: 'nearly-done-normal' }], { gameType: 'normal' });
  tokens = await testTokens();
  await start(400);
  for (const name of NAMES) {
    const token = await tokens.sign(
      { uid: `fb-${name}`, email: `${name.toLowerCase()}@example.com`, emailVerified: true },
      Date.now(),
    );
    const res = await call<Me>(url, 'POST', ACCOUNT_PATHS.users, {
      token,
      body: fighter({ displayName: `${name}_Up`, avatarId: 'noam', country: 'IL' }),
      headers: { connection: 'close' },
    });
    expect(res.status).toBe(201);
    accounts.set(name, { token, me: res.body });
  }
}, 60_000);

afterAll(async () => {
  await stop();
  await t.close();
  await new Promise((r) => setTimeout(r, 1100));
});

const idOf = (name: string) => accounts.get(name)!.me.id;

function sdk(name: string): Client {
  const client = new Client(url);
  client.auth.token = accounts.get(name)!.token;
  return client;
}

const post = <T>(name: string, path: string, body: unknown) =>
  call<T>(url, 'POST', path, { token: accounts.get(name)!.token, body, headers: { connection: 'close' } });

async function ticket(name: string, path: string, body: object = {}): Promise<RoomTicket> {
  const res = await post<RoomTicket>(name, path, body);
  if (res.status !== 200) throw new Error(`${path} as ${name}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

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
    const m = new Member(await sdk(name).consumeSeatReservation(t.reservation), name);
    await m.until(() => m.state, 'roomState');
    return m;
  }

  get state(): RoomStateMessage | undefined {
    return this.messages.filter((m): m is RoomStateMessage => m.type === 'roomState').at(-1);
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

  private notify(): void {
    for (const w of [...this.waiters]) w();
  }
}

describe('a server update, and the connection budget', () => {
  it('[S25] the sessions close with serverRestart; the rooms stay; back with the ticket; seats kept 90 s; [S14][S28] the budget', async () => {
    const ana = await Member.enter('Ana', await ticket('Ana', ROOMS_PATHS.mineEnter));
    const code = ana.state!.code!;
    const roomId = ana.state!.roomId;
    const ben = await Member.enter('Ben', await ticket('Ben', ROOMS_PATHS.codeJoin, { code }));
    await ana.until(() => ana.state!.members.length === 2, 'Ben in');
    const benTicket = ben.state!.back;

    // The update: everyone is told, and the session's row says why it closed.
    await stop();
    for (const m of [ana, ben])
      expect(await m.until(() => m.messages.find((x) => x.type === 'roomClosed'), 'roomClosed')).toEqual({
        type: 'roomClosed',
        reason: 'serverRestart',
      });
    const [closed] = await t.db.select().from(roomSessions).where(eq(roomSessions.roomId, roomId));
    expect(closed).toMatchObject({ closeReason: 'serverRestart', peakMembers: 2 });

    // The new process: budget for three members (each counts as two).
    await start(6);
    // A guest's way back before the owner opened it again: nothing open.
    expect((await post<RoomsError>('Ben', ROOMS_PATHS.back, { roomId, back: benTicket })).status).toBe(404);
    const ana2 = await Member.enter('Ana', await ticket('Ana', ROOMS_PATHS.mineEnter));
    expect(ana2.state?.code).toBe(code);
    // Ben comes back with the ticket of the earlier session, to the room he was in (code shown: via code).
    const ben2 = await Member.enter(
      'Ben',
      await ticket('Ben', ROOMS_PATHS.back, { roomId, back: benTicket }),
    );
    expect(ben2.state?.code).toBe(code);
    expect(ben2.state?.members.map((m) => m.id)).toEqual([idOf('Ana'), idOf('Ben')]);
    // For 90 s the other guests' seats wait for their tickets: a newcomer finds the room full.
    const full = await post<RoomsError>('Cy', ROOMS_PATHS.codeJoin, { code });
    expect([full.status, full.body.error]).toEqual([409, 'roomFull']);

    // [S14] The budget: Dan opens his room (6 of 6); Eve's new room would pass it.
    const dan = await Member.enter('Dan', await ticket('Dan', ROOMS_PATHS.mineEnter));
    const busy = await post<RoomsError>('Eve', ROOMS_PATHS.mineEnter, {});
    expect([busy.status, busy.body.error, busy.body.rooms]).toEqual([503, 'roomsBusy', true]);
    // A held seat is a return, never refused for the budget.
    const benBack = ben2.state!.back;
    void ben2.room.leave(false);
    await ana2.until(
      () => ana2.state!.members.find((m) => m.id === idOf('Ben'))?.presence === 'away',
      'Ben away',
    );
    const ben3 = await Member.enter('Ben', await ticket('Ben', ROOMS_PATHS.back, { roomId, back: benBack }));
    // [S28] A game starts, budget or not.
    ben3.room.send('setReady', { ready: true });
    await ana2.until(() => ana2.state!.members.every((m) => m.ready), 'both lit');
    ana2.room.send('start');
    await ben3.until(() => ben3.messages.find((m) => m.type === 'gameTicket'), 'a gameTicket');
    // [S28] The ranked queue takes a search: the rooms' budget is never the queue's.
    const search = await sdk('Eve').joinOrCreate(MATCHMAKING_ROOM_NAME, { queueKey: 'normal-2p' });
    await search.leave();

    for (const m of [ana2, ben3, dan]) {
      m.room.send('leave');
      await m.until(() => m.left !== null, 'out');
    }
  }, 30_000);

  it('[S39] after "החלף קוד", a guest by the old code comes back from a server update still without the code', async () => {
    await stop();
    await start(400);
    const cy = await Member.enter('Cy', await ticket('Cy', ROOMS_PATHS.mineEnter));
    const roomId = cy.state!.roomId;
    const ben = await Member.enter(
      'Ben',
      await ticket('Ben', ROOMS_PATHS.codeJoin, { code: cy.state!.code! }),
    );
    const rotated = await post<{ room: { code: string } }>('Cy', ROOMS_PATHS.mineCode, {});
    expect(rotated.status).toBe(200);
    const fresh = rotated.body.room.code;
    await ben.until(() => ben.state?.codeRotated === true, 'codeRotated');
    // Eve comes in with the new code.
    const eve = await Member.enter('Eve', await ticket('Eve', ROOMS_PATHS.codeJoin, { code: fresh }));
    expect(eve.state?.code).toBe(fresh);
    await cy.until(() => cy.state!.members.length === 3, 'everyone in');
    const [benTicket, eveTicket] = [ben.state!.back, eve.state!.back];

    // The update.
    await stop();
    await start(400);
    const cy2 = await Member.enter('Cy', await ticket('Cy', ROOMS_PATHS.mineEnter));
    expect(cy2.state?.code).toBe(fresh);
    const ben2 = await Member.enter(
      'Ben',
      await ticket('Ben', ROOMS_PATHS.back, { roomId, back: benTicket }),
    );
    expect([ben2.state?.code, ben2.state?.codeRotated]).toEqual([undefined, true]);
    const eve2 = await Member.enter(
      'Eve',
      await ticket('Eve', ROOMS_PATHS.back, { roomId, back: eveTicket }),
    );
    expect([eve2.state?.code, eve2.state?.codeRotated]).toEqual([fresh, undefined]);
    for (const m of [ben2, eve2, cy2]) {
      m.room.send('leave');
      await m.until(() => m.left !== null, 'out');
    }
  }, 30_000);

  it('logged nothing unexpected', () => {
    expect(log.errors).toEqual([]);
  });
});
