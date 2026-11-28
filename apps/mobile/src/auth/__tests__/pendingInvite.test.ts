import Storage from 'expo-sqlite/kv-store';

import { LINKS_UI } from '../../config/links';
import {
  activityOf,
  type ActivitySources,
  announceLink,
  askAboutLink,
  clearArrival,
  clearPrompt,
  closePrompt,
  forgetInvite,
  forgetRoom,
  inviteCodeOf,
  linkStepOf,
  markStarted,
  pendingInviteCode,
  rememberInvite,
  rememberRoom,
  roomToResume,
  roomToResumeOf,
  sanitizeSaved,
  setGoing,
  usePendingInvite,
} from '../pendingInvite';

/**
 * A room link's way into the app (friends-room.md §6.5, §6.6, D88): the pending invite through a sign-in, the
 * room the app goes back to after it was closed, and what a link asks when the player is busy.
 */

const T0 = 1_760_000_000_000;
const MIN = 60_000;
const KEY = 'friends-links';

const reset = () =>
  usePendingInvite.setState({
    invite: null,
    room: null,
    arrival: null,
    started: false,
    prompt: null,
    going: null,
  });

/** What the phone kept, read back as a new run would (synchronously, before the first render). */
const reload = async (saved: unknown) => {
  // The store writes itself to disk on every change: cleared first, then the saved state, then read.
  reset();
  await Storage.setItem(KEY, JSON.stringify({ version: 1, state: saved }));
  await usePendingInvite.persist.rehydrate();
  return usePendingInvite.getState();
};

beforeEach(reset);

describe('the pending invite [D88]', () => {
  it('a link keeps its code; good for 60 minutes (LINKS_UI.pendingInviteTtlMs), then forgotten', () => {
    rememberInvite('K7M4QX', T0);
    expect(pendingInviteCode(T0)).toBe('K7M4QX');
    expect(pendingInviteCode(T0 + 59 * MIN)).toBe('K7M4QX');
    expect(pendingInviteCode(T0 + LINKS_UI.pendingInviteTtlMs)).toBeNull();
    // A clock that went back: not trusted.
    expect(pendingInviteCode(T0 - 1)).toBeNull();
    expect(
      inviteCodeOf({ code: 'K7M4QX', at: T0 }, T0 + 10 * MIN, { pendingInviteTtlMs: 5 * MIN }),
    ).toBeNull();
  });

  it('a newer link replaces it; forgetting it once used', () => {
    rememberInvite('K7M4QX', T0);
    rememberInvite('C5D8G2', T0 + MIN);
    expect(pendingInviteCode(T0 + MIN)).toBe('C5D8G2');
    forgetInvite();
    expect(pendingInviteCode(T0 + MIN)).toBeNull();
  });

  it('only a room code is kept (canonical: six symbols, a letter and a digit); an old 6-digit one never [M11]', () => {
    for (const bad of ['123456', 'K7M4Q', 'K7M4QXX', 'k7m4qx', 'CDFGHJ', '234567', 'K0M4QX', ''])
      rememberInvite(bad, T0);
    expect(usePendingInvite.getState().invite).toBeNull();
  });

  it('on disk at once, so an app closed mid-registration still has it at the next start', async () => {
    rememberInvite('K7M4QX', T0);
    const saved = JSON.parse((await Storage.getItem(KEY))!) as { state: unknown };
    expect(saved.state).toEqual({ invite: { code: 'K7M4QX', at: T0 }, room: null });
    const state = await reload(saved.state);
    expect(state.invite).toEqual({ code: 'K7M4QX', at: T0 });
  });

  it('what was saved is read back only when it is what this file writes', async () => {
    for (const invite of [
      { code: '123456', at: T0 },
      { code: 'K7M4Q', at: T0 },
      { code: 123456, at: T0 },
      { code: 'K7M4QX', at: 'yesterday' },
      { code: 'K7M4QX', at: -1 },
      { code: 'K7M4QX' },
      'K7M4QX',
      null,
    ])
      expect((await reload({ invite })).invite).toBeNull();
    expect(sanitizeSaved(null)).toEqual({});
    expect(sanitizeSaved('x')).toEqual({});
    // Nothing of the moment (a question, a link on its way) is kept.
    expect((await reload({ arrival: { code: 'K7M4QX', seq: 1 }, started: true })).arrival).toBeNull();
    expect(usePendingInvite.getState().started).toBe(false);
  });
});

describe('the current room: back to it after the app was closed (rooms spec 16.3, 16.9) [M2, M11]', () => {
  const ROOM = '0b7c2f8e-4a51-4c7e-9d2a-6f1e3b9c8a01';
  const room = (o: Partial<{ until: number; mine: boolean; back: string; roomId: string }> = {}) => ({
    roomId: ROOM,
    back: 'signed-ticket',
    until: T0 + 6 * 60 * MIN,
    mine: false,
    ...o,
  });

  it('kept as { roomId, back, until, mine } for its account, never the code; back to it only before `until`', () => {
    rememberRoom(room(), 'uid-1');
    expect(usePendingInvite.getState().room).toEqual({ ...room(), owner: 'uid-1' });
    expect(roomToResume('uid-1', T0 + 5 * 60 * MIN)).toEqual(room());
    expect(roomToResume('uid-1', T0 + 6 * 60 * MIN)).toBeNull();
    expect(roomToResume('uid-2', T0)).toBeNull();
    expect(roomToResume(null, T0)).toBeNull();
    expect(roomToResumeOf({ ...room({ until: T0 + MIN }), owner: 'u' }, 'u', T0 + 2 * MIN)).toBeNull();
    expect(JSON.stringify(usePendingInvite.getState().room)).not.toMatch(/K7M4QX|code/);
  });

  it('forgotten when the phone is out of it; kept on disk with its owner', async () => {
    rememberRoom(room({ mine: true }), 'uid-1');
    const saved = JSON.parse((await Storage.getItem(KEY))!) as { state: { room: unknown } };
    expect(saved.state.room).toEqual({ ...room({ mine: true }), owner: 'uid-1' });
    expect((await reload(saved.state)).room).toEqual({ ...room({ mine: true }), owner: 'uid-1' });
    forgetRoom();
    expect(roomToResume('uid-1', T0)).toBeNull();
    for (const bad of [
      { ...room(), owner: '' },
      { ...room(), owner: 'x'.repeat(129) },
      room(),
      { ...room({ roomId: 'not-a-uuid' }), owner: 'u' },
      { ...room({ back: '' }), owner: 'u' },
      { roomId: ROOM, back: 'b', until: T0, owner: 'u' },
    ])
      expect((await reload({ room: bad })).room).toBeNull();
  });

  it('M11: a room kept by an app before A1 (a 6-digit code) is dropped when it is read', async () => {
    expect((await reload({ room: { code: '123456', owner: 'uid-1', at: T0 } })).room).toBeNull();
  });

  it('needs a room and an account', () => {
    rememberRoom(room({ roomId: 'x' }), 'uid-1');
    rememberRoom(room(), '');
    expect(usePendingInvite.getState().room).toBeNull();
  });
});

describe('a link while the app runs (§6.6)', () => {
  it('each link is an arrival of its own (the same room twice too), until handled', () => {
    announceLink('K7M4QX');
    const first = usePendingInvite.getState().arrival;
    announceLink('K7M4QX');
    const second = usePendingInvite.getState().arrival;
    expect(first?.code).toBe('K7M4QX');
    expect(second).toEqual({ code: 'K7M4QX', seq: first!.seq + 1 });
    clearArrival();
    expect(usePendingInvite.getState().arrival).toBeNull();
    announceLink('nope');
    expect(usePendingInvite.getState().arrival).toBeNull();
  });

  it('a question stays while its dialog leaves, then goes', () => {
    askAboutLink('leavePractice', 'K7M4QX');
    expect(usePendingInvite.getState().prompt).toEqual({
      question: 'leavePractice',
      code: 'K7M4QX',
      open: true,
    });
    closePrompt();
    expect(usePendingInvite.getState().prompt).toEqual({
      question: 'leavePractice',
      code: 'K7M4QX',
      open: false,
    });
    clearPrompt();
    expect(usePendingInvite.getState().prompt).toBeNull();
    // An open question is not cleared by a dialog that left before it.
    askAboutLink('inGame', 'C5D8G2');
    clearPrompt();
    expect(usePendingInvite.getState().prompt?.open).toBe(true);
  });

  it('the start mark and the way into a room are of this run only', () => {
    markStarted();
    setGoing('K7M4QX');
    expect(usePendingInvite.getState()).toMatchObject({ started: true, going: 'K7M4QX' });
    setGoing(null);
    expect(usePendingInvite.getState().going).toBeNull();
  });
});

describe('what the player is in the middle of', () => {
  const view = (status: string) => ({ getView: () => ({ status }) });
  const online = (o: { hasGame?: boolean; status?: string; over?: boolean; startsAt?: number }) => ({
    hasGame: o.hasGame ?? false,
    getView: () => ({ status: o.over ? 'over' : 'running' }),
    online: { status: o.status ?? 'live', startsAt: o.startsAt ?? null },
  });
  const of = (s: Partial<ActivitySources>) =>
    activityOf({ path: '', session: null, online: null, match: null, friendsRoom: null, ...s });

  it('nothing: idle (Home, the menus)', () => {
    expect(of({})).toEqual({ kind: 'idle' });
    expect(of({ path: 'modes' })).toEqual({ kind: 'idle' });
  });

  it('a practice on the game screen, or a stage: practice (over: idle)', () => {
    expect(of({ path: 'game', session: view('running') })).toEqual({ kind: 'practice' });
    expect(of({ path: 'game', session: view('paused') })).toEqual({ kind: 'practice' });
    expect(of({ path: 'game', session: view('over') })).toEqual({ kind: 'idle' });
    expect(of({ path: 'levels/play' })).toEqual({ kind: 'practice' });
    // A practice the store still holds while Home is on screen is not under way.
    expect(of({ path: '', session: view('running') })).toEqual({ kind: 'idle' });
  });

  it('a ranked search: search; its match found, before GO and after: game', () => {
    expect(of({ path: 'match', match: {} })).toEqual({ kind: 'search' });
    expect(of({ match: {}, online: online({ status: 'lobby' }) })).toEqual({ kind: 'game' });
    expect(of({ match: {}, online: online({ hasGame: true }) })).toEqual({ kind: 'game' });
  });

  it('the permanent room at its table: room, with its code when I may see it; its game: game', () => {
    expect(of({ room: { code: 'K7M4QX' } })).toEqual({ kind: 'room', code: 'K7M4QX' });
    expect(of({ room: { code: null } })).toEqual({ kind: 'room', code: null });
    expect(of({ room: { code: null }, online: online({ hasGame: true }) })).toEqual({ kind: 'game' });
    expect(of({ room: { code: null }, online: online({ status: 'lobby', startsAt: 5 }) })).toEqual({
      kind: 'game',
    });
    // Its game over (the results): at the room again.
    expect(of({ room: { code: null }, online: online({ hasGame: true, over: true }) })).toEqual({
      kind: 'room',
      code: null,
    });
    // A guest who may not see the code: a link to any room asks first.
    expect(linkStepOf({ kind: 'room', code: null }, 'K7M4QX')).toEqual({
      kind: 'ask',
      question: 'switchRoom',
    });
  });

  it("a friends room before its game: room, with that room's code; its game: game", () => {
    expect(of({ path: 'friends/room', online: online({ status: 'lobby' }), friendsRoom: 'C5D8G2' })).toEqual({
      kind: 'room',
      code: 'C5D8G2',
    });
    expect(of({ online: online({ status: 'reconnecting' }), friendsRoom: 'C5D8G2' })).toEqual({
      kind: 'room',
      code: 'C5D8G2',
    });
    expect(of({ online: online({ hasGame: true }), friendsRoom: 'C5D8G2' })).toEqual({ kind: 'game' });
  });

  it("a friends room's 3… 2… 1… (the host started, no board yet): game, so a link asks inGame", () => {
    const counting = of({ online: online({ status: 'lobby', startsAt: 5000 }), friendsRoom: 'C5D8G2' });
    expect(counting).toEqual({ kind: 'game' });
    expect(linkStepOf(counting, 'K7M4QX')).toEqual({ kind: 'ask', question: 'inGame' });
  });

  it('an online game that is over, or a connection that closed: idle', () => {
    expect(of({ online: online({ hasGame: true, over: true }) })).toEqual({ kind: 'idle' });
    expect(of({ online: online({ hasGame: true, status: 'closed' }) })).toEqual({ kind: 'idle' });
    expect(of({ online: online({ status: 'closed' }) })).toEqual({ kind: 'idle' });
  });
});

describe('what a link does (§6.6)', () => {
  it('free: straight in; already in that room: nothing', () => {
    expect(linkStepOf({ kind: 'idle' }, 'K7M4QX')).toEqual({ kind: 'enter' });
    expect(linkStepOf({ kind: 'room', code: 'K7M4QX' }, 'K7M4QX')).toEqual({ kind: 'here' });
  });

  it('busy: asks first', () => {
    expect(linkStepOf({ kind: 'practice' }, 'K7M4QX')).toEqual({ kind: 'ask', question: 'leavePractice' });
    expect(linkStepOf({ kind: 'search' }, 'K7M4QX')).toEqual({ kind: 'ask', question: 'cancelSearch' });
    expect(linkStepOf({ kind: 'room', code: 'C5D8G2' }, 'K7M4QX')).toEqual({
      kind: 'ask',
      question: 'switchRoom',
    });
    expect(linkStepOf({ kind: 'game' }, 'K7M4QX')).toEqual({ kind: 'ask', question: 'inGame' });
  });
});
