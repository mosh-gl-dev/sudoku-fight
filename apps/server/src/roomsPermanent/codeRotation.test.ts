import { ROOM_RULES } from '@sudoku-fight/protocol';

import { canRotate, codeRotationsOf, retryAfterMsOf, rotationsInWindow } from './codeRotation';

/**
 * [S33] "החלף קוד" (A2; rooms spec §3.2) [R3], D154: 3 rotations in a rolling window of 30 days; a rotation at t
 * counts while now − t < 30 days.
 */

const DAY = 24 * 60 * 60 * 1000;
const WINDOW = ROOM_RULES.codeRotations.windowMs;
const NOW = Date.UTC(2026, 10, 28, 12);

describe('S33 the rotation cap', () => {
  it('is 3 in 30 days', () => {
    expect(ROOM_RULES.codeRotations).toEqual({ max: 3, windowMs: 30 * DAY });
  });

  it('0, 1 and 2 rotations in the window leave 3, 2 and 1; a 4th inside 30 days is refused', () => {
    expect(codeRotationsOf([], NOW)).toEqual({ left: 3, max: 3, nextAt: null });
    expect(codeRotationsOf([NOW - DAY], NOW)).toEqual({ left: 2, max: 3, nextAt: NOW - DAY + WINDOW });
    expect(codeRotationsOf([NOW - DAY, NOW - 2 * DAY], NOW)).toEqual({
      left: 1,
      max: 3,
      nextAt: NOW - 2 * DAY + WINDOW,
    });
    const three = [NOW - 3 * DAY, NOW - DAY, NOW];
    expect(codeRotationsOf(three, NOW)).toEqual({ left: 0, max: 3, nextAt: NOW - 3 * DAY + WINDOW });
    expect(canRotate(three, NOW)).toBe(false);
    expect(canRotate(three.slice(1), NOW)).toBe(true);
    expect(retryAfterMsOf(three, NOW)).toBe(WINDOW - 3 * DAY);
    expect(retryAfterMsOf(three.slice(1), NOW)).toBe(0);
  });

  it('a rotation exactly 30 days old no longer counts; one ms younger still does', () => {
    const t = NOW - WINDOW;
    expect(rotationsInWindow([t], NOW)).toEqual([]);
    expect(rotationsInWindow([t + 1], NOW)).toEqual([t + 1]);
    const atCap = [t + 1, NOW - DAY, NOW - 2 * DAY];
    expect(canRotate(atCap, NOW)).toBe(false);
    expect(retryAfterMsOf(atCap, NOW)).toBe(1);
    expect(canRotate(atCap, NOW + 1)).toBe(true);
    expect(canRotate([t, NOW - DAY, NOW - 2 * DAY], NOW)).toBe(true);
  });

  it('nextAt is the oldest in the window + 30 days; older rotations are ignored; the order of the rows does not matter', () => {
    const rows = [NOW - 40 * DAY, NOW - 5 * DAY, NOW - 100 * DAY, NOW - 10 * DAY];
    expect(rotationsInWindow(rows, NOW)).toEqual([NOW - 10 * DAY, NOW - 5 * DAY]);
    expect(codeRotationsOf(rows, NOW)).toEqual({ left: 1, max: 3, nextAt: NOW - 10 * DAY + WINDOW });
  });

  it('`left` never goes below 0 (more rows than the cap); nextAt then frees exactly one', () => {
    const rows = [NOW - 4 * DAY, NOW - 3 * DAY, NOW - 2 * DAY, NOW - DAY];
    const r = codeRotationsOf(rows, NOW);
    expect(r).toEqual({ left: 0, max: 3, nextAt: NOW - 3 * DAY + WINDOW });
    expect(codeRotationsOf(rows, r.nextAt!).left).toBe(1);
    expect(codeRotationsOf(rows, r.nextAt! - 1).left).toBe(0);
  });

  it('a rotation ahead of the clock (a clock set back) still counts; other rules can be passed', () => {
    expect(codeRotationsOf([NOW + DAY], NOW).left).toBe(2);
    expect(codeRotationsOf([NOW - DAY], NOW, { max: 1, windowMs: DAY })).toEqual({
      left: 1,
      max: 1,
      nextAt: null,
    });
    expect(codeRotationsOf([NOW - DAY + 1], NOW, { max: 1, windowMs: DAY })).toEqual({
      left: 0,
      max: 1,
      nextAt: NOW + 1,
    });
  });
});
