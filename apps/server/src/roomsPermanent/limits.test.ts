import { ROOM_RULES } from '@sudoku-fight/protocol';

import { fakeClock } from '../testing';
import { decideEntry, type EntryFacts } from './entry';
import { CodeMissCounter, countsAsCodeMiss, createRoomsLimiters, roomCommandLimiter } from './limits';
import { DEFAULT_ROOMS_LIMITS } from './rules';

/** The rate limits of §8.7 [S15]. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe('S15 the limits of 8.7', () => {
  it('the defaults', () => {
    expect(DEFAULT_ROOMS_LIMITS).toEqual({
      enterMine: { limit: 30, windowMs: HOUR },
      joinPerAccount: { limit: 20, windowMs: 10 * MINUTE },
      joinPerIp: { limit: 60, windowMs: 10 * MINUTE },
      codeMissesPerIp: { limit: 30, windowMs: HOUR, blockMs: HOUR },
      list: { limit: 30, windowMs: MINUTE },
      settings: { limit: 20, windowMs: 10 * MINUTE },
      // Phase B: different rooms joined from the list, 12 an hour.
      listJoins: { limit: 12, windowMs: HOUR },
    });
    expect(ROOM_RULES.commandLimit).toEqual({ max: 10, windowMs: 10_000 });
  });

  it('the buckets take from one account (or IP) only', () => {
    const clock = fakeClock();
    const l = createRoomsLimiters(clock.now);
    for (let i = 0; i < 20; i++) expect(l.joinPerAccount.take('ana').ok).toBe(true);
    expect(l.joinPerAccount.take('ana').ok).toBe(false);
    expect(l.joinPerAccount.take('ben').ok).toBe(true);
    for (let i = 0; i < 30; i++) expect(l.enterMine.take('ana').ok).toBe(true);
    expect(l.enterMine.take('ana').ok).toBe(false);
  });

  it('commands in the room: 10 in 10 seconds per player', () => {
    const clock = fakeClock();
    const commands = roomCommandLimiter(clock.now);
    for (let i = 0; i < 10; i++) expect(commands.take('ana').ok).toBe(true);
    expect(commands.take('ana').ok).toBe(false);
    clock.advance(10_000);
    expect(commands.take('ana').ok).toBe(true);
  });
});

describe('S15 the codes that did not open, per IP', () => {
  it('only notOpen to a code or link counts: not badRequest (six digits too), visited/join, or another refusal', () => {
    expect(countsAsCodeMiss('code', 'notOpen')).toBe(true);
    expect(countsAsCodeMiss('code', 'badRequest')).toBe(false);
    expect(countsAsCodeMiss('code', 'roomFull')).toBe(false);
    expect(countsAsCodeMiss('code', 'cantJoin')).toBe(false);
    expect(countsAsCodeMiss('visited', 'notOpen')).toBe(false);
    expect(countsAsCodeMiss('back', 'notOpen')).toBe(false);
  });

  it("the entry decision says the same (decideEntry's countsAsMiss)", () => {
    const base: EntryFacts = {
      route: 'code',
      roomId: null,
      suspended: false,
      isOwner: false,
      ownerSuspended: false,
      session: null,
      activeBan: false,
      blockedByInside: false,
      blockedInside: false,
      visit: null,
      ticket: null,
      restartedFrom: null,
      budgetFull: false,
      place: null,
      leaveRoom: false,
    };
    expect(decideEntry(base)).toMatchObject({ countsAsMiss: true });
    expect(decideEntry({ ...base, route: 'visited', visit: 'code', roomId: 'r1' })).toMatchObject({
      countsAsMiss: false,
    });
    expect(decideEntry({ ...base, route: 'back', roomId: 'r1' })).toMatchObject({ countsAsMiss: false });
  });

  it('30 in an hour across all its accounts, then an hour with no code joins', () => {
    const clock = fakeClock();
    const misses = new CodeMissCounter({ now: clock.now });
    for (let i = 0; i < 29; i++) {
      misses.miss('1.2.3.4');
      expect(misses.blocked('1.2.3.4')).toBeNull();
    }
    misses.miss('1.2.3.4');
    expect(misses.blocked('1.2.3.4')).toEqual({ retryAfterMs: HOUR });
    expect(misses.blocked('5.6.7.8')).toBeNull();
    clock.advance(HOUR - 1);
    expect(misses.blocked('1.2.3.4')).toEqual({ retryAfterMs: 1 });
    clock.advance(1);
    expect(misses.blocked('1.2.3.4')).toBeNull();
  });

  it('a few misses spread over time never block', () => {
    const clock = fakeClock();
    const misses = new CodeMissCounter({ now: clock.now });
    for (let i = 0; i < 60; i++) {
      misses.miss('1.2.3.4');
      clock.advance(5 * MINUTE);
    }
    expect(misses.blocked('1.2.3.4')).toBeNull();
  });
});
