import type { PlayerId } from '@sudoku-fight/engine';
import { ROOM_RULES } from '@sudoku-fight/protocol';

/**
 * The automatic public-rooms block (rooms spec §13.3) [R52] [S50], as rules only (the rows: room_list_strikes and
 * user_sanctions, ./store.ts): an owner took out ("הוצא מהחדר") or banned ("חסום מהחדר") a guest who had come into
 * the session from the public list: one "strike" for that guest and owner (the latest; a second one by the same
 * owner is not a new owner). ROOM_RULES.autoPublicBlock.owners (3) different owners within its window (7 days)
 * block the guest from the list for its hold (7 days), unless a public-rooms block is in force already (no second
 * one). A strike older than the window counts for nothing (and goes with the next write). The owner's "בטל" of
 * that kick or ban takes the owner's strike back (a mistake does not count). A guest who came in by code or link
 * is never counted. Time is injected.
 */

export interface StrikeRule {
  owners: number;
  windowMs: number;
  holdMs: number;
}

export interface Strike {
  ownerId: PlayerId;
  at: number;
}

/** A kick or ban counts only for a guest who came in from the list. */
export const countsAsStrike = (via: 'code' | 'list'): boolean => via === 'list';

/** The strikes still in the window at `now` (the others are to be deleted). */
export function liveStrikes(
  strikes: readonly Strike[],
  now: number,
  rule: StrikeRule = ROOM_RULES.autoPublicBlock,
): { live: Strike[]; stale: Strike[] } {
  const from = now - rule.windowMs;
  return { live: strikes.filter((s) => s.at > from), stale: strikes.filter((s) => s.at <= from) };
}

/**
 * After a strike was recorded (`strikes`: the guest's rows, the new one included): block now? Only when the
 * different owners in the window reach the rule's number and no public-rooms block is in force.
 */
export function shouldAutoBlock(
  strikes: readonly Strike[],
  now: number,
  blockedNow: boolean,
  rule: StrikeRule = ROOM_RULES.autoPublicBlock,
): boolean {
  if (blockedNow) return false;
  const owners = new Set(liveStrikes(strikes, now, rule).live.map((s) => s.ownerId));
  return owners.size >= rule.owners;
}
