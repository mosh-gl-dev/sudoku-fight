import {
  ROOM_RULES,
  ROOM_TAGLINES,
  type RoomBan,
  type RoomCodeRotations,
  type RoomTagline,
} from '@sudoku-fight/protocol';

import type { RoomsT } from './roomsModel';

/**
 * The room's settings in phase A2 as pure data (rooms spec 3.2 [R3], 3.4 [R4], 7.1; board "Room settings ·
 * Public"): the tagline's words and its seven choices, the line under "קוד החדר" (rotations left, or when the next
 * one frees), and the count on the "חסומים" row. The rules are the server's (protocol rooms.ts): this only words them.
 */

const DAY_MS = 86_400_000;

/** The tagline sheet's rows: none first, then the six (ROOM_TAGLINES order). */
export const TAGLINE_CHOICES: readonly (RoomTagline | null)[] = [null, ...ROOM_TAGLINES];

/** "בשביל הכיף"; none: "ללא". */
export const taglineLabelOf = (t: RoomsT, tagline: RoomTagline | null | undefined): string =>
  t(`tagline.${tagline ?? 'none'}`);

/** The days of the rotations' window (30). */
export const rotationWindowDays = (rules = ROOM_RULES.codeRotations): number =>
  Math.round(rules.windowMs / DAY_MS);

/** Whole days until `at`, at least 1 ("בעוד יום" never says 0). */
export const daysUntil = (at: number, now: number): number => Math.max(1, Math.ceil((at - now) / DAY_MS));

export interface RotationsModel {
  /** "נשארו 3 החלפות ב־30 הימים הקרובים", or "אפשר להחליף שוב בעוד 12 ימים". */
  line: string;
  /** "החלף קוד" can be pressed (a rotation is left). */
  canRotate: boolean;
}

/** The line under the code: what is left in the window, or (none left) when one frees. */
export function rotationsOf(t: RoomsT, rotations: RoomCodeRotations, now: number): RotationsModel {
  if (rotations.left > 0)
    return {
      line: t('settings.code.left', { count: rotations.left, days: rotationWindowDays() }),
      canRotate: true,
    };
  // At the cap: nextAt is always set then (protocol readMyRoom); a missing one still says "a day".
  const days = daysUntil(rotations.nextAt ?? now, now);
  return { line: t('settings.code.nextIn', { count: days }), canRotate: false };
}

/**
 * The rotations after the server said the cap was reached (429 `cap: 'codeRotations'`): none left, the next one
 * frees after Retry-After.
 */
export function cappedRotationsOf(
  rotations: RoomCodeRotations | null,
  retryAfterSec: number | undefined,
  now: number,
): RoomCodeRotations {
  const max = rotations?.max ?? ROOM_RULES.codeRotations.max;
  return { left: 0, max, nextAt: now + Math.max(1, retryAfterSec ?? 1) * 1000 };
}

/** "חסומים · N": every row in force, kicks included (the server drops expired kicks before it answers). */
export const bansInForce = (bans: readonly RoomBan[]): number => bans.length;
