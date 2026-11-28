import { isRoomCode, ROOM_CODE_ALPHABET, ROOM_RULES, roomCodeDenied } from '@sudoku-fight/protocol';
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
  ownerRoomLocked,
  recordVisitRow,
  removeVisit,
  roomByCode,
  roomById,
  rotateRoomCode,
  rotationsOf,
  setRoomTagline,
  setRoomVisibility,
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
      { code: 'K7M4QX', retiredAt: new Date(T0 + DAY), reason: 'deleted', roomId: null },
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

describe('S35 "החלף קוד" in the database (A2)', () => {
  const WINDOW = ROOM_RULES.codeRotations.windowMs;
  let roomId: string;
  beforeEach(async () => {
    roomId = (await ensureRoom(t.db, 'ana', { random: scripted('K7M4QX'), now: T0 })).room.id;
  });
  const rotate = (code: string, now: number) =>
    rotateRoomCode(t.db, { ownerId: 'ana', random: scripted(code), now });

  it('writes the retirement row, the new code and code_set_at; deletes only this room’s `code` visit rows', async () => {
    const benRoom = (await ensureRoom(t.db, 'ben', { random: scripted('7KM4Q9'), now: T0 })).room.id;
    await recordVisitRow(t.db, { userId: 'ben', roomId, via: 'code', now: T0 });
    await recordVisitRow(t.db, { userId: 'cy', roomId, via: 'list', now: T0 });
    await recordVisitRow(t.db, { userId: 'cy', roomId: benRoom, via: 'code', now: T0 });
    const at = T0 + HOUR;
    const r = await rotate('C2D3F4', at);
    expect(r).toMatchObject({
      ok: true,
      oldCode: 'K7M4QX',
      room: { id: roomId, code: 'C2D3F4', codeSetAt: new Date(at), updatedAt: new Date(at) },
      rotations: { left: 2, max: 3, nextAt: at + WINDOW },
      visitsDeleted: 1,
    });
    expect(await t.db.select().from(roomCodesRetired)).toEqual([
      { code: 'K7M4QX', retiredAt: new Date(at), reason: 'rotated', roomId },
    ]);
    expect(await roomByCode(t.db, 'K7M4QX')).toBeNull();
    expect((await roomByCode(t.db, 'C2D3F4'))?.id).toBe(roomId);
    // Ben's `code` row of this room went; Cy's `list` row stays, and so does her row of Ben's room.
    expect(await visitOf(t.db, 'ben', roomId)).toBeNull();
    expect(await visitOf(t.db, 'cy', roomId)).toBe('list');
    expect(await visitOf(t.db, 'cy', benRoom)).toBe('code');
  });

  it('3 in 30 days; the 4th writes nothing and says when one frees; one exactly 30 days old no longer counts', async () => {
    await rotate('C2D3F4', T0);
    await rotate('C2D3F5', T0 + DAY);
    const third = await rotate('C2D3F6', T0 + 2 * DAY);
    expect(third).toMatchObject({ ok: true, rotations: { left: 0, max: 3, nextAt: T0 + WINDOW } });
    await recordVisitRow(t.db, { userId: 'ben', roomId, via: 'code', now: T0 + 3 * DAY });
    const before = await roomById(t.db, roomId);
    const retiredBefore = await t.db.select().from(roomCodesRetired);

    const fourth = await rotate('C2D3F7', T0 + 3 * DAY);
    expect(fourth).toEqual({
      ok: false,
      error: 'cap',
      retryAfterMs: WINDOW - 3 * DAY,
      rotations: { left: 0, max: 3, nextAt: T0 + WINDOW },
    });
    expect(await roomById(t.db, roomId)).toEqual(before);
    expect(await t.db.select().from(roomCodesRetired)).toEqual(retiredBefore);
    expect(await visitOf(t.db, 'ben', roomId)).toBe('code');

    // One ms before the first leaves the window: still at the cap; exactly then: one more.
    expect((await rotate('C2D3F7', T0 + WINDOW - 1)).ok).toBe(false);
    expect(await rotationsOf(t.db, roomId, T0 + WINDOW)).toEqual({
      left: 1,
      max: 3,
      nextAt: T0 + DAY + WINDOW,
    });
    expect(await rotate('C2D3F7', T0 + WINDOW)).toMatchObject({ ok: true, rotations: { left: 0 } });
  });

  it('rotations at the same moment never pass the cap together (the row is locked)', async () => {
    // PGlite is one connection whose transactions run one after another, so the four below check the cap's
    // accounting in turn, not the lock: the lock itself is the rotation's SELECT … FOR UPDATE, checked here.
    expect(ownerRoomLocked(t.db, 'ana').toSQL().sql).toMatch(/ for update$/i);
    await rotate('C2D3F4', T0);
    const results = await Promise.all(
      ['C2D3F5', 'C2D3F6', 'C2D3F7', 'C2D3F8'].map((code) => rotate(code, T0 + HOUR)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.filter((r) => !r.ok && r.error === 'cap')).toHaveLength(2);
    expect(await t.db.select().from(roomCodesRetired)).toHaveLength(3);
    expect(await rotationsOf(t.db, roomId, T0 + HOUR)).toMatchObject({ left: 0 });
  });

  it('no room: noRoom, nothing written', async () => {
    expect(await rotateRoomCode(t.db, { ownerId: 'cy', random: scripted('C2D3F4'), now: T0 })).toEqual({
      ok: false,
      error: 'noRoom',
    });
    expect(await t.db.select().from(roomCodesRetired)).toEqual([]);
  });

  it('the owner deletes the account after rotations: the code now retires as deleted, the older ones stay retired', async () => {
    await rotate('C2D3F4', T0);
    await forgetRooms(t.db, 'ana', T0 + DAY);
    const rows = await t.db.select().from(roomCodesRetired).orderBy(roomCodesRetired.code);
    expect(rows).toEqual([
      { code: 'C2D3F4', retiredAt: new Date(T0 + DAY), reason: 'deleted', roomId: null },
      { code: 'K7M4QX', retiredAt: new Date(T0), reason: 'rotated', roomId: null },
    ]);
  });
});

describe('S34 a rotated-away code is retired for 180 days (A2)', () => {
  it('no room draws it before 180 days, its own room included; at 180 days it is free and its row goes', async () => {
    await ensureRoom(t.db, 'ana', { random: scripted('K7M4QX'), now: T0 });
    const r = await rotateRoomCode(t.db, { ownerId: 'ana', random: scripted('K7M4QX', 'C2D3F4'), now: T0 });
    // The room's own current code is never drawn as its new one.
    expect(r).toMatchObject({ ok: true, room: { code: 'C2D3F4' } });
    const almost = T0 + ROOM_RULES.codeRetireMs - 1;
    expect(await drawFreeRoomCode(t.db, { random: scripted('K7M4QX', 'CD2345'), now: almost })).toBe(
      'CD2345',
    );
    const ben = await ensureRoom(t.db, 'ben', { random: scripted('K7M4QX', '7KM4Q9'), now: almost });
    expect(ben.room.code).toBe('7KM4Q9');
    // The same room, rotating again before 180 days: not its old code either.
    const again = await rotateRoomCode(t.db, {
      ownerId: 'ana',
      random: scripted('K7M4QX', 'CD2346'),
      now: almost,
    });
    expect(again).toMatchObject({ ok: true, room: { code: 'CD2346' } });
    // At 180 days: free, and its old row is deleted in the same transaction that draws it.
    const cy = await ensureRoom(t.db, 'cy', {
      random: scripted('K7M4QX'),
      now: T0 + ROOM_RULES.codeRetireMs,
    });
    expect(cy.room.code).toBe('K7M4QX');
    expect(await t.db.select().from(roomCodesRetired).where(eq(roomCodesRetired.code, 'K7M4QX'))).toEqual([]);
  });

  it('a new code always passes isRoomCode and the deny list, and differs from the one before', async () => {
    await ensureRoom(t.db, 'ana', { random: scripted('K7M4QX'), now: T0 });
    let seed = 7;
    const random: RandomInt = (n) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    let code = 'K7M4QX';
    for (let i = 0; i < 3; i++) {
      const r = await rotateRoomCode(t.db, { ownerId: 'ana', random, now: T0 + i });
      if (!r.ok) throw new Error('refused');
      expect(isRoomCode(r.room.code) && !roomCodeDenied(r.room.code)).toBe(true);
      expect(r.room.code).not.toBe(code);
      code = r.room.code;
    }
  });
});

describe('S40 the tagline and the visibility in the database (A2)', () => {
  it('each of the 6 and none are kept; no room: null', async () => {
    const roomId = (await ensureRoom(t.db, 'ana', { random: scripted('K7M4QX'), now: T0 })).room.id;
    const taglines = [
      'everyoneWelcome',
      'serious',
      'forFun',
      'beginners',
      'fastOnly',
      'quiet',
      null,
    ] as const;
    for (const tagline of taglines) {
      expect((await setRoomTagline(t.db, 'ana', tagline, T0 + HOUR))?.tagline).toBe(tagline);
      expect((await roomById(t.db, roomId))?.tagline).toBe(tagline);
    }
    expect(await setRoomTagline(t.db, 'ben', 'quiet', T0)).toBeNull();
  });

  it('the visibility: from what it was; the same again writes nothing', async () => {
    const roomId = (await ensureRoom(t.db, 'ana', { random: scripted('K7M4QX'), now: T0 })).room.id;
    await t.db.update(rooms).set({ visibility: 'public' }).where(eq(rooms.id, roomId));
    expect(await setRoomVisibility(t.db, roomId, 'private', T0 + HOUR)).toEqual({
      from: 'public',
      ownerId: 'ana',
      changed: true,
    });
    expect(await roomById(t.db, roomId)).toMatchObject({
      visibility: 'private',
      updatedAt: new Date(T0 + HOUR),
    });
    expect(await setRoomVisibility(t.db, roomId, 'private', T0 + 2 * HOUR)).toEqual({
      from: 'private',
      ownerId: 'ana',
      changed: false,
    });
    expect((await roomById(t.db, roomId))?.updatedAt).toEqual(new Date(T0 + HOUR));
    expect(await setRoomVisibility(t.db, 'c0ffee00-0000-4000-8000-00000000000f', 'private', T0)).toBeNull();
  });
});
