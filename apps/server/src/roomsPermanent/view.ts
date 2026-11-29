import type { PlayerId } from '@sudoku-fight/engine';
import {
  gateSummary,
  ROOM_RULES,
  type RoomMemberView,
  type RoomOwner,
  type RoomStateMessage,
  type RoomTicketRoom,
} from '@sudoku-fight/protocol';

import type { RoomEntryVia } from './rules';
import type { RoomSession, SessionSnapshot } from './session';

/**
 * Each receiver's own copy of roomState (§16.4א) and who sees the code (§7.2) [R43] [S11]: the code goes to
 * the owner and to members who came in by code (a link, a `code` visit row), unless the code was rotated since
 * (A2, D158: `codeRotated` instead); a member from the list never gets
 * the field at all, not after a return, not after the room turned private. The owner's copy alone carries how
 * each guest came in (`via`), who goes at gameOver (`leaving`), the guests who left (`left`) and "אני לא משחק
 * הפעם" (`sitOut`).
 */

/** The code is shown to this way in (§7.2). */
export const seesRoomCode = (entry: RoomEntryVia): boolean => entry === 'owner' || entry === 'code';

export interface RoomStateExtras {
  /** The room's permanent code. */
  code: string;
  /** The receiver's fresh return ticket (backTicket.ts). */
  back: string;
  serverTime: number;
  minPlayers?: number;
  maxMembers?: number;
}

/** The receiver's copy; null when the receiver is not a member (nothing is sent to them). */
export function roomStateFor(
  s: SessionSnapshot,
  receiver: PlayerId,
  x: RoomStateExtras,
): RoomStateMessage | null {
  const me = s.members.find((m) => m.id === receiver);
  if (me === undefined) return null;
  const isOwner = receiver === s.ownerId;
  const members = s.members.map((m): RoomMemberView => {
    const view: RoomMemberView = {
      id: m.id,
      name: m.name,
      avatarId: m.avatarId,
      country: m.country,
      rating: m.rating,
      role: m.role,
      presence: m.presence,
      ready: m.ready,
    };
    if (isOwner && m.role === 'guest') view.via = m.entry === 'list' ? 'list' : 'code';
    if (isOwner && m.leavingKind !== null) view.leaving = true;
    return view;
  });
  const state: RoomStateMessage = {
    type: 'roomState',
    roomId: s.roomId,
    ownerId: s.ownerId,
    me: receiver,
    visibility: s.visibility,
    locked: s.locked,
    gameType: s.gameType,
    phase: s.phase,
    closing: s.closing,
    minPlayers: x.minPlayers ?? ROOM_RULES.minPlayers,
    maxMembers: x.maxMembers ?? ROOM_RULES.maxMembers,
    members,
    back: x.back,
    serverTime: x.serverTime,
  };
  // After "החלף קוד" (A2, D158): a guest in by the old code gets no code, and is told so.
  if (seesRoomCode(me.entry) && !me.codeStale) state.code = x.code;
  else if (me.entry === 'code' && me.codeStale) state.codeRotated = true;
  if (s.tagline !== null) state.tagline = s.tagline;
  // Phase B: the room's language and its gate's limited categories, to every receiver (the plate, the sheet).
  if (s.language !== null) state.language = s.language;
  const gate = gateSummary(s.gate);
  if (gate.length > 0) state.gate = gate;
  if (s.game !== null && s.phase !== 'waiting')
    state.game = { startsAt: s.game.startsAt, players: [...s.game.players] };
  if (isOwner) {
    state.left = s.left.map((l) => ({ id: l.id, name: l.name, avatarId: l.avatarId }));
    state.sitOut = s.sitOut;
  }
  return state;
}

/**
 * The `room` of a RoomTicket, made after the seat was reserved (so `members`, the seats taken, counts the
 * caller): never the code (§16.3).
 */
export function roomTicketRoomOf(
  s: Pick<RoomSession, 'roomId' | 'gameType' | 'phase' | 'taken' | 'visibility'>,
  owner: RoomOwner,
  maxMembers: number = ROOM_RULES.maxMembers,
): RoomTicketRoom {
  return {
    roomId: s.roomId,
    owner,
    gameType: s.gameType,
    members: s.taken,
    maxMembers,
    phase: s.phase,
    visibility: s.visibility,
  };
}
