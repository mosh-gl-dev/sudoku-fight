import {
  compareVisitedRooms,
  ROOM_RULES,
  type RoomGateLimit,
  type RoomOwner,
  type RoomVia,
  roomStateOf,
  type VisitedRoom,
  type VisitedRoomFacts,
} from '@sudoku-fight/protocol';

import type { RoomEntryVia } from './rules';

/**
 * "חדרים שהייתי בהם" (§8.8) [R64–R66] [S10]: one row per player and room someone else owns, with the latest
 * entry and how it was made. Written on every SUCCESSFUL entry to someone else's room (never my own, never a
 * refused one); `via` only goes from 'list' to 'code' (who entered by code holds it now), never back; at most
 * ROOM_RULES.maxVisited rows, the oldest goes. Deleted by: a kick or a ban (that player's row), a code rotation
 * (A2: the room's `code` rows), removing it, and a deleted account (either side, by cascade). A game-wide
 * block between me and the OWNER hides the row while it lasts (nothing is deleted). The state is per viewer:
 * roomStateOf says `closed` exactly when this viewer's entry would get notOpen. Phase B: a `list` row is `closed`
 * unless the room is in the public list now (public with the switch on, its owner here and not blocked from
 * public rooms), and `gated` (with the reason) when this viewer fails its rating gate.
 */

export interface VisitRow {
  roomId: string;
  via: RoomVia;
  lastVisitAt: number;
}

/**
 * The via to record for an entry, or null: only a SUCCESSFUL entry into someone else's room writes a row (a
 * refused one never does, the owner's own room never does). A held seat keeps the way it came in.
 */
export const visitToRecord = (
  decision: { ok: true; via: RoomEntryVia } | { ok: false },
  isOwner: boolean,
): RoomVia | null => (!decision.ok || isOwner || decision.via === 'owner' ? null : decision.via);

/** The via a new entry leaves on the row: 'code' once ever entered by code. */
export const nextVisitVia = (previous: RoomVia | null, entry: RoomVia): RoomVia =>
  previous === 'code' || entry === 'code' ? 'code' : 'list';

/**
 * A successful entry into `visit.roomId`, over the player's rows: the row to upsert, and the rooms whose rows
 * go to keep at most `max` (the oldest first).
 */
export function recordVisit(
  rows: readonly VisitRow[],
  visit: { roomId: string; via: RoomVia; at: number },
  max: number = ROOM_RULES.maxVisited,
): { row: VisitRow; drop: string[] } {
  const previous = rows.find((r) => r.roomId === visit.roomId);
  const row: VisitRow = {
    roomId: visit.roomId,
    via: nextVisitVia(previous?.via ?? null, visit.via),
    lastVisitAt: visit.at,
  };
  const others = rows
    .filter((r) => r.roomId !== visit.roomId)
    .sort((a, b) => b.lastVisitAt - a.lastVisitAt || a.roomId.localeCompare(b.roomId));
  return { row, drop: others.slice(Math.max(0, max - 1)).map((r) => r.roomId) };
}

/** One row as the server reads it, with what it knows about that room for this viewer. */
export interface VisitedRoomInput extends VisitRow {
  owner: RoomOwner;
  /** A game-wide block between the viewer and the room's owner, either way: the row is hidden. */
  ownerBlock: boolean;
  /** Everything but the row's via (roomStateOf). */
  facts: Omit<VisitedRoomFacts, 'via'>;
  /** Phase B, a `list` row of a live room: its limited categories (gateSummary), sent only when `gated` (D202). */
  limits?: RoomGateLimit[];
}

/** GET /v1/rooms/visited: the rows this viewer sees, with their state, in the order of 8.8. Never a code. */
export function visitedRoomsView(
  rows: readonly VisitedRoomInput[],
  o: { max?: number; maxMembers?: number } = {},
): VisitedRoom[] {
  const max = o.max ?? ROOM_RULES.maxVisited;
  const maxMembers = o.maxMembers ?? ROOM_RULES.maxMembers;
  return rows
    .filter((r) => !r.ownerBlock)
    .map((r): VisitedRoom => {
      const { state, members } = roomStateOf({ ...r.facts, via: r.via });
      const row: VisitedRoom = {
        roomId: r.roomId,
        owner: r.owner,
        state,
        members,
        maxMembers: r.facts.session?.maxMembers ?? maxMembers,
        via: r.via,
        lastVisitAt: r.lastVisitAt,
      };
      // Phase B (8.5): a `list` row that fails the gate shows the reason, as its card in the list does, and
      // (D202) the room's limits, the card's own, for the not-eligible sheet the row opens. Nothing more is told.
      if (state === 'gated' && r.facts.gate != null) {
        row.gate = r.facts.gate;
        if (r.limits !== undefined) row.limits = r.limits;
      }
      return row;
    })
    .sort(compareVisitedRooms)
    .slice(0, max);
}
