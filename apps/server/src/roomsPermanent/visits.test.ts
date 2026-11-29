import { ROOM_RULES, type VisitedRoomFacts } from '@sudoku-fight/protocol';

import {
  nextVisitVia,
  recordVisit,
  type VisitedRoomInput,
  visitedRoomsView,
  visitToRecord,
  type VisitRow,
} from './visits';

/** "חדרים שהייתי בהם" (§8.8) [R64–R66] [S10]. */

const owner = (name: string) => ({ name, avatarId: 'noam' as const, country: 'IL' as const });
type Session = NonNullable<VisitedRoomFacts['session']>;
const live = (o: Partial<Session> = {}): Session => ({
  visibility: 'private',
  locked: false,
  closing: false,
  ownerAway: false,
  phase: 'waiting',
  members: 2,
  maxMembers: 4,
  holdsSeat: false,
  ...o,
});
const facts = (o: Partial<Omit<VisitedRoomFacts, 'via'>> = {}): Omit<VisitedRoomFacts, 'via'> => ({
  session: live(),
  ownerSuspended: false,
  blockedByMemberInside: false,
  kickedOrBanned: false,
  ...o,
});
const input = (roomId: string, at: number, o: Partial<VisitedRoomInput> = {}): VisitedRoomInput => ({
  roomId,
  via: 'code',
  lastVisitAt: at,
  owner: owner(roomId),
  ownerBlock: false,
  facts: facts(),
  ...o,
});

describe("S10 written only on a successful entry into someone else's room", () => {
  it("a successful guest entry records its via; the owner, a refusal or the owner's own room never", () => {
    expect(visitToRecord({ ok: true, via: 'code' }, false)).toBe('code');
    expect(visitToRecord({ ok: true, via: 'list' }, false)).toBe('list');
    expect(visitToRecord({ ok: true, via: 'owner' }, true)).toBeNull();
    expect(visitToRecord({ ok: true, via: 'code' }, true)).toBeNull();
    expect(visitToRecord({ ok: false }, false)).toBeNull();
  });
});

describe('S10 the rows', () => {
  it('via only goes up, from list to code', () => {
    expect(nextVisitVia(null, 'list')).toBe('list');
    expect(nextVisitVia('list', 'code')).toBe('code');
    expect(nextVisitVia('code', 'list')).toBe('code');
    expect(nextVisitVia(null, 'code')).toBe('code');
  });

  it('one row per room, with the latest entry only', () => {
    const rows: VisitRow[] = [{ roomId: 'r1', via: 'list', lastVisitAt: 1 }];
    expect(recordVisit(rows, { roomId: 'r1', via: 'code', at: 50 })).toEqual({
      row: { roomId: 'r1', via: 'code', lastVisitAt: 50 },
      drop: [],
    });
  });

  it('at most 20: entering the 21st drops the oldest; entering one of the 20 again drops nothing', () => {
    expect(ROOM_RULES.maxVisited).toBe(20);
    const rows: VisitRow[] = Array.from({ length: 20 }, (_, i) => ({
      roomId: `r${i}`,
      via: 'code',
      lastVisitAt: 100 + i,
    }));
    expect(recordVisit(rows, { roomId: 'new', via: 'code', at: 999 }).drop).toEqual(['r0']);
    expect(recordVisit(rows, { roomId: 'r5', via: 'code', at: 999 }).drop).toEqual([]);
    const over = [...rows, { roomId: 'r20', via: 'code' as const, lastVisitAt: 50 }];
    expect(recordVisit(over, { roomId: 'new', via: 'code', at: 999 }).drop).toEqual(['r0', 'r20']);
  });
});

describe('S10 the list each viewer sees (8.8)', () => {
  it('open, playing, full and closed, in that order, each by my latest visit; never a code', () => {
    const view = visitedRoomsView([
      input('closedOld', 1, { facts: facts({ session: null }) }),
      input('openOld', 2),
      input('full', 3, { facts: facts({ session: live({ members: 4 }) }) }),
      input('playing', 4, { facts: facts({ session: live({ phase: 'playing', members: 3 }) }) }),
      input('openNew', 5),
      input('closedNew', 6, { facts: facts({ session: live({ locked: true }) }) }),
    ]);
    expect(view.map((r) => [r.roomId, r.state, r.members])).toEqual([
      ['openNew', 'open', 2],
      ['openOld', 'open', 2],
      ['playing', 'playing', 3],
      ['full', 'full', 4],
      ['closedNew', 'closed', null],
      ['closedOld', 'closed', null],
    ]);
    expect(view[0]).toEqual({
      roomId: 'openNew',
      owner: owner('openNew'),
      state: 'open',
      members: 2,
      maxMembers: 4,
      via: 'code',
      lastVisitAt: 5,
    });
    expect(JSON.stringify(view)).not.toMatch(/"code"\s*:/);
  });

  it('a countdown is open', () => {
    expect(
      visitedRoomsView([input('r', 1, { facts: facts({ session: live({ phase: 'starting' }) }) })])[0]?.state,
    ).toBe('open');
  });

  it('closed exactly when this viewer would get notOpen', () => {
    const closed: Partial<Omit<VisitedRoomFacts, 'via'>>[] = [
      { session: null },
      { session: live({ locked: true }) },
      { session: live({ closing: true }) },
      { ownerSuspended: true },
      { blockedByMemberInside: true },
      { kickedOrBanned: true },
    ];
    for (const f of closed)
      expect(visitedRoomsView([input('r', 1, { facts: facts(f) })])[0]?.state).toBe('closed');
    // A `list` row while the room is private (A1: always), or its owner away.
    expect(visitedRoomsView([input('r', 1, { via: 'list' })])[0]?.state).toBe('closed');
    expect(
      visitedRoomsView([
        input('r', 1, {
          via: 'list',
          facts: facts({ session: live({ visibility: 'public', ownerAway: true }) }),
        }),
      ])[0]?.state,
    ).toBe('closed');
    expect(
      visitedRoomsView([
        input('r', 1, { via: 'list', facts: facts({ session: live({ visibility: 'public' }) }) }),
      ])[0]?.state,
    ).toBe('open');
  });

  it('a public `list` row whose gate I fail: gated, with the reason and the count (the app shows the requirement, D202)', () => {
    const gate = { gameType: 'fast' as const, min: 1250, max: null, rating: 1180, more: 0 };
    const pub = facts({ session: live({ visibility: 'public' }), gate });
    expect(visitedRoomsView([input('r', 1, { via: 'list', facts: pub })])[0]).toMatchObject({
      state: 'gated',
      members: 2,
      gate,
    });
    // Passing it, or entered by code (the gate is the list's only): no reason, the real state.
    const passes = facts({ session: live({ visibility: 'public' }), gate: null });
    const open = visitedRoomsView([input('r', 1, { via: 'list', facts: passes })])[0];
    expect(open?.state).toBe('open');
    expect(open).not.toHaveProperty('gate');
    const byCode = visitedRoomsView([input('r', 1, { via: 'code', facts: pub })])[0];
    expect(byCode?.state).toBe('open');
    expect(byCode).not.toHaveProperty('gate');
    // A private room (or its owner away) is closed before the gate is asked.
    const priv = facts({ session: live({ visibility: 'private' }), gate });
    expect(visitedRoomsView([input('r', 1, { via: 'list', facts: priv })])[0]).toMatchObject({
      state: 'closed',
    });
    expect(visitedRoomsView([input('r', 1, { via: 'list', facts: priv })])[0]).not.toHaveProperty('gate');
  });

  it("a gated row carries the room's limits, as its card does; any other row never (D202)", () => {
    const gate = { gameType: 'fast' as const, min: 1250, max: null, rating: 1180, more: 1 };
    const limits = [
      { gameType: 'fast' as const, min: 1250, max: null },
      { gameType: 'hard' as const, min: null, max: 1500 },
    ];
    const pub = facts({ session: live({ visibility: 'public' }), gate });
    expect(visitedRoomsView([input('r', 1, { via: 'list', facts: pub, limits })])[0]).toMatchObject({
      state: 'gated',
      gate,
      limits,
    });
    // Passing the gate, or a private room: the limits stay on the server.
    const passes = facts({ session: live({ visibility: 'public' }), gate: null });
    expect(visitedRoomsView([input('r', 1, { via: 'list', facts: passes, limits })])[0]).not.toHaveProperty(
      'limits',
    );
    const priv = facts({ session: live({ visibility: 'private' }), gate });
    expect(visitedRoomsView([input('r', 1, { via: 'list', facts: priv, limits })])[0]).not.toHaveProperty(
      'limits',
    );
  });

  it('a seat I hold (another device) is open even when locked or full', () => {
    const s = live({ locked: true, members: 4, holdsSeat: true });
    expect(visitedRoomsView([input('r', 1, { facts: facts({ session: s }) })])[0]?.state).toBe('open');
  });

  it('a game-wide block with the owner hides the row (it is not deleted)', () => {
    expect(
      visitedRoomsView([input('r', 1, { ownerBlock: true }), input('s', 2)]).map((r) => r.roomId),
    ).toEqual(['s']);
  });

  it('returns at most 20 rows', () => {
    const rows = Array.from({ length: 25 }, (_, i) => input(`r${i}`, i));
    expect(visitedRoomsView(rows)).toHaveLength(20);
  });
});
