/**
 * "עדיין כאן?" of a public room (rooms spec §5.5) [R41] [S49], as rules only; the session (session.ts) owns one
 * and the waiting room's timer (rooms/RoomLobby.ts schedule) runs it through the session's nextDeadline/expire.
 *
 * - The clock runs only while the room is public (its visibility now: the switch on), its owner is here (not away,
 *   not in a game, not in the results) and no game is starting or running (`running`, sync()). It starts when that
 *   becomes true, and stops (and forgets an open question) when it becomes false.
 * - Activity starts it again from now: a game started, a gameOver, a guest coming in or going, and the owner's
 *   answer (`stillHere`).
 * - After `publicIdleMs` (30 min) of no activity the owner is asked (expire → `check`, with the deadline of the
 *   answer, `idleAnswerMs` = 60 s later); no answer by then → `private` (the session turns private; the caller
 *   writes the row and tells the owner). A private room is never asked.
 * Time is injected: no Date.now().
 */

export interface IdleRules {
  publicIdleMs: number;
  idleAnswerMs: number;
}

export type IdleEvent = { type: 'check'; deadline: number } | { type: 'private' };

export class PublicIdle {
  /** When the clock last started (null: not running). */
  private since: number | null = null;
  /** The deadline of the open question (null: none asked). */
  private ask: number | null = null;

  constructor(
    private readonly rules: IdleRules,
    private readonly now: () => number,
  ) {}

  /** Whether the clock should run now (public, the owner here, waiting): starts or stops it. */
  sync(running: boolean): void {
    if (!running) {
      this.since = null;
      this.ask = null;
    } else if (this.since === null) {
      this.since = this.now();
    }
  }

  /** Something happened in the room: the clock starts again (when it runs), and an open question is closed. */
  activity(): void {
    if (this.since === null) return;
    this.since = this.now();
    this.ask = null;
  }

  /** The owner's "אני כאן": as activity. False when the clock does not run (nothing to answer). */
  answered(): boolean {
    if (this.since === null) return false;
    this.activity();
    return true;
  }

  /** The deadline of the open question, or null. */
  get asking(): number | null {
    return this.ask;
  }

  /** The next moment expire() has something to do, or null. */
  deadline(): number | null {
    if (this.since === null) return null;
    return this.ask ?? this.since + this.rules.publicIdleMs;
  }

  /** What is due now: ask the owner, or (no answer in time) turn private; null: nothing. */
  expire(): IdleEvent | null {
    if (this.since === null) return null;
    const now = this.now();
    if (this.ask !== null) {
      if (now < this.ask) return null;
      this.since = null;
      this.ask = null;
      return { type: 'private' };
    }
    if (now < this.since + this.rules.publicIdleMs) return null;
    this.ask = now + this.rules.idleAnswerMs;
    return { type: 'check', deadline: this.ask };
  }
}
