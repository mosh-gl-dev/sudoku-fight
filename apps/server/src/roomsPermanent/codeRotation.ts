import { ROOM_RULES, type RoomCodeRotations } from '@sudoku-fight/protocol';

/**
 * "החלף קוד" (phase A2; rooms spec §3.2) [R3] [S33], as rules only: at most ROOM_RULES.codeRotations.max rotations
 * in a rolling window of ROOM_RULES.codeRotations.windowMs (3 in 30 days). A rotation made at `t` counts while
 * `now − t < windowMs`: exactly windowMs later it no longer does. The times are the retirement rows of the room
 * (room_codes_retired, reason 'rotated', room_id), so there is no counter to drift from them (D154). Time is
 * injected.
 */

export interface CodeRotationRules {
  max: number;
  windowMs: number;
}

/** The rotations that still count at `now`, oldest first. */
export function rotationsInWindow(
  rotatedAts: readonly number[],
  now: number,
  windowMs: number = ROOM_RULES.codeRotations.windowMs,
): number[] {
  // A time ahead of `now` (a clock set back) counts: it is inside the window.
  return rotatedAts.filter((t) => now - t < windowMs).sort((a, b) => a - b);
}

/**
 * Rotations left, and when the next one frees: the oldest rotation in the window leaves it at its time +
 * windowMs. `left` is never below 0 (more rows than the cap: a lower cap after the fact), and `nextAt` is null
 * when nothing counts against the cap.
 */
export function codeRotationsOf(
  rotatedAts: readonly number[],
  now: number,
  rules: CodeRotationRules = ROOM_RULES.codeRotations,
): RoomCodeRotations {
  const counted = rotationsInWindow(rotatedAts, now, rules.windowMs);
  const left = Math.max(0, rules.max - counted.length);
  if (left === rules.max) return { left, max: rules.max, nextAt: null };
  // The rotation whose leaving frees one more: with more rows than the cap, the one that brings `left` to 1.
  const freeing = counted[counted.length - rules.max] ?? counted[0]!;
  return { left, max: rules.max, nextAt: freeing + rules.windowMs };
}

/** One more rotation may be made now. */
export const canRotate = (
  rotatedAts: readonly number[],
  now: number,
  rules: CodeRotationRules = ROOM_RULES.codeRotations,
): boolean => codeRotationsOf(rotatedAts, now, rules).left > 0;

/** How long until one more rotation may be made (0 when one may now). */
export function retryAfterMsOf(
  rotatedAts: readonly number[],
  now: number,
  rules: CodeRotationRules = ROOM_RULES.codeRotations,
): number {
  const r = codeRotationsOf(rotatedAts, now, rules);
  return r.left > 0 || r.nextAt === null ? 0 : Math.max(0, r.nextAt - now);
}
