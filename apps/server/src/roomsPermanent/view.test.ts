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
    });
    expect(JSON.stringify(room)).not.toContain('K7M4QX');
  });
});
