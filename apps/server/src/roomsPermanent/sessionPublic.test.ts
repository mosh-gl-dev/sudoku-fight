import { ROOM_RULES } from '@sudoku-fight/protocol';

import { fakeClock, type FakeClock } from '../testing';
import { PublicIdle } from './idle';
import type { RoomEntryVia, RoomMemberProfile } from './rules';
import { RoomSession, type RoomSessionOptions } from './session';
import { roomStateFor } from './view';

/**
 * Phase B (stage 20) in the live session: the visibility (the owner's choice AND the switch) [S48], the holds of
 * 5.4 re-based on a change (DEC-23), "עדיין כאן?" (5.5) [S49], and who sees the code (7.2) [S47].
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const profile = (id: string): RoomMemberProfile => ({
  id,
  name: `${id[0]!.toUpperCase()}${id.slice(1)}`,
  avatarId: 'noam',
  country: 'IL',
  ratings: {},
});

let clock: FakeClock;
beforeEach(() => {
  clock = fakeClock();
});

function open(o: Partial<RoomSessionOptions> = {}): RoomSession {
  const s = new RoomSession({
    roomId: 'room-ana',
    sessionId: 's1',
    owner: profile('ana'),
    gameType: 'normal',
    now: clock.now,
    visibility: 'public',
    ...o,
  });
  expect(s.connect(profile('ana')).ok).toBe(true);
  return s;
}

function seat(s: RoomSession, id: string, entry: RoomEntryVia = 'code'): void {
  expect(s.reserve(id, entry)).toEqual({ ok: true, seat: 'new' });
  expect(s.connect(profile(id)).ok).toBe(true);
}

const copyOf = (s: RoomSession, receiver: string) =>
  roomStateFor(s.snapshot(), receiver, { code: 'K7M4QX', back: 'b', serverTime: clock.now() });

describe("[S48] the visibility: the owner's choice, and the switch", () => {
  it('public only while public rooms are allowed; the stored choice is kept with the switch off', () => {
    const s = open();
    expect([s.visibility, s.storedVisibility]).toEqual(['public', 'public']);
    s.setPublicAllowed(false);
    expect([s.visibility, s.storedVisibility]).toEqual(['private', 'public']);
    expect(s.entryView('ben').visibility).toBe('private');
    expect(s.snapshot().visibility).toBe('private');
    s.setPublicAllowed(true);
    expect(s.visibility).toBe('public');
    expect(open({ publicAllowed: false }).visibility).toBe('private');
  });

  it('private ↔ public with members inside: nobody goes (5.2)', () => {
    const s = open();
    seat(s, 'ben', 'list');
    seat(s, 'cy', 'code');
    s.setVisibility('private');
    expect(s.snapshot().members.map((m) => m.id)).toEqual(['ana', 'ben', 'cy']);
    s.setVisibility('public');
    expect(s.memberCount).toBe(3);
  });

  it("DEC-23: an away place is held by the new visibility's hold, counted from when it went away, never before now", () => {
    const s = open();
    seat(s, 'ben');
    // Public: a guest's place 2 minutes.
    expect(s.drop('ben')).toBe(clock.now() + ROOM_RULES.guestAwayHoldMs.public);
    clock.advance(MINUTE);
    // Private now: 30 minutes from when Ben went away.
    s.setVisibility('private');
    expect(s.snapshot().members.find((m) => m.id === 'ben')?.awayUntil).toBe(
      clock.now() - MINUTE + ROOM_RULES.guestAwayHoldMs.private,
    );
    // Back to public after 10 minutes away: the 2 minutes are over, so the place lasts until now, not before.
    clock.advance(9 * MINUTE);
    s.setVisibility('public');
    expect(s.snapshot().members.find((m) => m.id === 'ben')?.awayUntil).toBe(clock.now());
    expect(s.expire().out).toEqual([{ id: 'ben', reason: null }]);
  });

  it('the switch turned off holds an away owner 6 hours, not 5 minutes', () => {
    const s = open();
    s.drop('ana');
    clock.advance(4 * MINUTE);
    s.setPublicAllowed(false);
    clock.advance(2 * MINUTE);
    expect(s.expire().closed).toBeNull();
    clock.advance(6 * HOUR);
    expect(s.expire().closed).toBe('ownerAway');
  });

  it('the gate, settledOnly and the language live in the session for the copies and the list', () => {
    const s = open({ gate: { fast: { min: 1250 } }, settledOnly: true, language: 'he' });
    expect([s.gate, s.settledOnly, s.language]).toEqual([{ fast: { min: 1250 } }, true, 'he']);
    s.setSettings({ gate: {}, language: 'en' });
    expect([s.gate, s.settledOnly, s.language]).toEqual([{}, true, 'en']);
    const copy = copyOf(s, 'ana')!;
    expect(copy.language).toBe('en');
    expect(copy.gate).toBeUndefined();
    s.setSettings({ gate: { hard: { max: 1400 } } });
    expect(copyOf(s, 'ana')!.gate).toEqual([{ gameType: 'hard', min: null, max: 1400 }]);
  });
});

describe('[S47] who sees the code: never a list entrant, however it comes back', () => {
  it("the owner and a code entrant do; a list entrant never; the owner's copy alone says how each came in", () => {
    const s = open();
    seat(s, 'ben', 'list');
    seat(s, 'cy', 'code');
    expect(copyOf(s, 'ana')!.code).toBe('K7M4QX');
    expect(copyOf(s, 'cy')!.code).toBe('K7M4QX');
    expect(copyOf(s, 'ben')!.code).toBeUndefined();
    expect(copyOf(s, 'ben')!.codeRotated).toBeUndefined();
    expect(copyOf(s, 'ana')!.members.map((m) => m.via)).toEqual([undefined, 'list', 'code']);
    expect(copyOf(s, 'cy')!.members.every((m) => m.via === undefined)).toBe(true);
  });

  it('after a drop and a return to the held seat, after the room goes private, after a rotation: still no code', () => {
    const s = open();
    seat(s, 'ben', 'list');
    s.drop('ben');
    expect(s.connect(profile('ben'))).toMatchObject({ ok: true, returning: true });
    expect(copyOf(s, 'ben')!.code).toBeUndefined();
    s.setVisibility('private');
    expect(copyOf(s, 'ben')!.code).toBeUndefined();
    s.codeRotated();
    expect(copyOf(s, 'ben')!.code).toBeUndefined();
    expect(copyOf(s, 'ben')!.codeRotated).toBeUndefined();
    // A held seat taken again through `back` with its ticket keeps `list` (the entry of the session).
    expect(s.entryView('ben').heldVia).toBe('list');
  });

  it('a ticket of an earlier session (after a server update) brings a list entrant back as `list`: no code', () => {
    const s = open({ restartHold: { until: clock.now() + 90_000, seats: 3 } });
    expect(s.reserve('ben', 'list', 'ticket')).toEqual({ ok: true, seat: 'new' });
    expect(s.connect(profile('ben')).ok).toBe(true);
    expect(copyOf(s, 'ben')!.code).toBeUndefined();
  });
});

describe('[S49] "עדיין כאן?" of a public room (5.5) [R41]', () => {
  const rules = { publicIdleMs: 30 * MINUTE, idleAnswerMs: 60_000 };

  it('asked after 30 minutes of nothing; no answer in 60 s: private (not closed), nobody goes', () => {
    const s = open();
    seat(s, 'ben', 'list');
    expect(s.nextDeadline()).toBe(clock.now() + rules.publicIdleMs);
    clock.advance(rules.publicIdleMs);
    const asked = s.expire();
    expect(asked).toMatchObject({ out: [], closed: null, idleCheck: clock.now() + rules.idleAnswerMs });
    expect(s.idleAsking).toBe(clock.now() + rules.idleAnswerMs);
    expect(s.nextDeadline()).toBe(clock.now() + rules.idleAnswerMs);
    clock.advance(rules.idleAnswerMs);
    expect(s.expire()).toMatchObject({ out: [], closed: null, idlePrivate: true });
    expect([s.visibility, s.storedVisibility, s.memberCount]).toEqual(['private', 'private', 2]);
    // A private room is never asked.
    expect(s.nextDeadline()).toBeNull();
  });

  it('"אני כאן" (stillHere) answers it: the clock starts again; a guest\'s is notOwner', () => {
    const s = open();
    seat(s, 'ben');
    s.nextDeadline();
    clock.advance(rules.publicIdleMs);
    expect(s.expire().idleCheck).toBeDefined();
    expect(s.stillHere('ben')).toEqual({ ok: false, reason: 'notOwner' });
    clock.advance(30_000);
    expect(s.stillHere('ana')).toEqual({ ok: true, value: true });
    expect(s.idleAsking).toBeNull();
    expect(s.nextDeadline()).toBe(clock.now() + rules.publicIdleMs);
    clock.advance(rules.idleAnswerMs);
    expect(s.expire().idlePrivate).toBeUndefined();
    expect(s.visibility).toBe('public');
  });

  it('every activity starts it again: a guest in, a guest out, a game, its end', () => {
    const s = open();
    s.nextDeadline();
    clock.advance(20 * MINUTE);
    seat(s, 'ben');
    expect(s.nextDeadline()).toBe(clock.now() + rules.publicIdleMs);
    clock.advance(20 * MINUTE);
    seat(s, 'cy');
    clock.advance(20 * MINUTE);
    expect(s.leave('cy').out).toEqual([{ id: 'cy', reason: null }]);
    expect(s.nextDeadline()).toBe(clock.now() + rules.publicIdleMs);
    // A game: no clock while it starts or runs; from gameOver, once the owner is back at the table.
    expect(s.setReady('ben', true).ok).toBe(true);
    expect(s.start('ana').ok).toBe(true);
    s.countdown(clock.now() + 3000);
    s.gameStarted();
    expect(s.nextDeadline()).toBeNull();
    clock.advance(2 * HOUR);
    expect(s.expire().idleCheck).toBeUndefined();
    s.gameOver();
    // In the results: not "here" yet.
    expect(s.nextDeadline()).toBeNull();
    s.returnedToTable('ana');
    expect(s.nextDeadline()).toBe(clock.now() + rules.publicIdleMs);
  });

  it('runs only while the owner is here: away stops it (the hold runs instead), back starts it from now', () => {
    const s = open();
    s.nextDeadline();
    clock.advance(25 * MINUTE);
    s.drop('ana');
    expect(s.nextDeadline()).toBe(clock.now() + ROOM_RULES.ownerAwayHoldMs.public);
    clock.advance(MINUTE);
    s.connect(profile('ana'));
    expect(s.nextDeadline()).toBe(clock.now() + rules.publicIdleMs);
  });

  it('a private room, or the switch off: no clock at all', () => {
    expect(open({ visibility: 'private' }).nextDeadline()).toBeNull();
    const s = open();
    s.nextDeadline();
    s.setPublicAllowed(false);
    expect(s.nextDeadline()).toBeNull();
    expect(s.stillHere('ana')).toEqual({ ok: true, value: false });
  });

  it('PublicIdle alone: sync, activity, the question and its end', () => {
    let t = 0;
    const idle = new PublicIdle({ publicIdleMs: 100, idleAnswerMs: 10 }, () => t);
    expect(idle.deadline()).toBeNull();
    expect(idle.answered()).toBe(false);
    idle.sync(true);
    expect(idle.deadline()).toBe(100);
    t = 50;
    idle.activity();
    expect(idle.deadline()).toBe(150);
    t = 149;
    expect(idle.expire()).toBeNull();
    t = 150;
    expect(idle.expire()).toEqual({ type: 'check', deadline: 160 });
    expect(idle.expire()).toBeNull();
    t = 160;
    expect(idle.expire()).toEqual({ type: 'private' });
    expect(idle.deadline()).toBeNull();
    idle.sync(true);
    idle.sync(false);
    expect(idle.deadline()).toBeNull();
  });
});
