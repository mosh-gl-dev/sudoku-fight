import type { PlayerId } from '@sudoku-fight/engine';
import { NO_AVATAR_ID, type RoomOwner, type RoomPlace } from '@sudoku-fight/protocol';

import type { AccountPlace } from './rules';

/**
 * One place per account (§9.7) [R18] [S12]: a room (its game included), or the ranked queue and a ranked
 * game. Anything that takes an account out of a place it has (another room, the queue, a second device on
 * another room) needs the request's explicit `leaveRoom: true`; without it the answer is `inRoom` with the
 * current place, and nothing is freed. The same room again (another device) is not another place: the new
 * device takes the seat (§15). A running ranked game is never ended by `leaveRoom`: finish it first.
 *
 * The registry is in memory (§16.5: a server update forgets it, and entries rebuild it).
 */

/** Where an entry wants the account to be. */
export type PlaceTarget = { kind: 'room'; roomId: string } | { kind: 'queue' };

export type PlaceDecision =
  /** Go ahead; `leave`: the place to free first (the caller closes or leaves it), null when none. */
  | { ok: true; leave: AccountPlace | null }
  /** 409 inRoom with this place. */
  | { ok: false; place: AccountPlace };

export function decidePlace(
  current: AccountPlace | null,
  target: PlaceTarget,
  leaveRoom: boolean,
): PlaceDecision {
  if (current === null) return { ok: true, leave: null };
  if (current.kind === 'room' && target.kind === 'room' && current.roomId === target.roomId)
    return { ok: true, leave: null };
  if (current.kind === 'queue' && target.kind === 'queue') return { ok: true, leave: null };
  if (current.kind === 'rankedGame') return { ok: false, place: current };
  return leaveRoom ? { ok: true, leave: current } : { ok: false, place: current };
}

/**
 * The `place` of a 409 inRoom body (RoomPlace): an owner's room with how many guests are in it now ("החדר שלך
 * ייסגר." when there are some), a guest's with the owner of that room.
 */
export function roomPlaceOf(
  place: AccountPlace,
  room: { guests: number; owner: RoomOwner } | null,
): RoomPlace {
  if (place.kind !== 'room') return { kind: place.kind };
  if (place.role === 'owner') return { kind: 'room', role: 'owner', guests: room?.guests ?? 0 };
  return {
    kind: 'room',
    role: 'guest',
    owner: room?.owner ?? { name: '', avatarId: NO_AVATAR_ID, country: null },
  };
}

/** Who is where, in memory: the room lobby and the queue write it, every entry reads it. */
export class AccountPlaces {
  private readonly places = new Map<PlayerId, AccountPlace>();

  get(id: PlayerId): AccountPlace | null {
    return this.places.get(id) ?? null;
  }

  set(id: PlayerId, place: AccountPlace): void {
    this.places.set(id, place);
  }

  /**
   * The account is no longer there. With `only`, only when that is still where it is (a room closing must not
   * clear the place of a member who has moved on to the queue in between).
   */
  clear(id: PlayerId, only?: { kind: 'room'; roomId: string } | { kind: 'queue' | 'rankedGame' }): void {
    const now = this.places.get(id);
    if (now === undefined) return;
    if (only !== undefined) {
      if (now.kind !== only.kind) return;
      if (now.kind === 'room' && only.kind === 'room' && now.roomId !== only.roomId) return;
    }
    this.places.delete(id);
  }

  /** Accounts placed now. */
  get size(): number {
    return this.places.size;
  }
}
