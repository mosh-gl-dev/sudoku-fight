import { AccountPlaces, decidePlace, roomPlaceOf } from './places';
import type { AccountPlace } from './rules';

/** One place per account (§9.7) [R18] [S12]. */

const guestIn = (roomId: string): AccountPlace => ({ kind: 'room', roomId, role: 'guest' });
const ownerOf = (roomId: string): AccountPlace => ({ kind: 'room', roomId, role: 'owner' });

describe('S12 one place per account', () => {
  it('nowhere yet: go', () => {
    expect(decidePlace(null, { kind: 'room', roomId: 'r1' }, false)).toEqual({ ok: true, leave: null });
    expect(decidePlace(null, { kind: 'queue' }, false)).toEqual({ ok: true, leave: null });
  });

  it('room against room, and room against the queue: inRoom without leaveRoom, nothing freed', () => {
    expect(decidePlace(ownerOf('r1'), { kind: 'room', roomId: 'r2' }, false)).toEqual({
      ok: false,
      place: ownerOf('r1'),
    });
    expect(decidePlace(guestIn('r1'), { kind: 'queue' }, false)).toEqual({ ok: false, place: guestIn('r1') });
    expect(decidePlace({ kind: 'queue' }, { kind: 'room', roomId: 'r1' }, false)).toEqual({
      ok: false,
      place: { kind: 'queue' },
    });
  });

  it('with leaveRoom: go, freeing the old place first', () => {
    expect(decidePlace(ownerOf('r1'), { kind: 'room', roomId: 'r2' }, true)).toEqual({
      ok: true,
      leave: ownerOf('r1'),
    });
    expect(decidePlace(guestIn('r1'), { kind: 'queue' }, true)).toEqual({ ok: true, leave: guestIn('r1') });
  });

  it('a second device to the same room, or the queue again, is not another place', () => {
    expect(decidePlace(guestIn('r1'), { kind: 'room', roomId: 'r1' }, false)).toEqual({
      ok: true,
      leave: null,
    });
    expect(decidePlace({ kind: 'queue' }, { kind: 'queue' }, false)).toEqual({ ok: true, leave: null });
  });

  it('a running ranked game is never ended, leaveRoom or not', () => {
    for (const leaveRoom of [false, true])
      expect(decidePlace({ kind: 'rankedGame' }, { kind: 'room', roomId: 'r1' }, leaveRoom)).toEqual({
        ok: false,
        place: { kind: 'rankedGame' },
      });
  });

  it("the 409 body's place: an owner with the guests in, a guest with the owner", () => {
    const owner = { name: 'Dana', avatarId: 'noam' as const, country: 'IL' as const };
    expect(roomPlaceOf(ownerOf('r1'), { guests: 2, owner })).toEqual({
      kind: 'room',
      role: 'owner',
      guests: 2,
    });
    expect(roomPlaceOf(guestIn('r1'), { guests: 2, owner })).toEqual({ kind: 'room', role: 'guest', owner });
    expect(roomPlaceOf({ kind: 'queue' }, null)).toEqual({ kind: 'queue' });
    expect(roomPlaceOf({ kind: 'rankedGame' }, null)).toEqual({ kind: 'rankedGame' });
  });

  it('the registry: set, get, and clear only when still there', () => {
    const places = new AccountPlaces();
    places.set('ana', guestIn('r1'));
    expect(places.get('ana')).toEqual(guestIn('r1'));
    places.clear('ana', { kind: 'room', roomId: 'r2' });
    places.clear('ana', { kind: 'queue' });
    expect(places.get('ana')).toEqual(guestIn('r1'));
    places.set('ana', { kind: 'queue' });
    // r1 closing must not clear Ana, who has moved on to the queue.
    places.clear('ana', { kind: 'room', roomId: 'r1' });
    expect(places.get('ana')).toEqual({ kind: 'queue' });
    places.clear('ana');
    expect(places.get('ana')).toBeNull();
    expect(places.size).toBe(0);
  });
});
