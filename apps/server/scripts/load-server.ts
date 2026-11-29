/**
 * The game server for the load test of the public rooms (rooms spec §16.7; stage 20, A5), on this machine only:
 *
 *   ROOMS_PUBLIC_DEFAULT=on ROOMS_PUBLIC_RULES='{"publicLevel":1,"listJoinLevel":1,"listJoinAccountAgeMs":0}' \
 *   ROOMS_MAX_CONNECTIONS=800 NODE_OPTIONS=--max-old-space-size=900 npm run load-server -w @sudoku-fight/server
 *
 * then, in another window, `npm run load-rooms -w @sudoku-fight/server -- --rooms 100 --minutes 10`.
 *
 * The server of `npm run dev`, with two differences a test from one address needs: its database is in memory
 * (PGlite, `PGLITE_DIR=memory`; the ranked puzzles are loaded into it at the start, nothing is written under the
 * repo), and the per-address and per-account rate limits are lifted (every fake player comes from 127.0.0.1, and
 * the guests join a room for every game). Everything else is the real thing: the rooms' connection budget, the
 * list, the rules, the switch. It refuses to run with NODE_ENV=production.
 */
import { createAppServer } from '../src/app';
import { ConfigError, loadConfig } from '../src/config';
import { createDb } from '../src/db';
import { DEFAULT_ROOMS_LIMITS, type RoomsLimits } from '../src/roomsPermanent/rules';
import { readPuzzleBank, seedRankedPuzzles } from '../src/puzzles';

const lifted = { limit: 1_000_000, windowMs: 60_000 };

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig({
      ...process.env,
      NODE_ENV: process.env.NODE_ENV ?? 'development',
      PGLITE_DIR: 'memory',
    });
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`[load-server] ${error.issues.join('; ')}`);
      process.exit(2);
    }
    throw error;
  }
  if (config.nodeEnv === 'production') {
    console.error('[load-server] a local load test only: not with NODE_ENV=production');
    process.exit(2);
  }
  const database = await createDb(config);
  const seeded = await seedRankedPuzzles(database.db, readPuzzleBank());
  const limits = Object.fromEntries(
    Object.entries(DEFAULT_ROOMS_LIMITS).map(([k, rule]) => [k, { ...rule, limit: 1_000_000 }]),
  ) as unknown as RoomsLimits;
  const server = createAppServer({
    config,
    db: database,
    accountLimits: { perIp: lifted, names: lifted, reads: lifted, writes: lifted },
    rooms: { limits, floodLimit: lifted },
  });
  await server.listen(config.port);
  console.log(
    `[load-server] on port ${config.port}: rooms budget ${config.rooms?.maxConnections}, public rooms ` +
      `${config.rooms?.publicDefault ? 'on' : 'off'}, rules ${JSON.stringify(config.rooms?.publicRules)}, ` +
      `puzzles ${JSON.stringify(seeded)}`,
  );
}

void main().catch((error: unknown) => {
  console.error('[load-server] failed', error);
  process.exit(1);
});
