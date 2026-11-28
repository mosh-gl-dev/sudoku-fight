import { ROOM_CODE_ALPHABET, ROOM_RULES } from '@sudoku-fight/protocol';
import { eq } from 'drizzle-orm';

import { roomBans, roomCodesRetired, rooms, roomVisits, users } from '../db/schema';
import { createTestDb, type TestDb } from '../testing';
import { drawFreeRoomCode } from './codeStore';
import type { RandomInt } from './codes';
import {
  activeBanOf,
  banCountOf,
  ensureRoom,
  forgetRooms,
  liftBan,
  listBans,
  recordVisitRow,
  removeVisit,
  roomByCode,
  visitOf,
  visitRowsOf,
  writeBan,
} from './store';

/** The permanent rooms' rows against a real (PGlite) database (§16.5) [S16; with S1, S8, S10]. */

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 10, 27, 12);

/** An RNG that hands out the given codes, one symbol per call, in turn. */
function scripted(...codes: string[]): RandomInt {
  const symbols = codes.join('');
  let k = 0;
  return () => ROOM_CODE_ALPHABET.indexOf(symbols[k++ % symbols.length]!);
}

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
}, 30_000);
beforeEach(async () => {
  await t.reset();
  for (const id of ['ana', 'ben', 'cy'])
    await t.db.insert(users).values({ id, firebaseUid: `f-${id}`, displayName: id.toUpperCase() });
});
afterAll(() => t.close());

describe('S16 the room of an account, and its code', () => {
  it('the first entry makes the room with a drawn code; the second returns the same room', async () => {
    const first = await ensureRoom(t.db, 'ana', { random: scripted('K7M4QX'), now: T0 });
    expect(first.created).toBe(true);
    expect(first.room).toMatchObject({
      ownerId: 'ana',
      code: 'K7M4QX',
      gameType: 'normal',
      visibility: 'private',
    });
    const second = await ensureRoom(t.db, 'ana', { random: scripted('7KM4Q9'), now: T0 + HOUR });
    expect(second).toEqual({ room: first.room, created: false });
    expect(await roomByCode(t.db, 'K7M4QX')).toEqual(first.room);
    expect(await roomByCode(t.db, '7KM4Q9')).toBeNull();
  });

  it('a code another room has is drawn again', async () => {
    await ensureRoom(t.db, 'ana', { random: scripted('K7M4QX'), now: T0 });
    const ben = await ensureRoom(t.db, 'ben', { random: scripted('K7M4QX', '7KM4Q9'), now: T0 });
    expect(ben.room.code).toBe('7KM4Q9');
  });

  it('a code retired less than 180 days ago is not drawn; after that it is free, and its row goes', async () => {
    await t.db
      .insert(roomCodesRetired)
      .values({ code: 'K7M4QX', retiredAt: new Date(T0 - ROOM_RULES.codeRetireMs + DAY), reason: 'deleted' });
    expect(await drawFreeRoomCode(t.db, { random: scripted('K7M4QX', '7KM4Q9'), now: T0 })).toBe('7KM4Q9');
    expect(await t.db.select().from(roomCodesRetired)).toHaveLength(1);
    const later = T0 + DAY;
    expect(await drawFreeRoomCode(t.db, { random: scripted('K7M4QX'), now: later })).toBe('K7M4QX');
    expect(await t.db.select().from(roomCodesRetired)).toEqual([]);
  });

  it('no free code in maxDraws: ensureRoom throws (the route answers unavailable)', async () => {
    await ensureRoom(t.db, 'ana', { random: scripted('K7M4QX'), now: T0 });
    await expect(
      ensureRoom(t.db, 'ben', { random: scripted('K7M4QX'), now: T0, maxDraws: 3 }),
    ).rejects.toThrow();
    expect(await t.db.select().from(rooms)).toHaveLength(1);
  });
});

describe('S8 kicks and bans in the database', () => {
  let roomId: string;
  beforeEach(async () => {
    roomId = (await ensureRoom(t.db, 'ana', { random: scripted('K7M4QX'), now: T0 })).room.id;
  });

  it('a kick refuses for 24 hours and deletes the visit row in the same change; then it is deleted on entry', async () => {
    await recordVisitRow(t.db, { userId: 'ben', roomId, via: 'code', now: T0 });
    expect(await writeBan(t.db, { roomId, userId: 'ben', kind: 'kick', via: 'code', now: T0 })).toBe(true);
    expect(await visitOf(t.db, 'ben', roomId)).toBeNull();
    expect(await activeBanOf(t.db, roomId, 'ben', T0 + 24 * HOUR - 1)).toEqual({
      kind: 'kick',
      until: T0 + 24 * HOUR,
    });
    expect(await activeBanOf(t.db, roomId, 'ben', T0 + 24 * HOUR)).toBeNull();
    expect(await t.db.select().from(roomBans)).toEqual([]);
  });

  it('a ban over a kick replaces it; a kick over a ban changes nothing', async () => {
    await writeBan(t.db, { roomId, userId: 'ben', kind: 'kick', via: 'code', now: T0 });
    expect(await writeBan(t.db, { roomId, userId: 'ben', kind: 'ban', via: 'code', now: T0 + HOUR })).toBe(
      true,
    );
    expect(
      await writeBan(t.db, { roomId, userId: 'ben', kind: 'kick', via: 'code', now: T0 + 2 * HOUR }),
    ).toBe(false);
    expect(await activeBanOf(t.db, roomId, 'ben', T0 + 1000 * DAY)).toEqual({ kind: 'ban', until: null });
    expect(await banCountOf(t.db, roomId)).toBe(1);
  });

  it('"חסומים": the rows in force with names, newest first; ended kicks deleted; lifting one', async () => {
    await writeBan(t.db, { roomId, userId: 'ben', kind: 'kick', via: 'code', now: T0 });
    await writeBan(t.db, { roomId, userId: 'cy', kind: 'ban', via: 'list', now: T0 + HOUR });
    expect(await listBans(t.db, roomId, T0 + 2 * HOUR)).toEqual({
      bans: [
        { playerId: 'cy', name: 'CY', avatarId: 'av00', kind: 'ban', until: null, createdAt: T0 + HOUR },
        {
          playerId: 'ben',
          name: 'BEN',
          avatarId: 'av00',
          kind: 'kick',
          until: T0 + 24 * HOUR,
          createdAt: T0,
        },
      ],
      banCount: 1,
    });
    expect((await listBans(t.db, roomId, T0 + 25 * HOUR)).bans.map((b) => b.playerId)).toEqual(['cy']);
    expect(await t.db.select({ userId: roomBans.userId }).from(roomBans)).toEqual([{ userId: 'cy' }]);
    await liftBan(t.db, roomId, 'cy');
    expect(await activeBanOf(t.db, roomId, 'cy', T0)).toBeNull();
    // Lifting does not bring the visit row back (§7.1).
    expect(await visitOf(t.db, 'cy', roomId)).toBeNull();
  });
});

describe('S10 visit rows in the database', () => {
  it('one row per room, via only up, at most 20 (the oldest goes), newest first with the owner', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 21; i++) {
      const owner = `o${i}`;
      await t.db
        .insert(users)
        .values({ id: owner, firebaseUid: `f-${owner}`, displayName: `Owner${i}`, country: 'IL' });
      const code = `K7M4Q${'23456789CDFGHJKMNPQRTVWX'[i]}`;
      ids.push((await ensureRoom(t.db, owner, { random: scripted(code), now: T0 })).room.id);
    }
    await recordVisitRow(t.db, { userId: 'ben', roomId: ids[0]!, via: 'list', now: T0 });
    await recordVisitRow(t.db, { userId: 'ben', roomId: ids[0]!, via: 'code', now: T0 + 1 });
    await recordVisitRow(t.db, { userId: 'ben', roomId: ids[0]!, via: 'list', now: T0 + 2 });
    expect(await visitOf(t.db, 'ben', ids[0]!)).toBe('code');
    for (let i = 1; i < 20; i++)
      await recordVisitRow(t.db, { userId: 'ben', roomId: ids[i]!, via: 'code', now: T0 + 10 + i });
    expect(await t.db.select().from(roomVisits)).toHaveLength(20);
    await recordVisitRow(t.db, { userId: 'ben', roomId: ids[20]!, via: 'code', now: T0 + 100 });
    expect(await visitOf(t.db, 'ben', ids[0]!)).toBeNull();
    const rows = await visitRowsOf(t.db, 'ben');
    expect(rows).toHaveLength(20);
    expect(rows[0]).toEqual({
      roomId: ids[20],
      via: 'code',
      lastVisitAt: T0 + 100,
      ownerId: 'o20',
      owner: { name: 'Owner20', avatarId: 'av00', country: 'IL' },
    });
    await removeVisit(t.db, 'ben', ids[20]!);
    expect(await visitRowsOf(t.db, 'ben')).toHaveLength(19);
  });
});

describe("S16 an account's deletion", () => {
  it("the owner: the room goes with its bans, visits and sessions, and the code retires as 'deleted'", async () => {
    const roomId = (await ensureRoom(t.db, 'ana', { random: scripted('K7M4QX'), now: T0 })).room.id;
    const benRoom = (await ensureRoom(t.db, 'ben', { random: scripted('7KM4Q9'), now: T0 })).room.id;
    await recordVisitRow(t.db, { userId: 'ben', roomId, via: 'code', now: T0 });
    await recordVisitRow(t.db, { userId: 'ana', roomId: benRoom, via: 'code', now: T0 });
    await writeBan(t.db, { roomId, userId: 'cy', kind: 'ban', via: 'code', now: T0 });
    await writeBan(t.db, { roomId: benRoom, userId: 'ana', kind: 'ban', via: 'code', now: T0 });

    await forgetRooms(t.db, 'ana', T0 + DAY);

    expect(await t.db.select({ id: rooms.id }).from(rooms)).toEqual([{ id: benRoom }]);
    expect(await t.db.select().from(roomCodesRetired)).toEqual([
      { code: 'K7M4QX', retiredAt: new Date(T0 + DAY), reason: 'deleted' },
    ]);
    expect(await t.db.select().from(roomVisits)).toEqual([]);
    expect(await t.db.select().from(roomBans)).toEqual([]);
    // The retired code is not drawn again for 180 days.
    expect(await drawFreeRoomCode(t.db, { random: scripted('K7M4QX', 'CD2345'), now: T0 + 2 * DAY })).toBe(
      'CD2345',
    );
  });

  it('a guest: its visit rows and the bans on it go; the rooms stay', async () => {
    const roomId = (await ensureRoom(t.db, 'ana', { random: scripted('K7M4QX'), now: T0 })).room.id;
    await recordVisitRow(t.db, { userId: 'ben', roomId, via: 'code', now: T0 });
    await writeBan(t.db, { roomId, userId: 'ben', kind: 'kick', via: 'code', now: T0 });
    await forgetRooms(t.db, 'ben', T0);
    expect(await t.db.select().from(roomBans)).toEqual([]);
    expect(await t.db.select().from(roomVisits)).toEqual([]);
    expect(await t.db.select({ ownerId: rooms.ownerId }).from(rooms).where(eq(rooms.id, roomId))).toEqual([
      { ownerId: 'ana' },
    ]);
    expect(await t.db.select().from(roomCodesRetired)).toEqual([]);
  });
});
