import { ROOM_RULES } from '@sudoku-fight/protocol';

import { RateLimiter, type RateLimitRule } from '../http/rateLimiter';
import type { EntryError, EntryRoute } from './entry';
import { DEFAULT_ROOMS_LIMITS, type RoomsLimits } from './rules';

/**
 * The rate limits of §8.7 [S15]. Most are token buckets (src/http/rateLimiter.ts), per account or per IP. One
 * is not: the codes that did not open. Every `notOpen` answer to a code or a link counts against the IP, over
 * all its accounts; after ROOM_RULES' 30 in an hour, that IP gets an hour with no code joins at all
 * (`tooManyRequests`). `badRequest` (six digits too) is not a guess and never counts, and neither does a
 * `notOpen` of "חדרים שהייתי בהם": it goes only with a visit row. Time is injected.
 */

/** This refusal of this route counts as a code that did not open. */
export const countsAsCodeMiss = (route: EntryRoute, error: EntryError | 'badRequest'): boolean =>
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

/**
 * Phase B (§8.7) [R52]: the different rooms an account joined from the list within the window (12 an hour). A room
 * joined again within the window is not a new one; the oldest join leaves the window by itself. Ask allows() with
 * the room before the join and record() after it succeeded. In memory: a server update forgets it.
 */
export class ListJoinCounter {
  private readonly joins = new Map<string, Map<string, number>>();
  private readonly rule: RateLimitRule;
  private readonly maxKeys: number;

  constructor(
    private readonly now: () => number,
    rule: RateLimitRule = DEFAULT_ROOMS_LIMITS.listJoins,
    maxKeys = 50_000,
  ) {
    this.rule = rule;
    this.maxKeys = maxKeys;
  }

  /** The rooms this account joined from the list in the window, by when (old ones dropped). */
  private recent(accountId: string): Map<string, number> {
    const rooms = this.joins.get(accountId) ?? new Map<string, number>();
    const from = this.now() - this.rule.windowMs;
    for (const [roomId, at] of rooms) if (at <= from) rooms.delete(roomId);
    return rooms;
  }

  /** May this account join this room from the list now? A room already in its window always may. */
  allows(accountId: string, roomId: string): boolean {
    const rooms = this.recent(accountId);
    return rooms.has(roomId) || rooms.size < this.rule.limit;
  }

  /** How long until one more room may be joined (0: now). */
  retryAfterMs(accountId: string): number {
    const rooms = this.recent(accountId);
    if (rooms.size < this.rule.limit) return 0;
    const oldest = Math.min(...rooms.values());
    return Math.max(0, oldest + this.rule.windowMs - this.now());
  }

  /** A join from the list succeeded. */
  record(accountId: string, roomId: string): void {
    const rooms = this.recent(accountId);
    rooms.set(roomId, this.now());
    this.joins.delete(accountId);
    this.joins.set(accountId, rooms);
    while (this.joins.size > this.maxKeys) {
      const oldest = this.joins.keys().next();
      if (oldest.done === true) break;
      this.joins.delete(oldest.value);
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
  /** Per account: "חסומים", read and lift, and every settings change. */
  settings: RateLimiter;
  /** Per IP. */
  codeMisses: CodeMissCounter;
  /** Phase B, per account: the different rooms joined from the list. */
  listJoins: ListJoinCounter;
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
    listJoins: new ListJoinCounter(now, limits.listJoins),
  };
}

/** Commands in the room: ROOM_RULES.commandLimit (10 in 10 s) per player; over it: commandRefused tooManyRequests. */
export const roomCommandLimiter = (now: () => number): RateLimiter =>
  new RateLimiter({ limit: ROOM_RULES.commandLimit.max, windowMs: ROOM_RULES.commandLimit.windowMs, now });
