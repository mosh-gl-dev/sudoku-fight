import { ROOM_LANGUAGES, ROOM_RULES } from '@sudoku-fight/protocol';

import { PAGE_LANGUAGES } from '../legal/languages';
import { fakeClock } from '../testing';
import { ListJoinCounter } from './limits';
import { type RoomsPublicSwitchRecord, RoomsPublicSwitch, type RoomsPublicSwitchStore } from './publicSwitch';
import { ServerSampler } from './sampler';
import { activeSanction, autoBlockEnd, isSanctionActive, sanctionEnd } from './sanctions';
import { countsAsStrike, liveStrikes, shouldAutoBlock } from './strikes';

/**
 * Phase B (stage 20) rules without a database: the strikes of [R52] and the sanctions [S50], the rooms joined
 * from the list in an hour (8.7), the switch `rooms.public` (DEC-3, DEC-5) [S60], and the server's samples [S60].
 */

const DAY = 86_400_000;
const HOUR = 3_600_000;

describe('[S50] the automatic public-rooms block (13.3) [R52]', () => {
  const rule = ROOM_RULES.autoPublicBlock;

  it('only a guest who came from the list counts', () => {
    expect(countsAsStrike('list')).toBe(true);
    expect(countsAsStrike('code')).toBe(false);
  });

  it('3 different owners within 7 days block for 7 days; the same owner twice is one', () => {
    const now = 10 * DAY;
    expect(shouldAutoBlock([{ ownerId: 'a', at: now }], now, false)).toBe(false);
    expect(
      shouldAutoBlock(
        [
          { ownerId: 'a', at: now },
          { ownerId: 'b', at: now - DAY },
        ],
        now,
        false,
      ),
    ).toBe(false);
    const three = [
      { ownerId: 'a', at: now },
      { ownerId: 'b', at: now - DAY },
      { ownerId: 'c', at: now - 6 * DAY },
    ];
    expect(shouldAutoBlock(three, now, false)).toBe(true);
    expect(autoBlockEnd(now)).toBe(now + rule.holdMs);
    expect(rule).toEqual({ owners: 3, windowMs: 7 * DAY, holdMs: 7 * DAY });
  });

  it('a strike older than 7 days counts for nothing (and goes with the next write)', () => {
    const now = 20 * DAY;
    const strikes = [
      { ownerId: 'a', at: now },
      { ownerId: 'b', at: now - DAY },
      { ownerId: 'c', at: now - 8 * DAY },
    ];
    expect(shouldAutoBlock(strikes, now, false)).toBe(false);
    expect(liveStrikes(strikes, now)).toEqual({ live: strikes.slice(0, 2), stale: [strikes[2]] });
  });

  it('an active block is not made twice', () => {
    const now = DAY;
    const three = ['a', 'b', 'c'].map((ownerId) => ({ ownerId, at: now }));
    expect(shouldAutoBlock(three, now, true)).toBe(false);
  });

  it('a sanction: in force until its end or its lift; permanent wins; expiry by the clock', () => {
    expect(isSanctionActive({ until: null, liftedAt: null }, 5)).toBe(true);
    expect(isSanctionActive({ until: 10, liftedAt: null }, 9)).toBe(true);
    expect(isSanctionActive({ until: 10, liftedAt: null }, 10)).toBe(false);
    expect(isSanctionActive({ until: null, liftedAt: 3 }, 5)).toBe(false);
    const rows = [
      { id: 'short', until: 20, liftedAt: null },
      { id: 'forever', until: null, liftedAt: null },
      { id: 'lifted', until: null, liftedAt: 1 },
    ];
    expect(activeSanction(rows, 5)?.id).toBe('forever');
    expect(activeSanction(rows.slice(0, 1), 5)?.id).toBe('short');
    expect(activeSanction(rows.slice(0, 1), 25)).toBeNull();
    expect(sanctionEnd(100, null)).toBeNull();
    expect(sanctionEnd(100, DAY)).toBe(100 + DAY);
  });
});

describe('the rooms joined from the list in an hour (8.7): 12 different, a room again is free', () => {
  it('counts different rooms in a rolling hour', () => {
    const clock = fakeClock();
    const c = new ListJoinCounter(clock.now, { limit: 3, windowMs: HOUR });
    for (const room of ['r1', 'r2', 'r3']) {
      expect(c.allows('ana', room)).toBe(true);
      c.record('ana', room);
    }
    expect(c.allows('ana', 'r4')).toBe(false);
    // A room already joined in the hour: always.
    expect(c.allows('ana', 'r2')).toBe(true);
    // Another account: its own count.
    expect(c.allows('ben', 'r4')).toBe(true);
    expect(c.retryAfterMs('ana')).toBe(HOUR);
    clock.advance(HOUR);
    expect(c.allows('ana', 'r4')).toBe(true);
    expect(c.retryAfterMs('ana')).toBe(0);
  });

  it('the default is ROOM_RULES.listJoinsPerHour', () => {
    const clock = fakeClock();
    const c = new ListJoinCounter(clock.now);
    for (let i = 0; i < ROOM_RULES.listJoinsPerHour; i++) c.record('ana', `r${i}`);
    expect(c.allows('ana', 'r-new')).toBe(false);
  });
});

/** A switch store in memory. */
function memoryStore(initial: RoomsPublicSwitchRecord | null = null) {
  let record = initial;
  let fail = false;
  const store: RoomsPublicSwitchStore & { failNext(): void; record(): RoomsPublicSwitchRecord | null } = {
    read: () => (fail ? Promise.reject(new Error('down')) : Promise.resolve(record)),
    write: (r) => {
      record = r;
      return Promise.resolve();
    },
    failNext: () => {
      fail = true;
    },
    record: () => record,
  };
  return store;
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe("[S60] the switch `rooms.public` (DEC-3): the default, the admin's row, at once, no restart", () => {
  it('no row: ROOMS_PUBLIC_DEFAULT; set() takes effect at once and tells the listeners once', async () => {
    const clock = fakeClock();
    const store = memoryStore();
    const errors: string[] = [];
    const sw = new RoomsPublicSwitch({
      defaultOn: false,
      store,
      now: clock.now,
      log: { error: (m) => errors.push(m) },
    });
    const heard: boolean[] = [];
    sw.onChange((on) => heard.push(on));
    expect(sw.isOn()).toBe(false);
    expect(await sw.state()).toEqual({ on: false, defaultOn: false, updatedAt: null, updatedBy: null });
    expect(await sw.set(true, 'moshe@example.com')).toMatchObject({
      on: true,
      updatedBy: 'moshe@example.com',
    });
    expect(sw.isOn()).toBe(true);
    expect(store.record()).toMatchObject({ enabled: true });
    await sw.set(true, 'again');
    expect(heard).toEqual([true]);
    expect(
      new RoomsPublicSwitch({
        defaultOn: true,
        store: memoryStore(),
        now: clock.now,
        log: { error: () => {} },
      }).isOn(),
    ).toBe(true);
    expect(errors).toEqual([]);
  });

  it('a change made elsewhere shows after the TTL, and the listeners hear it; a failed read keeps the last value', async () => {
    const clock = fakeClock();
    const store = memoryStore({ enabled: true, updatedAt: 1, updatedBy: null });
    const errors: string[] = [];
    const sw = new RoomsPublicSwitch({
      defaultOn: false,
      store,
      now: clock.now,
      log: { error: (m) => errors.push(m) },
    });
    const heard: boolean[] = [];
    sw.onChange((on) => heard.push(on));
    await sw.state();
    expect(sw.isOn()).toBe(true);
    expect(heard).toEqual([true]);
    // Another machine turns it off.
    await store.write({ enabled: false, updatedAt: 2, updatedBy: 'x' });
    expect(sw.isOn()).toBe(true);
    clock.advance(2000);
    sw.isOn();
    await flush();
    expect(sw.isOn()).toBe(false);
    expect(heard).toEqual([true, false]);
    store.failNext();
    clock.advance(2000);
    sw.isOn();
    await flush();
    expect(sw.isOn()).toBe(false);
    expect(errors).toHaveLength(1);
  });
});

describe("[S60] the server's samples (18.2, DEC-35): every period, a failed write logged, stopped on shutdown", () => {
  it('writes one per period with the counts of now, and stops', async () => {
    const clock = fakeClock();
    const timers: (() => void)[] = [];
    const written: unknown[] = [];
    const errors: string[] = [];
    let failing = false;
    const sampler = new ServerSampler({
      now: clock.now,
      scheduler: {
        setTimeout: (fn) => {
          timers.push(fn);
          return timers.length;
        },
        clearTimeout: () => undefined,
      },
      read: () => ({ connections: 7, roomMembers: 3, publicRooms: 1, privateSessions2plus: 1, queue: 2 }),
      write: (s) => {
        if (failing) return Promise.reject(new Error('db down'));
        written.push(s);
        return Promise.resolve();
      },
      log: { error: (m) => errors.push(m) },
    });
    sampler.start();
    expect(timers).toHaveLength(1);
    timers.shift()!();
    await flush();
    expect(written).toEqual([
      { at: clock.now(), connections: 7, roomMembers: 3, publicRooms: 1, privateSessions2plus: 1, queue: 2 },
    ]);
    // The next one is scheduled after the write.
    expect(timers).toHaveLength(1);
    failing = true;
    timers.shift()!();
    await flush();
    expect(errors).toEqual(['[rooms] the server sample could not be written']);
    await sampler.stop();
    const left = timers.splice(0);
    for (const fn of left) fn();
    await flush();
    expect(written).toHaveLength(1);
  });
});

describe("the languages of a room are the pages' (the app's 19, in its order)", () => {
  it("ROOM_LANGUAGES equals the legal pages' PAGE_LANGUAGES", () => {
    expect([...ROOM_LANGUAGES]).toEqual([...PAGE_LANGUAGES]);
  });
});
