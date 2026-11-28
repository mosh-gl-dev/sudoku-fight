import { opaqueOver } from './blend';
import { tokens } from './tokens.generated';

/**
 * The permanent room's table (docs/05-ROOMS-SPEC.md 17.5) as tokens. The spec puts these in docs/design/tokens.json
 * (`size.buttonRoom` and eight chair tints); until the design file takes them they live here, in the theme, so no
 * screen holds a raw number or colour (noRawColors) and the move into tokens.json changes only this file.
 */

/** 17.5 [R70]: the room's one gold button, between `buttonMd` (52) and `buttonLg` (60). */
export const ROOM_SIZE = {
  buttonRoom: 56,
  /** Free space under the gold button (dp). */
  buttonRoomBelow: 28,
} as const;

/** The chair's back behind a seat's avatar: its ring colour laid over the table's ground at these strengths. */
export const CHAIR_TINT_ALPHA = { normal: 0.28, dim: 0.12 } as const;

function overSurface(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  const rgba = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  return opaqueOver(rgba, tokens.color.surface);
}

/**
 * The eight chair tints (17.5, "משענת הכיסא"): the four seats (P1–P4, by palette index), each normal and dimmed
 * ("לא בחדר כרגע", a seat in the game), computed once from the players' ring colours.
 */
export const CHAIR_TINTS: { readonly normal: readonly string[]; readonly dim: readonly string[] } = {
  normal: tokens.color.players.map((p) => overSurface(p.ring, CHAIR_TINT_ALPHA.normal)),
  dim: tokens.color.players.map((p) => overSurface(p.ring, CHAIR_TINT_ALPHA.dim)),
};

/** The table's rim when every lamp of the room is lit (17.5: green; gold is kept for the one action). */
export const TABLE_RIM_LIT = tokens.color.success;
