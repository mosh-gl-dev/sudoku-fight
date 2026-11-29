import { awayHoldMs, type CurrentRoom } from '@sudoku-fight/protocol';

import {
  DANA_ID,
  FakeRoomsServer,
  fakeRoomHost,
  flush,
  ME_ID,
  myRoomOf,
  reservationOf,
  ROOM_CODE,
  ROOM_ID,
} from '../../net/testing/fakeRooms';
import {
  createRoomStore,
  followRoomLifecycle,
  roomCodeOfView,
  roomResultsOf,
  type RoomStoreDeps,
} from '../roomStore';

/**
 * M2 (rooms spec 19.5): the room store lives above a single game. The room survives its game and its results;
 * out only on purpose; background and foreground; the current room kept as { roomId, back, until } and never the
 * code; a start within `until` returns (my own room: enterMine); notOpen and kicked forget it; a roomClosed
 * during a game is kept for the results.
 */

function setup(
  o: { kept?: (CurrentRoom & { owner: string }) | null; owner?: string | null; track?: jest.Mock } = {},
) {
  const server = new FakeRoomsServer();
  const made = fakeRoomHost(server, o.track ? { track: o.track } : {});
  let disk: (CurrentRoom & { owner: string }) | null = o.kept ?? null;
  const writes: unknown[] = [];
  const running = new Set<string>();
  const startGame = jest.fn((g: { roomId: string }) => running.add(g.roomId));
  const deps: RoomStoreDeps = {
    host: () => made.host,
    now: () => made.clock.now,
    owner: () => (o.owner === undefined ? 'uid-1' : o.owner),
    saved: {
      remember: (room, owner) => {
        disk = { ...room, owner };
        writes.push(disk);
      },
      forget: () => {
        disk = null;
      },
      toResume: (owner, now) =>
        disk && disk.owner === owner && now < disk.until
          ? { roomId: disk.roomId, back: disk.back, until: disk.until, mine: disk.mine }
          : null,
    },
    startGame,
    gameRunning: (roomId) => running.has(roomId),
  };
  const store = createRoomStore(deps);
  return {
    server,
    store,
    startGame,
    running,
    clock: made.clock,
    timers: made.timers,
    disk: () => disk,
    writes,
  };
}

describe('M2 roomStore', () => {
  it('entering by code keeps the room on the phone as { roomId, back, until, mine }, never the code', async () => {
    const { store, server, disk, writes } = setup();
    const out = await store.getState().joinByCode(ROOM_CODE);
    expect(out.ok).toBe(true);
    server.last!.state({ code: ROOM_CODE });
    expect(store.getState().view?.code).toBe(ROOM_CODE);
    expect(roomCodeOfView(store.getState().view)).toBe(ROOM_CODE);
    expect(disk()).toEqual({
      roomId: ROOM_ID,
      back: 'back-2',
      until: expect.any(Number),
      mine: false,
      owner: 'uid-1',
    });
    for (const w of writes) expect(JSON.stringify(w)).not.toContain(ROOM_CODE);
  });

  it('`entering` while the entry runs, null after', async () => {
    const { store } = setup();
    const p = store.getState().enterMine();
    expect(store.getState().entering).toBe('mine');
    await p;
    expect(store.getState().entering).toBeNull();
  });

  it('the room survives its game and its results: a gameTicket starts the game, the room stays', async () => {
    const { store, server, startGame, running } = setup();
    await store.getState().joinByCode(ROOM_CODE);
    server.last!.state({ phase: 'starting', game: { startsAt: null, players: [DANA_ID, ME_ID] } });
    server.last!.emit('gameTicket', { reservation: reservationOf('g1') });
    expect(startGame).toHaveBeenCalledWith({
      roomId: ROOM_ID,
      reservation: reservationOf('g1'),
      gameType: 'normal',
      profiles: expect.objectContaining({ [DANA_ID]: expect.objectContaining({ name: 'Dana' }) }),
    });
    expect(store.getState().game).toEqual({ roomId: ROOM_ID, seq: expect.any(Number) });
    // The game ends, its results come: the room is still there.
    running.delete(ROOM_ID);
    server.last!.state({ phase: 'waiting' });
    expect(store.getState().view?.roomId).toBe(ROOM_ID);
    expect(roomResultsOf(store.getState(), ROOM_ID)).toEqual({ kind: 'backToRoom' });
    // A second game in the same room.
    server.last!.emit('gameTicket', { reservation: reservationOf('g2') });
    expect(startGame).toHaveBeenCalledTimes(2);
  });

  it('out only on purpose: leave() forgets the room on the phone and tells the server', async () => {
    const { store, server, disk } = setup();
    await store.getState().joinByCode(ROOM_CODE);
    server.last!.state();
    const connection = server.last!;
    await store.getState().leave();
    expect(connection.sent.map((s) => s.type)).toEqual(['leave']);
    expect(store.getState().view).toBeNull();
    expect(store.getState().current).toBeNull();
    expect(disk()).toBeNull();
  });

  it('a roomClosed during the room game is kept for the results ("בעל החדר הוציא אותך מהחדר.")', async () => {
    const { store, server, running, disk } = setup();
    await store.getState().joinByCode(ROOM_CODE);
    server.last!.state();
    server.last!.emit('gameTicket', { reservation: reservationOf('g1') });
    expect(running.has(ROOM_ID)).toBe(true);
    server.last!.closed('kicked');
    expect(store.getState().closed).toEqual({
      reason: 'kicked',
      roomId: ROOM_ID,
      duringGame: true,
      seq: expect.any(Number),
    });
    expect(disk()).toBeNull();
    expect(roomResultsOf(store.getState(), ROOM_ID)).toEqual({ kind: 'closed', reason: 'kicked' });
    store.getState().ackClosed();
    expect(store.getState().closed).toBeNull();
    // Still known as a room game whose room is gone.
    expect(roomResultsOf(store.getState(), ROOM_ID)).toEqual({ kind: 'closed', reason: 'closed' });
    expect(roomResultsOf(store.getState(), null)).toBeNull();
  });

  it('M10 a guest who left the room during its game: the results say "left" (my room, no line), not "back"', async () => {
    const { store, server, running } = setup();
    await store.getState().joinByCode(ROOM_CODE);
    server.last!.state({ phase: 'starting', game: { startsAt: null, players: [DANA_ID, ME_ID] } });
    server.last!.emit('gameTicket', { reservation: reservationOf('g1') });
    expect(running.has(ROOM_ID)).toBe(true);
    await store.getState().leave();
    expect(roomResultsOf(store.getState(), ROOM_ID)).toEqual({ kind: 'left' });
    // Another room's game, or none: nothing of this.
    expect(roomResultsOf(store.getState(), 'another-room')).toBeNull();
    // Back in the room (a new entry): "חזרה לחדר" again.
    await store.getState().joinByCode(ROOM_CODE);
    server.last!.state();
    expect(roomResultsOf(store.getState(), ROOM_ID)).toEqual({ kind: 'backToRoom' });
  });

  it('a roomClosed outside a game: duringGame false', async () => {
    const { store, server } = setup();
    await store.getState().joinByCode(ROOM_CODE);
    server.last!.state();
    server.last!.closed('ownerLeft');
    expect(store.getState().closed).toMatchObject({ reason: 'ownerLeft', duringGame: false });
  });

  it('background: the place is kept from that moment (until = now + the away hold); foreground wakes the way back', async () => {
    const { store, server, clock, disk, timers } = setup();
    await store.getState().joinByCode(ROOM_CODE);
    server.last!.state();
    clock.now += 60_000;
    store.getState().background();
    expect(disk()!.until).toBe(clock.now + awayHoldMs('guest'));
    server.refuse('back', { code: 'network' });
    server.last!.drop();
    expect(store.getState().connection).toBe('lost');
    timers.fireAll();
    await flush(10);
    expect(timers.pending.size).toBe(1);
    store.getState().foreground();
    await flush(10);
    expect(store.getState().connection).toBe('ok');
    expect(store.getState().view).not.toBeNull();
  });

  it('a start within `until` returns to the room (POST back with the kept ticket)', async () => {
    const kept = { roomId: ROOM_ID, back: 'kept', until: 2_000_000, mine: false, owner: 'uid-1' };
    const { store, server } = setup({ kept });
    const out = await store.getState().resume();
    expect(out?.ok).toBe(true);
    expect(server.calls).toEqual([
      { route: 'back', body: { roomId: ROOM_ID, back: 'kept', interferenceKinds: expect.any(Array) } },
    ]);
    expect(store.getState().current?.roomId).toBe(ROOM_ID);
  });

  it('my own room at a start: enterMine', async () => {
    const kept = { roomId: ROOM_ID, back: 'kept', until: 2_000_000, mine: true, owner: 'uid-1' };
    const { store, server } = setup({ kept });
    await store.getState().resume();
    expect(server.calls.map((c) => c.route)).toEqual(['enterMine']);
  });

  it('past `until`, or another account: nothing is asked', async () => {
    const late = setup({ kept: { roomId: ROOM_ID, back: 'k', until: 500, mine: false, owner: 'uid-1' } });
    expect(await late.store.getState().resume()).toBeNull();
    const other = setup({ kept: { roomId: ROOM_ID, back: 'k', until: 2_000_000, mine: false, owner: 'x' } });
    expect(await other.store.getState().resume()).toBeNull();
    expect([...late.server.calls, ...other.server.calls]).toEqual([]);
  });

  it('notOpen forgets the room; kicked forgets it and says why; no connection keeps it', async () => {
    const kept = { roomId: ROOM_ID, back: 'kept', until: 2_000_000, mine: false, owner: 'uid-1' };
    const a = setup({ kept });
    a.server.refuse('back', { code: 'notOpen' });
    await a.store.getState().resume();
    expect(a.disk()).toBeNull();
    expect(a.store.getState().closed).toBeNull();

    const b = setup({ kept });
    b.server.refuse('back', { code: 'kicked' });
    await b.store.getState().resume();
    expect(b.disk()).toBeNull();
    expect(b.store.getState().closed).toMatchObject({ reason: 'kicked', roomId: ROOM_ID });

    const c = setup({ kept });
    c.server.refuse('back', { code: 'network' });
    await c.store.getState().resume();
    expect(c.disk()).toEqual(kept);
  });

  it('cancel(): an answer that comes after enters nothing (the seat is left at once)', async () => {
    const slow = setup();
    let answer!: () => void;
    slow.server.answerOnce(
      'codeJoin',
      () =>
        new Promise((resolve) => {
          answer = () =>
            resolve({
              ok: true,
              value: {
                reservation: reservationOf(),
                room: {
                  roomId: ROOM_ID,
                  owner: { name: 'Dana', avatarId: 'av00', country: null },
                  gameType: 'normal',
                  members: 2,
                  maxMembers: 4,
                  phase: 'waiting',
                },
                back: 'b',
              },
            });
        }),
    );
    const p = slow.store.getState().joinByCode(ROOM_CODE);
    await flush();
    slow.store.getState().cancel();
    expect(slow.store.getState().entering).toBeNull();
    answer();
    const out = await p;
    expect(out.ok).toBe(false);
    expect(slow.store.getState().current).toBeNull();
    expect(slow.server.last!.sent.map((s) => s.type)).toEqual(['leave']);
  });

  it('reset() (a sign-out): the connection goes without a word, and the next use gets a fresh host', async () => {
    const { store, server, disk } = setup();
    await store.getState().joinByCode(ROOM_CODE);
    server.last!.state();
    const kept = disk();
    store.getState().reset();
    expect(store.getState().view).toBeNull();
    expect(server.last!.left).toBe(true);
    expect(server.last!.sent).toEqual([]);
    // The room on disk is per account: kept for its account's next start.
    expect(disk()).toEqual(kept);
  });

  it('commandRefused and gameFailed are kept for the table', async () => {
    const { store, server } = setup();
    await store.getState().enterMine();
    server.last!.emit('commandRefused', { command: 'start', reason: 'notEnoughPlayers' });
    server.last!.emit('gameFailed', {});
    expect(store.getState().refused).toMatchObject({ command: 'start', reason: 'notEnoughPlayers' });
    expect(store.getState().gameFailed).toBe(1);
  });

  it('the lifecycle: background keeps the place, the foreground wakes the way back, another account resets', async () => {
    const { store, server, clock, disk } = setup();
    await store.getState().joinByCode(ROOM_CODE);
    server.last!.state();
    const app = new Set<(state: string) => void>();
    const owners = new Set<(owner: string | null) => void>();
    const stop = followRoomLifecycle(store, {
      addAppStateListener: (l) => {
        app.add(l);
        return () => app.delete(l);
      },
      owner: () => 'uid-1',
      subscribeOwner: (l) => {
        owners.add(l);
        return () => owners.delete(l);
      },
    });
    clock.now += 5_000;
    app.forEach((l) => l('background'));
    expect(disk()!.until).toBe(clock.now + awayHoldMs('guest'));
    owners.forEach((l) => l('uid-1'));
    expect(store.getState().view).not.toBeNull();
    owners.forEach((l) => l(null));
    expect(store.getState().view).toBeNull();
    expect(server.last!.left).toBe(true);
    stop();
    expect(app.size + owners.size).toBe(0);
  });
});

describe('M2 roomStore: the settings of my room (A2)', () => {
  const ban = (id: string) => ({
    playerId: id,
    name: id,
    avatarId: 'av00' as const,
    kind: 'ban' as const,
    until: null,
    createdAt: 1,
  });

  it('"חסומים" as last read is kept for the settings and the bans screen; a lift takes its row out; reset forgets', async () => {
    const { store, server } = setup();
    expect(store.getState().bansSeen).toBeNull();
    server.bansValue = [ban('troll'), ban('zoe')];
    await store.getState().bans();
    expect(store.getState().bansSeen?.map((b) => b.playerId)).toEqual(['troll', 'zoe']);
    await store.getState().liftBan('troll');
    expect(store.getState().bansSeen?.map((b) => b.playerId)).toEqual(['zoe']);
    // A read on its way, or one that fails, leaves nothing seen: an older list is never shown as now.
    server.refuse('bans', { code: 'network' });
    const reading = store.getState().bans();
    expect(store.getState().bansSeen).toBeNull();
    await reading;
    expect(store.getState().bansSeen).toBeNull();
    await store.getState().bans();
    expect(store.getState().bansSeen?.map((b) => b.playerId)).toEqual(['troll', 'zoe']);
    store.getState().reset();
    expect(store.getState().bansSeen).toBeNull();
  });

  it('the tagline and "החלף קוד" go to the host; the store keeps no code of its own', async () => {
    const { store, server } = setup();
    server.myRoomValue = myRoomOf();
    expect(await store.getState().updateMine({ tagline: 'quiet' })).toEqual({
      ok: true,
      value: myRoomOf({ tagline: 'quiet' }),
    });
    const out = await store.getState().rotateCode();
    expect(out.ok && out.value.rotations.left).toBe(2);
    expect(server.calls.map((c) => c.route)).toEqual(['patchMine', 'rotateCode']);
    const { view, current, closed, game, leftGame, refused, gameFailed, entering, connection, bansSeen } =
      store.getState();
    const kept = JSON.stringify({
      view,
      current,
      closed,
      game,
      leftGame,
      refused,
      gameFailed,
      entering,
      connection,
      bansSeen,
    });
    expect(kept).not.toContain(ROOM_CODE);
    expect(kept).not.toContain(out.ok ? out.value.code : '-');
  });

  it('"חזרה לחדר" on the results: room_game_back with the seconds since the game ended', async () => {
    const track = jest.fn();
    const { store, clock } = setup({ track });
    await store.getState().joinByCode(ROOM_CODE);
    store.getState().backToRoomAfterGame(clock.now - 7_600);
    expect(track.mock.calls.filter(([n]) => n === 'room_game_back').map(([, p]) => p)).toEqual([{ sec: 8 }]);
  });
});
