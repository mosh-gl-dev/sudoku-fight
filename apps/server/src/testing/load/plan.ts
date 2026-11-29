import type { GameType } from '@sudoku-fight/engine';

/**
 * Who takes part in the load test of the public rooms (rooms spec §16.7; stage 20, A5; scripts/load-rooms.ts), and
 * when they start: pure, so the mix is tested [S63].
 *
 * - `rooms` owners open their room, make it public (fast), sit out, and start a game whenever 2 lamps are lit;
 *   each has `guestsPerRoom` guests, half from the list and half by the room's code, who play one game and come
 *   back for the next, until the end.
 * - `queue` ranked players search fast-2p and play, game after game.
 * - `pollers` read the list every 10 s with random filters, and search by a name every 30 s.
 * - `extra` owners more, after `extraAfterShare` of the run: past the connection budget, they should be refused
 *   `roomsBusy` (and nobody before them).
 * The starts are spread over `rampMs`, so the server is not hit by everyone in the same millisecond.
 */

export interface LoadOptions {
  url: string;
  rooms: number;
  guestsPerRoom: number;
  queue: number;
  pollers: number;
  extra: number;
  minutes: number;
  rampMs: number;
  extraAfterShare: number;
  gameType: GameType;
  /** The fake players' think time multiplier (FakeClient thinkScale). */
  thinkScale: number;
  /** A prefix of every account's dev uid and name, so two runs never share accounts. */
  run: string;
}

export const DEFAULT_LOAD_OPTIONS: LoadOptions = {
  url: 'http://localhost:2567',
  rooms: 100,
  guestsPerRoom: 3,
  queue: 60,
  pollers: 100,
  extra: 10,
  minutes: 10,
  rampMs: 60_000,
  extraAfterShare: 0.6,
  gameType: 'fast',
  thinkScale: 0.05,
  run: 'L',
};

export type LoadRole = 'owner' | 'extraOwner' | 'listGuest' | 'codeGuest' | 'queue' | 'poller';

export interface LoadActor {
  role: LoadRole;
  /** 0-based within its role. */
  index: number;
  /** The dev uid (and the display name, 3–16 characters). */
  uid: string;
  name: string;
  /** The owner whose room a guest belongs to (code guests join it by its code); null for the others. */
  room: number | null;
  /** When it starts, from the run's start (ms). */
  startMs: number;
}

const pad = (n: number, width: number) => String(n).padStart(width, '0');

/** Every actor of a run, with its start. */
export function loadPlanOf(o: LoadOptions): LoadActor[] {
  const actors: LoadActor[] = [];
  const spread = (i: number, of: number) => (of <= 1 ? 0 : Math.round((o.rampMs * i) / of));
  const actor = (role: LoadRole, tag: string, index: number, room: number | null, startMs: number) => {
    const uid = `${o.run}${tag}${pad(index, 4)}`;
    actors.push({ role, index, uid, name: uid.slice(0, 16), room, startMs });
  };
  for (let i = 0; i < o.rooms; i++) actor('owner', 'o', i, i, spread(i, o.rooms));
  // The guests come after their owner's room is up (a little after the owners' ramp).
  for (let i = 0; i < o.rooms; i++)
    for (let g = 0; g < o.guestsPerRoom; g++) {
      const index = i * o.guestsPerRoom + g;
      const role: LoadRole = g % 2 === 0 ? 'codeGuest' : 'listGuest';
      actor(role, role === 'codeGuest' ? 'c' : 'l', index, i, spread(i, o.rooms) + 5000 + g * 500);
    }
  for (let i = 0; i < o.queue; i++) actor('queue', 'q', i, null, spread(i, o.queue));
  for (let i = 0; i < o.pollers; i++) actor('poller', 'p', i, null, spread(i, o.pollers));
  const extraAt = Math.round(o.minutes * 60_000 * o.extraAfterShare);
  for (let i = 0; i < o.extra; i++) actor('extraOwner', 'x', i, o.rooms + i, extraAt + i * 200);
  return actors;
}

/** `--rooms 100 --queue 60 …` over the defaults; an unknown flag or a bad number throws. */
export function parseLoadArgs(
  argv: readonly string[],
  base: LoadOptions = DEFAULT_LOAD_OPTIONS,
): LoadOptions {
  const o: LoadOptions = { ...base };
  const numbers = [
    'rooms',
    'guestsPerRoom',
    'queue',
    'pollers',
    'extra',
    'minutes',
    'rampMs',
    'thinkScale',
  ] as const;
  const flags: Record<string, keyof LoadOptions> = {
    '--url': 'url',
    '--rooms': 'rooms',
    '--guests': 'guestsPerRoom',
    '--queue': 'queue',
    '--pollers': 'pollers',
    '--extra': 'extra',
    '--minutes': 'minutes',
    '--ramp-ms': 'rampMs',
    '--think': 'thinkScale',
    '--run': 'run',
  };
  for (let i = 0; i < argv.length; i += 2) {
    const key = flags[argv[i]!];
    const value = argv[i + 1];
    if (key === undefined || value === undefined) throw new Error(`unknown or incomplete option: ${argv[i]}`);
    if ((numbers as readonly string[]).includes(key)) {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0) throw new Error(`${argv[i]}: not a number: ${value}`);
      (o as unknown as Record<string, number>)[key] = n;
    } else if (key === 'run') {
      if (!/^[A-Za-z]{1,4}$/.test(value)) throw new Error('--run: 1-4 letters');
      o.run = value;
    } else {
      o.url = value;
    }
  }
  if (o.guestsPerRoom > 3) throw new Error("--guests: at most 3 (4 seats, the owner's included)");
  return o;
}
