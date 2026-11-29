import { ROOM_RULES } from '@sudoku-fight/protocol';

/**
 * Sanctions lighter than a suspension (rooms spec §13.3) [R35, R52], as rules only (the rows: user_sanctions,
 * ./store.ts). Phase B has one kind, the public-rooms block: no opening my room to the public, no entry from the
 * list (code and link stay open). An admin's (a length or permanent) or the server's own (§13.3, ./strikes.ts).
 * Time is injected.
 */

export interface SanctionFacts {
  /** When it ends (epoch ms); null: until lifted. */
  until: number | null;
  /** When an admin lifted it; null: not lifted. */
  liftedAt: number | null;
}

/** In force at `now`: not lifted, and not past its end. */
export const isSanctionActive = (s: SanctionFacts, now: number): boolean =>
  s.liftedAt === null && (s.until === null || s.until > now);

/** The one in force at `now` among a player's sanctions of a kind (the latest end wins: permanent first), or null. */
export function activeSanction<T extends SanctionFacts>(rows: readonly T[], now: number): T | null {
  const active = rows.filter((r) => isSanctionActive(r, now));
  if (active.length === 0) return null;
  return active.reduce((a, b) => (a.until === null ? a : b.until === null || b.until > a.until ? b : a));
}

/** The end of an admin's block of `durationMs` (null: permanent) made at `now`. */
export const sanctionEnd = (now: number, durationMs: number | null): number | null =>
  durationMs === null ? null : now + durationMs;

/** The end of the automatic block [R52]: ROOM_RULES.autoPublicBlock.holdMs from now. */
export const autoBlockEnd = (now: number, holdMs: number = ROOM_RULES.autoPublicBlock.holdMs): number =>
  now + holdMs;
