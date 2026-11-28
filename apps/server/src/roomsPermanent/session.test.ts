import { INITIAL_RATING } from '@sudoku-fight/engine';
import { ROOM_RULES } from '@sudoku-fight/protocol';

import { fakeClock, type FakeClock } from '../testing';
import type { RoomEntryVia, RoomMemberProfile } from './rules';
import { RoomSession, type RoomSessionOptions } from './session';

/**
 * The live session of a permanent room (docs/05-ROOMS-SPEC.md §5, §6, §7.1, §9, §15) [S2–S9], with the
 * cases that moved here from the temporary friends room (friends/lobby.test.ts): seats in arrival order,
 * reservations, the same account again, a block inside the room, closing.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const profile = (id: string, ratings: RoomMemberProfile['ratings'] = {}): RoomMemberProfile => ({
  id,
  name: `${id[0]!.toUpperCase()}${id.slice(1)}`,
  avatarId: 'noam',
  country: 'IL',
  ratings,
});

let clock: FakeClock;
beforeEach(() => {
  clock = fakeClock();
});

/** A session of Ana's room, Ana connected. */
function open(o: Partial<RoomSessionOptions> = {}): RoomSession {
  const s = new RoomSession({
    roomId: 'room-ana',
    sessionId: 's1',
    owner: profile('ana'),
    gameType: 'normal',
    now: clock.now,
    ...o,
  });
  expect(s.connect(o.owner ?? profile('ana'))).toEqual({ ok: true, takeover: false, returning: true });
  return s;
}

/** Reserved, then connected: a new guest's seat. */
function seat(s: RoomSession, id: string, entry: RoomEntryVia = 'code'): void {
  expect(s.reserve(id, entry)).toEqual({ ok: true, seat: 'new' });
  expect(s.connect(profile(id))).toEqual({ ok: true, takeover: false, returning: false });
}

const ids = (s: RoomSession) => s.snapshot().members.map((m) => m.id);
const memberOf = (s: RoomSession, id: string) => s.snapshot().members.find((m) => m.id === id);

/** Ana and Ben (ready) play; GO. */
function playing(s: RoomSession, ...guests: string[]): void {
  for (const g of guests) expect(s.setReady(g, true).ok).toBe(true);
  expect(s.start('ana').ok).toBe(true);
  s.countdown(clock.now() + 3000);
  s.gameStarted();
}

describe('S2 the session: opens with the owner, one per room, closes when the owner goes', () => {
  it('opens with the owner as its only member; the owner holds the seat until the app connects', () => {
    const s = new RoomSession({
      roomId: 'room-ana',
      sessionId: 's1',
      owner: profile('ana'),
      gameType: 'normal',
      now: clock.now,
    });
    expect(s.ownerId).toBe('ana');
    expect(s.openedAt).toBe(clock.now());
    expect(s.snapshot().members).toEqual([
      expect.objectContaining({ id: 'ana', role: 'owner', presence: 'away', entry: 'owner' }),
    ]);
    expect(s.connect(profile('ana')).ok).toBe(true);
    expect(s.presenceOf('ana')).toBe('here');
    expect(s.visibility).toBe('private');
    expect(s.locked).toBe(false);
    expect(s.phase).toBe('waiting');
  });

  it('an owner whose app never connects: the session closes when the seat hold lapses', () => {
    const s = new RoomSession({
      roomId: 'room-ana',
      sessionId: 's1',
      owner: profile('ana'),
      gameType: 'normal',
      now: clock.now,
    });
    expect(s.nextDeadline()).toBe(clock.now() + ROOM_RULES.lastSeatHoldMs);
    clock.advance(ROOM_RULES.lastSeatHoldMs);
    expect(s.expire()).toEqual({ out: [{ id: 'ana', reason: 'ownerAway' }], closed: 'ownerAway' });
  });

  it('the owner leaving closes it: the guests get ownerLeft, the owner no message', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    expect(s.leave('ana')).toEqual({
      out: [
        { id: 'ana', reason: null },
        { id: 'ben', reason: 'ownerLeft' },
        { id: 'cy', reason: 'ownerLeft' },
      ],
      closed: 'ownerLeft',
    });
    expect(s.isClosed).toBe(true);
    expect(s.closedReason).toBe('ownerLeft');
    expect(s.reserve('dan', 'code')).toEqual({ ok: false, error: 'notOpen' });
    expect(s.connect(profile('ben'))).toEqual({ ok: false, error: 'notOpen' });
    expect(s.nextDeadline()).toBeNull();
    expect(s.leave('ana')).toEqual({ out: [], closed: null });
  });

  it("the owner's hold running out closes it (6 h, private)", () => {
    const s = open();
    seat(s, 'ben');
    expect(s.drop('ana')).toBe(clock.now() + 6 * HOUR);
    expect(s.presenceOf('ana')).toBe('away');
    clock.advance(6 * HOUR - 1);
    expect(s.expire()).toEqual({ out: [], closed: null });
    clock.advance(1);
    expect(s.expire()).toEqual({
      out: [
        { id: 'ana', reason: 'ownerAway' },
        { id: 'ben', reason: 'ownerAway' },
      ],
      closed: 'ownerAway',
    });
  });

  it('the owner coming back in time keeps the same session; the role never passes', () => {
    const s = open();
    seat(s, 'ben');
    s.drop('ana');
    clock.advance(5 * HOUR);
    expect(s.expire()).toEqual({ out: [], closed: null });
    expect(s.ownerId).toBe('ana');
    expect(memberOf(s, 'ben')?.role).toBe('guest');
    expect(s.connect(profile('ana'))).toEqual({ ok: true, takeover: false, returning: true });
    clock.advance(2 * HOUR);
    expect(s.expire().closed).toBeNull();
    expect(s.sessionId).toBe('s1');
  });

  it('close() empties it for good (an admin, a server update)', () => {
    const s = open();
    seat(s, 'ben');
    expect(s.close('serverRestart')).toEqual({
      out: [
        { id: 'ana', reason: 'serverRestart' },
        { id: 'ben', reason: 'serverRestart' },
      ],
      closed: 'serverRestart',
    });
    expect(s.close('closed')).toEqual({ out: [], closed: null });
    expect(s.memberCount).toBe(0);
  });
});

describe('S3 "נסגר בסוף המשחק"', () => {
  it('the owner leaves during a game: closing, the waiting guests stay, it closes at gameOver', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    playing(s, 'ben');
    expect(s.leave('ana')).toEqual({ out: [], closed: null, closing: true });
    expect(s.closing).toBe(true);
    expect(s.entryView('dan').closing).toBe(true);
    expect(ids(s)).toEqual(['ana', 'ben', 'cy']);
    expect(s.ownerId).toBe('ana');
    expect(s.lit()).toEqual([]);
    const over = s.gameOver();
    expect(over.closed).toBe('ownerLeft');
    expect(over.out.map((o) => o.id)).toEqual(['ana', 'ben', 'cy']);
  });

  it('the owner coming back before the end cancels it, in the same session', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    playing(s, 'ben', 'cy');
    s.leave('ana');
    expect(s.closing).toBe(true);
    expect(s.connect(profile('ana')).ok).toBe(true);
    expect(s.closing).toBe(false);
    expect(s.gameOver()).toEqual({ out: [], closed: null });
    expect(s.isClosed).toBe(false);
    expect(s.ownerId).toBe('ana');
  });

  it("the owner's hold running out during a game: closing (ownerAway), closed at gameOver", () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    s.setSitOut('ana', true);
    playing(s, 'ben', 'cy');
    expect(s.drop('ana')).toBe(clock.now() + 6 * HOUR);
    clock.advance(6 * HOUR);
    expect(s.expire()).toEqual({ out: [], closed: null, closing: true });
    expect(s.gameOver().closed).toBe('ownerAway');
  });

  it("a suspended owner: closing for good, the owner's return does not cancel it [R53]", () => {
    const s = open();
    seat(s, 'ben');
    playing(s, 'ben');
    expect(s.suspend('ana')).toEqual({ out: [], closed: null, closing: true });
    s.connect(profile('ana'));
    expect(s.closing).toBe(true);
    expect(s.gameOver().closed).toBe('closed');
  });

  it('a suspended owner with no game: the session closes at once', () => {
    const s = open();
    seat(s, 'ben');
    expect(s.suspend('ana')?.closed).toBe('closed');
  });

  it('a suspended guest goes now, or at gameOver when playing', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    expect(s.suspend('cy')).toEqual({ out: [{ id: 'cy', reason: 'closed' }], closed: null });
    playing(s, 'ben');
    expect(s.suspend('ben')).toEqual({ out: [], closed: null });
    expect(ids(s)).toEqual(['ana', 'ben']);
    expect(s.gameOver()).toEqual({ out: [{ id: 'ben', reason: 'closed' }], closed: null });
    expect(s.suspend('nobody')).toBeNull();
  });
});

describe('S41 the admin\'s "סגור את החדר" (A2, D163)', () => {
  it('no game: the session closes now, everyone told `closed`', () => {
    const s = open();
    seat(s, 'ben');
    expect(s.adminClose()).toEqual({
      out: [
        { id: 'ana', reason: 'closed' },
        { id: 'ben', reason: 'closed' },
      ],
      closed: 'closed',
    });
    expect(s.isClosed).toBe(true);
    expect(s.adminClose()).toEqual({ out: [], closed: null });
  });

  it('a game running: it plays to the end, then closes; the owner here, leaving or coming back changes nothing', () => {
    const s = open();
    seat(s, 'ben');
    playing(s, 'ben');
    expect(s.adminClose()).toEqual({ out: [], closed: null, closing: true });
    expect(s.closing).toBe(true);
    expect(s.presenceOf('ana')).toBe('inGame');
    // The owner leaves and comes back during the game: still closing, and with the admin's reason.
    s.leave('ana');
    s.connect(profile('ana'));
    expect(s.closing).toBe(true);
    expect(s.gameOver()).toEqual({
      out: [
        { id: 'ana', reason: 'closed' },
        { id: 'ben', reason: 'closed' },
      ],
      closed: 'closed',
    });
  });
});

describe('the settings the session keeps (A2)', () => {
  it('the tagline and the visibility, as opened and as changed', () => {
    const s = open({ tagline: 'serious', visibility: 'public' });
    expect([s.tagline, s.visibility, s.snapshot().tagline]).toEqual(['serious', 'public', 'serious']);
    s.setTagline(null);
    s.setVisibility('private');
    expect([s.tagline, s.visibility, s.snapshot().tagline]).toEqual([null, 'private', null]);
    expect(open().tagline).toBeNull();
  });
});

describe("S4 the holds: owner 6 h, guest 30 min (private); a leaver's grace starts at gameOver", () => {
  it('a guest away 30 minutes loses the seat, with no message, and joins left[]', () => {
    const s = open();
    seat(s, 'ben');
    expect(s.drop('ben')).toBe(clock.now() + 30 * MINUTE);
    expect(s.nextDeadline()).toBe(clock.now() + 30 * MINUTE);
    clock.advance(30 * MINUTE - 1);
    expect(s.expire().out).toEqual([]);
    clock.advance(1);
    expect(s.expire()).toEqual({ out: [{ id: 'ben', reason: null }], closed: null });
    expect(s.snapshot().left).toEqual([{ id: 'ben', name: 'Ben', avatarId: 'noam', via: 'code' }]);
  });

  it('a guest back within the hold takes the same seat, in the same place in the order', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    s.drop('ben');
    clock.advance(29 * MINUTE);
    expect(s.connect(profile('ben'))).toEqual({ ok: true, takeover: false, returning: true });
    expect(ids(s)).toEqual(['ana', 'ben', 'cy']);
    expect(s.presenceOf('ben')).toBe('here');
  });

  it('a public session holds 5 minutes for the owner and 2 for a guest', () => {
    const s = open({ visibility: 'public' });
    seat(s, 'ben', 'list');
    expect(s.drop('ben')).toBe(clock.now() + 2 * MINUTE);
    expect(s.drop('ana')).toBe(clock.now() + 5 * MINUTE);
  });

  it('a player who left the game keeps the seat until gameOver; the 30 minutes start there', () => {
    const s = open();
    seat(s, 'ben');
    playing(s, 'ben');
    expect(s.drop('ben')).toBeNull();
    s.playerLeftGame('ben');
    clock.advance(2 * HOUR);
    expect(s.expire().out).toEqual([]);
    expect(ids(s)).toEqual(['ana', 'ben']);
    expect(s.gameOver()).toEqual({ out: [], closed: null });
    expect(s.nextDeadline()).toBe(clock.now() + 30 * MINUTE);
    clock.advance(30 * MINUTE);
    expect(s.expire().out).toEqual([{ id: 'ben', reason: null }]);
  });

  it('a waiting guest who goes away during a game is on the clock at once', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    playing(s, 'ben');
    expect(s.drop('cy')).toBe(clock.now() + 30 * MINUTE);
  });

  it('a surrendered player waits at the table: not in the game, lamp off, no ready until gameOver', () => {
    const s = open();
    seat(s, 'ben');
    playing(s, 'ben');
    s.playerLeftGame('ben');
    expect(s.presenceOf('ben')).toBe('here');
    expect(memberOf(s, 'ben')?.ready).toBe(false);
    expect(s.setReady('ben', true)).toEqual({ ok: false, reason: 'gameRunning' });
    s.gameOver();
    expect(s.setReady('ben', true)).toEqual({ ok: true, value: true });
  });
});

describe('S5 capacity: 4, a reserved seat holds 30 s, two on the last seat', () => {
  it('seats keep the order people came in; the fifth gets roomFull', () => {
    const s = open();
    for (const id of ['ben', 'cy', 'dan']) seat(s, id);
    expect(ids(s)).toEqual(['ana', 'ben', 'cy', 'dan']);
    expect(s.taken).toBe(ROOM_RULES.maxMembers);
    expect(s.reserve('eve', 'code')).toEqual({ ok: false, error: 'roomFull' });
  });

  it('two on the last seat: the first the server took has it; the hold lapses after 30 s', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    expect(s.reserve('dan', 'code')).toEqual({ ok: true, seat: 'new' });
    expect(s.reserve('eve', 'code')).toEqual({ ok: false, error: 'roomFull' });
    expect(s.memberIds()).toEqual(['ana', 'ben', 'cy', 'dan']);
    clock.advance(ROOM_RULES.lastSeatHoldMs);
    expect(s.connect(profile('dan'))).toEqual({ ok: false, error: 'notOpen' });
    expect(s.reserve('eve', 'code')).toEqual({ ok: true, seat: 'new' });
  });

  it('an away seat counts towards the 4; a cancelled reservation frees its seat', () => {
    const s = open();
    for (const id of ['ben', 'cy', 'dan']) seat(s, id);
    s.drop('dan');
    expect(s.reserve('eve', 'code')).toEqual({ ok: false, error: 'roomFull' });
    const t = open({ sessionId: 's2' });
    expect(t.reserve('ben', 'code').ok).toBe(true);
    expect(t.memberIds()).toEqual(['ana', 'ben']);
    t.cancel('ben');
    expect(t.memberIds()).toEqual(['ana']);
  });

  it('a member reserving again keeps the seat it holds (held), even in a full room', () => {
    const s = open();
    for (const id of ['ben', 'cy', 'dan']) seat(s, id);
    expect(s.reserve('ben', 'code')).toEqual({ ok: true, seat: 'held' });
    expect(s.entryView('ben')).toMatchObject({ holdsSeat: true, heldVia: 'code', freeSeats: 0 });
  });

  it('after a server update, the seats are kept for return-ticket holders until the hold ends', () => {
    const until = clock.now() + ROOM_RULES.restartHoldMs;
    const s = open({ restartHold: { until, seats: 3 } });
    expect(s.freeSeats()).toBe(0);
    expect(s.reserve('eve', 'code')).toEqual({ ok: false, error: 'roomFull' });
    expect(s.freeSeats(true)).toBe(3);
    expect(s.reserve('ben', 'code', 'ticket')).toEqual({ ok: true, seat: 'new' });
    expect(s.connect(profile('ben')).ok).toBe(true);
    expect(s.entryView('eve')).toMatchObject({ freeSeats: 0, freeSeatsForTicket: 2 });
    clock.set(until);
    expect(s.freeSeats()).toBe(2);
    expect(s.reserve('eve', 'code')).toEqual({ ok: true, seat: 'new' });
  });
});

describe('S6 "מוכן" [R71]', () => {
  it("the owner's lamp is lit by default; a guest's is off until set; away is never lit", () => {
    const s = open();
    seat(s, 'ben');
    expect(memberOf(s, 'ana')?.ready).toBe(true);
    expect(memberOf(s, 'ben')?.ready).toBe(false);
    expect(s.setReady('ben', true)).toEqual({ ok: true, value: true });
    expect(s.lit()).toEqual(['ana', 'ben']);
    s.drop('ben');
    expect(memberOf(s, 'ben')?.ready).toBe(false);
    s.connect(profile('ben'));
    expect(memberOf(s, 'ben')?.ready).toBe(false); // going away put the lamp out
    s.drop('ana');
    expect(s.lit()).toEqual([]);
  });

  it('"אני לא משחק הפעם" puts the owner\'s lamp out and is kept from game to game', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    expect(s.setSitOut('ana', true)).toEqual({ ok: true, value: true });
    expect(s.sitOut).toBe(true);
    playing(s, 'ben', 'cy');
    expect(s.gameInfo?.players).toEqual(['ben', 'cy']);
    s.gameOver();
    expect(s.sitOut).toBe(true);
    expect(memberOf(s, 'ana')?.ready).toBe(false);
    // The owner's lamp switch is the same thing turned over.
    expect(s.setReady('ana', true)).toEqual({ ok: true, value: true });
    expect(s.sitOut).toBe(false);
  });

  it('whoever played is unlit at gameOver (the owner back to lit); a waiting guest keeps the lamp', () => {
    const s = open();
    seat(s, 'ben');
    playing(s, 'ben');
    seat(s, 'cy');
    expect(s.setReady('cy', true)).toEqual({ ok: true, value: true });
    expect(s.setReady('ben', false)).toEqual({ ok: false, reason: 'gameRunning' });
    s.gameOver();
    expect(memberOf(s, 'ben')).toMatchObject({ ready: false, presence: 'inResults' });
    expect(memberOf(s, 'ana')).toMatchObject({ ready: true, presence: 'inResults' });
    expect(memberOf(s, 'cy')).toMatchObject({ ready: true, presence: 'here' });
    s.returnedToTable('ben');
    expect(s.presenceOf('ben')).toBe('here');
  });

  it('"התחל משחק" needs 2 lit lamps; its players are the lit members, in their order', () => {
    const s = open();
    expect(s.start('ana')).toEqual({ ok: false, reason: 'notEnoughPlayers' });
    seat(s, 'ben');
    seat(s, 'cy');
    expect(s.start('ana')).toEqual({ ok: false, reason: 'notEnoughPlayers' });
    s.setReady('cy', true);
    expect(s.start('ana')).toEqual({ ok: true, value: { players: ['ana', 'cy'] } });
  });

  it('an away member never counts, ready or not', () => {
    const s = open();
    seat(s, 'ben');
    s.setReady('ben', true);
    s.drop('ben');
    expect(s.start('ana')).toEqual({ ok: false, reason: 'notEnoughPlayers' });
  });
});

describe('S7 "התחל משחק" and the phases', () => {
  it('the owner only; waiting → starting → playing → waiting at gameOver, even while all are in the results', () => {
    const s = open({ owner: profile('ana', { normal: 1530 }) });
    seat(s, 'ben');
    s.setReady('ben', true);
    expect(s.start('ben')).toEqual({ ok: false, reason: 'notOwner' });
    expect(s.start('ana').ok).toBe(true);
    expect(s.phase).toBe('starting');
    expect(s.gameInfo).toEqual({ startsAt: null, players: ['ana', 'ben'] });
    s.countdown(clock.now() + 3000);
    expect(s.gameInfo?.startsAt).toBe(clock.now() + 3000);
    clock.advance(3000);
    s.gameStarted();
    expect(s.phase).toBe('playing');
    expect(s.games).toBe(1);
    expect(s.gameStartedAt).toBe(clock.now());
    expect(s.presenceOf('ben')).toBe('inGame');
    s.gameOver();
    expect(s.phase).toBe('waiting');
    expect(s.gameInfo).toBeNull();
    expect(s.gameStartedAt).toBeNull();
    expect(s.snapshot().members.map((m) => m.presence)).toEqual(['inResults', 'inResults']);
  });

  it('one game at a time: no second start while one runs, even with two ready waiting', () => {
    const s = open();
    seat(s, 'ben');
    playing(s, 'ben');
    seat(s, 'cy');
    seat(s, 'dan');
    s.setReady('cy', true);
    s.setReady('dan', true);
    expect(s.start('ana')).toEqual({ ok: false, reason: 'gameRunning' });
  });

  it('a game that failed to open: waiting again, the lamps kept', () => {
    const s = open();
    seat(s, 'ben');
    s.setReady('ben', true);
    s.start('ana');
    expect(s.gameFailed()).toEqual({ out: [], closed: null });
    expect(s.phase).toBe('waiting');
    expect(s.lit()).toEqual(['ana', 'ben']);
    expect(s.games).toBe(0);
    expect(s.start('ana').ok).toBe(true);
  });

  it('setGameType: the owner only, between games; the seat rating follows the type (none: 1200)', () => {
    const s = open({ owner: profile('ana', { fast: 1410, normal: 1530 }) });
    seat(s, 'ben');
    expect(memberOf(s, 'ana')?.rating).toBe(1530);
    expect(memberOf(s, 'ben')?.rating).toBe(INITIAL_RATING);
    expect(s.setGameType('ben', 'fast')).toEqual({ ok: false, reason: 'notOwner' });
    expect(s.setGameType('ana', 'fast')).toEqual({ ok: true, value: 'fast' });
    expect(s.gameType).toBe('fast');
    expect(memberOf(s, 'ana')?.rating).toBe(1410);
    playing(s, 'ben');
    expect(s.setGameType('ana', 'hard')).toEqual({ ok: false, reason: 'gameRunning' });
  });

  it('a command of someone who is not a member, or of a closed session, is badCommand', () => {
    const s = open();
    expect(s.start('zed')).toEqual({ ok: false, reason: 'badCommand' });
    expect(s.setReady('zed', true)).toEqual({ ok: false, reason: 'badCommand' });
    s.close('closed');
    expect(s.setLocked('ana', true)).toEqual({ ok: false, reason: 'badCommand' });
  });
});

describe('S8 kick and ban [R67]', () => {
  it('the owner only; never the owner; only a member or one of left[]', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    expect(s.kick('ben', 'cy', 'kick')).toEqual({ ok: false, reason: 'notOwner' });
    expect(s.kick('ana', 'ana', 'kick')).toEqual({ ok: false, reason: 'badCommand' });
    expect(s.kick('ana', 'zed', 'ban')).toEqual({ ok: false, reason: 'badCommand' });
  });

  it('a connected guest: out now with kicked; a kick leaves them in left[], a ban does not', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy', 'list');
    expect(s.kick('ana', 'ben', 'kick')).toEqual({
      ok: true,
      value: {
        target: 'ben',
        kind: 'kick',
        via: 'code',
        effective: 'now',
        change: { out: [{ id: 'ben', reason: 'kicked' }], closed: null },
      },
    });
    expect(s.kick('ana', 'cy', 'ban')).toMatchObject({ ok: true, value: { via: 'list', effective: 'now' } });
    expect(ids(s)).toEqual(['ana']);
    expect(s.snapshot().left.map((l) => l.id)).toEqual(['ben']);
    expect(s.wasKickedWhileAway('ben')).toBe(false);
  });

  it('an away guest: the seat goes at once, and `back` in this session says kicked', () => {
    const s = open();
    seat(s, 'ben');
    s.drop('ben');
    expect(s.kick('ana', 'ben', 'ban')).toMatchObject({ ok: true, value: { effective: 'now' } });
    expect(s.wasKickedWhileAway('ben')).toBe(true);
    expect(s.entryView('ben')).toMatchObject({ holdsSeat: false, kickedWhileAway: true });
  });

  it('one of left[]: only the row (effective left); a ban takes them off the list', () => {
    const s = open();
    seat(s, 'ben');
    s.leave('ben');
    expect(s.kick('ana', 'ben', 'kick')).toEqual({
      ok: true,
      value: {
        target: 'ben',
        kind: 'kick',
        via: 'code',
        effective: 'left',
        change: { out: [], closed: null },
      },
    });
    expect(s.snapshot().left.map((l) => l.id)).toEqual(['ben']);
    expect(s.kick('ana', 'ben', 'ban')).toMatchObject({ ok: true, value: { effective: 'left' } });
    expect(s.snapshot().left).toEqual([]);
  });

  it('a player of the running game goes at gameOver; the owner sees leaving; a ban over a kick wins', () => {
    const s = open();
    seat(s, 'ben');
    playing(s, 'ben');
    expect(s.kick('ana', 'ben', 'kick')).toMatchObject({ ok: true, value: { effective: 'gameOver' } });
    expect(s.kick('ana', 'ben', 'ban')).toMatchObject({ ok: true, value: { effective: 'gameOver' } });
    expect(s.kick('ana', 'ben', 'kick')).toMatchObject({ ok: true, value: { effective: 'gameOver' } });
    expect(memberOf(s, 'ben')).toMatchObject({ leavingKind: 'ban', presence: 'inGame' });
    // Until gameOver the seat is still his (entry.ts lets a held seat that is leaving back in).
    expect(s.entryView('ben')).toMatchObject({ holdsSeat: true, leavingAtGameOver: true });
    expect(s.entryView('cy')).toMatchObject({ leavingAtGameOver: false });
    expect(s.gameOver()).toEqual({ out: [{ id: 'ben', reason: 'kicked' }], closed: null });
    expect(s.entryView('ben')).toMatchObject({ holdsSeat: false, leavingAtGameOver: false });
    expect(s.snapshot().left).toEqual([]); // banned: not in left[]
  });

  it('a player kicked in the game who was not connected at gameOver gets kicked from back', () => {
    const s = open();
    seat(s, 'ben');
    playing(s, 'ben');
    s.drop('ben');
    s.kick('ana', 'ben', 'kick');
    s.gameOver();
    expect(s.wasKickedWhileAway('ben')).toBe(true);
  });

  it('a full ban list refuses a ban, never a kick', () => {
    const s = open();
    seat(s, 'ben');
    expect(s.kick('ana', 'ben', 'ban', { banListFull: true })).toEqual({ ok: false, reason: 'banListFull' });
    expect(s.kick('ana', 'ben', 'kick', { banListFull: true }).ok).toBe(true);
  });

  it('left[] keeps the newest 10 guests who went this session, and someone back in leaves it', () => {
    const s = open();
    for (let i = 0; i < 12; i++) {
      seat(s, `g${i}`);
      s.leave(`g${i}`);
    }
    const left = s.snapshot().left.map((l) => l.id);
    expect(left).toHaveLength(ROOM_RULES.maxLeft);
    expect(left[0]).toBe('g11');
    seat(s, 'g11');
    expect(s.snapshot().left.map((l) => l.id)).not.toContain('g11');
  });
});

describe('S9 the lock [R68]', () => {
  it('the owner only; shows in the entry view; a new session starts unlocked', () => {
    const s = open();
    seat(s, 'ben');
    expect(s.setLocked('ben', true)).toEqual({ ok: false, reason: 'notOwner' });
    expect(s.setLocked('ana', true)).toEqual({ ok: true, value: true });
    expect(s.entryView('dan').locked).toBe(true);
    s.leave('ana');
    expect(open({ sessionId: 's2' }).locked).toBe(false);
  });

  it('the lock does not move anyone, and a member may still come back to the held seat', () => {
    const s = open();
    seat(s, 'ben');
    s.setLocked('ana', true);
    s.drop('ben');
    expect(s.reserve('ben', 'code')).toEqual({ ok: true, seat: 'held' });
    expect(s.connect(profile('ben')).ok).toBe(true);
  });
});

describe('the same account again (moved from friends/lobby.test.ts)', () => {
  it('another device takes the seat (takeover: the old one gets otherDevice); a reset name shows', () => {
    const s = open();
    seat(s, 'ben');
    expect(s.connect({ ...profile('ben'), name: 'Ben_New' })).toEqual({
      ok: true,
      takeover: true,
      returning: true,
    });
    expect(memberOf(s, 'ben')?.name).toBe('Ben_New');
    expect(s.taken).toBe(2);
    s.updateProfile({ ...profile('ben'), name: 'Ben_3' });
    expect(memberOf(s, 'ben')?.name).toBe('Ben_3');
  });

  it('a connection without a reservation is refused', () => {
    const s = open();
    expect(s.connect(profile('zed'))).toEqual({ ok: false, error: 'notOpen' });
  });
});

describe('a game-wide block inside the room [D85c] (moved from friends/lobby.test.ts)', () => {
  it('the blocked guest is out (removed); a guest who blocks the owner goes, the owner stays', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    expect(s.block('ana', 'ben')).toEqual({ out: [{ id: 'ben', reason: 'removed' }], closed: null });
    expect(s.block('cy', 'ana')).toEqual({ out: [{ id: 'cy', reason: 'removed' }], closed: null });
    expect(ids(s)).toEqual(['ana']);
    expect(s.ownerId).toBe('ana');
  });

  it('touches nobody outside the room; a reservation on the way in is cancelled', () => {
    const s = open();
    seat(s, 'ben');
    expect(s.block('ana', 'zed')).toBeNull();
    expect(s.block('ana', 'ana')).toBeNull();
    s.reserve('cy', 'code');
    expect(s.block('ana', 'cy')).toEqual({ out: [], closed: null });
    expect(s.memberIds()).toEqual(['ana', 'ben']);
  });

  it('a player of the running game goes at gameOver', () => {
    const s = open();
    seat(s, 'ben');
    playing(s, 'ben');
    expect(s.block('ben', 'ana')).toEqual({ out: [], closed: null });
    expect(s.block('ana', 'ben')).toEqual({ out: [], closed: null });
    expect(s.gameOver()).toEqual({ out: [{ id: 'ben', reason: 'removed' }], closed: null });
  });
});

describe('what the session reports to the admin page and room_sessions', () => {
  it('peak members and games', () => {
    const s = open();
    seat(s, 'ben');
    seat(s, 'cy');
    s.leave('cy');
    expect(s.peakMembers).toBe(3);
    playing(s, 'ben');
    s.gameOver();
    s.setReady('ben', true);
    s.start('ana');
    s.gameStarted();
    expect(s.games).toBe(2);
  });

  it('visitedFacts: what one viewer of "חדרים שהייתי בהם" sees', () => {
    const s = open();
    seat(s, 'ben');
    expect(s.visitedFacts('ben')).toEqual({
      visibility: 'private',
      locked: false,
      closing: false,
      ownerAway: false,
      phase: 'waiting',
      members: 2,
      maxMembers: 4,
      freeSeats: 2,
      holdsSeat: true,
    });
    expect(s.visitedFacts('cy').holdsSeat).toBe(false);
  });

  it('S32 visitedFacts counts the seats kept after a server update, as the entry does (the row says full)', () => {
    const s = open({ restartHold: { until: clock.now() + ROOM_RULES.restartHoldMs, seats: 3 } });
    expect(s.visitedFacts('cy')).toMatchObject({ members: 1, freeSeats: 0, holdsSeat: false });
    expect(s.visitedFacts('cy').freeSeats).toBe(s.entryView('cy').freeSeats);
  });
});
