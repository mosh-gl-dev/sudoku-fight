import { isRoomCode, ROOM_CODE_ALPHABET, ROOM_RULES, roomCodeDenied } from '@sudoku-fight/protocol';

import {
  allocateRoomCode,
  drawRoomCodeCandidate,
  isDrawableRoomCode,
  isRetiredCodeFree,
  type RandomInt,
} from './codes';

/** Drawing a permanent room code (§3.2) [R3] [S1], with an injected RNG. */

/** An RNG that hands out the alphabet positions of the given codes, one symbol per call, in turn. */
function scripted(...codes: string[]): RandomInt & { calls: number } {
  const symbols = codes.join('');
  const random = ((n: number) => {
    const ch = symbols[random.calls++ % symbols.length]!;
    const i = ROOM_CODE_ALPHABET.indexOf(ch);
    if (i < 0 || n !== ROOM_CODE_ALPHABET.length) throw new Error(`Not a code symbol: ${ch}`);
    return i;
  }) as RandomInt & { calls: number };
  random.calls = 0;
  return random;
}

/** A small seeded PRNG (mulberry32): the same codes every run. */
function seeded(seed: number): RandomInt {
  let a = seed >>> 0;
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

describe('S1 the code allocation', () => {
  it('a raw draw is 6 symbols of the alphabet, in the order the RNG gives', () => {
    expect(drawRoomCodeCandidate(scripted('K7M4QX'))).toBe('K7M4QX');
  });

  it('always a letter and a digit: an all-digit or all-letter draw is drawn again', async () => {
    const random = scripted('234567', 'CDFGHJ', 'K7M4QX');
    expect(await allocateRoomCode({ random, isFree: () => true })).toBe('K7M4QX');
    expect(random.calls).toBe(18);
    expect(isDrawableRoomCode('234567')).toBe(false);
    expect(isDrawableRoomCode('CDFGHJ')).toBe(false);
  });

  it('a draw with a denied run is drawn again', async () => {
    const denied = `${ROOM_RULES.codeDenyList.find((r) => r.length === 3 && /\d/.test(r) === false)!}2X3`;
    expect(roomCodeDenied(denied)).toBe(true);
    const random = scripted(denied, 'K7M4QX');
    expect(await allocateRoomCode({ random, isFree: () => true })).toBe('K7M4QX');
    expect(await allocateRoomCode({ random: scripted('KKK7QX', 'K7M4QX'), isFree: () => true })).toBe(
      'K7M4QX',
    );
  });

  it('a taken or retired code (isFree says no) is drawn again; isFree may be async', async () => {
    const taken = new Set(['K7M4QX']);
    const asked: string[] = [];
    const code = await allocateRoomCode({
      random: scripted('K7M4QX', '7KM4Q9'),
      isFree: (c) => {
        asked.push(c);
        return Promise.resolve(!taken.has(c));
      },
    });
    expect(code).toBe('7KM4Q9');
    expect(asked).toEqual(['K7M4QX', '7KM4Q9']);
  });

  it('gives up after maxDraws (the route answers unavailable)', async () => {
    expect(
      await allocateRoomCode({ random: scripted('234567'), isFree: () => true, maxDraws: 5 }),
    ).toBeNull();
    expect(
      await allocateRoomCode({ random: scripted('K7M4QX'), isFree: () => false, maxDraws: 3 }),
    ).toBeNull();
  });

  it('a thousand codes from a seeded RNG: each one valid, never six digits, all different', async () => {
    const random = seeded(20261127);
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const code = await allocateRoomCode({ random, isFree: (c) => !seen.has(c) });
      expect(code).not.toBeNull();
      expect(isRoomCode(code)).toBe(true);
      expect(code).not.toMatch(/^\d{6}$/);
      expect(code).toMatch(/[A-Z]/);
      expect(roomCodeDenied(code!)).toBe(false);
      seen.add(code!);
    }
    expect(seen.size).toBe(1000);
  });

  it('a retired code is free again 180 days after it retired', () => {
    const DAY = 24 * 60 * 60 * 1000;
    expect(ROOM_RULES.codeRetireMs).toBe(180 * DAY);
    const at = Date.UTC(2026, 0, 1);
    expect(isRetiredCodeFree(at, at + 180 * DAY - 1)).toBe(false);
    expect(isRetiredCodeFree(at, at + 180 * DAY)).toBe(true);
  });
});
