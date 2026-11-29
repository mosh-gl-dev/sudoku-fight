import { decideEntry, type EntryFacts } from './entry';
import type { SessionEntryView } from './session';

/**
 * Every way into a room as one decision (§8.1, §8.6, §15, §16.3) [S3, S5, S9, S12, S13, S14, S19]: one
 * answer (`notOpen`) for no code, a closed, locked or closing room, a kick or ban, a block by someone inside
 * and a suspended owner; a held seat is a return on every route; `back` goes by the held seat first.
 */

const session = (o: Partial<SessionEntryView> = {}): SessionEntryView => ({
  sessionId: 's1',
  locked: false,
  closing: false,
  visibility: 'private',
  ownerAway: false,
  phase: 'waiting',
  holdsSeat: false,
  heldVia: null,
  kickedWhileAway: false,
  leavingAtGameOver: false,
  freeSeats: 2,
  freeSeatsForTicket: 2,
  memberIds: ['ana', 'ben'],
  ...o,
});

const facts = (o: Partial<EntryFacts> = {}): EntryFacts => ({
  route: 'code',
  roomId: 'room-ana',
  suspended: false,
  isOwner: false,
  ownerSuspended: false,
  session: session(),
  activeBan: false,
  blockedByInside: false,
  blockedInside: false,
  visit: null,
  ticket: null,
  restartedFrom: null,
  budgetFull: false,
  place: null,
  leaveRoom: false,
  ...o,
});

const notOpen = (countsAsMiss: boolean) => ({ ok: false, error: 'notOpen', countsAsMiss });
const enters = (seat: string, via: string) => ({ ok: true, seat, via, leave: null });

describe('S19 one answer for every room that is not open to me (notOpen)', () => {
  const cases: [string, Partial<EntryFacts>][] = [
    ['a code no room has', { roomId: null }],
    ['a closed room (no session)', { session: null }],
    ['a locked room', { session: session({ locked: true }) }],
    ['a room closing at the end of its game', { session: session({ closing: true }) }],
    ['a kick or ban in force', { activeBan: true }],
    ['someone inside blocked me (game-wide)', { blockedByInside: true }],
    ['a suspended owner', { ownerSuspended: true }],
  ];
  it.each(cases)('%s: the same notOpen on a code (counted as a miss)', (_, o) => {
    expect(decideEntry(facts(o))).toEqual(notOpen(true));
  });
  it.each(cases)('%s: the same notOpen on a visited row (not counted)', (_, o) => {
    expect(decideEntry(facts({ ...o, route: 'visited', visit: 'code' }))).toEqual(notOpen(false));
  });

  it('visited/join with no visit row: notOpen, never counted, tells nothing about the room', () => {
    expect(decideEntry(facts({ route: 'visited', visit: null }))).toEqual(notOpen(false));
    expect(decideEntry(facts({ route: 'visited', visit: null, roomId: null }))).toEqual(notOpen(false));
  });

  it('a suspended account: suspended, before anything else', () => {
    expect(decideEntry(facts({ suspended: true, roomId: null }))).toEqual({
      ok: false,
      error: 'suspended',
      countsAsMiss: false,
    });
  });
});

describe('a guest by code or by a visited row', () => {
  it('enters a new seat by code; a `code` visit row enters as a code would (no code in the body)', () => {
    expect(decideEntry(facts())).toEqual(enters('new', 'code'));
    expect(decideEntry(facts({ route: 'visited', visit: 'code' }))).toEqual(enters('new', 'code'));
  });

  it('enters while a game runs (waits at the table) [R16]', () => {
    expect(decideEntry(facts({ session: session({ phase: 'playing' }) }))).toEqual(enters('new', 'code'));
  });

  it("a `list` row: only while the room is public with its owner in it (phase B: the list's checks, entryList.test.ts)", () => {
    expect(decideEntry(facts({ route: 'visited', visit: 'list' }))).toEqual(notOpen(false));
    const pub = session({ visibility: 'public' });
    // The list's facts (the switch on, an account that may join, the gate passed): it enters as `list`.
    const list = {
      publicBlocked: false,
      ownerPublicBlocked: false,
      emailVerified: true,
      level: 2,
      accountAgeMs: 86_400_000,
      gate: { ok: true as const },
      listJoinAllowed: true,
    };
    expect(
      decideEntry(facts({ route: 'visited', visit: 'list', session: pub, publicOn: true, list })),
    ).toEqual(enters('new', 'list'));
    // Without them (the switch off): the row is closed.
    expect(decideEntry(facts({ route: 'visited', visit: 'list', session: pub }))).toEqual(notOpen(false));
    expect(
      decideEntry(
        facts({
          route: 'visited',
          visit: 'list',
          session: session({ visibility: 'public', ownerAway: true }),
        }),
      ),
    ).toEqual(notOpen(false));
  });

  it('I blocked someone inside: cantJoin, after the notOpen checks', () => {
    expect(decideEntry(facts({ blockedInside: true }))).toEqual({
      ok: false,
      error: 'cantJoin',
      countsAsMiss: false,
    });
    expect(decideEntry(facts({ blockedInside: true, blockedByInside: true }))).toEqual(notOpen(true));
  });

  it('S5 a full room: roomFull', () => {
    expect(decideEntry(facts({ session: session({ freeSeats: 0 }) }))).toEqual({
      ok: false,
      error: 'roomFull',
      countsAsMiss: false,
    });
  });

  it('S14 the connection budget is full: roomsBusy for a new seat, never for a held one', () => {
    expect(decideEntry(facts({ budgetFull: true }))).toEqual({
      ok: false,
      error: 'roomsBusy',
      countsAsMiss: false,
    });
    const held = session({ holdsSeat: true, heldVia: 'code', freeSeats: 0 });
    expect(decideEntry(facts({ budgetFull: true, session: held }))).toEqual(enters('held', 'code'));
  });

  it('S9 a held seat comes back through the lock, a full room and a closing one, keeping its via', () => {
    const held = session({ holdsSeat: true, heldVia: 'list', locked: true, closing: true, freeSeats: 0 });
    expect(decideEntry(facts({ session: held }))).toEqual(enters('held', 'list'));
    expect(decideEntry(facts({ route: 'visited', visit: 'code', session: held }))).toEqual(
      enters('held', 'list'),
    );
  });

  it('a held seat still answers to bans, blocks and the suspensions (notOpen)', () => {
    const held = session({ holdsSeat: true, heldVia: 'code' });
    for (const o of [{ activeBan: true }, { blockedByInside: true }, { ownerSuspended: true }])
      expect(decideEntry(facts({ ...o, session: held }))).toEqual(notOpen(true));
    expect(decideEntry(facts({ suspended: true, session: held })).ok).toBe(false);
  });
});

describe('S12 one place per account (inRoom, last)', () => {
  it('in another room or the queue: inRoom with the place, and nothing is freed', () => {
    const place = { kind: 'room', roomId: 'room-dan', role: 'owner' } as const;
    expect(decideEntry(facts({ place }))).toEqual({ ok: false, error: 'inRoom', countsAsMiss: false, place });
    expect(decideEntry(facts({ place: { kind: 'queue' } }))).toMatchObject({ ok: false, error: 'inRoom' });
  });

  it('with leaveRoom: enters, and names the place to free first', () => {
    const place = { kind: 'queue' } as const;
    expect(decideEntry(facts({ place, leaveRoom: true }))).toEqual({
      ok: true,
      seat: 'new',
      via: 'code',
      leave: place,
    });
  });

  it('a running ranked game is never ended by leaveRoom', () => {
    const place = { kind: 'rankedGame' } as const;
    expect(decideEntry(facts({ place, leaveRoom: true }))).toMatchObject({
      ok: false,
      error: 'inRoom',
      place,
    });
  });

  it('the same room from a second device is not another place', () => {
    const place = { kind: 'room', roomId: 'room-ana', role: 'guest' } as const;
    const held = session({ holdsSeat: true, heldVia: 'code' });
    expect(decideEntry(facts({ place, session: held }))).toEqual(enters('held', 'code'));
  });

  it('inRoom comes after every other check, so it tells nothing a refusal would hide', () => {
    const place = { kind: 'queue' } as const;
    expect(decideEntry(facts({ place, session: null }))).toEqual(notOpen(true));
    expect(decideEntry(facts({ place, session: session({ freeSeats: 0 }) }))).toMatchObject({
      error: 'roomFull',
    });
  });
});

describe('the owner (mine, or my own code, link or row)', () => {
  it('no live session: opens one; a live one: joins it (one session per room, S2)', () => {
    expect(decideEntry(facts({ route: 'mine', isOwner: true, session: null }))).toEqual(
      enters('open', 'owner'),
    );
    expect(decideEntry(facts({ route: 'mine', isOwner: true }))).toEqual(enters('held', 'owner'));
    expect(decideEntry(facts({ route: 'code', isOwner: true, session: null }))).toEqual(
      enters('open', 'owner'),
    );
  });

  it('S3 the owner comes back into a closing (or locked, full) session', () => {
    const s = session({ closing: true, locked: true, freeSeats: 0 });
    expect(decideEntry(facts({ route: 'mine', isOwner: true, session: s }))).toEqual(enters('held', 'owner'));
  });

  it('opening a session needs the connection budget; joining the live one does not', () => {
    expect(
      decideEntry(facts({ route: 'mine', isOwner: true, session: null, budgetFull: true })),
    ).toMatchObject({
      ok: false,
      error: 'roomsBusy',
    });
    expect(decideEntry(facts({ route: 'mine', isOwner: true, budgetFull: true })).ok).toBe(true);
  });

  it('an owner who is a guest elsewhere needs leaveRoom (inRoom otherwise)', () => {
    const place = { kind: 'room', roomId: 'room-dan', role: 'guest' } as const;
    expect(decideEntry(facts({ route: 'mine', isOwner: true, session: null, place }))).toMatchObject({
      error: 'inRoom',
      place,
    });
  });
});

describe("S13 back: the held seat first, then an earlier session's ticket, then kicked, then notOpen", () => {
  const back = (o: Partial<EntryFacts>) => decideEntry(facts({ route: 'back', ...o }));

  it('a held seat comes back whatever the ticket (expired: null), locked or full', () => {
    const held = session({ holdsSeat: true, heldVia: 'code', locked: true, freeSeats: 0 });
    expect(back({ session: held, ticket: null })).toEqual(enters('held', 'code'));
  });

  it('a ticket of the session a server update closed takes a kept seat, keeping its via, through the lock', () => {
    const s = session({ sessionId: 's2', locked: true, freeSeats: 0, freeSeatsForTicket: 1 });
    const restarted = { session: s, restartedFrom: 's1' };
    expect(back({ ...restarted, ticket: { sessionId: 's1', via: 'list' } })).toEqual(
      enters('ticket', 'list'),
    );
    expect(back({ ...restarted, ticket: { sessionId: 's1', via: 'owner' } })).toEqual(
      enters('ticket', 'code'),
    );
  });

  it('a ticket of the current session brings back no one whose seat is gone', () => {
    expect(back({ ticket: { sessionId: 's1', via: 'code' }, restartedFrom: 's1' })).toEqual(notOpen(false));
  });

  it('a ticket of an earlier session NOT closed by a server update (owner left, I left) brings no one back', () => {
    // The owner closed s1, reopened s2 and locked it: the s1 ticket does not pass the lock (or anything else).
    const s = session({ sessionId: 's2', locked: true, freeSeats: 2, freeSeatsForTicket: 2 });
    expect(back({ session: s, ticket: { sessionId: 's1', via: 'code' } })).toEqual(notOpen(false));
    // s0 restarted into s1, s1 closed by its owner, s2 opened: the old s0 ticket is no good either.
    expect(back({ session: s, restartedFrom: 's1', ticket: { sessionId: 's0', via: 'code' } })).toEqual(
      notOpen(false),
    );
    expect(back({ session: session({ sessionId: 's2' }), ticket: { sessionId: 's1', via: 'code' } })).toEqual(
      notOpen(false),
    );
  });

  it('S12 a ticket return still keeps one place per account: somewhere else, it is not brought back', () => {
    const s = session({ sessionId: 's2' });
    const t = { session: s, restartedFrom: 's1', ticket: { sessionId: 's1', via: 'code' } } as const;
    for (const place of [
      { kind: 'room', roomId: 'room-dan', role: 'guest' },
      { kind: 'room', roomId: 'room-dan', role: 'owner' },
      { kind: 'queue' },
      { kind: 'rankedGame' },
    ] as const)
      expect(back({ ...t, place })).toEqual(notOpen(false));
    expect(back({ ...t, place: { kind: 'room', roomId: 'room-ana', role: 'guest' } })).toEqual(
      enters('ticket', 'code'),
    );
    expect(back({ ...t, place: null })).toEqual(enters('ticket', 'code'));
  });

  it('S37 a code guest back after a server update with a ticket of an older code generation: in, without the code', () => {
    const s = session({ sessionId: 's2', freeSeats: 0, freeSeatsForTicket: 1 });
    const restarted = { session: s, restartedFrom: 's1', codeGen: 5000 };
    const stale = { ...enters('ticket', 'code'), codeStale: true };
    expect(back({ ...restarted, ticket: { sessionId: 's1', via: 'code', codeGen: 0 } })).toEqual(stale);
    expect(back({ ...restarted, ticket: { sessionId: 's1', via: 'code', codeGen: 4000 } })).toEqual(stale);
    // The current generation: in with the code.
    expect(back({ ...restarted, ticket: { sessionId: 's1', via: 'code', codeGen: 5000 } })).toEqual(
      enters('ticket', 'code'),
    );
    // Never rotated (0 = 0, or a ticket without one): with the code.
    expect(back({ ...restarted, codeGen: 0, ticket: { sessionId: 's1', via: 'code' } })).toEqual(
      enters('ticket', 'code'),
    );
    // A list guest and the owner have no code to lose.
    expect(back({ ...restarted, ticket: { sessionId: 's1', via: 'list', codeGen: 0 } })).toEqual(
      enters('ticket', 'list'),
    );
    expect(
      back({ ...restarted, isOwner: true, ticket: { sessionId: 's1', via: 'owner', codeGen: 0 } }),
    ).toEqual(notOpen(false));
    // A held seat keeps the session's own flag: the decision says nothing of it.
    const held = session({ holdsSeat: true, heldVia: 'code' });
    expect(
      back({ session: held, codeGen: 5000, ticket: { sessionId: 's1', via: 'code', codeGen: 0 } }),
    ).toEqual(enters('held', 'code'));
  });

  it('taken out while away, in this session: kicked; after the session closed: notOpen', () => {
    expect(back({ session: session({ kickedWhileAway: true }) })).toEqual({
      ok: false,
      error: 'kicked',
      countsAsMiss: false,
    });
    expect(back({ session: null })).toEqual(notOpen(false));
  });

  it('bans, blocks and both suspensions are checked every time', () => {
    const held = session({ holdsSeat: true, heldVia: 'code' });
    for (const o of [{ activeBan: true }, { blockedByInside: true }, { ownerSuspended: true }])
      expect(back({ ...o, session: held })).toEqual(notOpen(false));
    expect(back({ suspended: true, session: held })).toMatchObject({ error: 'suspended' });
    expect(back({ blockedInside: true, session: held })).toMatchObject({ error: 'cantJoin' });
  });

  it('S21 taken out during the game (out at gameOver, the row already written): the held seat comes back until then', () => {
    const playing = session({ holdsSeat: true, heldVia: 'code', phase: 'playing', leavingAtGameOver: true });
    for (const o of [{ activeBan: true }, { blockedByInside: true }])
      expect(back({ ...o, session: playing })).toEqual(enters('held', 'code'));
    // The same by code (a second device), and never past the owner's or its own suspension.
    expect(decideEntry(facts({ activeBan: true, session: playing }))).toEqual(enters('held', 'code'));
    expect(back({ activeBan: true, ownerSuspended: true, session: playing })).toEqual(notOpen(false));
    expect(back({ activeBan: true, suspended: true, session: playing })).toMatchObject({
      error: 'suspended',
    });
    // No seat of its own any more (gameOver came): the ban answers.
    expect(back({ activeBan: true, session: session({ leavingAtGameOver: true }) })).toEqual(notOpen(false));
  });

  it('a ticket into a closing session, a full one or past the budget is refused', () => {
    const ticket = { sessionId: 's0', via: 'code' } as const;
    const t = { ticket, restartedFrom: 's0' };
    expect(back({ ...t, session: session({ closing: true }) })).toEqual(notOpen(false));
    expect(back({ ...t, session: session({ freeSeatsForTicket: 0 }) })).toMatchObject({
      error: 'roomFull',
    });
    expect(back({ ...t, budgetFull: true })).toMatchObject({ error: 'roomsBusy' });
  });

  it("the owner does not come back through back with a ticket (mine/enter is the owner's way)", () => {
    expect(back({ isOwner: true, restartedFrom: 's0', ticket: { sessionId: 's0', via: 'owner' } })).toEqual(
      notOpen(false),
    );
    const held = session({ holdsSeat: true, heldVia: 'owner' });
    expect(back({ isOwner: true, session: held })).toEqual(enters('held', 'owner'));
  });

  it('back needs no leaveRoom: it goes back to a place that is mine', () => {
    const held = session({ holdsSeat: true, heldVia: 'code' });
    const place = { kind: 'queue' } as const;
    expect(back({ session: held, place })).toEqual(enters('held', 'code'));
  });
});
