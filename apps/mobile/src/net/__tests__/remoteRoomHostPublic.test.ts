import type { RoomHostEvent } from '@sudoku-fight/protocol';

import {
  FakeRoomsServer,
  fakeRoomHost,
  flush,
  ME_ID,
  myRoomOf,
  publicCardOf,
  ROOM_ID,
  roomStateOf,
  ticketOf,
} from '../testing/fakeRooms';

/**
 * M32 (rooms spec 19.7, stage 20): RemoteRoomHost's phase B: the list (rooms_list, rooms_search), "הצטרף" from it
 * (room_enter via list, rooms_join_refused), my room's settings in one call (updateMine, which replaced setTagline),
 * the app's language on my own room's entry, the owner's command `stillHere` and the two new messages.
 */

function setup(o: Parameters<typeof fakeRoomHost>[1] = {}) {
  const server = new FakeRoomsServer();
  const track = jest.fn();
  const made = fakeRoomHost(server, { track, ...o });
  const events: RoomHostEvent[] = [];
  made.host.onEvent((e) => events.push(e));
  return { server, track, events, ...made };
}

const tracked = (track: jest.Mock, name: string) =>
  track.mock.calls.filter(([n]) => n === name).map(([, props]) => props as Record<string, unknown>);

describe('M32 RemoteRoomHost, phase B', () => {
  it('publicRooms: GET public with the query; rooms_list only when the tab reports it', async () => {
    const { server, host, track } = setup();
    server.publicValue = {
      rooms: [
        publicCardOf(),
        publicCardOf({ roomId: 'b', state: 'full', members: 4 }),
        publicCardOf({ roomId: 'c', state: 'playing', phase: 'playing' }),
      ],
      nextCursor: null,
      total: 3,
    };
    const out = await host.publicRooms({ type: 'fast', joinable: true });
    expect(out.ok && out.value.rooms).toHaveLength(3);
    expect(server.calls).toEqual([{ route: 'publicList', body: { type: 'fast', joinable: true } }]);
    expect(tracked(track, 'rooms_list')).toEqual([]);
    await host.publicRooms({}, 'list');
    expect(tracked(track, 'rooms_list')).toEqual([{ shown: 3, joinable: 2 }]);
    await host.publicRooms({ q: 'Da' }, 'search');
    expect(tracked(track, 'rooms_search')).toEqual([{ results: 3 }]);
  });

  it('joinPublic: POST public/join by the id; in: room_enter via list, into the waiting room', async () => {
    const { server, host, track } = setup();
    const out = await host.joinPublic(ROOM_ID);
    expect(out.ok).toBe(true);
    expect(server.calls).toEqual([
      { route: 'publicJoin', body: { roomId: ROOM_ID, interferenceKinds: expect.any(Array) } },
    ]);
    expect(server.connections).toHaveLength(1);
    expect(tracked(track, 'room_enter')).toEqual([{ via: 'list', result: 'ok' }]);
    expect(tracked(track, 'rooms_join_refused')).toEqual([]);
  });

  it('joinPublic refused: the refusal whole, room_enter and rooms_join_refused with the reason only', async () => {
    const { server, host, track } = setup();
    const gate = { gameType: 'fast' as const, min: 1100, max: 1400, rating: 1042, more: 0 };
    server.refuse('publicJoin', { code: 'gateRefused', gate });
    expect(await host.joinPublic(ROOM_ID, { leaveRoom: true })).toEqual({
      ok: false,
      problem: { code: 'gateRefused', gate },
    });
    expect((server.calls[0]!.body as { leaveRoom?: boolean }).leaveRoom).toBe(true);
    expect(tracked(track, 'room_enter')).toEqual([{ via: 'list', result: 'gateRefused' }]);
    expect(tracked(track, 'rooms_join_refused')).toEqual([{ reason: 'gateRefused' }]);
    for (const [, props] of track.mock.calls) expect(JSON.stringify(props)).not.toContain(ROOM_ID);
  });

  it('updateMine: any of the settings in one PATCH; room_settings carries the visibility and how many types the gate limits', async () => {
    const { server, host, track } = setup();
    server.myRoomValue = myRoomOf();
    const out = await host.updateMine({
      visibility: 'public',
      gate: { fast: { min: 1100 }, hard: { max: 1600 } },
    });
    expect(out.ok && out.value.visibility).toBe('public');
    await host.updateMine({ language: 'ru', settledOnly: true });
    expect(server.calls.map((c) => c.body)).toEqual([
      { visibility: 'public', gate: { fast: { min: 1100 }, hard: { max: 1600 } } },
      { language: 'ru', settledOnly: true },
    ]);
    expect(tracked(track, 'room_settings')).toEqual([
      { tagline: 'none', visibility: 'public', limitedKeys: 2 },
      { tagline: 'none', visibility: 'public', limitedKeys: 2 },
    ]);
    // Never the gate's numbers.
    for (const props of tracked(track, 'room_settings')) expect(JSON.stringify(props)).not.toContain('1100');
  });

  it('enterMine sends the app language when it is a room language; a pseudo language is left out', async () => {
    let lang: string | null = 'pt-BR';
    const { server, host } = setup({ appLanguage: () => lang });
    await host.enterMine();
    lang = 'en-XA';
    await host.enterMine();
    lang = null;
    await host.returnTo({ roomId: ROOM_ID, back: 'b', mine: true });
    expect(server.calls.map((c) => (c.body as { appLanguage?: string }).appLanguage)).toEqual([
      'pt-BR',
      undefined,
      undefined,
    ]);
  });

  it('room_open says the visibility the ticket has', async () => {
    const { server, host, track } = setup();
    server.answerOnce('enterMine', {
      ok: true,
      value: {
        ...ticketOf({ visibility: 'public' }),
        room: { ...ticketOf({ visibility: 'public' }).room, members: 1 },
      },
    });
    await host.enterMine();
    expect(tracked(track, 'room_open')).toEqual([{ visibility: 'public' }]);
  });

  it('idleCheck and roomNotice reach the screens; stillHere is an owner command', async () => {
    const { server, host, events } = setup();
    await host.enterMine();
    server.last!.state(roomStateOf({ ownerId: ME_ID, visibility: 'public' }));
    server.last!.emit('idleCheck', { deadline: 2_000_000 });
    server.last!.emit('roomNotice', { notice: 'privateIdle' });
    server.last!.emit('roomNotice', { notice: 'bogus' });
    await flush();
    expect(events).toEqual([
      { type: 'idleCheck', deadline: 2_000_000 },
      { type: 'roomNotice', notice: 'privateIdle' },
    ]);
    host.send({ type: 'stillHere' });
    expect(server.last!.sent).toEqual([{ type: 'stillHere', payload: { type: 'stillHere' } }]);
  });
});
