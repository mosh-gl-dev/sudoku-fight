import {
  isRoomCode,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_RULES,
  roomCodeDenied,
} from '@sudoku-fight/protocol';

/**
 * Drawing a permanent room code (§3.2) [R3]: 6 symbols of ROOM_CODE_ALPHABET with the injected RNG (the server's
 * is crypto.randomInt), drawn again when the result breaks a rule (no letter, or no digit: about 9% of draws),
 * has a run of ROOM_RULES.codeDenyList, or is not free (a room has it, or it retired less than
 * ROOM_RULES.codeRetireMs ago). The database keeps the code unique (rooms.code); `isFree` asks it.
 */

/** An integer in [0, n): the server's is crypto.randomInt. */
export type RandomInt = (n: number) => number;

/** One raw draw: 6 symbols of the alphabet, nothing checked. */
export function drawRoomCodeCandidate(random: RandomInt): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[random(ROOM_CODE_ALPHABET.length)];
  return code;
}

/** A draw that may be handed out, as far as its shape goes: a letter and a digit, and no denied run. */
export const isDrawableRoomCode = (
  code: string,
  denyList: readonly string[] = ROOM_RULES.codeDenyList,
): boolean => isRoomCode(code) && !roomCodeDenied(code, denyList);

/** A retired code is free again ROOM_RULES.codeRetireMs (180 days) after it retired. */
export const isRetiredCodeFree = (
  retiredAt: number,
  now: number,
  retireMs: number = ROOM_RULES.codeRetireMs,
): boolean => now - retiredAt >= retireMs;

export interface AllocateRoomCodeOptions {
  random: RandomInt;
  /** No room has it, and it is not retired (or retired long enough ago). */
  isFree: (code: string) => boolean | Promise<boolean>;
  /** Draws before giving up (default 32; with 174 million codes, a few rooms taken, one is plenty). */
  maxDraws?: number;
  denyList?: readonly string[];
}

/** A free, drawable code; null after `maxDraws` draws found none (the caller answers 503 unavailable). */
export async function allocateRoomCode(o: AllocateRoomCodeOptions): Promise<string | null> {
  const { random, isFree, maxDraws = 32, denyList = ROOM_RULES.codeDenyList } = o;
  for (let k = 0; k < maxDraws; k++) {
    const code = drawRoomCodeCandidate(random);
    if (!isDrawableRoomCode(code, denyList)) continue;
    if (await isFree(code)) return code;
  }
  return null;
}
