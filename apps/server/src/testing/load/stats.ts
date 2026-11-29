/**
 * The load test of the public rooms (rooms spec §16.7; stage 20, A5; scripts/load-rooms.ts), as pure numbers: the
 * percentiles of what was measured, and the verdict against the written bar (16.7 "as built"). No clock, no
 * network: the script feeds them [S63].
 */

export interface Latency {
  n: number;
  p50: number | null;
  p95: number | null;
  max: number | null;
}

/** The p-th percentile (0–100) of `values` by the nearest rank; null for none. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((Math.min(100, Math.max(0, p)) / 100) * sorted.length);
  return sorted[Math.max(0, rank - 1)]!;
}

export function latencyOf(values: readonly number[]): Latency {
  const round = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
  return {
    n: values.length,
    p50: round(percentile(values, 50)),
    p95: round(percentile(values, 95)),
    max: round(values.length === 0 ? null : Math.max(...values)),
  };
}

/** The bar a run must pass (16.7, as built in stage 20). */
export interface LoadBar {
  /**
   * How much the server's own memory grew under the load: its RSS less its ArrayBuffers, the highest sample less
   * the idle one (the first, before anyone came). A local run keeps its PGlite database in the process, and every
   * game written grows it in a WebAssembly memory (an ArrayBuffer); production's Postgres is outside the server,
   * so that part is reported, not judged. 500 MB leaves 200 MB for an idle production server under the 700 MB line
   * (16.7, DEC-33: 1 GB with soft and hard limits).
   */
  maxGrowthMb: number;
  /** GET /v1/rooms/public, as the pollers timed it. */
  listP95Ms: number;
  /** An owner's command until the room's answer (stillHere → roomState), locally. */
  roomRttP95Ms: number;
}

export const DEFAULT_LOAD_BAR: LoadBar = { maxGrowthMb: 500, listP95Ms: 250, roomRttP95Ms: 100 };

/** What a run measured. */
export interface LoadResult {
  /** The highest RSS seen, the database's memory included (null: /dev/metrics was never read). */
  maxRssMb: number | null;
  /** The idle server's RSS (the first sample), raw. */
  idleRssMb: number | null;
  /** The highest ArrayBuffers seen (the in-process database's growth shows here). */
  maxArrayBuffersMb: number | null;
  /** RSS less ArrayBuffers: idle, at its highest, and the growth between (null: never read). */
  serverIdleMb: number | null;
  serverPeakMb: number | null;
  growthMb: number | null;
  list: Latency;
  roomRtt: Latency;
  /** Ranked players refused or broken (an error outcome, a refused search). */
  rankedFailures: number;
  /** roomsBusy answers to the owners of the first `rooms` (inside the budget) and to the extra ones. */
  busyInside: number;
  busyBeyond: number;
  /** The rooms' connections never went over the budget (the highest seen, and the budget). */
  maxRoomConnections: number;
  budget: number;
  /** Answers of the server that were errors (5xx other than roomsBusy and notAvailable, a broken answer). */
  serverErrors: number;
  /** Games played in rooms, and ranked games, in the run. */
  roomGames: number;
  rankedGames: number;
}

/** Pass or fail, and why. */
export function verdictOf(
  r: LoadResult,
  bar: LoadBar = DEFAULT_LOAD_BAR,
): { pass: boolean; failures: string[] } {
  const failures: string[] = [];
  if (r.growthMb === null) failures.push('no memory sample');
  else if (r.growthMb >= bar.maxGrowthMb)
    failures.push(`memory grew ${r.growthMb} MB ≥ ${bar.maxGrowthMb} MB`);
  if (r.list.p95 === null) failures.push('no list request was timed');
  else if (r.list.p95 >= bar.listP95Ms) failures.push(`list p95 ${r.list.p95} ms ≥ ${bar.listP95Ms} ms`);
  if (r.roomRtt.p95 === null) failures.push('no room round trip was timed');
  else if (r.roomRtt.p95 >= bar.roomRttP95Ms)
    failures.push(`room RTT p95 ${r.roomRtt.p95} ms ≥ ${bar.roomRttP95Ms} ms`);
  if (r.rankedFailures > 0) failures.push(`${r.rankedFailures} ranked players refused or broken`);
  if (r.busyInside > 0) failures.push(`${r.busyInside} roomsBusy inside the budget`);
  if (r.maxRoomConnections > r.budget)
    failures.push(`room connections ${r.maxRoomConnections} over the budget ${r.budget}`);
  if (r.serverErrors > 0) failures.push(`${r.serverErrors} server errors`);
  if (r.roomGames === 0) failures.push('no game was played in a room');
  return { pass: failures.length === 0, failures };
}
