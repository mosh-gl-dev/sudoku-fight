import type { GameConfig } from '@sudoku-fight/engine';
import { and, asc, eq } from 'drizzle-orm';

import { isHistoryGame } from '@sudoku-fight/protocol';

import { games, opponentHistory, rooms } from '../db/schema';
import { listUserGames } from '../history/store';
import { createTestDb, NEARLY_DONE, type TestDb } from '../testing';
import { addAccounts, addPuzzles, T0 } from '../testing/ranked';
import { recordGameStart, seatsOf } from './records';

/**
 * [S51] "יריבים אחרונים" from a room's game (rooms spec 9.4) [R47] (stage 20, DEC-29): a pair is written only when
 * neither came into the session from the public list (the owner counts as invited), and then with
 * room_played_at (the list's "שיחקתם יחד"); a ranked game never touches room_played_at. games.room_public is the
 * session's visibility at the start.
 */

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
beforeEach(async () => {
  await t.reset();
  await addAccounts(t.db, [{ id: 'ana' }, { id: 'ben' }, { id: 'cy' }, { id: 'dan' }]);
  await addPuzzles(t.db, [NEARLY_DONE]);
  await t.db.insert(rooms).values({ id: ROOM, ownerId: 'ana', code: 'K7M4QX' });
});
afterAll(() => t.close());

const ROOM = 'c0ffee00-0000-4000-8000-000000000001';

const configOf = (id: string, ids: string[], mode: GameConfig['mode'] = 'ranked'): GameConfig =>
  ({
    id,
    mode,
    gameType: 'fast',
    puzzle: { id: NEARLY_DONE.id, givens: NEARLY_DONE.givens, solution: NEARLY_DONE.solution },
    players: ids.map((p) => ({ id: p, name: p.toUpperCase() })),
    rules: {},
    seed: 1,
  }) as unknown as GameConfig;

const pairs = async () =>
  (
    await t.db
      .select()
      .from(opponentHistory)
      .orderBy(asc(opponentHistory.userId), asc(opponentHistory.opponentId))
  ).map((r) => [r.userId, r.opponentId, r.roomPlayedAt?.getTime() ?? null]);

describe('[S51] opponent_history from a room game [R47]', () => {
  it('no pair with a player who came from the list; the invited pairs get room_played_at', async () => {
    const config = configOf('r1', ['ana', 'ben', 'cy']);
    await recordGameStart(t.db, {
      config,
      startedAt: T0,
      seats: seatsOf(config),
      ratingKey: null,
      friends: true,
      room: { roomId: ROOM, roomPublic: true, listPlayers: ['cy'] },
    });
    expect(await pairs()).toEqual([
      ['ana', 'ben', T0],
      ['ben', 'ana', T0],
    ]);
    const [g] = await t.db.select({ roomPublic: games.roomPublic, roomId: games.roomId }).from(games);
    expect(g).toEqual({ roomPublic: true, roomId: ROOM });
  });

  it('a private session, all invited: every pair, with room_played_at', async () => {
    const config = configOf('r2', ['ana', 'ben']);
    await recordGameStart(t.db, {
      config,
      startedAt: T0,
      seats: seatsOf(config),
      ratingKey: null,
      friends: true,
      room: { roomId: ROOM, roomPublic: false, listPlayers: [] },
    });
    expect(await pairs()).toEqual([
      ['ana', 'ben', T0],
      ['ben', 'ana', T0],
    ]);
  });

  it('only list entrants (two strangers from the list, the owner sitting out): nothing written', async () => {
    const config = configOf('r3', ['ben', 'cy']);
    await recordGameStart(t.db, {
      config,
      startedAt: T0,
      seats: seatsOf(config),
      ratingKey: null,
      friends: true,
      room: { roomId: ROOM, roomPublic: true, listPlayers: ['ben', 'cy'] },
    });
    expect(await pairs()).toEqual([]);
  });

  it('a ranked game never sets room_played_at, and keeps the room one when the pair meets again', async () => {
    const room = configOf('r4', ['ana', 'ben']);
    await recordGameStart(t.db, {
      config: room,
      startedAt: T0,
      seats: seatsOf(room),
      ratingKey: null,
      friends: true,
      room: { roomId: ROOM, roomPublic: false, listPlayers: [] },
    });
    const ranked = configOf('g1', ['ana', 'ben', 'dan']);
    await recordGameStart(t.db, {
      config: ranked,
      startedAt: T0 + 5000,
      seats: seatsOf(ranked),
      ratingKey: 'fast',
    });
    expect(await pairs()).toEqual([
      ['ana', 'ben', T0],
      ['ana', 'dan', null],
      ['ben', 'ana', T0],
      ['ben', 'dan', null],
      ['dan', 'ana', null],
      ['dan', 'ben', null],
    ]);
    // played_at moved on with the ranked game; room_played_at stayed the room's.
    const [ab] = await t.db
      .select()
      .from(opponentHistory)
      .where(and(eq(opponentHistory.userId, 'ana'), eq(opponentHistory.opponentId, 'ben')));
    expect([ab?.playedAt.getTime(), ab?.roomPlayedAt?.getTime()]).toEqual([T0 + 5000, T0]);
  });
});

describe('the history labels the game of a public session (9.4): publicRoom, with friends', () => {
  it('a room game of a public session: friends and publicRoom; a private one: friends only', async () => {
    for (const [id, roomPublic] of [
      ['pub', true],
      ['priv', false],
    ] as const) {
      const config = configOf(id, ['ana', 'ben']);
      await recordGameStart(t.db, {
        config,
        startedAt: T0 + (roomPublic ? 1000 : 0),
        seats: seatsOf(config),
        ratingKey: null,
        friends: true,
        room: { roomId: ROOM, roomPublic, listPlayers: [] },
      });
      await t.db
        .update(games)
        .set({ endedAt: new Date(T0 + 60_000) })
        .where(eq(games.id, id));
    }
    const page = await listUserGames(t.db, 'ana', null);
    expect(page.games.map((g) => [g.id, g.friends, g.publicRoom])).toEqual([
      ['pub', true, true],
      ['priv', true, undefined],
    ]);
    for (const g of page.games) expect(isHistoryGame(g)).toBe(true);
  });
});
