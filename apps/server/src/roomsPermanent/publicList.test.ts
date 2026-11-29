import type { GateRatingEntry } from '@sudoku-fight/protocol';

import {
  bucketOf,
  cardOf,
  decodeCursor,
  encodeCursor,
  isActiveFor,
  type ListedRoom,
  type ListQuery,
  type ListViewer,
  pageOf,
} from './publicList';

/**
 * [S45][S46] The Rooms tab's list (rooms spec §10.2–§10.5; DEC-14–16, DEC-26), as rules: which rooms a viewer sees,
 * the cards, the fixed order and the keyset pages, and the filters.
 */

let n = 0;
const roomId = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;

const room = (o: Partial<ListedRoom> = {}): ListedRoom => {
  n++;
  const ownerId = o.ownerId ?? `owner${n}`;
  return {
    roomId: roomId(n),
    ownerId,
    owner: { name: `Owner${n}`, avatarId: 'cat', country: 'IL' },
    ownerLeague: 'gold',
    ownerRatings: { normal: 1300 },
    tagline: null,
    gameType: 'normal',
    visibility: 'public',
    locked: false,
    closing: false,
    ownerAway: false,
    phase: 'waiting',
    taken: 2,
    maxMembers: 4,
    freeSeats: 2,
    memberIds: [ownerId, `guest${n}`],
    gate: {},
    settledOnly: false,
    language: 'he',
    ownerSuspended: false,
    ownerPublicBlocked: false,
    ownerIsPersona: false,
    ...o,
  };
};

const viewer = (o: Partial<ListViewer> = {}): ListViewer => ({
  id: 'me',
  ratings: [{ key: 'normal', rating: 1250, games: 30, provisional: false }] as GateRatingEntry[],
  option: 'B',
  blocked: new Set(),
  bannedIn: new Set(),
  visited: new Set(),
  together: new Set(),
  ...o,
});

const query = (o: Partial<ListQuery> = {}): ListQuery => ({ after: null, limit: 20, ...o });

describe('[S45] an active room (10.2): every condition, for this viewer', () => {
  it('public, unlocked, not closing, its owner here: listed; full and playing too', () => {
    const v = viewer();
    expect(isActiveFor(room(), v)).toBe(true);
    expect(isActiveFor(room({ freeSeats: 0, taken: 4 }), v)).toBe(true);
    expect(isActiveFor(room({ phase: 'playing' }), v)).toBe(true);
  });

  it.each<[string, Partial<ListedRoom>]>([
    ['private (or the switch off: the session says private)', { visibility: 'private' }],
    ['locked', { locked: true }],
    ['closing at the end of its game', { closing: true }],
    ['its owner away', { ownerAway: true }],
    ['its owner suspended', { ownerSuspended: true }],
    ['its owner blocked from public rooms', { ownerPublicBlocked: true }],
    ['a persona of the stealth bot (never in rooms)', { ownerIsPersona: true }],
    ['my own room', { ownerId: 'me', memberIds: ['me'] }],
  ])('%s: not listed', (_w, o) => {
    expect(isActiveFor(room(o), viewer())).toBe(false);
  });

  it('a block either way with anyone inside (the owner too), a kick or ban, a visited row: hidden', () => {
    const r = room();
    expect(isActiveFor(r, viewer({ blocked: new Set([r.memberIds[1]!]) }))).toBe(false);
    expect(isActiveFor(r, viewer({ blocked: new Set([r.ownerId]) }))).toBe(false);
    expect(isActiveFor(r, viewer({ bannedIn: new Set([r.roomId]) }))).toBe(false);
    expect(isActiveFor(r, viewer({ visited: new Set([r.roomId]) }))).toBe(false);
  });
});

describe('[S46] the card (10.3): what this viewer sees, never a code nor who is inside', () => {
  it("open, playing, full, gated; seats in seat order; the owner's rating of the room's type and league", () => {
    const v = viewer();
    const c = cardOf(room({ tagline: 'forFun', taken: 3, freeSeats: 1 }), v);
    expect(c).toMatchObject({
      owner: { name: expect.any(String), league: 'gold', rating: 1300 },
      tagline: 'forFun',
      members: 3,
      maxMembers: 4,
      seats: [true, true, true, false],
      phase: 'waiting',
      state: 'open',
      gate: [],
      language: 'he',
      playedTogether: false,
    });
    expect(c.refusal).toBeUndefined();
    expect(cardOf(room({ phase: 'playing' }), v).state).toBe('playing');
    expect(cardOf(room({ phase: 'starting' }), v)).toMatchObject({ state: 'open', phase: 'waiting' });
    expect(cardOf(room({ freeSeats: 0, taken: 4 }), v).state).toBe('full');
    const gated = cardOf(room({ gate: { normal: { min: 1300 } } }), v);
    expect(gated).toMatchObject({
      state: 'gated',
      gate: [{ gameType: 'normal', min: 1300, max: null }],
      refusal: { gameType: 'normal', min: 1300, max: null, rating: 1250, more: 0 },
    });
    // A full room whose gate I fail is gated (the reason matters more than the seats).
    expect(cardOf(room({ gate: { normal: { min: 1300 } }, freeSeats: 0, taken: 4 }), v).state).toBe('gated');
    // No rating in the type: 1200; a type the owner never played shows 1200 too.
    expect(cardOf(room({ gameType: 'hard' }), v).owner.rating).toBe(1200);
    expect(JSON.stringify(c)).not.toMatch(/guest|K7M/);
  });
});

describe('[S46] the order (10.4, DEC-26): 1 played together · 2 open · 3 playing · 4 full · 5 gated', () => {
  it("buckets, then the owner's rating closest to mine in the room's type, then the room id", () => {
    n = 100;
    const v = viewer({ together: new Set(['owner-t']) });
    const rooms = [
      room({ gate: { normal: { min: 2000 } } }), // gated
      room({ freeSeats: 0, taken: 4 }), // full
      room({ phase: 'playing' }), // playing
      room({ ownerRatings: { normal: 1600 } }), // open, far
      room({ ownerRatings: { normal: 1240 } }), // open, near
      room({ ownerId: 'owner-t', memberIds: ['owner-t'], phase: 'playing' }), // played together
    ];
    const page = pageOf(rooms, v, query());
    expect(page.rooms.map((c) => [bucketOf(c), c.owner.rating])).toEqual([
      [1, 1300],
      [2, 1240],
      [2, 1600],
      [3, 1300],
      [4, 1300],
      [5, 1300],
    ]);
    expect(page.total).toBe(6);
    expect(page.nextCursor).toBeNull();
    expect(page.rooms[0]!.playedTogether).toBe(true);
  });

  it('a tie in distance goes by the room id (a stable order)', () => {
    n = 200;
    const rooms = [room(), room(), room()].reverse();
    expect(pageOf(rooms, viewer(), query()).rooms.map((c) => c.roomId)).toEqual(
      [...rooms.map((r) => r.roomId)].sort(),
    );
  });
});

describe('[S46] pages: a keyset over (bucket, distance, room id), stable while rooms come and go', () => {
  it('pages of `limit`; the cursor goes on after the last card, opaque, read back', () => {
    n = 300;
    const rooms = Array.from({ length: 7 }, (_, i) => room({ ownerRatings: { normal: 1250 + i * 10 } }));
    const v = viewer();
    const first = pageOf(rooms, v, query({ limit: 3 }));
    expect(first.rooms).toHaveLength(3);
    expect(first.total).toBe(7);
    expect(first.nextCursor).not.toBeNull();
    const after = decodeCursor(first.nextCursor!)!;
    const second = pageOf(rooms, v, query({ limit: 3, after }));
    const third = pageOf(rooms, v, query({ limit: 3, after: decodeCursor(second.nextCursor!)! }));
    expect(third.nextCursor).toBeNull();
    const all = [...first.rooms, ...second.rooms, ...third.rooms].map((c) => c.roomId);
    expect(all).toEqual(pageOf(rooms, v, query({ limit: 60 })).rooms.map((c) => c.roomId));
    expect(new Set(all).size).toBe(7);
  });

  it('a room that opens before the cursor neither repeats nor pushes the next page; one that closes does not skip', () => {
    n = 400;
    const rooms = Array.from({ length: 6 }, (_, i) => room({ ownerRatings: { normal: 1300 + i * 10 } }));
    const v = viewer();
    const first = pageOf(rooms, v, query({ limit: 3 }));
    const after = decodeCursor(first.nextCursor!)!;
    // A new room nearer to me than all (it sorts first), and one of the next page closes.
    const newcomer = room({ ownerRatings: { normal: 1250 } });
    const closedOne = rooms[4]!;
    const now = [...rooms.filter((r) => r !== closedOne), newcomer];
    const second = pageOf(now, v, query({ limit: 3, after }));
    const seen = new Set(first.rooms.map((c) => c.roomId));
    expect(second.rooms.some((c) => seen.has(c.roomId))).toBe(false);
    expect(second.rooms.map((c) => c.roomId)).not.toContain(newcomer.roomId);
    expect(second.rooms.map((c) => c.roomId)).not.toContain(closedOne.roomId);
    expect(second.rooms).toHaveLength(2);
  });

  it('a cursor that is not one is null (the router answers 400 field query)', () => {
    expect(decodeCursor(encodeCursor([2, 50, roomId(1)]))).toEqual([2, 50, roomId(1)]);
    for (const bad of [
      '',
      'x',
      Buffer.from('[1,2]').toString('base64url'),
      Buffer.from('{"a":1}').toString('base64url'),
      'a'.repeat(201),
    ])
      expect([bad, decodeCursor(bad)]).toEqual([bad, null]);
  });
});

describe("[S46] filters (DEC-15): type, language, joinable, together, the owner's name", () => {
  n = 500;
  const v = viewer({ together: new Set(['dana-id']) });
  const rooms = [
    room({ gameType: 'fast', language: 'en' }),
    room({
      ownerId: 'dana-id',
      memberIds: ['dana-id'],
      owner: { name: 'Dana_K', avatarId: 'cat', country: null },
    }),
    room({ owner: { name: 'Shira', avatarId: 'cat', country: null }, language: 'pt-BR' }),
    room({ owner: { name: 'שירן', avatarId: 'cat', country: null } }),
    room({ freeSeats: 0, taken: 4 }),
    room({ gate: { normal: { min: 2000 } } }),
  ];
  const ids = (q: Partial<ListQuery>) => pageOf(rooms, v, query(q)).rooms.map((c) => c.roomId);

  it('type and the exact language id', () => {
    expect(ids({ type: 'fast' })).toEqual([rooms[0]!.roomId]);
    expect(ids({ lang: 'pt-BR' })).toEqual([rooms[2]!.roomId]);
    expect(ids({ lang: 'pt' })).toEqual([]);
  });

  it('joinable: open and playing only (full and gated go)', () => {
    const joinable = ids({ joinable: true });
    expect(joinable).not.toContain(rooms[4]!.roomId);
    expect(joinable).not.toContain(rooms[5]!.roomId);
    expect(joinable).toHaveLength(4);
  });

  it('together: only owners I played with in a room', () => {
    expect(ids({ together: true })).toEqual([rooms[1]!.roomId]);
  });

  it('the name: starts with, case and Hebrew final letters as names compare (2 characters at least)', () => {
    expect(ids({ q: 'da' })).toEqual([rooms[1]!.roomId]);
    expect(ids({ q: 'DANA_' })).toEqual([rooms[1]!.roomId]);
    expect(ids({ q: 'ana' })).toEqual([]);
    expect(ids({ q: 'שיר' })).toEqual([rooms[3]!.roomId]);
    expect(ids({ q: 'שירן' })).toEqual([rooms[3]!.roomId]);
    // One character searches nothing (the whole list).
    expect(ids({ q: 'd' })).toHaveLength(6);
    // The total is of the filtered rooms.
    expect(pageOf(rooms, v, query({ joinable: true })).total).toBe(4);
  });
});
