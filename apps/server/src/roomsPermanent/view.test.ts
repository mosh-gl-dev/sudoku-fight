import { readRoomState } from '@sudoku-fight/protocol';

import { fakeClock, type FakeClock } from '../testing';
import type { RoomEntryVia, RoomMemberProfile } from './rules';
import { RoomSession } from './session';
import { roomStateFor, roomTicketRoomOf, seesRoomCode } from './view';

/** Each receiver's copy of roomState, and who sees the code (§7.2, §16.4א) [R43] [S11]. */

const profile = (id: string): RoomMemberProfile => ({
  id,
  name: id.toUpperCase(),
  avatarId: 'noam',
  country: 'IL',
  ratings: {},
});

const ROOM = 'c0ffee00-0000-4000-8000-000000000001';
let clock: FakeClock;
let s: RoomSession;

function seat(id: string, entry: RoomEntryVia): void {
  expect(s.reserve(id, entry).ok).toBe(true);
  expect(s.connect(profile(id)).ok).toBe(true);
}

const extras = () => ({ code: 'K7M4QX', back: 'rb1.x.y', serverTime: clock.now() });
const copyFor = (id: string) => roomStateFor(s.snapshot(), id, extras());

beforeEach(() => {
  clock = fakeClock();
  s = new RoomSession({
    roomId: ROOM,
    sessionId: 's1',
    owner: profile('ana'),
    gameType: 'normal',
    now: clock.now,
  });
  s.connect(profile('ana'));
  seat('ben', 'code');
  seat('cy', 'list');
});

describe('S11 who sees the code', () => {
  it('the owner and a guest by code (a link, a code row) do; a guest from the list never gets the field', () => {
    expect(seesRoomCode('owner')).toBe(true);
    expect(seesRoomCode('code')).toBe(true);
    expect(seesRoomCode('list')).toBe(false);
    expect(copyFor('ana')?.code).toBe('K7M4QX');
    expect(copyFor('ben')?.code).toBe('K7M4QX');
    const cy = copyFor('cy')!;
    expect('code' in cy).toBe(false);
    expect(JSON.stringify(cy)).not.toContain('K7M4QX');
  });

  it('nor after a return from away (the held seat keeps its via)', () => {
    s.drop('cy');
    expect(s.reserve('cy', 'code')).toEqual({ ok: true, seat: 'held' });
    s.connect(profile('cy'));
    expect('code' in copyFor('cy')!).toBe(false);
  });

  it('nor in a private room (A1 is always private)', () => {
    expect(s.visibility).toBe('private');
    expect(copyFor('cy')?.visibility).toBe('private');
    expect('code' in copyFor('cy')!).toBe(false);
  });
});

describe("each receiver's copy", () => {
  it('passes the protocol reader for every receiver', () => {
    for (const id of ['ana', 'ben', 'cy']) expect(readRoomState(copyFor(id))).not.toBeNull();
  });

  it("the owner's copy alone has each guest's via, leaving, left[] and sitOut", () => {
    s.setReady('ben', true);
    s.start('ana');
    s.gameStarted();
    s.kick('ana', 'ben', 'kick');
    s.leave('cy');
    const ana = copyFor('ana')!;
    expect(ana.members.find((m) => m.id === 'ben')).toMatchObject({ via: 'code', leaving: true });
    expect(ana.members.find((m) => m.id === 'ana')?.via).toBeUndefined();
    expect(ana.left).toEqual([{ id: 'cy', name: 'CY', avatarId: 'noam' }]);
    expect(ana.sitOut).toBe(false);
    const ben = copyFor('ben')!;
    expect(ben.members.every((m) => m.via === undefined && m.leaving === undefined)).toBe(true);
    expect(ben.left).toBeUndefined();
    expect(ben.sitOut).toBeUndefined();
    expect(readRoomState(ana)).not.toBeNull();
  });

  it('carries the game while starting or playing, not while waiting', () => {
    expect(copyFor('ben')?.game).toBeUndefined();
    s.setReady('ben', true);
    s.start('ana');
    s.countdown(clock.now() + 3000);
    expect(copyFor('ben')).toMatchObject({
      phase: 'starting',
      game: { startsAt: clock.now() + 3000, players: ['ana', 'ben'] },
    });
  });

  it('nothing for someone who is not a member', () => {
    expect(copyFor('zed')).toBeNull();
  });

  it('the shared fields: me, owner, rules, the fresh back ticket and the server time', () => {
    expect(copyFor('ben')).toMatchObject({
      type: 'roomState',
      roomId: ROOM,
      ownerId: 'ana',
      me: 'ben',
      locked: false,
      gameType: 'normal',
      closing: false,
      minPlayers: 2,
      maxMembers: 4,
      back: 'rb1.x.y',
      serverTime: clock.now(),
    });
  });
});

describe('S36 after "החלף קוד" (A2, D158), and the tagline', () => {
  const NEW = { code: 'C2D3F4', back: 'rb1.x.y', serverTime: 0 };
  const after = (id: string) => roomStateFor(s.snapshot(), id, { ...NEW, serverTime: clock.now() });

  it('the owner gets the new code; a guest by code who was in gets none and `codeRotated`; a list guest neither', () => {
    expect(s.codeRotated()).toBe(1);
    expect(after('ana')).toMatchObject({ code: 'C2D3F4' });
    expect(after('ana')?.codeRotated).toBeUndefined();
    const ben = after('ben')!;
    expect('code' in ben).toBe(false);
    expect(ben.codeRotated).toBe(true);
    expect(JSON.stringify(ben)).not.toMatch(/C2D3F4|K7M4QX/);
    const cy = after('cy')!;
    expect('code' in cy || 'codeRotated' in cy).toBe(false);
    for (const id of ['ana', 'ben', 'cy']) expect(readRoomState(after(id))).not.toBeNull();
    // A second rotation marks no one new.
    expect(s.codeRotated()).toBe(0);
  });

  it('every code guest loses it, in any presence: away, in the game, held, and one on the way in', () => {
    s.leave('cy');
    seat('dan', 'code');
    s.drop('dan');
    s.setReady('ben', true);
    s.start('ana');
    s.gameStarted();
    expect(s.reserve('eve', 'code')).toEqual({ ok: true, seat: 'new' });
    expect(s.codeRotated()).toBe(3);
    expect(s.presenceOf('dan')).toBe('away');
    expect(s.presenceOf('ben')).toBe('inGame');
    expect(s.connect(profile('eve')).ok).toBe(true);
    for (const id of ['ben', 'eve']) expect(after(id)).toMatchObject({ codeRotated: true });
    expect(s.isCodeStale('dan')).toBe(true);
  });

  it('the flag survives presence changes, a game and a held-seat return', () => {
    s.codeRotated();
    s.drop('ben');
    expect(s.reserve('ben', 'code')).toEqual({ ok: true, seat: 'held' });
    s.connect(profile('ben'));
    s.setReady('ben', true);
    s.start('ana');
    s.gameStarted();
    s.gameOver();
    s.returnedToTable('ben');
    expect(after('ben')).toMatchObject({ codeRotated: true });
    expect('code' in after('ben')!).toBe(false);
  });

  it('in again with the new code (codeKnown), or out and in anew: the code again', () => {
    seat('dan', 'code');
    s.codeRotated();
    s.codeKnown('ben');
    expect(after('ben')).toMatchObject({ code: 'C2D3F4' });
    expect(after('ben')?.codeRotated).toBeUndefined();
    s.leave('dan');
    seat('dan', 'code');
    expect(after('dan')).toMatchObject({ code: 'C2D3F4' });
  });

  it('a reservation made stale (a ticket of an older code generation) seats a guest without the code', () => {
    s.leave('cy');
    expect(s.reserve('dan', 'code', 'new', { codeStale: true }).ok).toBe(true);
    s.connect(profile('dan'));
    expect(after('dan')).toMatchObject({ codeRotated: true });
    // Only a code entrant has a code to lose.
    expect(s.reserve('eve', 'list', 'new', { codeStale: true }).ok).toBe(true);
    s.connect(profile('eve'));
    expect('codeRotated' in after('eve')!).toBe(false);
  });

  it('the tagline reaches every receiver, and is absent when none', () => {
    for (const id of ['ana', 'ben', 'cy']) expect('tagline' in copyFor(id)!).toBe(false);
    s.setTagline('forFun');
    for (const id of ['ana', 'ben', 'cy']) {
      expect(copyFor(id)?.tagline).toBe('forFun');
      expect(readRoomState(copyFor(id))?.tagline).toBe('forFun');
    }
    s.setTagline(null);
    expect('tagline' in copyFor('ben')!).toBe(false);
    const opened = new RoomSession({
      roomId: ROOM,
      sessionId: 's2',
      owner: profile('ana'),
      gameType: 'normal',
      tagline: 'quiet',
      now: clock.now,
    });
    opened.connect(profile('ana'));
    expect(roomStateFor(opened.snapshot(), 'ana', extras())?.tagline).toBe('quiet');
  });
});

describe('the RoomTicket room', () => {
  it('never carries the code', () => {
    const room = roomTicketRoomOf(s, { name: 'ANA', avatarId: 'noam', country: 'IL' });
    expect(room).toEqual({
      roomId: ROOM,
      owner: { name: 'ANA', avatarId: 'noam', country: 'IL' },
      gameType: 'normal',
      members: 3,
      maxMembers: 4,
      phase: 'waiting',
      // Phase B: the visibility now (a test session is private).
      visibility: 'private',
    });
    expect(JSON.stringify(room)).not.toContain('K7M4QX');
  });
});
