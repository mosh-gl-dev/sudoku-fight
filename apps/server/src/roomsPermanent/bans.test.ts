import { ROOM_RULES } from '@sudoku-fight/protocol';

import { fakeClock } from '../testing';
import { banListIsFull, type BanRow, bansView, isBanActive, kickUntil, nextBan } from './bans';

/** "הוצא מהחדר" and "חסום מהחדר" as rows (§7.1, §16.5) [R14, R67] [S8], on the injected clock. */

const HOUR = 60 * 60 * 1000;

describe('S8 kicks and bans as rows', () => {
  it('a kick lasts 24 hours by the injected clock; a ban has no end', () => {
    const clock = fakeClock();
    expect(ROOM_RULES.kickHoldMs).toBe(24 * HOUR);
    const kick = { kind: 'kick', until: kickUntil(clock.now()) } as const;
    expect(kick.until).toBe(clock.now() + 24 * HOUR);
    expect(isBanActive(kick, clock.now())).toBe(true);
    clock.advance(24 * HOUR - 1);
    expect(isBanActive(kick, clock.now())).toBe(true);
    clock.advance(1);
    expect(isBanActive(kick, clock.now())).toBe(false);
    expect(isBanActive({ kind: 'ban', until: null }, clock.now() + 1000 * 24 * HOUR)).toBe(true);
    expect(isBanActive(null, clock.now())).toBe(false);
  });

  it('a ban over a kick replaces it; a kick over a ban changes nothing; a kick again starts its 24 h again', () => {
    const now = Date.UTC(2026, 10, 27);
    const kick = { kind: 'kick', until: now + HOUR } as const;
    expect(nextBan(kick, { kind: 'ban', via: 'code' }, now)).toEqual({
      kind: 'ban',
      until: null,
      via: 'code',
      createdAt: now,
    });
    expect(nextBan({ kind: 'ban', until: null }, { kind: 'kick', via: 'code' }, now)).toBeNull();
    expect(nextBan({ kind: 'ban', until: null }, { kind: 'ban', via: 'list' }, now)).toBeNull();
    expect(nextBan(kick, { kind: 'kick', via: 'list' }, now)).toEqual({
      kind: 'kick',
      until: now + 24 * HOUR,
      via: 'list',
      createdAt: now,
    });
    expect(nextBan(null, { kind: 'kick', via: 'code' }, now)?.until).toBe(now + 24 * HOUR);
  });

  it('the cap of 100 counts bans only: it refuses a new ban, never one of a player banned already', () => {
    expect(ROOM_RULES.maxBans).toBe(100);
    expect(banListIsFull(99, false)).toBe(false);
    expect(banListIsFull(100, false)).toBe(true);
    expect(banListIsFull(100, true)).toBe(false);
  });

  it('the list: rows in force, newest first; the bans counted; ended kicks to delete', () => {
    const now = Date.UTC(2026, 10, 27, 12);
    const rows: BanRow[] = [
      { userId: 'ben', kind: 'kick', until: now - 1, via: 'code', createdAt: now - 25 * HOUR },
      { userId: 'cy', kind: 'ban', until: null, via: 'code', createdAt: now - 3 * HOUR },
      { userId: 'dan', kind: 'kick', until: now + HOUR, via: 'code', createdAt: now - 23 * HOUR },
      { userId: 'eve', kind: 'ban', until: null, via: 'list', createdAt: now - HOUR },
    ];
    const view = bansView(rows, now);
    expect(view.live.map((r) => r.userId)).toEqual(['eve', 'cy', 'dan']);
    expect(view.banCount).toBe(2);
    expect(view.expired).toEqual(['ben']);
  });
});
