import { randomUUID } from 'node:crypto';

import { LEVEL_KINDS } from '@sudoku-fight/engine';
import {
  FRIENDS_SHARE_BY,
  type FriendsEventProps,
  type LevelEventProps,
  MAX_EVENTS_PER_BATCH,
  ROOM_BAN_KINDS,
  ROOM_CLOSE_REASONS,
  ROOM_ENTER_RESULTS,
  ROOM_ENTER_VIAS,
  ROOM_EVENT_NAMES,
  ROOM_EVENTS_GENERATION,
  ROOM_KICK_FROM,
  ROOM_TAGLINES,
  type RoomEventProps,
  TELEMETRY_EVENT_GENERATION,
  TELEMETRY_EVENT_NAMES,
  type TelemetryBatch,
  type TelemetryEvent,
  type TelemetryProps,
} from '@sudoku-fight/protocol';

import { parseBatch } from './schema';

/**
 * The level events' props after 1.0.3 (levels-content.md §7, §11) [D73]: the three new kinds and `rev` are
 * taken, and the change is additive: a 1.0.2 app's batch (the old kinds, no `rev`) is still taken as it was.
 * And the friends events (1.0.4, generation 3) and the permanent rooms' (A1, generation 4). parseBatch alone, no
 * database (events.test.ts covers the route).
 */

const NOW = Date.UTC(2026, 9, 20, 12);

/** A level_start and a level_end exactly as a 1.0.2 app builds them (no rev). */
const V102: Pick<LevelEventProps, 'level_start' | 'level_end'> = {
  level_start: { level: 3, chapter: 1, kind: 'find', attempt: 2, bestStars: 1, quick: false },
  level_end: {
    level: 3,
    kind: 'find',
    stars: 2,
    prevBest: 1,
    durationMs: 7400,
    reason: 'completed',
    mistakes: 0,
    metric: 7400,
    botLevel: null,
    attempt: 2,
  },
};

const event = (name: TelemetryEvent['name'], props: TelemetryProps): TelemetryEvent => ({
  id: randomUUID(),
  name,
  props,
  t: NOW - 60_000,
});

const levelEvent = (name: keyof typeof V102, props: TelemetryProps = {}) =>
  event(name, { ...(V102[name] as unknown as TelemetryProps), ...props });

const batch = (events: TelemetryEvent[], appVersion = '1.0.3'): TelemetryBatch => ({
  installId: '7d8f1d8e-2f0a-4c55-9a3b-0c6a2b9d4e11',
  platform: 'android',
  appVersion,
  events,
});

describe('level events after 1.0.3 (additive: old apps still valid)', () => {
  it('a 1.0.2 app’s batch, exactly as it sends it (old kinds, no rev): taken, as it was', () => {
    const events = [levelEvent('level_start'), levelEvent('level_end')];
    const parsed = parseBatch(batch(events, '1.0.2'), NOW);
    expect(parsed).toEqual({ ok: true, batch: batch(events, '1.0.2'), ignored: 0 });
  });

  it('the new kinds (puzzle, fillRow, fillCol) on level_start, level_end and level_tutorial', () => {
    expect(LEVEL_KINDS).toEqual(expect.arrayContaining(['puzzle', 'fillRow', 'fillCol']));
    expect(LEVEL_KINDS).toHaveLength(10);
    const events = LEVEL_KINDS.flatMap((kind) => [
      levelEvent('level_start', { kind, rev: 2 }),
      levelEvent('level_end', { kind, rev: 2, metric: kind === 'puzzle' ? 30_000 : 7400 }),
      event('level_tutorial', { kind, skipped: false }),
    ]);
    const parsed = parseBatch(batch(events), NOW);
    expect(parsed).toMatchObject({ ok: true, ignored: 0 });
    expect(parsed.ok && parsed.batch.events).toHaveLength(events.length);
  });

  it('rev: a whole number from 1, kept as sent; on level_start, level_end and level_quit', () => {
    const events = [
      levelEvent('level_start', { rev: 1 }),
      levelEvent('level_end', { rev: 2 }),
      levelEvent('level_end', { rev: 17, kind: 'puzzle', mistakes: 3 }),
      event('level_quit', { level: 3, atMs: 5000, rev: 2 }),
      event('level_quit', { level: 3, atMs: 5000 }), // a 1.0.2 app's
    ];
    const parsed = parseBatch(batch(events), NOW);
    expect(parsed.ok && parsed.batch.events.map((e) => e.props.rev)).toEqual([1, 2, 17, 2, undefined]);
  });

  it('rev on another level event passes as an extra key (the next app may add one)', () => {
    const parsed = parseBatch(batch([event('level_map_open', { level: 3, stars: 9, rev: 2 })]), NOW);
    expect(parsed).toMatchObject({ ok: true });
  });

  const bad: [string, TelemetryEvent][] = [
    ['rev 0', levelEvent('level_start', { rev: 0 })],
    ['a negative rev', levelEvent('level_end', { rev: -1 })],
    ['a fractional rev', levelEvent('level_end', { rev: 1.5 })],
    ['rev as text', levelEvent('level_start', { rev: '2' })],
    ['rev null', levelEvent('level_end', { rev: null })],
    ['a quit’s rev 0', event('level_quit', { level: 3, atMs: 5000, rev: 0 })],
    ['a kind that is none', levelEvent('level_end', { kind: 'fillDiagonal' })],
  ];

  it.each(bad)('%s: refused, saying which prop', (_name, e) => {
    const parsed = parseBatch(batch([e]), NOW);
    expect(parsed).toEqual({ ok: false, message: expect.stringMatching(/^events\.0\.props\.(rev|kind): /) });
  });
});

/**
 * The two link events (named in 1.0.4, generation 3, D168): sharing a room's link, opening the app by one, every
 * value checked against the protocol's lists, an extra key let through. The 1.0.4 room's own four are gone (D167):
 * names this server does not know, so they are skipped, alone, like any other.
 */
describe('the link events (generation 3)', () => {
  const VALID: Pick<FriendsEventProps, 'friends_invite_share' | 'friends_link_open'> = {
    friends_invite_share: { by: 'guest' },
    friends_link_open: { signedIn: false },
  };
  const friendsEvent = (name: keyof typeof VALID, props: TelemetryProps = {}) =>
    event(name, { ...(VALID[name] as unknown as TelemetryProps), ...props });
  const NAMES = Object.keys(VALID) as (keyof typeof VALID)[];

  it('are the generation-3 names, and each with valid props is taken as sent', () => {
    expect(TELEMETRY_EVENT_NAMES.filter((n) => TELEMETRY_EVENT_GENERATION[n] === 3)).toEqual(NAMES);
    const events = [
      ...NAMES.map((name) => friendsEvent(name)),
      ...FRIENDS_SHARE_BY.map((by) => friendsEvent('friends_invite_share', { by })),
      friendsEvent('friends_link_open', { signedIn: true }),
    ];
    expect(parseBatch(batch(events, '1.0.4'), NOW)).toEqual({
      ok: true,
      batch: batch(events, '1.0.4'),
      ignored: 0,
    });
  });

  it('the 1.0.4 room events are no names of this server: skipped as unknown, the rest of the batch stored', () => {
    const gone = ['friends_room_open', 'friends_room_join', 'friends_room_start', 'friends_room_close'];
    for (const name of gone) expect((TELEMETRY_EVENT_NAMES as readonly string[]).includes(name)).toBe(false);
    const old = [
      { gameType: 'fast', via: 'create' },
      { via: 'code', result: 'ok' },
      { players: 2, waitedSec: 9 },
      { reason: 'left', players: 1, waitedSec: 0 },
    ].map((props, i) => ({
      id: randomUUID(),
      name: gone[i],
      props,
      t: NOW - 60_000,
    }));
    const kept = [
      friendsEvent('friends_invite_share'),
      event('game_start', { mode: 'ranked', friends: true }),
    ];
    const parsed = parseBatch({ ...batch(kept, '1.0.4'), events: [...old, ...kept] }, NOW);
    expect(parsed).toEqual({ ok: true, batch: batch(kept, '1.0.4'), ignored: 4 });
  });

  const bad: [string, TelemetryEvent][] = [
    ['a sharer that is none', friendsEvent('friends_invite_share', { by: 'everyone' })],
    ['signedIn as text', friendsEvent('friends_link_open', { signedIn: 'yes' })],
  ];

  it.each(bad)('%s: refused, saying which prop', (_name, e) => {
    const parsed = parseBatch(batch([e, event('app_open', {})], '1.0.4'), NOW);
    expect(parsed).toEqual({ ok: false, message: expect.stringMatching(/^events\.0\.props\.\w+: /) });
  });
});

/**
 * [S29][S42][P15] The permanent rooms' sixteen events (phases A1, A2, B; generation 4; rooms spec §18.1): every value checked against
 * the protocol's lists and ranges, an extra key let through, never a code, an id or a name among the props.
 */
describe('room events (phases A1, A2; generation 4) [S29][S42]', () => {
  const VALID: RoomEventProps = {
    room_enter: { via: 'code', result: 'ok' },
    room_open: { visibility: 'private' },
    room_close: { reason: 'left', sec: 600, games: 2, peakMembers: 3 },
    room_game_start: { players: 2, members: 3, waitedSec: 40 },
    room_game_back: { sec: 4 },
    room_kick: { kind: 'kick', from: 'seat' },
    room_ban_lift: { kind: 'ban' },
    room_lock: { on: true },
    room_ready: { on: true, waiting: false },
    rooms_visited: { shown: 3, open: 1 },
    rooms_visited_remove: {},
    room_settings: { tagline: 'forFun' },
    room_code_rotate: { left: 2 },
    rooms_list: { shown: 12, joinable: 7 },
    rooms_search: { results: 3 },
    rooms_join_refused: { reason: 'gateRefused' },
  };
  const roomEvent = (name: keyof RoomEventProps, props: TelemetryProps = {}) =>
    event(name, { ...(VALID[name] as unknown as TelemetryProps), ...props });

  it('are generation-4 names, next to app_update_required, and each with valid props is taken as sent', () => {
    expect(ROOM_EVENT_NAMES.every((n) => TELEMETRY_EVENT_GENERATION[n] === ROOM_EVENTS_GENERATION)).toBe(
      true,
    );
    expect(Object.keys(VALID)).toEqual([...ROOM_EVENT_NAMES]);
    const events = ROOM_EVENT_NAMES.map((name) => roomEvent(name));
    expect(parseBatch(batch(events, '1.2.0'), NOW)).toEqual({
      ok: true,
      batch: batch(events, '1.2.0'),
      ignored: 0,
    });
  });

  it('every value on the lists: vias, results, close reasons, kick kinds and places', () => {
    const events = [
      ...ROOM_ENTER_VIAS.flatMap((via) =>
        ROOM_ENTER_RESULTS.map((result) => roomEvent('room_enter', { via, result })),
      ),
      ...ROOM_CLOSE_REASONS.map((reason) => roomEvent('room_close', { reason })),
      ...ROOM_BAN_KINDS.flatMap((kind) =>
        ROOM_KICK_FROM.map((from) => roomEvent('room_kick', { kind, from })),
      ),
      roomEvent('room_open', { visibility: 'public' }),
      roomEvent('room_game_start', { players: 4, members: 4 }),
      roomEvent('rooms_visited', { shown: 20, open: 0 }),
      roomEvent('room_ready', { on: false, waiting: true }),
      // [S42] A2: every tagline and none; the rotations left after one, 0 to 2.
      ...[...ROOM_TAGLINES, 'none'].map((tagline) => roomEvent('room_settings', { tagline })),
      ...[0, 1, 2].map((left) => roomEvent('room_code_rotate', { left })),
      // [P15] B (stage 20): the visibility and the limited game types of the settings; the list, a search, and
      // every refusal of "הצטרף".
      roomEvent('room_settings', { tagline: 'none', visibility: 'public', limitedKeys: 3 }),
      roomEvent('room_settings', { tagline: 'quiet', visibility: 'private', limitedKeys: 0 }),
      roomEvent('rooms_list', { shown: 0, joinable: 0 }),
      roomEvent('rooms_list', { shown: 60, joinable: 60 }),
      roomEvent('rooms_search', { results: 0 }),
      ...ROOM_ENTER_RESULTS.map((reason) => roomEvent('rooms_join_refused', { reason })),
    ];
    for (let i = 0; i < events.length; i += MAX_EVENTS_PER_BATCH) {
      const part = events.slice(i, i + MAX_EVENTS_PER_BATCH);
      const parsed = parseBatch(batch(part, '1.2.0'), NOW);
      expect(parsed).toMatchObject({ ok: true, ignored: 0 });
      expect(parsed.ok && parsed.batch.events).toHaveLength(part.length);
    }
  });

  it('an extra key passes (the next app may add one)', () => {
    expect(parseBatch(batch([roomEvent('room_lock', { from: 'settings' })], '1.2.0'), NOW)).toMatchObject({
      ok: true,
      ignored: 0,
    });
  });

  const bad: [string, TelemetryEvent][] = [
    ['an entry way that is none', roomEvent('room_enter', { via: 'qr' })],
    ['a code as the result', roomEvent('room_enter', { result: 'K7M4QX' })],
    ['a visibility that is none', roomEvent('room_open', { visibility: 'friends' })],
    ['a close reason that is none', roomEvent('room_close', { reason: 'blocked' })],
    ['a negative time in the room', roomEvent('room_close', { sec: -1 })],
    ['a visibility of the settings that is none', roomEvent('room_settings', { visibility: 'friends' })],
    ['4 limited game types', roomEvent('room_settings', { limitedKeys: 4 })],
    ['more cards than a page', roomEvent('rooms_list', { shown: 61 })],
    ['a refusal that is none', roomEvent('rooms_join_refused', { reason: 'K7M4QX' })],
    ['a negative count of results', roomEvent('rooms_search', { results: -1 })],
    ['a time over a week', roomEvent('room_close', { sec: 7 * 24 * 3600 + 1 })],
    ['5 members at once', roomEvent('room_close', { peakMembers: 5 })],
    ['a game of 1 player', roomEvent('room_game_start', { players: 1 })],
    ['a game of 5 players', roomEvent('room_game_start', { players: 5 })],
    ['a fractional wait', roomEvent('room_game_start', { waitedSec: 1.5 })],
    ['a kick kind that is none', roomEvent('room_kick', { kind: 'mute' })],
    ['a kick place that is none', roomEvent('room_kick', { from: 'list' })],
    ['a lift kind that is none', roomEvent('room_ban_lift', { kind: 'both' })],
    ['a lock as text', roomEvent('room_lock', { on: 'yes' })],
    ['a lamp without waiting', event('room_ready', { on: true })],
    ['more rows than the list keeps', roomEvent('rooms_visited', { shown: 21 })],
    // [S42] A2: never a code, a tagline that is none, a count past the cap.
    ['a tagline that is none', roomEvent('room_settings', { tagline: 'party' })],
    ['a code as the tagline', roomEvent('room_settings', { tagline: 'K7M4QX' })],
    ['a missing tagline', event('room_settings', {})],
    ['3 rotations left after one', roomEvent('room_code_rotate', { left: 3 })],
    ['a negative count', roomEvent('room_code_rotate', { left: -1 })],
    ['a code as the count', roomEvent('room_code_rotate', { left: 'K7M4QX' })],
  ];

  it.each(bad)('%s: refused, saying which prop', (_name, e) => {
    const parsed = parseBatch(batch([e, event('app_open', {})], '1.2.0'), NOW);
    expect(parsed).toEqual({ ok: false, message: expect.stringMatching(/^events\.0\.props\.\w+: /) });
  });
});

/**
 * "Update required" (1.2.0, generation 4; rooms spec §18.1) [R46]: one event, `{ shown, min }`, sent by an app the
 * server asked to update (POST /v1/events is never answered `appTooOld`, so it arrives).
 */
describe('app_update_required (1.2.0, generation 4)', () => {
  const shown = (props: TelemetryProps = { shown: true, min: '1.3.0' }) =>
    event('app_update_required', props);

  it('is a generation-4 name (with the thirteen of the rooms), and with valid props is taken as sent', () => {
    expect(TELEMETRY_EVENT_NAMES.filter((n) => TELEMETRY_EVENT_GENERATION[n] === 4)).toEqual([
      'app_update_required',
      ...ROOM_EVENT_NAMES,
    ]);
    const events = [shown(), shown({ shown: false, min: '10.0.12' })];
    expect(parseBatch(batch(events, '1.2.0'), NOW)).toEqual({
      ok: true,
      batch: batch(events, '1.2.0'),
      ignored: 0,
    });
  });

  it('an extra key passes (the next app may add one)', () => {
    const events = [shown({ shown: true, min: '1.3.0', deferred: true })];
    expect(parseBatch(batch(events, '1.2.0'), NOW)).toMatchObject({ ok: true, ignored: 0 });
  });

  it.each([
    ['no props', {}],
    ['no minimum', { shown: true }],
    ['no shown', { min: '1.3.0' }],
    ['shown as text', { shown: 'true', min: '1.3.0' }],
    ['a minimum of two numbers', { shown: true, min: '1.3' }],
    ['a minimum that is a number', { shown: true, min: 130 }],
    ['a minimum with a suffix', { shown: true, min: '1.3.0-beta' }],
    ['a null minimum', { shown: true, min: null }],
  ])('%s is refused, and says which prop', (_what, props) => {
    const parsed = parseBatch(batch([shown(props)], '1.2.0'), NOW);
    expect(parsed.ok).toBe(false);
    expect(!parsed.ok && parsed.message).toMatch(/^events\.0\.props\.(shown|min): /);
  });

  it('an older app’s batch is taken exactly as before', () => {
    const events = [event('app_open', {}), levelEvent('level_start')];
    expect(parseBatch(batch(events, '1.1.0'), NOW)).toEqual({
      ok: true,
      batch: batch(events, '1.1.0'),
      ignored: 0,
    });
  });
});
