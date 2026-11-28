import { ROOM_RULES } from '@sudoku-fight/protocol';

import { RateLimiter, type RateLimitRule } from '../http/rateLimiter';
import type { EntryError, EntryRoute } from './entry';
import { DEFAULT_ROOMS_LIMITS, type RoomsLimits } from './rules';

/**
 * The rate limits of §8.7 [S15]. Most are token buckets (src/http/rateLimiter.ts), per account or per IP. One
 * is not: the codes that did not open. Every `notOpen` answer to a code or a link counts against the IP, over
 * all its accounts; after ROOM_RULES' 30 in an hour, that IP gets an hour with no code joins at all
 * (`tooManyRequests`). `oldCode` and `badRequest` are not guesses and never count, and neither does a
 * `notOpen` of "חדרים שהייתי בהם": it goes only with a visit row. Time is injected.
 */

/** This refusal of this route counts as a code that did not open. */
export const countsAsCodeMiss = (route: EntryRoute, error: EntryError | 'oldCode' | 'badRequest'): boolean =>
  route === 'code' && error === 'notOpen';

export interface CodeMissCounterOptions {
  rule?: RateLimitRule & { blockMs: number };
  now: () => number;
  maxKeys?: number;
}

export class CodeMissCounter {
  private readonly bucket: RateLimiter;
  private readonly blockedUntil = new Map<string, number>();
  private readonly rule: RateLimitRule & { blockMs: number };
  private readonly maxKeys: number;

  constructor(private readonly o: CodeMissCounterOptions) {
    this.rule = o.rule ?? DEFAULT_ROOMS_LIMITS.codeMissesPerIp;
    this.maxKeys = o.maxKeys ?? 50_000;
    this.bucket = new RateLimiter({ ...this.rule, now: o.now, maxKeys: this.maxKeys });
  }

  /** How long this IP must wait before a code join, or null: it may try. Ask before looking the code up. */
  blocked(ip: string): { retryAfterMs: number } | null {
    const until = this.blockedUntil.get(ip);
    if (until === undefined) return null;
    const left = until - this.o.now();
    if (left > 0) return { retryAfterMs: left };
    this.blockedUntil.delete(ip);
    return null;
  }

  /** A code or link of this IP did not open: count it; the last one allowed starts the block. */
  miss(ip: string): void {
    const taken = this.bucket.take(ip);
    if (taken.ok && taken.remaining > 0) return;
    this.blockedUntil.delete(ip);
    this.blockedUntil.set(ip, this.o.now() + this.rule.blockMs);
    while (this.blockedUntil.size > this.maxKeys) {
      const oldest = this.blockedUntil.keys().next();
      if (oldest.done === true) break;
      this.blockedUntil.delete(oldest.value);
    }
  }
}

/** The buckets of §8.7 the routes take from (the per-IP miss count included). */
export interface RoomsLimiters {
  /** Per account. */
  enterMine: RateLimiter;
  /** Per account: code, link, visited and back. */
  joinPerAccount: RateLimiter;
  /** Per IP: the same. */
  joinPerIp: RateLimiter;
  /** Per account: "חדרים שהייתי בהם", read and remove. */
  list: RateLimiter;
  /** Per account: "חסומים", read and lift. */
  settings: RateLimiter;
  /** Per IP. */
  codeMisses: CodeMissCounter;
}

export function createRoomsLimiters(
  now: () => number,
  limits: RoomsLimits = DEFAULT_ROOMS_LIMITS,
): RoomsLimiters {
  const bucket = (rule: RateLimitRule) =>
    new RateLimiter({ limit: rule.limit, windowMs: rule.windowMs, now });
  return {
    enterMine: bucket(limits.enterMine),
    joinPerAccount: bucket(limits.joinPerAccount),
    joinPerIp: bucket(limits.joinPerIp),
    list: bucket(limits.list),
    settings: bucket(limits.settings),
    codeMisses: new CodeMissCounter({ rule: limits.codeMissesPerIp, now }),
  };
}

/** Commands in the room: ROOM_RULES.commandLimit (10 in 10 s) per player; over it: commandRefused tooManyRequests. */
export const roomCommandLimiter = (now: () => number): RateLimiter =>
  new RateLimiter({ limit: ROOM_RULES.commandLimit.max, windowMs: ROOM_RULES.commandLimit.windowMs, now });
