/**
 * The permanent rooms of phase A1 end to end across the lanes [M14] (docs/05-ROOMS-SPEC.md v0.4 §16.3, §16.4א,
 * 19.5): the app's own rooms code (apps/mobile/src/net/rooms.ts, the HTTP routes; net/remoteRoomHost.ts, the
 * RoomHost the screens talk to; RemoteGameHost and OnlineSession for the room's game, kind 'room'; pure
 * TypeScript, the very code the phone runs; only the React Native wiring, the store and the screens are left out)
 * against the real server in production (Colyseus + Express + an in-memory PGlite, one port, real accounts with
 * Firebase-style tokens). Each side has its own tests (rooms.e2e on the server, remoteRoomHost.test against a fake
 * server in the app); this one checks that they agree: paths, bodies, statuses, the message names and shapes the
 * app's readers accept, and the error codes.
 *
 * - "כנס לחדר": my room and its code; GET /v1/rooms/mine.
 * - "הצטרף עם קוד" with the code as a person types it; who sees the code [R43]; "מוכן" [R71]; a guest's start
 *   refused; the game type; "התחל משחק"; a whole game through `roomGame`, never rated, in the history; back at
 *   the table after it, with the lamps as 9.2 says.
 * - A dropped connection: "החיבור אבד…", and back by POST /v1/rooms/back into the held seat.
 * - One place per account [S12]: `inRoom` with the place, then `leaveRoom`.
 * - "חדרים שהייתי בהם": the row, a return in one tap, its removal.
 * - "הוצא מהחדר": `kicked`, the way back refused, the row gone; "חסומים" and "בטל".
 * - The analytics on the way (generation 4) all pass the server's own check of POST /v1/events, and never carry a
 *   code or an id.
 * - The fake client's room mode (`npm run fake-client -- --room <code>`, the QA catalog's extra player) at an
 *   app's table: in by the code, its lamp on, the owner's game, out of the room after it.
 * - A2 [M21]: "סגנון החדר" reaching a guest; "החלף קוד": the guest in by the old code keeps the seat without a
 *   code ("הקוד הוחלף"), the old code answers as one that does not exist, the new one lets a third in.
 * - B, the public rooms [M33] (stage 20; the server's switch on here): the owner opens the room to the public with
 *   updateMine; a second account finds it in the list and joins from it, and never sees the code; the owner sees
 *   it came from the list (`via: 'list'`); the owner goes private and the guest still has no code; the rating gate
 *   refused round trip (a gated card, then gateRefused with its refusal).
 *
 * Its own file: Colyseus's matchmaker is one per process (one per Jest worker).
 */
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import { Client, type Room as SdkRoom } from '@colyseus/sdk';
import type { Digit } from '@sudoku-fight/engine';
import {
  ACCOUNT_PATHS,
  formatRoomCode,
  isRoomCode,
  type MatchSeatReservation,
  type Me,
  ROOM_GAME_NAME,
  ROOM_LOBBY_NAME,
  type RoomHostEvent,
  type RoomView,
} from '@sudoku-fight/protocol';

// The app's code (pure TypeScript, no React Native): what the phone runs.
import { OnlineSession } from '../../mobile/src/game/onlineSession';
import { createOnlineClient } from '../../mobile/src/net/onlineClient';
import { type AppStateLike, RemoteGameHost } from '../../mobile/src/net/remoteGameHost';
import { type RoomConnection, RemoteRoomHost } from '../../mobile/src/net/remoteRoomHost';
import { createRoomsHttp } from '../../mobile/src/net/rooms';
import { createHistoryApi } from '../../mobile/src/screens/history/historyApi';
import { eq } from 'drizzle-orm';

import { createAppServer } from '../src/app';
import { users, xp } from '../src/db/schema';
import { dbRoomsPublicSwitchStore, RoomsPublicSwitch } from '../src/roomsPermanent/publicSwitch';
import { DEFAULT_ROOMS_LIMITS, type RoomsLimits } from '../src/roomsPermanent/rules';
import { parseBatch } from '../src/telemetry/schema';
import { createTestDb, NEARLY_DONE, quietLog, testConfig, testPuzzles, type TestDb } from '../src/testing';
import { call, fighter } from '../src/testing/accounts';
import { FakeClient, solveGivens } from '../src/testing/fakeClient';
import { addPuzzles } from '../src/testing/ranked';
import { testTokens } from '../src/testing/tokens';

const COUNTDOWN_MS = 200;

let t: TestDb;
let server: ReturnType<typeof createAppServer>;
let httpUrl = '';
let wsUrl = '';
const log = quietLog();

interface Account {
  token: string;
  me: Me;
}
const accounts = new Map<string, Account>();

beforeAll(async () => {
  t = await createTestDb();
  // A room's game takes its puzzle from the ranked pool: a game four moves from the end, of each type.
  for (const gameType of ['fast', 'normal', 'hard'] as const)
    await addPuzzles(t.db, [{ ...NEARLY_DONE, id: `nearly-done-${gameType}` }], { gameType });
  const tokens = await testTokens();
  server = createAppServer({
    gracefullyShutdown: false,
    config: testConfig({ nodeEnv: 'production' }),
    db: t,
    tokens: tokens.verifier(Date.now, { devTokens: false }),
    game: { puzzles: testPuzzles, log, closeAfterGameMs: 300 },
    // Many entries from one address in a minute: the limits of §8.7 have their own tests (S15).
    rooms: {
      countdownMs: COUNTDOWN_MS,
      gameJoinMs: 5000,
      limits: Object.fromEntries(
        Object.entries(DEFAULT_ROOMS_LIMITS).map(([k, rule]) => [k, { ...rule, limit: 10_000 }]),
      ) as unknown as RoomsLimits,
      floodLimit: { limit: 10_000, windowMs: 60_000 },
      // Phase B [M33]: the public rooms on (off by default; the A1/A2 rooms stay private either way).
      publicSwitch: new RoomsPublicSwitch({
        defaultOn: true,
        store: dbRoomsPublicSwitchStore(t.db),
        now: Date.now,
        log,
      }),
    },
  });
  await server.listen(0);
  const port = (server.transport.server!.address() as AddressInfo).port;
  httpUrl = `http://127.0.0.1:${port}`;
  wsUrl = `ws://127.0.0.1:${port}`;
  for (const name of ['Ana', 'Ben', 'Cy', 'Dan']) {
    const token = await tokens.sign(
      { uid: `fb-${name}`, email: `${name.toLowerCase()}@example.com`, emailVerified: true },
      Date.now(),
    );
    const res = await call<Me>(httpUrl, 'POST', ACCOUNT_PATHS.users, {
      token,
      body: fighter({ displayName: `${name}_Pal`, avatarId: 'noam', country: 'IL' }),
      headers: { connection: 'close' },
    });
    expect(res.status).toBe(201);
    accounts.set(name, { token, me: res.body });
    // Phase B's conditions (rooms spec 4): level 3 to open to the public, an account a day old for the list.
    await t.db.insert(xp).values({ userId: res.body.id, xp: 700, level: 1 });
    await t.db
      .update(users)
      .set({ createdAt: new Date(Date.now() - 2 * 86_400_000) })
      .where(eq(users.id, res.body.id));
  }
}, 30_000);

const phones = new Set<Phone>();
afterEach(async () => {
  for (const p of phones) {
    p.online?.close();
    await p.rooms.leave();
  }
  phones.clear();
});

afterAll(async () => {
  await server.gracefullyShutdown(false);
  server.transport.server?.closeAllConnections();
  await t.close();
  // Colyseus leaves ~1 s matchmaker timers that are not unref'd; let them run out.
  await new Promise((r) => setTimeout(r, 1100));
});

// ---- the phone ------------------------------------------------------------------------------------------

interface Tracked {
  name: string;
  props: Record<string, unknown>;
}

interface Phone {
  name: string;
  me: Me;
  rooms: RemoteRoomHost;
  /** Every event RoomHost.onEvent told the screens. */
  events: RoomHostEvent[];
  /** Every analytics event the app's code sent (the room's and its game's). */
  tracked: Tracked[];
  /** The room's game, started on gameTicket as the room store starts it (gameStore.startOnline, kind 'room'). */
  online: OnlineSession | null;
  /** Drops the waiting room's connection without a word (the network went), as the SDK reports it. */
  drop(): void;
}

function fakeAppState(): AppStateLike {
  return { addEventListener: () => ({ remove: () => undefined }) };
}

/** A phone signed in as `name`: the app's rooms code wired as net/roomsDevice.ts wires it. */
function phone(name: string): Phone {
  const { token, me } = accounts.get(name)!;
  const tracked: Tracked[] = [];
  const track = (n: string, props: Record<string, unknown>) => tracked.push({ name: n, props });
  const http = createRoomsHttp({
    baseUrl: httpUrl,
    getToken: () => Promise.resolve(token),
    fetch: (target, init) => fetch(target, init),
    timeoutMs: 5000,
  });
  let lobby: SdkRoom | null = null;
  // net/roomsDevice.ts sdkRoomConnector, with the test's own SDK client.
  const connect = async (reservation: MatchSeatReservation): Promise<RoomConnection> => {
    const room = await new Client(wsUrl).consumeSeatReservation(reservation);
    room.reconnection.enabled = false;
    lobby = room;
    return {
      onMessage: (listener) => void room.onMessage('*', (type, payload) => listener(String(type), payload)),
      onLeave: (listener) => void room.onLeave((code: number) => listener(code)),
      send: (type, payload) => room.send(type, payload),
      leave: () => room.leave(true).then(() => undefined),
    };
  };
  const rooms = new RemoteRoomHost({
    http: () => http,
    connect,
    now: () => Date.now(),
    track,
    // The phone waits 0, 1, 2, 4, 8 s between tries; here a little.
    settings: { returnRetryMs: [0, 100, 200], serverUpdateWindowMs: 5000 },
    log: (line) => {
      if (process.env.FAKE_LOG) console.log(`[${name}] ${line}`);
    },
  });
  const p: Phone = {
    name,
    me,
    rooms,
    events: [],
    tracked,
    online: null,
    drop: () => void lobby?.leave(false),
  };
  rooms.onEvent((event) => {
    p.events.push(event);
    if (event.type !== 'gameTicket') return;
    // state/roomStore.ts: a gameTicket starts the room's game; the room connection stays open.
    const client = createOnlineClient({
      endpoint: wsUrl,
      identity: () => Promise.resolve({ kind: 'token', token }),
    });
    const host = new RemoteGameHost({
      client,
      clock: { now: () => Date.now() },
      scheduler: {
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      },
      appState: fakeAppState(),
      track,
    });
    p.online?.close();
    p.online = new OnlineSession({
      host,
      request: {
        kind: 'room',
        roomId: rooms.state()!.roomId,
        reservation: event.reservation,
        gameType: rooms.state()!.gameType,
      },
      track,
    });
  });
  phones.add(p);
  return p;
}

/** Waits until `find()` gives something (checked every 10 ms). */
async function until<T>(find: () => T | null | undefined | false, what: string, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const found = find();
    if (found) return found;
    if (Date.now() > end) throw new Error(`no ${what} within ${ms} ms`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

const viewWhere = (p: Phone, test: (v: RoomView) => boolean, what: string): Promise<RoomView> =>
  until(() => {
    const v = p.rooms.state();
    return v !== null && test(v) ? v : null;
  }, `${p.name}: ${what}`);

const eventOf = <T extends RoomHostEvent['type']>(p: Phone, type: T, n = 0) =>
  until(
    () => p.events.filter((e): e is Extract<RoomHostEvent, { type: T }> => e.type === type)[n],
    `${p.name}: ${type}`,
  );

const memberOf = (v: RoomView, p: Phone) => v.members.find((m) => m.id === p.me.id);

/** Plays like a person through the GameHost interface: lock an empty cell, then its answer. */
function drive(host: RemoteGameHost, everyMs = 110): () => void {
  let solution: string | null = null;
  const timer = setInterval(() => {
    if (host.online.status !== 'live' || !host.online.hasGame) return;
    const v = host.getView();
    if (v.status !== 'running') return;
    solution ??= solveGivens(host.game!.config.puzzle.givens).solution;
    const me = v.players.find((pl) => pl.id === v.me)!;
    if (me.lock) return host.place(me.lock.cell, Number(solution[me.lock.cell]) as Digit);
    if (host.pendingCell !== null) return;
    const held = new Set(v.players.flatMap((pl) => (pl.lock ? [pl.lock.cell] : [])));
    const cooling = new Set(v.cooldowns.map((c) => c.cell));
    const cell = v.grid.findIndex((d, i) => d === 0 && !held.has(i) && !cooling.has(i));
    if (cell >= 0) host.select(cell);
  }, everyMs);
  return () => clearInterval(timer);
}

/** The phone's analytics as one batch of POST /v1/events, checked by the server's own schema. */
function serverTakes(p: Phone) {
  return parseBatch(
    {
      installId: randomUUID(),
      platform: 'android',
      appVersion: '1.2.0',
      events: p.tracked.map((e) => ({ id: randomUUID(), name: e.name, props: e.props, t: Date.now() })),
    },
    Date.now(),
  );
}

const named = (p: Phone, name: string) => p.tracked.filter((e) => e.name === name).map((e) => e.props);

// ---------------------------------------------------------------------------------------------------------

describe("the app's permanent rooms on the real server (A1) [M14]", () => {
  it('enter, the code as typed, ready, start, a whole game through roomGame (unrated, in the history), back at the table', async () => {
    const ana = phone('Ana');
    const ben = phone('Ben');

    // Before the first entry: no room (Home's "החדר שלי" reads it).
    const before = await ana.rooms.myRoom();
    expect(before).toEqual({ ok: true, value: null });

    // "כנס לחדר": my room, made on the first entry; the ticket never carries the code.
    const entered = await ana.rooms.enterMine();
    if (!entered.ok) throw new Error(`enterMine: ${entered.problem.code}`);
    expect(entered.value.reservation.name).toBe(ROOM_LOBBY_NAME);
    const mine = await viewWhere(ana, (v) => v.code !== undefined, 'my room');
    const code = mine.code!;
    expect(isRoomCode(code)).toBe(true);
    expect(JSON.stringify(entered.value)).not.toContain(code);
    expect(mine).toMatchObject({
      isOwner: true,
      ownerId: ana.me.id,
      me: ana.me.id,
      phase: 'waiting',
      locked: false,
      alone: true,
      startBlock: 'notEnoughPlayers',
      minPlayers: 2,
      maxMembers: 4,
    });
    // The owner's lamp is lit by default [R71].
    expect(mine.self).toMatchObject({ role: 'owner', presence: 'here', ready: true, name: 'Ana_Pal' });
    expect(ana.rooms.current()).toMatchObject({ roomId: mine.roomId, mine: true });
    expect(JSON.stringify(ana.rooms.current())).not.toContain(code);
    expect(await ana.rooms.myRoom()).toEqual({
      ok: true,
      value: {
        code,
        gameType: mine.gameType,
        open: true,
        members: 1,
        maxMembers: 4,
        // A2: the rotations left ("החלף קוד"); no tagline until one is set.
        rotations: { left: 3, max: 3, nextAt: null },
        // Phase B (stage 20): private, no gate, automatic language; the switch is on on this server (M33's setup).
        visibility: 'private',
        gate: {},
        settledOnly: false,
        language: null,
        // The switch on here, and every account at level 3 (phase B's setup above).
        publicCheck: { ok: true, missing: null, xp: 700, needXp: 600, level: 3, needLevel: 3 },
      },
    });

    // "הצטרף עם קוד": the code as a person types it (lower case, a space in the middle).
    const typed = formatRoomCode(code).toLowerCase();
    const joined = await ben.rooms.joinByCode(typed);
    if (!joined.ok) throw new Error(`joinByCode: ${joined.problem.code}`);
    expect(joined.value.room).toMatchObject({
      roomId: mine.roomId,
      owner: { name: 'Ana_Pal', avatarId: 'noam', country: 'IL' },
      members: 2,
      maxMembers: 4,
    });
    const both = await viewWhere(ana, (v) => v.members.length === 2, 'Ben in');
    // Who came in how: in the owner's copy only [R62]; a guest's lamp is off until "אני מוכן".
    expect(memberOf(both, ben)).toMatchObject({ role: 'guest', via: 'code', ready: false, presence: 'here' });
    expect(both.startBlock).toBe('notEnoughPlayers');
    const guest = await viewWhere(ben, (v) => v.members.length === 2, 'the room');
    // A code entrant sees the code [R43]; the owner's fields are not in a guest's copy.
    expect(guest).toMatchObject({ isOwner: false, code, startBlock: 'notOwner' });
    expect(guest.left).toBeUndefined();
    expect(guest.sitOut).toBeUndefined();
    expect(guest.members.every((m) => m.via === undefined)).toBe(true);
    // Me first at the table, then the others in members order.
    expect(guest.seats.map((s) => s.id)).toEqual([ben.me.id, ana.me.id]);

    // A guest's owner command: refused, to Ben only.
    ben.rooms.send({ type: 'start' });
    expect(await eventOf(ben, 'commandRefused')).toEqual({
      type: 'commandRefused',
      command: 'start',
      reason: 'notOwner',
    });
    expect(ana.events.some((e) => e.type === 'commandRefused')).toBe(false);

    // "אני מוכן": two lamps, "התחל משחק" can be pressed.
    ben.rooms.send({ type: 'setReady', ready: true });
    const ready = await viewWhere(ana, (v) => v.lit === 2, 'two lamps');
    expect(ready.startBlock).toBeNull();

    // The game type reaches everyone.
    ana.rooms.send({ type: 'setGameType', gameType: 'fast' });
    await viewWhere(ben, (v) => v.gameType === 'fast', 'the game type');

    // "התחל משחק": a seat in roomGame for each player, the room connection stays open.
    ana.rooms.send({ type: 'start' });
    for (const p of [ana, ben])
      expect((await eventOf(p, 'gameTicket')).reservation.name).toBe(ROOM_GAME_NAME);
    await viewWhere(ben, (v) => v.phase !== 'waiting' && v.game !== undefined, 'the game on the table');
    const sessions = [ana, ben].map((p) => p.online!);
    await until(
      () => sessions.every((s) => s.host.online.hasGame && s.getView().status === 'running'),
      'the game',
      15_000,
    );
    expect(sessions.map((s) => [s.isFriends, s.roomId, s.gameType])).toEqual([
      [true, mine.roomId, 'fast'],
      [true, mine.roomId, 'fast'],
    ]);
    // Spec §21: no solution while the game runs.
    expect(sessions[0]!.host.game!.config.puzzle.solution).toBe('');
    const playing = await viewWhere(ana, (v) => v.phase === 'playing', 'playing');
    expect(playing.members.map((m) => m.presence)).toEqual(['inGame', 'inGame']);
    expect(playing.game?.players.sort()).toEqual([ana.me.id, ben.me.id].sort());
    // One game per session: a second start is refused.
    ana.rooms.send({ type: 'start' });
    expect((await eventOf(ana, 'commandRefused')).reason).toBe('gameRunning');

    const stops = sessions.map((s, i) => drive(s.host, 110 + 20 * i));
    await until(() => sessions.every((s) => s.getView().status === 'over'), 'the end', 30_000);
    stops.forEach((stop) => stop());
    const result = sessions[0]!.getView().result!;
    expect(result.reason).toBe('boardComplete');
    // Never rated (9.4).
    expect(result.ratingChanges ?? []).toEqual([]);
    for (const s of sessions) expect(s.getView().result).toEqual(result);
    await until(() => sessions.every((s) => s.online.status === 'closed'), 'the game room closing', 5000);

    // Back at the table: the room is still there, waiting; whoever played has the lamp off again, the owner's on.
    const after = await viewWhere(
      ana,
      (v) => v.phase === 'waiting' && v.members.every((m) => m.presence === 'here'),
      'back at the table',
    );
    expect(after.members.map((m) => [m.id, m.ready])).toEqual([
      [ana.me.id, true],
      [ben.me.id, false],
    ]);
    expect(ana.rooms.current()?.roomId).toBe(mine.roomId);
    expect(ben.rooms.current()?.roomId).toBe(mine.roomId);

    // The history: a game with friends, no rating.
    const history = createHistoryApi({
      baseUrl: httpUrl,
      getToken: () => Promise.resolve(accounts.get('Ben')!.token),
      fetch: (target, init) => fetch(target, init),
      timeoutMs: 5000,
    });
    const page = await history.myGames(null);
    const game = page.games.find((g) => g.id === sessions[0]!.id)!;
    expect(game).toMatchObject({ mode: 'ranked', gameType: 'fast', friends: true });
    for (const pl of game.players) expect(pl.ratingAfter ?? null).toBeNull();

    // The analytics on the way: generation 4, all taken by the server, never a code or an id.
    expect(named(ana, 'room_enter')).toEqual([{ via: 'mine', result: 'ok' }]);
    expect(named(ana, 'room_open')).toEqual([{ visibility: 'private' }]);
    expect(named(ben, 'room_enter')).toEqual([{ via: 'code', result: 'ok' }]);
    expect(named(ben, 'room_ready')).toEqual([{ on: true, waiting: false }]);
    for (const p of [ana, ben]) {
      expect(named(p, 'room_game_start')).toEqual([
        { players: expect.any(Number), members: 2, waitedSec: expect.any(Number) },
      ]);
      expect(named(p, 'game_start')).toEqual([expect.objectContaining({ mode: 'ranked', friends: true })]);
      expect(named(p, 'game_end')).toEqual([expect.objectContaining({ mode: 'ranked', friends: true })]);
      expect(serverTakes(p)).toMatchObject({ ok: true, ignored: 0 });
      const sent = JSON.stringify(p.tracked);
      for (const secret of [code, mine.roomId, ana.me.id, ben.me.id]) expect(sent).not.toContain(secret);
    }
  }, 60_000);

  it('a dropped connection: "החיבור אבד…", then back into the held seat by POST /v1/rooms/back', async () => {
    const ana = phone('Ana');
    const cy = phone('Cy');
    expect((await ana.rooms.enterMine()).ok).toBe(true);
    const { code } = await viewWhere(ana, (v) => v.code !== undefined, 'my room');
    expect((await cy.rooms.joinByCode(code!)).ok).toBe(true);
    await viewWhere(ana, (v) => v.members.length === 2, 'Cy in');
    const before = cy.rooms.current()!;

    cy.drop();
    expect(await eventOf(cy, 'connection')).toEqual({ type: 'connection', state: 'lost' });
    // The table keeps its last picture while it tries; the others see the place held, away.
    expect(cy.rooms.state()).not.toBeNull();
    // The way back: a new connection into the same seat, at the same place in members.
    expect((await eventOf(cy, 'connection', 1)).state).toBe('back');
    const back = await viewWhere(ana, (v) => memberOf(v, cy)?.presence === 'here', 'Cy back');
    expect(back.members.map((m) => m.id)).toEqual([ana.me.id, cy.me.id]);
    expect(cy.rooms.current()).toMatchObject({ roomId: before.roomId, mine: false });
    expect(named(cy, 'room_enter')).toEqual([{ via: 'code', result: 'ok' }]);
    expect(serverTakes(cy)).toMatchObject({ ok: true, ignored: 0 });
  }, 30_000);

  it('[S12] one place per account: inRoom with the place, then leaveRoom; "חדרים שהייתי בהם": the row, back in one tap, removed', async () => {
    const ana = phone('Ana');
    const dan = phone('Dan');
    expect((await ana.rooms.enterMine()).ok).toBe(true);
    const mine = await viewWhere(ana, (v) => v.code !== undefined, 'my room');
    expect((await dan.rooms.joinByCode(mine.code!)).ok).toBe(true);
    await viewWhere(ana, (v) => v.members.length === 2, 'Dan in');

    // Dan, a guest in Ana's room, enters his own: the server asks first, and nothing is freed.
    const asked = await dan.rooms.enterMine();
    expect(asked).toEqual({
      ok: false,
      problem: {
        code: 'inRoom',
        place: { kind: 'room', role: 'guest', owner: { name: 'Ana_Pal', avatarId: 'noam', country: 'IL' } },
      },
    });
    expect(dan.rooms.current()?.roomId).toBe(mine.roomId);
    expect(memberOf(ana.rooms.state()!, dan)).toBeDefined();
    // "לעבור לחדר?" yes: leaveRoom. Dan is in his own room; Ana's room lets him go.
    const moved = await dan.rooms.enterMine({ leaveRoom: true });
    expect(moved.ok).toBe(true);
    await viewWhere(dan, (v) => v.isOwner, 'his own room');
    const alone = await viewWhere(ana, (v) => v.members.length === 1, 'Dan gone');
    // "היו כאן במפגש הזה": in the owner's copy only.
    expect(alone.left?.map((l) => l.id)).toEqual([dan.me.id]);
    await dan.rooms.leave();

    // "חדרים שהייתי בהם": Ana's room, open, entered by code; never a code in the list.
    const visited = await dan.rooms.visited();
    if (!visited.ok) throw new Error(`visited: ${visited.problem.code}`);
    expect(visited.value).toEqual([
      expect.objectContaining({
        roomId: mine.roomId,
        owner: { name: 'Ana_Pal', avatarId: 'noam', country: 'IL' },
        state: 'open',
        members: 1,
        maxMembers: 4,
        via: 'code',
      }),
    ]);
    expect(JSON.stringify(visited.value)).not.toContain(mine.code);
    // "כנס": back in one tap, and he still sees the code (he came in by it).
    expect((await dan.rooms.joinVisited(mine.roomId)).ok).toBe(true);
    await viewWhere(dan, (v) => v.roomId === mine.roomId && v.code === mine.code, 'back in Ana’s room');
    await dan.rooms.leave();
    // "הסר מהרשימה".
    expect(await dan.rooms.removeVisited(mine.roomId)).toEqual({ ok: true, value: undefined });
    expect(await dan.rooms.visited()).toEqual({ ok: true, value: [] });
    expect(named(dan, 'rooms_visited')).toEqual([
      { shown: 1, open: 1 },
      { shown: 0, open: 0 },
    ]);
    expect(named(dan, 'room_enter')).toEqual([
      { via: 'code', result: 'ok' },
      { via: 'mine', result: 'inRoom' },
      { via: 'mine', result: 'ok' },
      { via: 'visited', result: 'ok' },
    ]);
    expect(serverTakes(dan)).toMatchObject({ ok: true, ignored: 0 });
  }, 30_000);

  it('"הוצא מהחדר": kicked, the way back refused, the row gone; "חסומים" and "בטל"; an old code', async () => {
    const ana = phone('Ana');
    const ben = phone('Ben');
    expect((await ana.rooms.enterMine()).ok).toBe(true);
    const mine = await viewWhere(ana, (v) => v.code !== undefined, 'my room');
    expect((await ben.rooms.joinByCode(mine.code!)).ok).toBe(true);
    await viewWhere(ana, (v) => v.members.length === 2, 'Ben in');

    ana.rooms.send({ type: 'kick', playerId: ben.me.id, kind: 'kick' });
    expect(await eventOf(ben, 'roomClosed')).toEqual({ type: 'roomClosed', reason: 'kicked' });
    expect(ben.rooms.current()).toBeNull();
    expect(ben.rooms.state()).toBeNull();
    await viewWhere(ana, (v) => v.members.length === 1, 'Ben out');

    // The same answer as a room that is not open (S19); the row is gone from his list.
    expect(await ben.rooms.joinByCode(mine.code!)).toEqual({ ok: false, problem: { code: 'notOpen' } });
    const visited = await ben.rooms.visited();
    expect(visited.ok && visited.value.some((r) => r.roomId === mine.roomId)).toBe(false);

    // "חסומים": the kick, 24 hours; "בטל" lets him in by the code again.
    const bans = await ana.rooms.bans();
    if (!bans.ok) throw new Error(`bans: ${bans.problem.code}`);
    expect(bans.value).toEqual([
      expect.objectContaining({
        playerId: ben.me.id,
        name: 'Ben_Pal',
        kind: 'kick',
        until: expect.any(Number),
      }),
    ]);
    expect(await ana.rooms.liftBan(ben.me.id)).toEqual({ ok: true, value: undefined });
    expect(await ana.rooms.bans()).toEqual({ ok: true, value: [] });
    expect((await ben.rooms.joinByCode(mine.code!)).ok).toBe(true);
    await viewWhere(ana, (v) => v.members.length === 2, 'Ben in again');

    // Six digits are no code (D167): badRequest, and they never reach the server.
    expect(await ben.rooms.joinByCode('123456')).toEqual({ ok: false, problem: { code: 'badRequest' } });

    expect(named(ana, 'room_kick')).toEqual([{ kind: 'kick', from: 'seat' }]);
    expect(named(ana, 'room_ban_lift')).toEqual([{ kind: 'kick' }]);
    expect(named(ben, 'room_close')).toEqual([
      { reason: 'kicked', sec: expect.any(Number), games: 0, peakMembers: 2 },
    ]);
    for (const p of [ana, ben]) {
      expect(serverTakes(p)).toMatchObject({ ok: true, ignored: 0 });
      const sent = JSON.stringify(p.tracked);
      for (const secret of [mine.code!, mine.roomId, ana.me.id, ben.me.id])
        expect(sent).not.toContain(secret);
    }
  }, 30_000);
  it('the fake client (npm run fake-client -- --room <code>) at an app’s table: ready, the owner’s game, out after it', async () => {
    const ana = phone('Ana');
    expect((await ana.rooms.enterMine()).ok).toBe(true);
    const mine = await viewWhere(ana, (v) => v.code !== undefined, 'my room');
    const bot = await FakeClient.connect({
      url: wsUrl,
      name: 'Cy_Pal',
      room: formatRoomCode(mine.code!).toLowerCase(),
      account: { token: accounts.get('Cy')!.token },
      thinkScale: 0.02,
      pingEveryMs: 0,
      interfere: false,
      react: false,
    });
    // In by the code, and its lamp on ("אני מוכן"): the owner can start.
    const ready = await viewWhere(ana, (v) => v.lit === 2, 'the bot ready');
    expect(ready.members.map((m) => [m.name, m.via ?? null, m.ready])).toEqual([
      ['Ana_Pal', null, true],
      ['Cy_Pal', 'code', true],
    ]);
    ana.rooms.send({ type: 'start' });
    const online = await until(() => ana.online, 'Ana’s game');
    await until(
      () => online.host.online.hasGame && online.getView().status === 'running',
      'the game',
      15_000,
    );
    const stop = drive(online.host);
    const summary = await bot.done;
    stop();
    expect(summary).toMatchObject({ outcome: 'over', players: 2, endReason: 'boardComplete' });
    // After its game it leaves the room ("יציאה"); the owner stays at the table.
    const alone = await viewWhere(
      ana,
      (v) => v.members.length === 1 && v.phase === 'waiting',
      'the bot gone',
    );
    expect(alone.left?.map((l) => l.name)).toEqual(['Cy_Pal']);
  }, 60_000);
});

describe("the app's room settings on the real server (A2) [M21]", () => {
  it('"סגנון החדר" reaches the guest; "החלף קוד": the guest in by the old code loses it, the old code is a code that does not exist, the new one works', async () => {
    const dan = phone('Dan');
    const ben = phone('Ben');
    const cy = phone('Cy');
    expect((await dan.rooms.enterMine()).ok).toBe(true);
    const mine = await viewWhere(dan, (v) => v.code !== undefined, 'my room');
    const oldCode = mine.code!;
    expect((await ben.rooms.joinByCode(oldCode)).ok).toBe(true);
    await viewWhere(ben, (v) => v.code === oldCode, 'Ben with the code');

    // The tagline: the answer is my room, and the next roomState carries it to everyone.
    const styled = await dan.rooms.updateMine({ tagline: 'forFun' });
    expect(styled.ok && styled.value.tagline).toBe('forFun');
    await viewWhere(ben, (v) => v.tagline === 'forFun', 'the tagline at Ben');
    await viewWhere(dan, (v) => v.tagline === 'forFun', 'the tagline at Dan');

    // "החלף קוד": a new code in the answer and in the owner's copy; Ben stays, without any code.
    const rotated = await dan.rooms.rotateCode();
    if (!rotated.ok) throw new Error(`rotateCode: ${rotated.problem.code}`);
    const newCode = rotated.value.code;
    expect(newCode).not.toBe(oldCode);
    expect(isRoomCode(newCode)).toBe(true);
    expect(rotated.value.rotations.left).toBe(rotated.value.rotations.max - 1);
    expect(rotated.value.tagline).toBe('forFun');
    await viewWhere(dan, (v) => v.code === newCode, 'the new code at Dan');
    const stale = await viewWhere(ben, (v) => v.codeRotated === true, 'Ben: the code changed');
    expect(stale.code).toBeUndefined();
    expect(memberOf(stale, ben)).toMatchObject({ presence: 'here' });

    // The old code answers as a code that does not exist; the new one lets Cy in, who sees it.
    const old = await cy.rooms.joinByCode(oldCode);
    expect(old.ok ? 'ok' : old.problem.code).toBe('notOpen');
    expect((await cy.rooms.joinByCode(formatRoomCode(newCode).toLowerCase())).ok).toBe(true);
    await viewWhere(cy, (v) => v.code === newCode && v.codeRotated === undefined, 'Cy with the new code');
    // GET mine agrees.
    const again = await dan.rooms.myRoom();
    expect(again.ok && again.value).toMatchObject({ code: newCode, tagline: 'forFun' });

    // The analytics: both events pass the server's own check, and carry no code.
    expect(named(dan, 'room_settings')).toEqual([
      { tagline: 'forFun', visibility: 'private', limitedKeys: 0 },
    ]);
    expect(named(dan, 'room_code_rotate')).toEqual([{ left: rotated.value.rotations.left }]);
    expect(serverTakes(dan)).toMatchObject({ ok: true, ignored: 0 });
    const json = JSON.stringify(dan.tracked);
    expect(json).not.toContain(oldCode);
    expect(json).not.toContain(newCode);
  }, 30_000);
});

describe("the app's public rooms on the real server (B) [M33]", () => {
  it('open to the public; joined from the list without the code; the owner sees "מהרשימה"; private again, still no code', async () => {
    const ana = phone('Ana');
    const ben = phone('Ben');
    expect((await ana.rooms.enterMine()).ok).toBe(true);
    const mine = await viewWhere(ana, (v) => v.code !== undefined, 'my room');

    const opened = await ana.rooms.updateMine({ visibility: 'public' });
    if (!opened.ok) throw new Error(`updateMine: ${opened.problem.code}`);
    expect(opened.value.visibility).toBe('public');
    expect(opened.value.publicCheck.ok).toBe(true);
    await viewWhere(ana, (v) => v.visibility === 'public', 'public at Ana');

    // A room in my visited rows is not repeated in the list (DEC-14): Ben was here by code before; "הסר".
    expect((await ben.rooms.removeVisited(mine.roomId)).ok).toBe(true);
    // Ben finds it in the list (never a code on a card) and joins from it.
    const page = await ben.rooms.publicRooms({}, 'list');
    if (!page.ok) throw new Error(`publicRooms: ${page.problem.code}`);
    const card = page.value.rooms.find((c) => c.roomId === mine.roomId);
    expect(card).toMatchObject({ state: 'open', members: 1, owner: { name: 'Ana_Pal' } });
    expect(JSON.stringify(page.value)).not.toContain(mine.code!);
    const joined = await ben.rooms.joinPublic(mine.roomId);
    if (!joined.ok) throw new Error(`joinPublic: ${joined.problem.code}`);
    expect(joined.value.room.visibility).toBe('public');
    const seen = await viewWhere(ben, (v) => v.members.length === 2, 'Ben at the table');
    expect(seen.code).toBeUndefined();
    const fromList = await viewWhere(
      ana,
      (v) => memberOf(v, ben)?.via === 'list',
      'Ben from the list at Ana',
    );
    expect(fromList.code).toBe(mine.code);

    // Private again: Ben stays, still without the code.
    const closed = await ana.rooms.updateMine({ visibility: 'private' });
    expect(closed.ok && closed.value.visibility).toBe('private');
    const after = await viewWhere(ben, (v) => v.visibility === 'private', 'private at Ben');
    expect(after.code).toBeUndefined();
    expect(memberOf(after, ben)).toMatchObject({ presence: 'here' });
    const gone = await ben.rooms.publicRooms();
    expect(gone.ok && gone.value.rooms.some((c) => c.roomId === mine.roomId)).toBe(false);

    // The analytics pass the server's own check, and carry no code or id.
    expect(named(ben, 'room_enter')).toContainEqual({ via: 'list', result: 'ok' });
    expect(named(ben, 'rooms_list')).toEqual([expect.objectContaining({ shown: expect.any(Number) })]);
    expect(named(ana, 'room_settings')).toEqual([
      { tagline: 'none', visibility: 'public', limitedKeys: 0 },
      { tagline: 'none', visibility: 'private', limitedKeys: 0 },
    ]);
    for (const p of [ana, ben]) {
      expect(serverTakes(p)).toMatchObject({ ok: true, ignored: 0 });
      const json = JSON.stringify(p.tracked);
      expect(json).not.toContain(mine.code!);
      expect(json).not.toContain(mine.roomId);
    }
  }, 30_000);

  it('the rating gate: a gated card with its reason, then gateRefused with the same refusal', async () => {
    const dan = phone('Dan');
    const cy = phone('Cy');
    expect((await dan.rooms.enterMine()).ok).toBe(true);
    const mine = await viewWhere(dan, (v) => v.code !== undefined, 'my room');
    const set = await dan.rooms.updateMine({ visibility: 'public', gate: { fast: { min: 2400 } } });
    if (!set.ok) throw new Error(`updateMine: ${set.problem.code}`);
    expect(set.value.gate).toEqual({ fast: { min: 2400 } });
    await viewWhere(dan, (v) => v.gate?.[0]?.min === 2400, 'the gate on the table');

    expect((await cy.rooms.removeVisited(mine.roomId)).ok).toBe(true);
    const page = await cy.rooms.publicRooms();
    if (!page.ok) throw new Error(`publicRooms: ${page.problem.code}`);
    const card = page.value.rooms.find((c) => c.roomId === mine.roomId);
    expect(card).toMatchObject({
      state: 'gated',
      gate: [{ gameType: 'fast', min: 2400, max: null }],
      refusal: { gameType: 'fast', min: 2400, max: null, rating: 1200, more: 0 },
    });
    const refused = await cy.rooms.joinPublic(mine.roomId);
    expect(refused).toEqual({ ok: false, problem: { code: 'gateRefused', gate: card!.refusal } });
    expect(named(cy, 'rooms_join_refused')).toEqual([{ reason: 'gateRefused' }]);
    // With the code a gate never applies.
    expect((await cy.rooms.joinByCode(mine.code!)).ok).toBe(true);
    expect(serverTakes(cy)).toMatchObject({ ok: true, ignored: 0 });
  }, 30_000);
});
