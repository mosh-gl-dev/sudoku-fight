import type { Scheduler } from '@sudoku-fight/engine';

import type { ServerSample } from './publicStore';

/**
 * The server's own counts every few minutes (rooms spec §18.2; DEC-35; phase B, stage 20): connected sockets, people
 * in rooms, public rooms, private sessions with 2+ members, and the ranked queue, written to server_samples (the
 * R49 yardstick of §10.6 and the rows of §18.2 are computed from them on the admin site). The clock and the timer
 * are injected; a failed write is logged and the next one comes as usual; stop() on shutdown.
 */

/** How often (ms): every 5 minutes. */
export const SAMPLE_EVERY_MS = 5 * 60_000;

export interface SamplerDeps {
  now: () => number;
  scheduler: Pick<Scheduler, 'setTimeout' | 'clearTimeout'>;
  /** The counts now (RoomsService.sample, and the queue). */
  read: () => Omit<ServerSample, 'at'>;
  write: (sample: ServerSample) => Promise<void>;
  log: { error(message: string, error?: unknown): void };
  everyMs?: number;
}

export class ServerSampler {
  private timer: unknown = null;
  private stopped = false;
  private writing: Promise<void> | null = null;

  constructor(private readonly deps: SamplerDeps) {}

  /** The first sample after one period, then one every period. */
  start(): void {
    this.stopped = false;
    this.schedule();
  }

  /** No more samples; resolves when a write under way is done. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer !== null) this.deps.scheduler.clearTimeout(this.timer);
    this.timer = null;
    await this.writing;
  }

  /** One sample now (the timer's, and tests'). */
  async sampleNow(): Promise<void> {
    const sample: ServerSample = { at: this.deps.now(), ...this.deps.read() };
    try {
      await this.deps.write(sample);
    } catch (error) {
      this.deps.log.error('[rooms] the server sample could not be written', error);
    }
  }

  private schedule(): void {
    if (this.stopped) return;
    this.timer = this.deps.scheduler.setTimeout(() => {
      this.timer = null;
      if (this.stopped) return;
      this.writing = this.sampleNow().finally(() => {
        this.writing = null;
        this.schedule();
      });
    }, this.deps.everyMs ?? SAMPLE_EVERY_MS);
  }
}
