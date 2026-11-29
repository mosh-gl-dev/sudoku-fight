import type { RoomHostEvent, RoomView } from '@sudoku-fight/protocol';

import { ROOMS_UI } from '../../config/rooms';
import {
  DANA_ID,
  FakeRoomsServer,
  fakeRoomHost,
  flush,
  ME_ID,
  myRoomOf,
  OTHER_ROOM_ID,
  reservationOf,
  ROOM_CODE,
  ROOM_ID,
  ticketOf,
} from '../testing/fakeRooms';

/**
 * M1 (rooms spec 19.5): RemoteRoomHost against a fake server: every method of 16.4א, a gameTicket, a dropped
 * connection and the way back, and "the server is updating".
 */

function setup(o: Parameters<typeof fakeRoomHost>[1] = {}) {
  const server = new FakeRoomsServer();
  const track = jest.fn();
  const made = fakeRoomHost(server, { track, ...o });
  const views: (RoomView | null)[] = [];
  const events: RoomHostEvent[] = [];
  made.host.subscribe((v) => views.push(v));
  made.host.onEvent((e) => events.push(e));
  return { server, track, views, events, ...made };
}

const tracked = (track: jest.Mock, name: string) =>
  track.mock.calls.filter(([n]) => n === name).map(([, props]) => props as Record<string, unknown>);

describe('M1 RemoteRoomHost: entering', () => {
  it('enterMine: POST mine/enter with the interference kinds, then the waiting room with its reservation', async () => {
    const { server, host, track } = setup();
    const result = await host.enterMine();
    expect(result.ok).toBe(true);
    expect(server.calls).toEqual([{ route: 'enterMine', body: { interferenceKinds: expect.any(Array) } }]);
    expect(server.connections).toHaveLength(1);
    expect(server.last!.reservation).toEqual(reservationOf());
    expect(host.current()).toEqual({
      roomId: ROOM_ID,
      back: 'back-1',
      until: expect.any(Number),
      mine: true,
    });
    expect(tracked(track, 'room_enter')).toEqual([{ via: 'mine', result: 'ok' }]);
  });

  it('enterMine alone in my room: room_open; with guests already in: none', async () => {
    const { server, host, track } = setup();
    server.answerOnce('enterMine', {
      ok: true,
      value: { ...ticketOf(), room: { ...ticketOf().room, members: 1 } },
    });
    await host.enterMine();
    expect(tracked(track, 'room_open')).toEqual([{ visibility: 'private' }]);
    await host.enterMine();
    expect(tracked(track, 'room_open')).toHaveLength(1);
  });

  it('leaveRoom is sent only when the player agreed (9.7)', async () => {
    const { server, host } = setup();
    await host.joinByCode(ROOM_CODE, { leaveRoom: true });
    await host.joinVisited(ROOM_ID, { leaveRoom: true });
    await host.enterMine({ leaveRoom: false });
    expect(server.calls.map((c) => (c.body as { leaveRoom?: boolean }).leaveRoom)).toEqual([
      true,
      true,
      undefined,
    ]);
  });

  it('joinByCode sends the canonical code: lower case and look-alikes read as the normaliser reads them', async () => {
    const { server, host } = setup();
    await host.joinByCode(' k7m-4qx ');
    await host.joinByCode('C5D8G2'.replace('5', 'S').replace('8', 'B'));
    expect(server.calls.map((c) => (c.body as { code: string }).code)).toEqual(['K7M4QX', 'C5D8G2']);
  });

  it('not a code, six digits included (D167): badRequest with no call', async () => {
    const { server, host, track } = setup();
    expect(await host.joinByCode('123456')).toEqual({ ok: false, problem: { code: 'badRequest' } });
    expect(await host.joinByCode('CDFGHJ')).toEqual({ ok: false, problem: { code: 'badRequest' } });
    expect(await host.joinByCode('K0M4QX')).toEqual({ ok: false, problem: { code: 'badRequest' } });
    expect(server.calls).toEqual([]);
    expect(tracked(track, 'room_enter')).toEqual([
      { via: 'code', result: 'badRequest' },
      { via: 'code', result: 'badRequest' },
      { via: 'code', result: 'badRequest' },
    ]);
  });

  it('a link entry is tracked as via link', async () => {
    const { host, track } = setup();
    await host.joinByCode(ROOM_CODE, { via: 'link' });
    expect(tracked(track, 'room_enter')).toEqual([{ via: 'link', result: 'ok' }]);
  });

  it('a refusal comes back whole (inRoom with its place), nothing is joined', async () => {
    const { server, host, track } = setup();
    const problem = { code: 'inRoom' as const, place: { kind: 'queue' as const } };
    server.refuse('codeJoin', problem);
    expect(await host.joinByCode(ROOM_CODE)).toEqual({ ok: false, problem });
    expect(server.connections).toEqual([]);
    expect(host.current()).toBeNull();
    expect(tracked(track, 'room_enter')).toEqual([{ via: 'code', result: 'inRoom' }]);
  });

  it('the waiting room could not be joined: network, and nothing is kept', async () => {
    const { server, host } = setup();
    server.connectFails = 1;
    expect(await host.joinVisited(ROOM_ID)).toEqual({ ok: false, problem: { code: 'network' } });
    expect(host.current()).toBeNull();
  });

  it('nobody signed in: unauthorized, no call', async () => {
    const server = new FakeRoomsServer();
    const { host } = fakeRoomHost(server, { http: () => null });
    expect(await host.enterMine()).toEqual({ ok: false, problem: { code: 'unauthorized' } });
    expect(await host.visited()).toEqual({ ok: false, problem: { code: 'unauthorized' } });
  });

  it('returnTo: POST back with the room as the phone keeps it; my own room: mine/enter', async () => {
    const { server, host, track } = setup();
    await host.returnTo({ roomId: ROOM_ID, back: 'kept' });
    await host.returnTo({ roomId: OTHER_ROOM_ID, back: 'kept', mine: true });
    expect(server.calls).toEqual([
      { route: 'back', body: { roomId: ROOM_ID, back: 'kept', interferenceKinds: expect.any(Array) } },
      { route: 'enterMine', body: { interferenceKinds: expect.any(Array) } },
    ]);
    expect(tracked(track, 'room_enter').map((p) => p.via)).toEqual(['back', 'back']);
  });

  it('a second entry to another room drops the first connection, and the first room is closed for analytics', async () => {
    const { server, host, track } = setup();
    await host.joinByCode(ROOM_CODE);
    const first = server.last!;
    server.answerOnce('visitedJoin', { ok: true, value: ticketOf({ roomId: OTHER_ROOM_ID }) });
    await host.joinVisited(OTHER_ROOM_ID);
    expect(first.left).toBe(true);
    expect(host.current()?.roomId).toBe(OTHER_ROOM_ID);
    expect(tracked(track, 'room_close')).toEqual([{ reason: 'left', sec: 0, games: 0, peakMembers: 1 }]);
  });
});

describe('M1 RemoteRoomHost: in the room', () => {
  it('roomState: the view (me first), and the current room takes its fresh back ticket; never the code', async () => {
    const { server, host, views } = setup();
    await host.joinByCode(ROOM_CODE);
    server.last!.state({ code: ROOM_CODE });
    const view = host.state()!;
    expect(views.at(-1)).toBe(view);
    expect(view.seats[0]!.id).toBe(ME_ID);
    expect(view.isOwner).toBe(false);
    expect(view.code).toBe(ROOM_CODE);
    const current = host.current()!;
    expect(current).toEqual({ roomId: ROOM_ID, back: 'back-2', until: expect.any(Number), mine: false });
    expect(JSON.stringify(current)).not.toContain(ROOM_CODE);
  });

  it('a roomState that does not read is ignored (the last picture stays)', async () => {
    const { server, host } = setup();
    await host.joinByCode(ROOM_CODE);
    server.last!.state();
    const before = host.state();
    server.last!.emit('roomState', { roomId: ROOM_ID });
    expect(host.state()).toBe(before);
  });

  it('send(): each command as room.send(command.type, command), with its analytics', async () => {
    const { server, host, track } = setup();
    await host.enterMine();
    server.last!.state({ ownerId: ME_ID });
    host.send({ type: 'setReady', ready: true });
    host.send({ type: 'start' });
    host.send({ type: 'setGameType', gameType: 'hard' });
    host.send({ type: 'setSitOut', sitOut: true });
    host.send({ type: 'setLocked', locked: true });
    host.send({ type: 'kick', playerId: DANA_ID, kind: 'ban' });
    host.send({ type: 'kick', playerId: 'gone', kind: 'kick' });
    expect(server.last!.sent.map((s) => s.type)).toEqual([
      'setReady',
      'start',
      'setGameType',
      'setSitOut',
      'setLocked',
      'kick',
      'kick',
    ]);
    expect(server.last!.sent[5]!.payload).toEqual({ type: 'kick', playerId: DANA_ID, kind: 'ban' });
    expect(tracked(track, 'room_ready')).toEqual([{ on: true, waiting: false }]);
    expect(tracked(track, 'room_lock')).toEqual([{ on: true }]);
    expect(tracked(track, 'room_kick')).toEqual([
      { kind: 'ban', from: 'seat' },
      { kind: 'kick', from: 'left' },
    ]);
  });

  it('outside a room, send() does nothing', () => {
    const { host } = setup();
    expect(() => host.send({ type: 'start' })).not.toThrow();
  });

  it('gameTicket: an event that starts the game; the room connection stays open; room_game_start', async () => {
    const { server, host, events, track, clock } = setup();
    await host.joinByCode(ROOM_CODE);
    server.last!.state({
      phase: 'starting',
      game: { startsAt: null, players: [DANA_ID, ME_ID] },
    });
    clock.now += 42_000;
    server.last!.emit('gameTicket', { reservation: reservationOf('game-1') });
    expect(events).toEqual([{ type: 'gameTicket', reservation: reservationOf('game-1') }]);
    expect(server.last!.left).toBe(false);
    expect(host.state()).not.toBeNull();
    expect(tracked(track, 'room_game_start')).toEqual([{ players: 2, members: 2, waitedSec: 42 }]);
  });

  it('commandRefused and gameFailed are events', async () => {
    const { server, host, events } = setup();
    await host.enterMine();
    server.last!.emit('commandRefused', { command: 'start', reason: 'notEnoughPlayers' });
    server.last!.emit('gameFailed', {});
    expect(events).toEqual([
      { type: 'commandRefused', command: 'start', reason: 'notEnoughPlayers' },
      { type: 'gameFailed' },
    ]);
  });

  it('roomClosed (kicked): an event, the room forgotten, the view null; room_close says why', async () => {
    const { server, host, events, views, track } = setup();
    await host.joinByCode(ROOM_CODE);
    server.last!.state();
    server.last!.closed('kicked');
    expect(events).toEqual([{ type: 'roomClosed', reason: 'kicked' }]);
    expect(host.current()).toBeNull();
    expect(views.at(-1)).toBeNull();
    expect(tracked(track, 'room_close')).toEqual([{ reason: 'kicked', sec: 0, games: 0, peakMembers: 2 }]);
  });

  it('leave(): `leave` to the server, the connection closed, the room forgotten', async () => {
    const { server, host, track } = setup();
    await host.joinByCode(ROOM_CODE);
    const connection = server.last!;
    await host.leave();
    expect(connection.sent).toEqual([{ type: 'leave', payload: { type: 'leave' } }]);
    expect(connection.left).toBe(true);
    expect(host.current()).toBeNull();
    expect(host.state()).toBeNull();
    expect(tracked(track, 'room_close')).toEqual([{ reason: 'left', sec: 0, games: 0, peakMembers: 1 }]);
  });
});

describe('M1 RemoteRoomHost: lost connection and the server updating (15)', () => {
  it('a drop: connection lost, back after a POST /v1/rooms/back with the kept ticket; the picture stays meanwhile', async () => {
    const { server, host, events, timers } = setup();
    await host.joinByCode(ROOM_CODE);
    server.last!.state();
    const picture = host.state();
    server.last!.drop();
    expect(events).toEqual([{ type: 'connection', state: 'lost' }]);
    expect(host.reconnecting).toBe('lost');
    expect(host.state()).toBe(picture);
    expect(timers.waits).toEqual([ROOMS_UI.returnRetryMs[0]]);
    timers.fireAll();
    await flush(10);
    expect(server.calls.at(-1)).toEqual({
      route: 'back',
      body: { roomId: ROOM_ID, back: 'back-2', interferenceKinds: expect.any(Array) },
    });
    expect(events.at(-1)).toEqual({ type: 'connection', state: 'back' });
    expect(server.connections).toHaveLength(2);
    expect(host.reconnecting).toBeNull();
  });

  it('a drop with no answer: tries again after the waits of returnRetryMs, the last repeating', async () => {
    const { server, host, timers } = setup();
    await host.joinByCode(ROOM_CODE);
    server.refuse('back', { code: 'network' }, false);
    server.last!.drop();
    const waits: number[] = [];
    for (let i = 0; i < 7; i++) {
      waits.push(...timers.waits);
      timers.fireAll();
      await flush(10);
    }
    const r = ROOMS_UI.returnRetryMs;
    expect(waits).toEqual([r[0], r[1], r[2], r[3], r[4], r[4], r[4]]);
  });

  it('my own room comes back through mine/enter', async () => {
    const { server, host, timers } = setup();
    await host.enterMine();
    server.last!.drop();
    timers.fireAll();
    await flush(10);
    expect(server.calls.map((c) => c.route)).toEqual(['enterMine', 'enterMine']);
  });

  it('the way back answers notOpen: out for good (closed); kicked: out with kicked', async () => {
    for (const [code, reason] of [
      ['notOpen', 'closed'],
      ['kicked', 'kicked'],
    ] as const) {
      const { server, host, events, timers } = setup();
      await host.joinByCode(ROOM_CODE);
      server.refuse('back', { code });
      server.last!.drop();
      timers.fireAll();
      await flush(10);
      expect(events.at(-1)).toEqual({ type: 'roomClosed', reason });
      expect(host.current()).toBeNull();
      expect(host.state()).toBeNull();
    }
  });

  it('past `until` (the place no longer held): closed without asking', async () => {
    const { server, host, events, timers, clock } = setup();
    await host.joinByCode(ROOM_CODE);
    server.last!.drop();
    clock.now = host.current()!.until + 1;
    timers.fireAll();
    await flush(10);
    expect(server.calls.map((c) => c.route)).toEqual(['codeJoin']);
    expect(events.at(-1)).toEqual({ type: 'roomClosed', reason: 'closed' });
  });

  it('roomClosed serverRestart: "the server is updating"; a guest waits through notOpen until the owner is back', async () => {
    const { server, host, events, timers } = setup();
    await host.joinByCode(ROOM_CODE);
    server.last!.state();
    server.last!.closed('serverRestart');
    expect(events).toEqual([{ type: 'connection', state: 'serverUpdating' }]);
    expect(host.current()).not.toBeNull();
    server.refuse('back', { code: 'notOpen' });
    server.refuse('back', { code: 'notOpen' });
    for (let i = 0; i < 3; i++) {
      timers.fireAll();
      await flush(10);
    }
    expect(server.calls.filter((c) => c.route === 'back')).toHaveLength(3);
    expect(events.at(-1)).toEqual({ type: 'connection', state: 'back' });
  });

  it('serverRestart: after serverUpdateWindowMs without the room, "closed"', async () => {
    const { server, host, events, timers, clock } = setup();
    await host.joinByCode(ROOM_CODE);
    server.refuse('back', { code: 'notOpen' }, false);
    server.last!.closed('serverRestart');
    timers.fireAll();
    await flush(10);
    clock.now += ROOMS_UI.serverUpdateWindowMs + 1;
    timers.fireAll();
    await flush(10);
    expect(events.at(-1)).toEqual({ type: 'roomClosed', reason: 'closed' });
  });

  it('wake(): a waiting way back is tried at once', async () => {
    const { server, host, timers } = setup();
    await host.joinByCode(ROOM_CODE);
    server.refuse('back', { code: 'network' });
    server.last!.drop();
    timers.fireAll();
    await flush(10);
    expect(timers.pending.size).toBe(1);
    host.wake();
    await flush(10);
    expect(server.calls.filter((c) => c.route === 'back')).toHaveLength(2);
    expect(timers.pending.size).toBe(0);
  });

  it('messages of a dropped connection are not heard', async () => {
    const { server, host } = setup();
    await host.joinByCode(ROOM_CODE);
    const old = server.last!;
    old.drop();
    old.state({ locked: true });
    expect(host.state()).toBeNull();
  });
});

describe('M1 RemoteRoomHost: the lists', () => {
  const visitedRow = (state: 'open' | 'closed') => ({
    roomId: ROOM_ID,
    owner: { name: 'Dana', avatarId: 'av00' as const, country: null },
    state,
    members: state === 'closed' ? null : 2,
    maxMembers: 4,
    via: 'code' as const,
    lastVisitAt: 1,
  });

  it('visited(), removeVisited(), myRoom(), bans(), liftBan() go to their routes', async () => {
    const { server, host, track } = setup();
    server.visitedRooms = [visitedRow('open'), { ...visitedRow('closed'), roomId: OTHER_ROOM_ID }];
    server.bansValue = [
      { playerId: DANA_ID, name: 'Dana', avatarId: 'av00', kind: 'ban', until: null, createdAt: 1 },
    ];
    expect(await host.visited()).toEqual({ ok: true, value: server.visitedRooms });
    expect(tracked(track, 'rooms_visited')).toEqual([{ shown: 2, open: 1 }]);
    expect(await host.removeVisited(ROOM_ID)).toEqual({ ok: true, value: undefined });
    expect(await host.myRoom()).toEqual({ ok: true, value: null });
    expect((await host.bans()).ok).toBe(true);
    expect(await host.liftBan(DANA_ID)).toEqual({ ok: true, value: undefined });
    expect(tracked(track, 'room_ban_lift')).toEqual([{ kind: 'ban' }]);
    expect(server.calls.map((c) => c.route)).toEqual(['visited', 'removeVisited', 'mine', 'bans', 'liftBan']);
  });

  it('a list that fails comes back as the refusal', async () => {
    const { server, host } = setup();
    server.refuse('visited', { code: 'tooManyRequests', retryAfterSec: 30 });
    expect(await host.visited()).toEqual({
      ok: false,
      problem: { code: 'tooManyRequests', retryAfterSec: 30 },
    });
  });
});

describe('M20 RemoteRoomHost: the settings of my room (A2); M22 their analytics', () => {
  it('updateMine (the tagline): PATCH mine; room_settings with the id, or none (M32: replaces setTagline)', async () => {
    const { server, host, track } = setup();
    server.myRoomValue = myRoomOf();
    const out = await host.updateMine({ tagline: 'forFun' });
    expect(out).toEqual({ ok: true, value: myRoomOf({ tagline: 'forFun' }) });
    await host.updateMine({ tagline: null });
    expect(server.calls).toEqual([
      { route: 'patchMine', body: { tagline: 'forFun' } },
      { route: 'patchMine', body: { tagline: null } },
    ]);
    expect(tracked(track, 'room_settings')).toEqual([
      { tagline: 'forFun', visibility: 'private', limitedKeys: 0 },
      { tagline: 'none', visibility: 'private', limitedKeys: 0 },
    ]);
    expect('setTagline' in host).toBe(false);
  });

  it('rotateCode: POST mine/code; room_code_rotate with the rotations left, never the code', async () => {
    const { server, host, track } = setup();
    server.myRoomValue = myRoomOf();
    const out = await host.rotateCode();
    expect(out.ok && out.value.code).not.toBe(ROOM_CODE);
    expect(out.ok && out.value.rotations.left).toBe(2);
    expect(server.calls).toEqual([{ route: 'rotateCode' }]);
    expect(tracked(track, 'room_code_rotate')).toEqual([{ left: 2 }]);
    for (const [, props] of track.mock.calls) {
      const json = JSON.stringify(props);
      expect(json).not.toContain(ROOM_CODE);
      expect(json).not.toContain(out.ok ? out.value.code : '-');
      expect(json).not.toContain(ROOM_ID);
    }
  });

  it('a refusal (the cap) comes back whole, and nothing is tracked', async () => {
    const { server, host, track } = setup();
    server.refuse('rotateCode', { code: 'tooManyRequests', cap: 'codeRotations', retryAfterSec: 3600 });
    server.refuse('patchMine', { code: 'notOpen' });
    expect(await host.rotateCode()).toEqual({
      ok: false,
      problem: { code: 'tooManyRequests', cap: 'codeRotations', retryAfterSec: 3600 },
    });
    expect(await host.updateMine({ tagline: 'quiet' })).toEqual({ ok: false, problem: { code: 'notOpen' } });
    expect(tracked(track, 'room_code_rotate')).toEqual([]);
    expect(tracked(track, 'room_settings')).toEqual([]);
  });

  it('gameBack: room_game_back with whole seconds since the game ended (never below 0)', () => {
    const { host, track } = setup();
    host.gameBack(12_400);
    host.gameBack(-50);
    expect(tracked(track, 'room_game_back')).toEqual([{ sec: 12 }, { sec: 0 }]);
  });

  it('nobody signed in: unauthorized, no call', async () => {
    const server = new FakeRoomsServer();
    const { host } = fakeRoomHost(server, { http: () => null });
    expect(await host.rotateCode()).toEqual({ ok: false, problem: { code: 'unauthorized' } });
    expect(await host.updateMine({ tagline: 'quiet' })).toEqual({
      ok: false,
      problem: { code: 'unauthorized' },
    });
    expect(server.calls).toEqual([]);
  });
});
