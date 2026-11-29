import { DEFAULT_PROGRESS_RULES, INITIAL_RATING } from '@sudoku-fight/engine';

import { NO_SERVER_FEATURES, readServerFeatures } from './appVersion';
import {
  GATE_LEAGUE_SHORTCUTS,
  gateKeysFor,
  gateOptionOf,
  type GateRatingEntry,
  gateRatingOf,
  gateSummary,
  isGateValue,
  isRoomLanguage,
  isValidGate,
  nearMeRange,
  passesGate,
  PUBLIC_ROOM_STATES,
  publicRoomsPath,
  readGateRefusal,
  readPublicRooms,
  readRoomGate,
  readRoomServerMessage,
  readRoomsProblem,
  readRoomState,
  ROOM_LANGUAGES,
  ROOM_NOTICES,
  ROOM_RULES,
  ROOMS_ERROR_STATUS,
  ROOMS_LATER_ERROR_CODES,
  type RoomGate,
  roomStateOf,
  xpOfLevel,
} from './rooms';
import {
  ROOM_EVENT_NAMES,
  ROOM_EVENTS_GENERATION,
  TELEMETRY_EVENT_GENERATION,
  TELEMETRY_EVENT_NAMES,
} from './telemetry';

/**
 * Phase B, the public rooms (stage 20; docs/05-ROOMS-SPEC.md 4, 5.5, 8.2–8.6, 10, 18.1), protocol side: the rating
 * gate's rules (P11–P13), the readers of the new answers and messages (P14), and the three new events (P15).
 */

const ROOM_ID = '0b7c2f8e-4a51-4c7e-9d2a-6f1e3b9c8a01';

const entry = (key: string, rating: number, games: number, provisional = games < 10): GateRatingEntry => ({
  key,
  rating,
  games,
  provisional,
});

const check = (ratings: GateRatingEntry[], gate: RoomGate, settledOnly = false, option: 'A' | 'B' = 'B') =>
  passesGate({ ratings, option, gate, settledOnly, roomGameType: 'normal' });

describe('P11. the rating gate: four options per type, "וגם" between types, inclusive bounds (8.2, 8.3)', () => {
  const fast1180 = [entry('fast', 1180, 20)];

  it('each of the four options of a type: none, minimum, maximum, range', () => {
    expect(gateOptionOf(undefined)).toBe('none');
    expect(gateOptionOf({ min: 1250 })).toBe('min');
    expect(gateOptionOf({ max: 1400 })).toBe('max');
    expect(gateOptionOf({ min: 1100, max: 1400 })).toBe('range');
    expect(check(fast1180, {})).toEqual({ ok: true });
    expect(check(fast1180, { fast: { min: 1150 } })).toEqual({ ok: true });
    expect(check(fast1180, { fast: { min: 1250 } })).toEqual({
      ok: false,
      refusal: { gameType: 'fast', min: 1250, max: null, rating: 1180, more: 0 },
    });
    expect(check(fast1180, { fast: { max: 1200 } })).toEqual({ ok: true });
    expect(check(fast1180, { fast: { max: 1150 } }).ok).toBe(false);
    expect(check(fast1180, { fast: { min: 1100, max: 1400 } })).toEqual({ ok: true });
    expect(check(fast1180, { fast: { min: 1200, max: 1400 } }).ok).toBe(false);
  });

  it('the bounds count as inside; 760 passes "עד ⁦800⁩" and not "⁦800+⁩" (bounds of the control, not of ratings)', () => {
    expect(check([entry('fast', 1250, 30)], { fast: { min: 1250 } })).toEqual({ ok: true });
    expect(check([entry('fast', 1400, 30)], { fast: { max: 1400 } })).toEqual({ ok: true });
    const low = [entry('fast', 760, 30)];
    expect(check(low, { fast: { max: 800 } })).toEqual({ ok: true });
    expect(check(low, { fast: { min: 800 } })).toEqual({
      ok: false,
      refusal: { gameType: 'fast', min: 800, max: null, rating: 760, more: 0 },
    });
  });

  it('"וגם": every limited type must pass; the refusal is the first that failed (GAME_TYPES order) and how many more', () => {
    const r = [entry('fast', 1300, 20), entry('normal', 1000, 20), entry('hard', 900, 20)];
    const gate: RoomGate = { fast: { min: 1250 }, normal: { min: 1100 }, hard: { min: 1100 } };
    expect(check(r, gate)).toEqual({
      ok: false,
      refusal: { gameType: 'normal', min: 1100, max: null, rating: 1000, more: 1 },
    });
    expect(check(r, { fast: { min: 1250 }, normal: { max: 1100 } })).toEqual({ ok: true });
  });

  it('no rated games in a type: 1200, in both rating options [R11]', () => {
    for (const option of ['A', 'B'] as const) {
      expect(gateRatingOf([], option, 'hard')).toEqual({ rating: INITIAL_RATING, settled: false });
      expect(check([], { hard: { min: 1200 } }, false, option)).toEqual({ ok: true });
      expect(check([], { hard: { min: 1250 } }, false, option)).toMatchObject({
        ok: false,
        refusal: { rating: 1200 },
      });
    }
    // A row with no games counts as none (its 1200 is the start, not a rating).
    expect(gateRatingOf([entry('fast', 1500, 0)], 'B', 'fast')).toEqual({ rating: 1200, settled: false });
  });

  it('"רק דירוג קבוע": checked in every limited type, or in the room\'s type when none is limited', () => {
    const provisional = [entry('fast', 1300, 5), entry('normal', 1300, 25)];
    expect(check(provisional, { fast: { min: 1250 } }, true)).toEqual({
      ok: false,
      refusal: { gameType: 'fast', min: 1250, max: null, rating: 1300, more: 0, unsettled: true },
    });
    expect(check(provisional, { normal: { min: 1250 } }, true)).toEqual({ ok: true });
    // No limited type: the room's game type (normal here, settled) is the one checked.
    expect(check(provisional, {}, true)).toEqual({ ok: true });
    expect(
      passesGate({ ratings: provisional, option: 'B', gate: {}, settledOnly: true, roomGameType: 'fast' }),
    ).toEqual({
      ok: false,
      refusal: { gameType: 'fast', min: null, max: null, rating: 1300, more: 0, unsettled: true },
    });
    // A player with no games is never settled.
    expect(check([], {}, true).ok).toBe(false);
    // Off: provisional ratings pass by their number.
    expect(check(provisional, { fast: { min: 1250 } }, false)).toEqual({ ok: true });
  });
});

describe('P12. option A: the key of the type with the most rated games (a tie: fewer players); option B direct', () => {
  it('maps the keys of a game type', () => {
    expect(gateKeysFor('B', 'fast')).toEqual(['fast']);
    expect(gateKeysFor('A', 'fast')).toEqual(['fast-2p', 'fast-3p', 'fast-4p']);
  });

  it('most games wins; a tie goes to fewer players; none is 1200', () => {
    const rows = [entry('fast-2p', 1100, 12), entry('fast-3p', 1400, 30), entry('fast-4p', 1600, 4)];
    expect(gateRatingOf(rows, 'A', 'fast')).toEqual({ rating: 1400, settled: true });
    const tie = [entry('fast-4p', 1500, 10), entry('fast-2p', 1150, 10), entry('fast-3p', 1300, 10)];
    expect(gateRatingOf(tie, 'A', 'fast')).toEqual({ rating: 1150, settled: true });
    expect(gateRatingOf(rows, 'A', 'hard')).toEqual({ rating: 1200, settled: false });
    // Option B reads its one key, ignoring A's keys (and A ignores B's).
    expect(gateRatingOf([...rows, entry('fast', 1333, 40)], 'B', 'fast')).toEqual({
      rating: 1333,
      settled: true,
    });
    expect(gateRatingOf([entry('fast', 1333, 40)], 'A', 'fast').rating).toBe(1200);
  });

  it('the rating is rounded to a whole number', () => {
    expect(gateRatingOf([entry('normal', 1249.6, 30)], 'B', 'normal').rating).toBe(1250);
  });
});

describe('P13. a valid gate (steps of 50, 800–2400, min ≤ max); "קרוב אליי"; the league shortcuts', () => {
  it('values: steps of 50 between 800 and 2400', () => {
    for (const v of [800, 850, 1250, 2400]) expect(isGateValue(v)).toBe(true);
    for (const v of [750, 2450, 1260, 1250.5, '1250', null]) expect(isGateValue(v)).toBe(false);
  });

  it('a gate: game types only, min and/or max, min not above max; `{}` is open; canonical on read', () => {
    expect(readRoomGate({})).toEqual({});
    expect(isValidGate({})).toBe(true);
    expect(readRoomGate({ hard: { max: 1400 }, fast: { min: 1100, max: 1400 } })).toEqual({
      fast: { min: 1100, max: 1400 },
      hard: { max: 1400 },
    });
    expect(Object.keys(readRoomGate({ hard: { max: 1400 }, fast: { min: 1100 } })!)).toEqual([
      'fast',
      'hard',
    ]);
    // A type with neither bound is no limit: dropped.
    expect(readRoomGate({ normal: {} })).toEqual({});
    for (const bad of [
      { fast: { min: 1400, max: 1100 } },
      { fast: { min: 1260 } },
      { fast: { min: 750 } },
      { insane: { min: 1100 } },
      { fast: { min: 1100, extra: 1 } },
      { fast: 1100 },
      [],
      null,
      'fast',
    ])
      expect([bad, readRoomGate(bad)]).toEqual([bad, null]);
  });

  it('the summary: only the limited types, in GAME_TYPES order', () => {
    expect(gateSummary({})).toEqual([]);
    expect(gateSummary({ hard: { max: 1400 }, fast: { min: 1250 } })).toEqual([
      { gameType: 'fast', min: 1250, max: null },
      { gameType: 'hard', min: null, max: 1400 },
    ]);
  });

  it('"קרוב אליי": my rating rounded to 50, ±150, inside the control (1180 → 1050–1350)', () => {
    expect(nearMeRange(1180)).toEqual({ min: 1050, max: 1350 });
    expect(nearMeRange(1224)).toEqual({ min: 1050, max: 1350 });
    expect(nearMeRange(1226)).toEqual({ min: 1100, max: 1400 });
    expect(nearMeRange(760)).toEqual({ min: 800, max: 900 });
    expect(nearMeRange(2390)).toEqual({ min: 2250, max: 2400 });
    expect(ROOM_RULES.nearMeSpan).toBe(150);
  });

  it("the league shortcuts are the engine's leagues: silver 1100+, gold 1250+, diamond 1400+", () => {
    expect(GATE_LEAGUE_SHORTCUTS).toEqual([
      { league: 'silver', min: DEFAULT_PROGRESS_RULES.leagues.silver },
      { league: 'gold', min: DEFAULT_PROGRESS_RULES.leagues.gold },
      { league: 'diamond', min: DEFAULT_PROGRESS_RULES.leagues.diamond },
    ]);
    expect(GATE_LEAGUE_SHORTCUTS.map((s) => s.min)).toEqual([1100, 1250, 1400]);
    for (const s of GATE_LEAGUE_SHORTCUTS) expect(isGateValue(s.min)).toBe(true);
  });

  it('the rules of phase B (4, 5.5, 8.7, 10.5, 13.3): every number in one place', () => {
    expect(ROOM_RULES).toMatchObject({
      publicLevel: 3,
      publicNeedsVerifiedEmail: true,
      listJoinLevel: 2,
      listJoinAccountAgeMs: 24 * 3_600_000,
      publicJoinNeedsVerifiedEmail: true,
      gate: { step: 50, min: 800, max: 2400 },
      publicIdleMs: 30 * 60_000,
      idleAnswerMs: 60_000,
      autoPublicBlock: { owners: 3, windowMs: 7 * 86_400_000, holdMs: 7 * 86_400_000 },
      listPageSize: 20,
      listPageMax: 60,
      searchMinChars: 2,
      listJoinsPerHour: 12,
    });
    // Level 3 is 600 XP in all, level 2 200 (the engine's levelFor).
    expect(xpOfLevel(ROOM_RULES.publicLevel)).toBe(600);
    expect(xpOfLevel(ROOM_RULES.listJoinLevel)).toBe(200);
    expect(xpOfLevel(1)).toBe(0);
  });
});

const card = (extra: Record<string, unknown> = {}) => ({
  roomId: ROOM_ID,
  owner: { name: 'Dana', avatarId: 'cat', country: 'IL', league: 'gold', rating: 1310 },
  tagline: 'forFun',
  gameType: 'fast',
  members: 2,
  maxMembers: 4,
  seats: [true, true, false, false],
  phase: 'waiting',
  state: 'open',
  gate: [{ gameType: 'fast', min: 1100, max: 1400 }],
  settledOnly: false,
  language: 'he',
  playedTogether: true,
  ...extra,
});

describe('P14. the readers: the list, the new messages, the switch, the refusals', () => {
  it("the list reads whole, and one card it can't read refuses the answer", () => {
    const answer = { rooms: [card()], nextCursor: 'abc', total: 7 };
    expect(readPublicRooms(answer)).toEqual(answer);
    const gated = card({
      state: 'gated',
      refusal: { gameType: 'fast', min: 1100, max: 1400, rating: 1050, more: 0 },
    });
    expect(readPublicRooms({ rooms: [gated], nextCursor: null, total: 1 })?.rooms[0]).toEqual(gated);
    const { tagline, ...noTagline } = card();
    void tagline;
    expect(readPublicRooms({ rooms: [noTagline], nextCursor: null, total: 1 })?.rooms[0]).toEqual(noTagline);
    expect(PUBLIC_ROOM_STATES).toEqual(['open', 'playing', 'full', 'gated']);
    for (const bad of [
      card({ code: undefined, roomId: 'K7M4QX' }),
      card({ seats: [true, false, false, false] }),
      card({ seats: [true, true, false] }),
      card({ state: 'gated' }),
      card({ state: 'closed' }),
      card({ phase: 'starting' }),
      card({ language: 'xx' }),
      card({ gate: [{ gameType: 'fast', min: 1400, max: 1100 }] }),
      card({ owner: { name: 'Dana', avatarId: 'cat', country: 'IL', league: 'iron', rating: 1 } }),
      card({ members: 0, seats: [false, false, false, false] }),
    ])
      expect(readPublicRooms({ rooms: [bad], nextCursor: null, total: 1 })).toBeNull();
    expect(readPublicRooms({ rooms: [], nextCursor: '', total: 0 })).toBeNull();
    expect(readPublicRooms({ rooms: [], total: 0 })).toBeNull();
  });

  it("the list's path: only what is set, the search trimmed", () => {
    expect(publicRoomsPath()).toBe('/v1/rooms/public');
    expect(
      publicRoomsPath({ type: 'fast', q: '  da ', lang: 'pt-BR', joinable: true, cursor: 'c 1', limit: 40 }),
    ).toBe('/v1/rooms/public?type=fast&q=da&lang=pt-BR&joinable=1&cursor=c%201&limit=40');
    expect(publicRoomsPath({ q: '   ', joinable: false, together: true })).toBe(
      '/v1/rooms/public?together=1',
    );
  });

  it("idleCheck and roomNotice read checked; stillHere is the owner's command", () => {
    expect(readRoomServerMessage('idleCheck', { deadline: 5000 })).toEqual({
      type: 'idleCheck',
      deadline: 5000,
    });
    // A question closed without an answer.
    expect(readRoomServerMessage('idleCheck', { deadline: null })).toEqual({
      type: 'idleCheck',
      deadline: null,
    });
    expect(readRoomServerMessage('idleCheck', {})).toBeNull();
    expect(readRoomServerMessage('idleCheck', { deadline: -1 })).toBeNull();
    expect(ROOM_NOTICES).toEqual(['privateIdle', 'privateBlocked', 'privateAdmin', 'privateSwitchOff']);
    for (const notice of ROOM_NOTICES)
      expect(readRoomServerMessage('roomNotice', { notice })).toEqual({ type: 'roomNotice', notice });
    expect(readRoomServerMessage('roomNotice', { notice: 'bored' })).toBeNull();
  });

  it("roomState carries the room's language and its gate summary to everyone", () => {
    const base = {
      type: 'roomState',
      roomId: ROOM_ID,
      ownerId: 'ana',
      me: 'ana',
      visibility: 'public',
      locked: false,
      gameType: 'fast',
      phase: 'waiting',
      closing: false,
      minPlayers: 2,
      maxMembers: 4,
      members: [
        {
          id: 'ana',
          name: 'ana',
          avatarId: 'fox',
          country: 'IL',
          rating: 1200,
          role: 'owner',
          presence: 'here',
          ready: true,
        },
      ],
      back: 'signed',
      serverTime: 1,
    };
    const gate = [{ gameType: 'fast', min: 1250, max: null }];
    expect(readRoomState({ ...base, language: 'he', gate })).toMatchObject({ language: 'he', gate });
    expect(readRoomState(base)?.language).toBeUndefined();
    expect(readRoomState({ ...base, language: 'xx' })).toBeNull();
    expect(readRoomState({ ...base, gate: [{ gameType: 'fast', min: 1400, max: 1100 }] })).toBeNull();
    expect(readRoomState({ ...base, gate: 'fast' })).toBeNull();
  });

  it('the switch from /health: only an explicit true is on; no answer, or no features: off', () => {
    expect(readServerFeatures({ ok: true, features: { roomsPublic: true } })).toEqual({ roomsPublic: true });
    for (const off of [{ ok: true }, { features: { roomsPublic: 'yes' } }, null, 'ok', { features: null }])
      expect(readServerFeatures(off)).toEqual(NO_SERVER_FEATURES);
    expect(NO_SERVER_FEATURES).toEqual({ roomsPublic: false });
  });

  it('the six phase-B refusals have their statuses; gateRefused brings its category, levelTooLow its level', () => {
    expect(Object.fromEntries(ROOMS_LATER_ERROR_CODES.map((c) => [c, ROOMS_ERROR_STATUS[c]]))).toEqual({
      gateRefused: 403,
      emailNotVerified: 403,
      levelTooLow: 403,
      accountTooNew: 403,
      publicRoomsBlocked: 403,
      notAvailable: 503,
    });
    const gate = { gameType: 'normal', min: 1250, max: null, rating: 1180, more: 1 };
    expect(readRoomsProblem(403, { error: 'gateRefused', rooms: true, gate })).toEqual({
      code: 'gateRefused',
      gate,
    });
    expect(readRoomsProblem(403, { error: 'gateRefused', rooms: true, gate: { ...gate, more: -1 } })).toEqual(
      {
        code: 'gateRefused',
      },
    );
    expect(readRoomsProblem(403, { error: 'levelTooLow', rooms: true, need: { level: 2 } })).toEqual({
      code: 'levelTooLow',
      need: { level: 2 },
    });
    expect(readRoomsProblem(403, { error: 'emailNotVerified', rooms: true, need: { level: 2 } })).toEqual({
      code: 'emailNotVerified',
    });
    expect(readRoomsProblem(503, { error: 'notAvailable', rooms: true })).toEqual({ code: 'notAvailable' });
    expect(readGateRefusal({ ...gate, unsettled: true })).toEqual({ ...gate, unsettled: true });
    expect(readGateRefusal({ ...gate, gameType: 'insane' })).toBeNull();
  });

  it('a `list` visited row: closed out of the list, gated when its gate refuses, as the entry would answer', () => {
    const session = {
      visibility: 'public' as const,
      locked: false,
      closing: false,
      ownerAway: false,
      phase: 'waiting' as const,
      members: 2,
      maxMembers: 4,
      holdsSeat: false,
    };
    const base = {
      via: 'list' as const,
      ownerSuspended: false,
      blockedByMemberInside: false,
      kickedOrBanned: false,
    };
    const refusal = { gameType: 'fast' as const, min: 1250, max: null, rating: 1100, more: 0 };
    expect(roomStateOf({ ...base, session })).toEqual({ state: 'open', members: 2 });
    expect(roomStateOf({ ...base, session, gate: refusal })).toEqual({ state: 'gated', members: 2 });
    expect(roomStateOf({ ...base, session, ownerPublicBlocked: true }).state).toBe('closed');
    expect(
      roomStateOf({ ...base, session: { ...session, visibility: 'private' }, gate: refusal }).state,
    ).toBe('closed');
    // A seat I hold is a return: neither the gate nor the list's conditions.
    expect(roomStateOf({ ...base, session: { ...session, holdsSeat: true }, gate: refusal }).state).toBe(
      'open',
    );
    // A `code` row never looks at the gate.
    expect(roomStateOf({ ...base, via: 'code', session, gate: refusal }).state).toBe('open');
  });

  it("the languages of a room are the app's 19, by id", () => {
    expect(ROOM_LANGUAGES).toHaveLength(19);
    expect(ROOM_LANGUAGES.slice(0, 2)).toEqual(['he', 'en']);
    for (const id of ['pt-BR', 'zh-Hans', 'zh-Hant']) expect(isRoomLanguage(id)).toBe(true);
    for (const id of ['pt', 'zh', 'HE', '', null]) expect(isRoomLanguage(id)).toBe(false);
  });
});

describe("P15. usage data: 39 events, B's three of generation 4, never a code or an id", () => {
  it('rooms_list, rooms_search and rooms_join_refused are generation 4, among the room events', () => {
    expect(TELEMETRY_EVENT_NAMES).toHaveLength(39);
    for (const name of ['rooms_list', 'rooms_search', 'rooms_join_refused'] as const) {
      expect(ROOM_EVENT_NAMES as readonly string[]).toContain(name);
      expect(TELEMETRY_EVENT_GENERATION[name]).toBe(ROOM_EVENTS_GENERATION);
    }
  });
});
