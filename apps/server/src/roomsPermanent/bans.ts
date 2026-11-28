import type { PlayerId } from '@sudoku-fight/engine';
import { ROOM_RULES, type RoomBanKind, type RoomVia } from '@sudoku-fight/protocol';

/**
 * "הוצא מהחדר" and "חסום מהחדר" as rows (§7.1, §16.5) [R14, R67] [S8]: a kick ends after
 * ROOM_RULES.kickHoldMs (24 h, by the injected clock), a ban never does. A ban over a kick replaces it; a
 * kick over a ban changes nothing; a kick over a kick starts its 24 hours again. Only bans count towards
 * ROOM_RULES.maxBans (100): a full list refuses a new ban, never a kick, and never a ban of someone banned
 * already. An expired kick refuses no one; it is deleted when the list is read and when that player enters.
 * Who may be taken out at all (a member, away included, or one of left[]; never the owner) is the session's
 * rule (session.ts kick()).
 */

export interface BanState {
  kind: RoomBanKind;
  /** Epoch ms a kick ends; null for a ban. */
  until: number | null;
}

export interface BanRow extends BanState {
  userId: PlayerId;
  via: RoomVia;
  createdAt: number;
}

export const kickUntil = (now: number, holdMs: number = ROOM_RULES.kickHoldMs): number => now + holdMs;

/** The row refuses this player now: a ban, or a kick that has not ended. */
export const isBanActive = (row: BanState | null | undefined, now: number): boolean =>
  row != null && (row.kind === 'ban' || (row.until !== null && row.until > now));

/**
 * The row a new kick or ban writes over the one there (or none), or null when nothing changes (a kick or a
 * ban over a ban).
 */
export function nextBan(
  existing: BanState | null,
  incoming: { kind: RoomBanKind; via: RoomVia },
  now: number,
  kickHoldMs: number = ROOM_RULES.kickHoldMs,
): (BanState & { via: RoomVia; createdAt: number }) | null {
  if (existing !== null && existing.kind === 'ban') return null;
  return {
    kind: incoming.kind,
    until: incoming.kind === 'ban' ? null : kickUntil(now, kickHoldMs),
    via: incoming.via,
    createdAt: now,
  };
}

/** The ban list is full for this target: ROOM_RULES.maxBans bans, and the target is not one of them. */
export const banListIsFull = (
  banCount: number,
  targetIsBanned: boolean,
  maxBans: number = ROOM_RULES.maxBans,
): boolean => !targetIsBanned && banCount >= maxBans;

/**
 * "חסומים" as the owner reads it: the rows in force, newest first; the bans among them (the cap's count); and
 * the expired kicks to delete.
 */
export function bansView<T extends BanRow>(
  rows: readonly T[],
  now: number,
): { live: T[]; banCount: number; expired: PlayerId[] } {
  const live = rows.filter((r) => isBanActive(r, now)).sort((a, b) => b.createdAt - a.createdAt);
  return {
    live,
    banCount: live.filter((r) => r.kind === 'ban').length,
    expired: rows.filter((r) => !isBanActive(r, now)).map((r) => r.userId),
  };
}
