import { DEFAULT_LOAD_BAR, latencyOf, type LoadResult, percentile, verdictOf } from './stats';
import { DEFAULT_LOAD_OPTIONS, loadPlanOf, parseLoadArgs } from './plan';

/** [S63] The load test's pure parts (rooms spec 16.7; stage 20, A5): the mix, the options, the numbers, the bar. */

describe('[S63] the plan of a run', () => {
  it('the default mix: 100 owners with 3 guests each (half by list, half by code), 60 ranked, 100 pollers, 10 extra', () => {
    const plan = loadPlanOf(DEFAULT_LOAD_OPTIONS);
    const count = (role: string) => plan.filter((a) => a.role === role).length;
    expect([
      count('owner'),
      count('codeGuest'),
      count('listGuest'),
      count('queue'),
      count('poller'),
      count('extraOwner'),
    ]).toEqual([100, 200, 100, 60, 100, 10]);
    // Every account its own, a valid name (3–16).
    expect(new Set(plan.map((a) => a.uid)).size).toBe(plan.length);
    for (const a of plan) expect(a.name).toMatch(/^[A-Za-z0-9]{3,16}$/);
    // A guest starts after its owner; the extra owners after 60% of the run.
    for (const g of plan.filter((a) => a.role === 'codeGuest' || a.role === 'listGuest')) {
      const owner = plan.find((a) => a.role === 'owner' && a.room === g.room)!;
      expect(g.startMs).toBeGreaterThan(owner.startMs);
    }
    expect(Math.min(...plan.filter((a) => a.role === 'extraOwner').map((a) => a.startMs))).toBe(360_000);
  });

  it('options from the command line over the defaults; nonsense refused', () => {
    expect(
      parseLoadArgs(['--rooms', '5', '--minutes', '1', '--run', 'T', '--url', 'http://x:1']),
    ).toMatchObject({
      rooms: 5,
      minutes: 1,
      run: 'T',
      url: 'http://x:1',
      queue: 60,
    });
    expect(() => parseLoadArgs(['--rooms'])).toThrow();
    expect(() => parseLoadArgs(['--bogus', '1'])).toThrow();
    expect(() => parseLoadArgs(['--rooms', 'many'])).toThrow();
    expect(() => parseLoadArgs(['--guests', '4'])).toThrow();
    expect(() => parseLoadArgs(['--run', 'a-1'])).toThrow();
  });
});

describe('[S63] the numbers and the bar', () => {
  it('percentiles by the nearest rank', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect([percentile(values, 50), percentile(values, 95), percentile(values, 100)]).toEqual([50, 95, 100]);
    expect(percentile([], 95)).toBeNull();
    expect(latencyOf([3, 1, 2])).toEqual({ n: 3, p50: 2, p95: 3, max: 3 });
  });

  const good: LoadResult = {
    maxRssMb: 900,
    idleRssMb: 580,
    maxArrayBuffersMb: 400,
    serverIdleMb: 420,
    serverPeakMb: 540,
    growthMb: 120,
    list: latencyOf([10, 20, 30]),
    roomRtt: latencyOf([2, 3, 4]),
    rankedFailures: 0,
    busyInside: 0,
    busyBeyond: 7,
    maxRoomConnections: 800,
    budget: 800,
    serverErrors: 0,
    roomGames: 50,
    rankedGames: 40,
  };

  it('passes the bar of 16.7; each line of it fails alone', () => {
    expect(verdictOf(good)).toEqual({ pass: true, failures: [] });
    expect(DEFAULT_LOAD_BAR).toEqual({ maxGrowthMb: 500, listP95Ms: 250, roomRttP95Ms: 100 });
    const fails = (o: Partial<LoadResult>) => verdictOf({ ...good, ...o }).failures;
    expect(fails({ growthMb: 500 })).toEqual(['memory grew 500 MB ≥ 500 MB']);
    expect(fails({ growthMb: null })).toEqual(['no memory sample']);
    // The raw RSS (with the in-process database) is reported, not judged: its growth is.
    expect(fails({ maxRssMb: 1500 })).toEqual([]);
    expect(fails({ list: latencyOf([300]) })).toEqual(['list p95 300 ms ≥ 250 ms']);
    expect(fails({ roomRtt: latencyOf([]) })).toEqual(['no room round trip was timed']);
    expect(fails({ rankedFailures: 1 })).toEqual(['1 ranked players refused or broken']);
    expect(fails({ busyInside: 2 })).toEqual(['2 roomsBusy inside the budget']);
    expect(fails({ maxRoomConnections: 802 })).toEqual(['room connections 802 over the budget 800']);
    expect(fails({ serverErrors: 3 })).toEqual(['3 server errors']);
    expect(fails({ roomGames: 0 })).toEqual(['no game was played in a room']);
  });
});
