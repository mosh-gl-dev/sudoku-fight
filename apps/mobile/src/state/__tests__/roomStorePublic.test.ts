import {
  DANA_ID,
  FakeRoomsServer,
  fakeRoomHost,
  flush,
  ME_ID,
  myRoomOf,
  roomStateOf,
  ticketOf,
} from '../../net/testing/fakeRooms';
import { createRoomStore, type RoomStoreDeps } from '../roomStore';

/**
 * M32 (rooms spec 16.9; stage 20): the room store's phase B. "הצטרף" from the list enters like any entry (the
 * room kept on the phone, never a code); the list's pages and my room's settings go to the host; "עדיין כאן?" is
 * kept until answered (stillHere sends the command once) or closed by the server (idleCheck null, or a view that
 * is no longer a waiting public room), a roomNotice answers it and is kept for the table; my
 * own entry that found the room reset to private keeps that note; ackNotice() clears it; leaving and reset forget
 * them.
 */

function setup() {
  const server = new FakeRoomsServer();
  const made = fakeRoomHost(server);
  const deps: RoomStoreDeps = {
    host: () => made.host,
    now: () => made.clock.now,
    owner: () => 'uid-1',
    saved: { remember: jest.fn(), forget: jest.fn(), toResume: () => null },
    startGame: jest.fn(),
    gameRunning: () => false,
  };
  return { server, store: createRoomStore(deps) };
}

describe('M32 the room store, phase B', () => {
  it('joinPublic: an entry like any other (entering "list", then the room kept)', async () => {
    const { store, server } = setup();
    const pending = store.getState().joinPublic('r1');
    expect(store.getState().entering).toBe('list');
    const out = await pending;
    expect(out.ok).toBe(true);
    expect(store.getState().entering).toBeNull();
    expect(store.getState().current?.roomId).toBe('r1');
    expect(server.calls.map((c) => c.route)).toEqual(['publicJoin']);
  });

  it('the list and the settings go to the host', async () => {
    const { store, server } = setup();
    server.myRoomValue = myRoomOf();
    await store.getState().publicRooms({ type: 'hard' }, 'list');
    const out = await store.getState().updateMine({ visibility: 'public', language: 'he' });
    expect(out.ok && out.value).toMatchObject({ visibility: 'public', language: 'he' });
    expect(server.calls).toEqual([
      { route: 'publicList', body: { type: 'hard' } },
      { route: 'patchMine', body: { visibility: 'public', language: 'he' } },
    ]);
  });

  it('"עדיין כאן?" kept until answered; "אני כאן" sends stillHere once', async () => {
    const { store, server } = setup();
    await store.getState().enterMine();
    server.last!.state(roomStateOf({ ownerId: ME_ID, visibility: 'public' }));
    server.last!.emit('idleCheck', { deadline: 2_000_000 });
    await flush();
    expect(store.getState().idleCheck).toMatchObject({ deadline: 2_000_000 });
    store.getState().stillHere();
    store.getState().stillHere();
    expect(store.getState().idleCheck).toBeNull();
    expect(server.last!.sent.filter((m) => m.type === 'stillHere')).toHaveLength(1);
  });

  it('"עדיין כאן?" closed by the server (idleCheck null) goes without a stillHere', async () => {
    const { store, server } = setup();
    await store.getState().enterMine();
    server.last!.state(roomStateOf({ ownerId: ME_ID, visibility: 'public' }));
    server.last!.emit('idleCheck', { deadline: 2_000_000 });
    await flush();
    expect(store.getState().idleCheck).not.toBeNull();
    server.last!.emit('idleCheck', { deadline: null });
    await flush();
    expect(store.getState().idleCheck).toBeNull();
    expect(server.last!.sent.filter((m) => m.type === 'stillHere')).toHaveLength(0);
  });

  it('"עדיין כאן?" goes when the room is no longer a waiting public room (private, or a game)', async () => {
    const { store, server } = setup();
    await store.getState().enterMine();
    server.last!.state(roomStateOf({ ownerId: ME_ID, visibility: 'public' }));
    server.last!.emit('idleCheck', { deadline: 2_000_000 });
    await flush();
    // Another public, waiting view keeps it.
    server.last!.state(roomStateOf({ ownerId: ME_ID, visibility: 'public' }));
    await flush();
    expect(store.getState().idleCheck).not.toBeNull();
    server.last!.state(roomStateOf({ ownerId: ME_ID, visibility: 'private' }));
    await flush();
    expect(store.getState().idleCheck).toBeNull();

    server.last!.state(roomStateOf({ ownerId: ME_ID, visibility: 'public' }));
    server.last!.emit('idleCheck', { deadline: 3_000_000 });
    await flush();
    server.last!.state(
      roomStateOf({
        ownerId: ME_ID,
        visibility: 'public',
        phase: 'starting',
        game: { startsAt: null, players: [ME_ID, DANA_ID] },
      }),
    );
    await flush();
    expect(store.getState().idleCheck).toBeNull();
  });

  it('a roomNotice answers the question and is kept for the table until said', async () => {
    const { store, server } = setup();
    await store.getState().enterMine();
    server.last!.emit('idleCheck', { deadline: 2_000_000 });
    server.last!.emit('roomNotice', { notice: 'privateIdle' });
    await flush();
    expect(store.getState().idleCheck).toBeNull();
    expect(store.getState().notice).toMatchObject({ kind: 'notice', notice: 'privateIdle' });
    store.getState().ackNotice();
    expect(store.getState().notice).toBeNull();
  });

  it('my entry found the room reset to private: the note says why', async () => {
    const { store, server } = setup();
    server.answerOnce('enterMine', { ok: true, value: ticketOf({ visibilityReset: 'level' }) });
    await store.getState().enterMine();
    expect(store.getState().notice).toMatchObject({ kind: 'reset', reset: 'level' });
  });

  it('leaving forgets the question; reset forgets both', async () => {
    const { store, server } = setup();
    await store.getState().enterMine();
    server.last!.emit('idleCheck', { deadline: 2_000_000 });
    server.last!.emit('roomNotice', { notice: 'privateAdmin' });
    server.last!.emit('idleCheck', { deadline: 3_000_000 });
    await flush();
    await store.getState().leave();
    expect(store.getState().idleCheck).toBeNull();
    store.getState().reset();
    expect(store.getState().notice).toBeNull();
  });
});
