import { ROOM_RULES, type RoomClosedReason } from '@sudoku-fight/protocol';

import type { RoomSession } from './session';

/**
 * The live sessions, one per room at most (§5.3: "כנס לחדר" with a live session joins it, never opens a second
 * one) [S2], and the rooms' connection budget (§16.7) [R45] [S14]: every member, and every account on its way
 * in, counts as ROOM_RULES.connectionsPerMember connections from entry on (its room connection and, during a
 * game, its game connection), so a game's start never waits on the budget. When one more member would pass
 * ROOM_RULES.maxRoomConnections, a NEW entry is refused (`roomsBusy`); a held seat, a game start and ranked
 * play never are.
 */

export interface RoomSessionsOptions {
  /** ROOM_RULES.maxRoomConnections (a setting may lower it). */
  budget?: number;
  /** ROOM_RULES.connectionsPerMember. */
  perMember?: number;
}

export class RoomSessions {
  private readonly byRoom = new Map<string, RoomSession>();
  readonly budget: number;
  readonly perMember: number;

  constructor(o: RoomSessionsOptions = {}) {
    this.budget = o.budget ?? ROOM_RULES.maxRoomConnections;
    this.perMember = o.perMember ?? ROOM_RULES.connectionsPerMember;
  }

  /** The room's live session; a closed one is forgotten here. */
  get(roomId: string): RoomSession | null {
    const s = this.byRoom.get(roomId);
    if (s === undefined) return null;
    if (s.isClosed) {
      this.byRoom.delete(roomId);
      return null;
    }
    return s;
  }

  /**
   * The room's live session, or a new one from `open` when there is none: never two for one room. `opened`
   * says which.
   */
  getOrOpen(roomId: string, open: () => RoomSession): { session: RoomSession; opened: boolean } {
    const live = this.get(roomId);
    if (live !== null) return { session: live, opened: false };
    const session = open();
    if (session.roomId !== roomId) throw new Error(`A session of ${session.roomId} opened for ${roomId}`);
    this.byRoom.set(roomId, session);
    return { session, opened: true };
  }

  /** Forget a session (it closed). Only that one: a newer session of the same room stays. */
  remove(session: RoomSession): void {
    if (this.byRoom.get(session.roomId) === session) this.byRoom.delete(session.roomId);
  }

  /** Every live session (the admin page, a server update closing them all). */
  live(): RoomSession[] {
    return [...this.byRoom.values()].filter((s) => !s.isClosed);
  }

  /** Connections the rooms use now, as the budget counts them. */
  connectionsUsed(): number {
    return this.live().reduce((n, s) => n + s.taken * this.perMember, 0);
  }

  /** `members` more members (a new session's owner, a guest) would pass the budget. */
  budgetFull(members = 1): boolean {
    return this.connectionsUsed() + members * this.perMember > this.budget;
  }
}

/**
 * The seats kept after a server update (§15) [S25]: when the room's previous session was closed by the update
 * (`serverRestart`) less than ROOM_RULES.restartHoldMs ago, the new session keeps every guest seat for the
 * holders of a return ticket until that moment; else none.
 */
export function restartHoldOf(
  /** The room's latest room_sessions row (close_reason is a RoomClosedReason or null), or null: none. */
  previous: { closeReason: string | null; closedAt: number | null } | null,
  now: number,
  o: { maxMembers?: number; restartHoldMs?: number } = {},
): { until: number; seats: number } | undefined {
  const holdMs = o.restartHoldMs ?? ROOM_RULES.restartHoldMs;
  const seats = (o.maxMembers ?? ROOM_RULES.maxMembers) - 1;
  const restart: RoomClosedReason = 'serverRestart';
  if (previous === null || previous.closeReason !== restart || previous.closedAt === null) return undefined;
  const until = previous.closedAt + holdMs;
  return now < until ? { until, seats } : undefined;
}
