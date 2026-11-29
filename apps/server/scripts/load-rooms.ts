/**
 * The load test of the public rooms (rooms spec §16.7 [R45]; work plan stage 20; plan A5): rooms, the ranked queue
 * and the Rooms tab's list together, against a local server (scripts/load-server.ts; never staging, never
 * production):
 *
 *   npm run load-rooms -w @sudoku-fight/server -- --rooms 100 --queue 60 --pollers 100 --minutes 10
 *
 * The mix (src/testing/load/plan.ts): `rooms` owners keep a public room going (fast; they sit out and start a game
 * whenever 2 lamps are lit), each with 3 guests (half from the list, half by its code) who play a game and come
 * back for the next; `queue` ranked players search fast-2p game after game; `pollers` read the list every 10 s
 * with random filters and search by a name every 30 s; and after 60% of the run `extra` owners more, past the
 * connection budget, who should get `roomsBusy`. It reads /dev/metrics every 5 s (the server's RSS and the rooms'
 * connections), and prints the numbers and the verdict against the bar of 16.7 (src/testing/load/stats.ts) as one
 * JSON line at the end; the exit code is 0 when it passed.
 */
import { randomInt } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';

import { FakeClient, type FakeClientSummary } from '../src/testing/fakeClient';
import { ensureAccount, type LoadHttp, LoadOwner, LoadPoller, loadToken } from '../src/testing/load/actors';
import { type LoadActor, loadPlanOf, parseLoadArgs } from '../src/testing/load/plan';
import { latencyOf, type LoadResult, verdictOf } from '../src/testing/load/stats';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const o = parseLoadArgs(process.argv.slice(2));
  const origin = new URL(o.url).origin;
  const http: LoadHttp = { origin, wsUrl: origin.replace(/^http/, 'ws') };
  const plan = loadPlanOf(o);
  // This process's own event loop: the guests, owners and pollers time everything here, so a stall of ours shows
  // as the server's latency. Reported with the numbers.
  const clientLoop = monitorEventLoopDelay({ resolution: 20 });
  clientLoop.enable();
  let clientLoopMaxMs = 0;
  let serverLoopMaxMs = 0;
  const serverLoopP99: number[] = [];
  const endAt = Date.now() + o.minutes * 60_000;
  const log = (line: string) => console.log(`[load ${new Date().toISOString().slice(11, 19)}] ${line}`);
  log(`${plan.length} actors against ${origin} for ${o.minutes} min`);

  // Every account first (registration is not what is measured), 20 at a time.
  for (let i = 0; i < plan.length; i += 20)
    await Promise.all(plan.slice(i, i + 20).map((a) => ensureAccount(http, a.uid, a.name)));
  log('accounts ready');

  const listMs: number[] = [];
  const searchMs: number[] = [];
  const rttMs: number[] = [];
  const statuses: Record<string, number> = {};
  let serverErrors = 0;
  let rankedFailures = 0;
  let busyInside = 0;
  let busyBeyond = 0;
  let maxRss: number | null = null;
  let idleRss: number | null = null;
  let maxBuffers: number | null = null;
  let serverIdle: number | null = null;
  let serverPeak: number | null = null;
  let firstMemory: unknown = null;
  let maxRoomConnections = 0;
  let budget = 0;
  let startsAsked = 0;
  const guestOutcomes: Record<string, number> = {};
  const rankedOutcomes: Record<string, number> = {};
  const count = (bag: Record<string, number>, key: string) => {
    bag[key] = (bag[key] ?? 0) + 1;
  };
  const owners = new Map<number, LoadOwner>();
  const pollers: LoadPoller[] = [];
  const running = new Set<Promise<unknown>>();
  const track = (p: Promise<unknown>) => {
    running.add(p);
    void p.finally(() => running.delete(p));
  };

  // The server's numbers every 5 s (the first one now, before anyone comes: the idle server).
  let lastMetrics: Record<string, unknown> | null = null;
  const sample = () => {
    return fetch(`${origin}/dev/metrics`)
      .then((r) => r.json() as Promise<Record<string, unknown>>)
      .then((m) => {
        lastMetrics = m;
        const ev = m.eventLoop as { p99Ms?: number; maxMs?: number } | undefined;
        if (typeof ev?.maxMs === 'number') serverLoopMaxMs = Math.max(serverLoopMaxMs, ev.maxMs);
        if (typeof ev?.p99Ms === 'number') serverLoopP99.push(ev.p99Ms);
        const mem = m.memory as { rssMb?: number; arrayBuffersMb?: number } | undefined;
        firstMemory ??= mem ?? null;
        if (typeof mem?.rssMb === 'number') {
          const buffers = mem.arrayBuffersMb ?? 0;
          idleRss ??= mem.rssMb;
          serverIdle ??= mem.rssMb - buffers;
          maxRss = Math.max(maxRss ?? 0, mem.rssMb);
          maxBuffers = Math.max(maxBuffers ?? 0, buffers);
          serverPeak = Math.max(serverPeak ?? 0, mem.rssMb - buffers);
        }
        const c = (m.rooms as { connections?: { used: number; budget: number } } | null)?.connections;
        if (c) {
          maxRoomConnections = Math.max(maxRoomConnections, c.used);
          budget = c.budget;
        }
      })
      .catch(() => undefined);
  };
  await sample();
  const sampler = setInterval(() => void sample(), 5000);

  const guestLoop = async (a: LoadActor): Promise<void> => {
    while (Date.now() < endAt) {
      try {
        const owner = owners.get(a.room!);
        const code = a.role === 'codeGuest' && owner !== undefined ? await owner.code() : undefined;
        const client = await FakeClient.connect({
          url: http.wsUrl,
          name: a.name,
          id: a.uid,
          ...(code !== undefined ? { room: code } : { publicJoin: { type: o.gameType } }),
          account: { token: loadToken(a.uid) },
          thinkScale: o.thinkScale,
          pingEveryMs: 0,
          react: false,
        });
        const s: FakeClientSummary = await client.done;
        count(guestOutcomes, s.outcome);
      } catch (error) {
        const text = String((error as Error).message ?? error);
        const code = /: (\d{3}) (\w+)/.exec(text);
        count(guestOutcomes, code ? code[2]! : text.slice(0, 40));
        if (
          code &&
          Number(code[1]) >= 500 &&
          !['roomsBusy', 'notAvailable', 'unavailable'].includes(code[2]!)
        )
          serverErrors++;
        await sleep(2000 + randomInt(2000));
      }
    }
  };

  const queueLoop = async (a: LoadActor): Promise<void> => {
    while (Date.now() < endAt) {
      try {
        const client = await FakeClient.connect({
          url: http.wsUrl,
          name: a.name,
          id: a.uid,
          queue: { queueKey: 'fast-2p', token: loadToken(a.uid), keepSearching: true },
          thinkScale: o.thinkScale,
          pingEveryMs: 0,
          react: false,
        });
        const s = await client.done;
        count(rankedOutcomes, s.outcome);
        if (s.outcome === 'error') rankedFailures++;
      } catch (error) {
        count(rankedOutcomes, String((error as Error).message ?? error).slice(0, 40));
        rankedFailures++;
        await sleep(2000);
      }
    }
  };

  const ownerStart = async (a: LoadActor): Promise<void> => {
    const owner = new LoadOwner(http, a.uid, o.gameType, {
      rtt: (ms) => rttMs.push(ms),
      gameStarted: () => startsAsked++,
      refused: (code) => count(statuses, `owner:${code}`),
      log,
    });
    const r = await owner.open().catch((e: unknown) => `error ${String(e)}`);
    if (r === 'roomsBusy') {
      if (a.role === 'owner') busyInside++;
      else busyBeyond++;
      return;
    }
    if (r !== 'ok') {
      count(statuses, `ownerOpen:${r}`);
      return;
    }
    owners.set(a.room!, owner);
  };

  // Everyone at their time.
  const t0 = Date.now();
  for (const a of [...plan].sort((x, y) => x.startMs - y.startMs)) {
    const wait = t0 + a.startMs - Date.now();
    if (wait > 0) await sleep(wait);
    if (Date.now() >= endAt) break;
    switch (a.role) {
      case 'owner':
      case 'extraOwner':
        track(ownerStart(a));
        break;
      case 'codeGuest':
      case 'listGuest':
        track(guestLoop(a));
        break;
      case 'queue':
        track(queueLoop(a));
        break;
      case 'poller': {
        const p = new LoadPoller(http, a.uid, o.run, (n) => randomInt(n), {
          list: (ms, status) => {
            count(statuses, `list:${status}`);
            if (status === 200) listMs.push(ms);
            else if (status >= 500) serverErrors++;
          },
          search: (ms, status) => {
            count(statuses, `search:${status}`);
            if (status === 200) searchMs.push(ms);
            else if (status >= 500) serverErrors++;
          },
        });
        pollers.push(p);
        p.start();
        break;
      }
    }
  }
  log('everyone started');
  while (Date.now() < endAt) {
    await sleep(15_000);
    clientLoopMaxMs = Math.max(clientLoopMaxMs, clientLoop.max / 1e6);
    const clientP99 = Math.round(clientLoop.percentile(99) / 1e5) / 10;
    clientLoop.reset();
    const m = lastMetrics as {
      rooms?: { connections?: unknown; open?: number; publicOpen?: number } | null;
    } | null;
    log(
      `rss ${String(maxRss)} MB max (idle ${String(idleRss)}; server ${String(serverIdle)}→${String(serverPeak)}) · rooms ${JSON.stringify(m?.rooms?.connections ?? null)} · ` +
        `open ${String(m?.rooms?.open ?? '?')} public ${String(m?.rooms?.publicOpen ?? '?')} · ` +
        `list p95 ${String(latencyOf(listMs).p95)} ms · rtt p95 ${String(latencyOf(rttMs).p95)} ms · ` +
        `loop p99 client ${clientP99} ms, server ${String(serverLoopP99.at(-1))} ms`,
    );
  }

  // The end: the numbers of the server, then everyone out.
  for (const p of pollers) p.stop();
  const finalMetrics = await fetch(`${origin}/dev/metrics`)
    .then((r) => r.json() as Promise<Record<string, unknown>>)
    .catch(() => null);
  clearInterval(sampler);
  await Promise.all([...owners.values()].map((ow) => ow.stop()));
  await Promise.race([Promise.allSettled([...running]), sleep(60_000)]);

  const rooms = finalMetrics?.rooms as { games?: number } | null | undefined;
  const games = finalMetrics?.games as { started?: number } | null | undefined;
  const result: LoadResult = {
    maxRssMb: maxRss,
    idleRssMb: idleRss,
    maxArrayBuffersMb: maxBuffers,
    serverIdleMb: serverIdle,
    serverPeakMb: serverPeak,
    growthMb: serverPeak === null || serverIdle === null ? null : serverPeak - serverIdle,
    list: latencyOf(listMs),
    roomRtt: latencyOf(rttMs),
    rankedFailures,
    busyInside,
    busyBeyond,
    maxRoomConnections,
    budget,
    serverErrors,
    roomGames: rooms?.games ?? 0,
    rankedGames: Math.max(0, (games?.started ?? 0) - (rooms?.games ?? 0)),
  };
  const verdict = verdictOf(result);
  console.log(
    JSON.stringify({
      options: o,
      result,
      search: latencyOf(searchMs),
      startsAsked,
      firstMemory,
      eventLoop: {
        clientMaxMs: Math.round(clientLoopMaxMs),
        serverMaxMs: serverLoopMaxMs,
        serverP99: latencyOf(serverLoopP99),
      },
      statuses,
      guestOutcomes,
      rankedOutcomes,
      server: finalMetrics,
      verdict,
    }),
  );
  log(verdict.pass ? 'PASS' : `FAIL: ${verdict.failures.join('; ')}`);
  process.exit(verdict.pass ? 0 : 1);
}

void main().catch((error: unknown) => {
  console.error('[load] failed', error);
  process.exit(2);
});
