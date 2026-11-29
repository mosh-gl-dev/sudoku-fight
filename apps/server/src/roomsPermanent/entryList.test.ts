import { decideEntry, type EntryFacts, type ListEntryFacts } from './entry';
import { DEFAULT_PUBLIC_ROOMS_RULES } from './rules';
import type { SessionEntryView } from './session';

/**
 * [S44] Phase B (stage 20): the entry from the public list (POST /v1/rooms/public/join) and a `list` visited row,
 * as one decision with the order of DEC-24: suspended → the switch (`notAvailable`) → the account
 * (publicRoomsBlocked → emailNotVerified → levelTooLow → accountTooNew) → the room not in the list for me
 * (`notOpen`) → the gate (`gateRefused`) → I blocked someone inside (`cantJoin`) → full → the budget → the rooms
 * joined this hour (`tooManyRequests`) → one place (`inRoom`). A held seat is a return: none of it.
 */

const session = (o: Partial<SessionEntryView> = {}): SessionEntryView => ({
  sessionId: 's1',
  locked: false,
  closing: false,
  visibility: 'public',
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

const list = (o: Partial<ListEntryFacts> = {}): ListEntryFacts => ({
  publicBlocked: false,
  ownerPublicBlocked: false,
  emailVerified: true,
  level: 2,
  accountAgeMs: 2 * 86_400_000,
  gate: { ok: true },
  listJoinAllowed: true,
  ...o,
});

const facts = (o: Partial<EntryFacts> = {}, l: Partial<ListEntryFacts> = {}): EntryFacts => ({
  route: 'list',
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
  publicOn: true,
  list: list(l),
  ...o,
});

const refusal = (error: string, extra: object = {}) => ({ ok: false, error, countsAsMiss: false, ...extra });
const GATE = { gameType: 'fast' as const, min: 1250, max: null, rating: 1180, more: 0 };

describe('[S44] the entry from the list: each refusal alone, in the order of DEC-24', () => {
  it('a room in the list, an account that may join, the gate passed: in as `list`, a new seat', () => {
    expect(decideEntry(facts())).toEqual({ ok: true, seat: 'new', via: 'list', leave: null });
  });

  it.each<[string, Partial<EntryFacts>, Partial<ListEntryFacts>, object]>([
    ['suspended', { suspended: true }, {}, refusal('suspended')],
    ['the switch off', { publicOn: false }, {}, refusal('notAvailable')],
    [
      "an admin's or the automatic public-rooms block",
      {},
      { publicBlocked: true },
      refusal('publicRoomsBlocked'),
    ],
    ['no verified email', {}, { emailVerified: false }, refusal('emailNotVerified')],
    ['level 1', {}, { level: 1 }, refusal('levelTooLow', { need: { level: 2 } })],
    ['an account of 23 hours', {}, { accountAgeMs: 23 * 3_600_000 }, refusal('accountTooNew')],
    ['private now', { session: session({ visibility: 'private' }) }, {}, refusal('notOpen')],
    ['the owner away', { session: session({ ownerAway: true }) }, {}, refusal('notOpen')],
    ['locked', { session: session({ locked: true }) }, {}, refusal('notOpen')],
    ['closing', { session: session({ closing: true }) }, {}, refusal('notOpen')],
    ['no session', { session: null }, {}, refusal('notOpen')],
    ['the owner suspended', { ownerSuspended: true }, {}, refusal('notOpen')],
    ['the owner blocked from public rooms', {}, { ownerPublicBlocked: true }, refusal('notOpen')],
    ['a kick or ban', { activeBan: true }, {}, refusal('notOpen')],
    ['someone inside blocked me', { blockedByInside: true }, {}, refusal('notOpen')],
    ['the gate', {}, { gate: { ok: false, refusal: GATE } }, refusal('gateRefused', { gate: GATE })],
    ['I blocked someone inside', { blockedInside: true }, {}, refusal('cantJoin')],
    ['full', { session: session({ freeSeats: 0 }) }, {}, refusal('roomFull')],
    ['the budget', { budgetFull: true }, {}, refusal('roomsBusy')],
    ['12 rooms from the list this hour', {}, { listJoinAllowed: false }, refusal('tooManyRequests')],
    [
      'somewhere else, without leaveRoom',
      { place: { kind: 'queue' } },
      {},
      refusal('inRoom', { place: { kind: 'queue' } }),
    ],
  ])('%s', (_w, o, l, expected) => {
    expect(decideEntry(facts(o, l))).toEqual(expected);
  });

  it('the order: the account before the room, the room before the gate, the gate before the seats', () => {
    // Suspended before the switch.
    expect(decideEntry(facts({ suspended: true, publicOn: false }))).toMatchObject({ error: 'suspended' });
    // The switch before anything about the room (a room no one has: notAvailable, not notOpen).
    expect(decideEntry(facts({ publicOn: false, roomId: null }))).toMatchObject({ error: 'notAvailable' });
    // The account's facts before the room's (they do not depend on it).
    expect(decideEntry(facts({ session: null }, { level: 1, emailVerified: false }))).toMatchObject({
      error: 'emailNotVerified',
    });
    expect(
      decideEntry(facts({ session: null }, { publicBlocked: true, emailVerified: false })),
    ).toMatchObject({
      error: 'publicRoomsBlocked',
    });
    expect(decideEntry(facts({ session: null }, { accountAgeMs: 0 }))).toMatchObject({
      error: 'accountTooNew',
    });
    // The room before the gate, the gate before cantJoin, full and the hour's count.
    expect(
      decideEntry(facts({ session: session({ locked: true }) }, { gate: { ok: false, refusal: GATE } })),
    ).toMatchObject({ error: 'notOpen' });
    expect(
      decideEntry(
        facts(
          { blockedInside: true, session: session({ freeSeats: 0 }) },
          { gate: { ok: false, refusal: GATE }, listJoinAllowed: false },
        ),
      ),
    ).toMatchObject({ error: 'gateRefused' });
    expect(
      decideEntry(facts({ session: session({ freeSeats: 0 }) }, { listJoinAllowed: false })),
    ).toMatchObject({
      error: 'roomFull',
    });
    // The hour's count before one place per account.
    expect(decideEntry(facts({ place: { kind: 'queue' } }, { listJoinAllowed: false }))).toMatchObject({
      error: 'tooManyRequests',
    });
  });

  it('a list refusal is never counted as a code that did not open', () => {
    expect(decideEntry(facts({ roomId: null }))).toEqual(refusal('notOpen'));
  });

  it('a held seat is a return: no gate, no list conditions, not locked nor full (bans and blocks still apply)', () => {
    const held = session({
      holdsSeat: true,
      heldVia: 'list',
      visibility: 'private',
      locked: true,
      freeSeats: 0,
    });
    const nothingElse = {
      level: 1,
      emailVerified: false,
      gate: { ok: false as const, refusal: GATE },
      listJoinAllowed: false,
    };
    expect(decideEntry(facts({ session: held }, nothingElse))).toEqual({
      ok: true,
      seat: 'held',
      via: 'list',
      leave: null,
    });
    // A `list` visited row with a held seat comes back even with the switch off (public/join itself is off then:
    // notAvailable, before anything; the app comes back with `back`).
    expect(
      decideEntry(facts({ route: 'visited', visit: 'list', session: held, publicOn: false }, nothingElse)),
    ).toEqual({ ok: true, seat: 'held', via: 'list', leave: null });
    expect(decideEntry(facts({ session: held, publicOn: false }))).toEqual(refusal('notAvailable'));
    expect(decideEntry(facts({ session: held, activeBan: true }))).toEqual(refusal('notOpen'));
    expect(decideEntry(facts({ session: held, blockedInside: true }))).toEqual(refusal('cantJoin'));
  });

  it('my own room from the list: as "כנס לחדר" (the owner is never checked)', () => {
    expect(decideEntry(facts({ isOwner: true }, { level: 1, gate: { ok: false, refusal: GATE } }))).toEqual({
      ok: true,
      seat: 'held',
      via: 'owner',
      leave: null,
    });
  });

  it("the conditions of ROOMS_PUBLIC_RULES (a load test) replace ROOM_RULES's", () => {
    const rules = { ...DEFAULT_PUBLIC_ROOMS_RULES, listJoinLevel: 1, listJoinAccountAgeMs: 0 };
    expect(decideEntry(facts({}, { level: 1, accountAgeMs: 0, rules }))).toMatchObject({
      ok: true,
      via: 'list',
    });
  });
});

describe('[S44] a `list` visited row: the same branch; the switch off is notOpen (the row shows "סגור")', () => {
  const row = (o: Partial<EntryFacts> = {}, l: Partial<ListEntryFacts> = {}) =>
    facts({ route: 'visited', visit: 'list', ...o }, l);

  it('passes as the list does, and in as `list`', () => {
    expect(decideEntry(row())).toEqual({ ok: true, seat: 'new', via: 'list', leave: null });
  });

  it('the switch off, or no list facts: notOpen, never notAvailable', () => {
    expect(decideEntry(row({ publicOn: false }))).toEqual(refusal('notOpen'));
    expect(decideEntry(row({ list: undefined }))).toEqual(refusal('notOpen'));
  });

  it("the account's conditions and the gate apply to it as to the list", () => {
    expect(decideEntry(row({}, { level: 1 }))).toMatchObject({ error: 'levelTooLow', need: { level: 2 } });
    expect(decideEntry(row({}, { gate: { ok: false, refusal: GATE } }))).toMatchObject({
      error: 'gateRefused',
    });
    expect(decideEntry(row({ session: session({ visibility: 'private' }) }))).toEqual(refusal('notOpen'));
  });

  it('a `code` row never looks at the list: no gate, private rooms too', () => {
    expect(
      decideEntry(
        facts(
          { route: 'visited', visit: 'code', session: session({ visibility: 'private' }), publicOn: false },
          { gate: { ok: false, refusal: GATE }, level: 1 },
        ),
      ),
    ).toEqual({ ok: true, seat: 'new', via: 'code', leave: null });
  });
});
