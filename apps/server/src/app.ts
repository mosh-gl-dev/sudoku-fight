import { randomInt, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

import { createEndpoint, createRouter, defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ENGINE_VERSION, type Scheduler } from '@sudoku-fight/engine';
import {
  COUNTDOWN_MS,
  type GameRoomRuleOverrides,
  MATCHMAKING_ROOM_NAME,
  PROTOCOL_VERSION,
  ROOM_GAME_NAME,
  ROOM_LOBBY_NAME,
} from '@sudoku-fight/protocol';

import { roomIdentityVerifier } from './accounts/identity';
import { AppVersionGate, appVersionVerdict, dbMinAppVersionStore, judgeAppVersion } from './appVersion/gate';
import { defaultIdentityVerifier } from './auth';
import { type TokenVerifier, tokenVerifierFor } from './auth/firebaseToken';
import { DEFAULT_PORT, loadConfig, type ServerConfig } from './config';
import { createDb, type Database, type Db } from './db';
import { bankPuzzleSource } from './game/puzzles';
import { configureHttp, type HttpDeps } from './http';
import { guardHttpServer } from './http/guard';
import type { RateLimitRule } from './http/rateLimiter';
import { roomBlocks } from './moderation/store';
import { BlockWatch } from './moderation/watch';
import {
  colyseusMatchGames,
  createMatchmakingRoom,
  dbMatchmakingStore,
  DEFAULT_MATCHMAKING,
  MATCHMAKING_ROOM_DEFAULTS,
  type MatchmakingConfig,
  matchmakingIdentityVerifier,
  MatchmakingService,
} from './matchmaking';
import { endInterruptedGames, rankedGames } from './persistence';
import { dbPuzzleSource, rankedPoolSizes } from './puzzles';
import { EchoRoom } from './rooms/EchoRoom';
import {
  consoleGameLog,
  createGameRoom,
  type GameRoomDeps,
  gameRoomDeps,
  type GameRoomLog,
  systemScheduler,
} from './rooms/GameRoom';
import { createRoomGame } from './rooms/RoomGame';
import { colyseusRooms, createRoomLobby } from './rooms/RoomLobby';
import { closeOrphanSessions } from './roomsPermanent/liveStore';
import type { RoomSessionRules, RoomsLimits } from './roomsPermanent/rules';
import { RoomsService } from './roomsPermanent/service';
import { serverStealthMatcher, type StealthMatcher } from './stealth/match';
import type { StealthSeatDeps } from './stealth/seat';
import { dbStealthSwitchStore, StealthSwitch } from './stealth/switch';

/**
 * The game server (spec §17, §18), all on one port:
 * - Colyseus: the WebSocket transport, the `game` room (rooms/GameRoom, stage 7), the `echo` room for the
 *   round-trip check, GET /health, and outside production GET /dev/metrics (action handling times); the
 *   `matchmaking` room (stage 9: src/matchmaking), whose matches open rated `game` rooms.
 * - The permanent rooms (phase A1; src/roomsPermanent, rooms spec §16): one RoomsService for the process, shared by
 *   the HTTP routes (roomsPermanent/router), the `room` waiting rooms (rooms/RoomLobby: one per live session) and
 *   the `roomGame` game rooms (rooms/RoomGame: one per game, unrated), matchmaking (one place per account), the
 *   account deletion and the admin site. On a shutdown every session is told `serverRestart` first.
 * - The stealth bot (src/stealth; stealth-bot.md §7, §8) [D90]: OFF unless STEALTH_BOT_ENABLED, and then off
 *   until an admin turns its switch on (serverStealth). One switch for the process: matchmaking reads it on every
 *   round, the admin API turns it, with no restart.
 * - Express (src/http): POST /v1/events (stage 7א), and the admin site next.
 * - "The app is too old" (src/appVersion/gate.ts; rooms spec §16.3) [R46]: OFF unless a minimum app version is
 *   set (the admin site's, in server_settings, or MIN_APP_VERSION_*). One gate for the process: the HTTP guard
 *   asks it about every request that says its version, the admin API sets it, with no restart.
 * - The database (src/db): opened and migrated before the server listens, closed on shutdown. Ranked games
 *   left running by the previous process are ended then (persistence endInterruptedGames: 'serverRestart').
 *
 * A factory, because defineServer() has side effects as soon as it runs (transport, matchmaker, and with
 * gracefullyShutdown the process signal handlers). Tests pass gracefullyShutdown: false.
 */

export { DEFAULT_PORT };

export interface HealthReport {
  ok: true;
  engine: string;
  protocol: number;
}

export const health = (): HealthReport => ({ ok: true, engine: ENGINE_VERSION, protocol: PROTOCOL_VERSION });

/**
 * The WebSocket heartbeat. The server pings every connection each `pingInterval` ms, and cuts one that has
 * not answered `pingMaxRetries` pings in a row. A phone that goes silent without closing its socket (airplane
 * mode, a dead network: no FIN reaches the server) is noticed (pingMaxRetries, pingMaxRetries + 1] intervals
 * after its last answer, 3–4.5 s here, and only then does its soft phase start (spec §16.2) [D42]: 10 s in
 * which the other players see only a mark and the game goes on, then the 15 s grace of [D4]. So, from the
 * moment the network dies: about 5 s of airplane mode shows the others only the mark; about 14 s shows them
 * "Reconnecting… 15" (and freezes a two-player game); about 28–30 s ends in abandonment. A healthy connection
 * answers within a round trip; it takes 3 s without any answer to be cut (a stall that long is a drop, and the
 * app reconnects). The soft phase now absorbs such false drops (nobody sees them but as a mark), so the
 * heartbeat could be relaxed later (DECISIONS-PENDING 3.3).
 */
export const HEARTBEAT = { pingInterval: 1500, pingMaxRetries: 2 } as const;

export interface AppServerOptions {
  gracefullyShutdown?: boolean;
  /** Default: loadConfig() from the environment. */
  config?: ServerConfig;
  /** An open database (tests). The caller closes it. Default: opened from `config` before listening. */
  db?: Database;
  /** The clock for the HTTP routes (default Date.now). */
  now?: () => number;
  /** Passed through to the HTTP routes (tests: small rate limits). */
  telemetryLimits?: HttpDeps['telemetryLimits'];
  /**
   * The game room's dependencies (tests: a fixed puzzle, a quiet log, small limits). Default: the accounts'
   * identity verifier (accounts/identity roomIdentityVerifier), the puzzle bank, the system clock and timers.
   */
  game?: Partial<GameRoomDeps>;
  /**
   * Checks ID tokens, for the HTTP routes and the game room alike (one cache of Google's keys). Default:
   * tokenVerifierFor(config); tests pass one with their own keys (testing/tokens).
   */
  tokens?: TokenVerifier;
  /**
   * Matchmaking (stage 9): settings to override (tests: a short timeout and countdown), and its clock and
   * timers (default: the game room's).
   */
  matchmaking?: { config?: Partial<MatchmakingConfig>; now?: () => number; scheduler?: Scheduler };
  /**
   * The permanent rooms (phase A1): settings to override (tests: a short countdown, a small budget, short holds),
   * rule overrides for its games (tests: a short grace), and the codes' RNG (default crypto.randomInt).
   */
  rooms?: {
    countdownMs?: number;
    gameJoinMs?: number;
    gameRules?: GameRoomRuleOverrides;
    random?: (n: number) => number;
    budget?: number;
    rules?: Partial<RoomSessionRules>;
    limits?: RoomsLimits;
    /** The per-IP flood limit of the /v1/rooms routes (tests: a large one). */
    floodLimit?: RateLimitRule;
  };
}

/** What the game room needs to know players by their accounts (stage 8). */
export interface GameAccounts {
  tokens: TokenVerifier;
  db: Db | (() => Db);
  /**
   * Where the block routes tell blocks and unblocks (spec §3.5), for the rooms that mute reactions; the
   * HTTP routes must get the same one. Default: one of the rooms' own (they hear only the stored blocks).
   */
  blockWatch?: BlockWatch;
}

/**
 * The game room's dependencies for these settings. With `accounts`, players are known by their accounts
 * (roomIdentityVerifier), rated rooms have the database (persistence/rankedGames: ranked-pool puzzles
 * without repeats, ratings, the game stored), and blocks mute reactions (spec §3.5); without, players are
 * known by auth/identity's defaultIdentityVerifier, rated rooms are refused (no database) and nothing is muted.
 */
export function gameDepsFor(
  config: ServerConfig,
  overrides: Partial<GameRoomDeps> = {},
  accounts?: GameAccounts,
): GameRoomDeps {
  return gameRoomDeps(
    config.nodeEnv,
    {
      identity:
        overrides.identity ??
        (accounts === undefined
          ? defaultIdentityVerifier(config)
          : roomIdentityVerifier({ config, tokens: accounts.tokens, db: accounts.db })),
      puzzles: overrides.puzzles ?? bankPuzzleSource({ nodeEnv: config.nodeEnv }),
    },
    {
      ranked:
        accounts === undefined
          ? undefined
          : rankedGames({
              db: accounts.db,
              ratingOption: config.ratingOption,
              cheat: config.cheat,
              puzzles: dbPuzzleSource({ db: accounts.db, rng: { next: () => randomInt(2 ** 32) / 2 ** 32 } }),
              log: overrides.log ?? consoleGameLog,
              // A friends game's XP shares the practice day's cap (1.0.4) [D81a].
              practiceXpDailyCap: config.progress?.practiceXpDailyCap,
            }),
      blocks:
        accounts === undefined ? undefined : roomBlocks(accounts.db, accounts.blockWatch ?? new BlockWatch()),
      ...overrides,
    },
  );
}

/** The stealth bot as one server process has it (serverStealth). */
export interface ServerStealth {
  /**
   * Its switch (src/stealth/switch.ts), shared by matchmaking (isOn, every round) and the admin API (GET
   * /admin/api/stealth, POST /admin/api/stealth/switch). Not `available` unless STEALTH_BOT_ENABLED: then it is
   * off whatever is stored, and the admin site shows no switch.
   */
  switch: StealthSwitch;
  /** Matchmaking's side (stealth/match.ts); undefined unless STEALTH_BOT_ENABLED: matchmaking as before it. */
  matcher: StealthMatcher | undefined;
  /** The game rooms' (the key of the bot's private seed); undefined without settings (as in tests). */
  seats: StealthSeatDeps | undefined;
}

/**
 * [D90] The stealth bot for these settings (config.stealth, from STEALTH_BOT_* and STEALTH_PERSONA_POOL_MAX).
 * Built OFF: with STEALTH_BOT_ENABLED false (the default everywhere) there is no matcher, so matchmaking never
 * asks anything of it and no persona is ever made or seated; with it true, the bot still waits for an admin to
 * turn its switch on (no row in server_settings is off).
 */
export function serverStealth(
  config: ServerConfig,
  db: Db | (() => Db),
  { log, now }: { log: GameRoomLog; now: () => number },
): ServerStealth {
  const settings = config.stealth;
  const stealthSwitch = new StealthSwitch({
    available: settings?.enabled === true,
    store: dbStealthSwitchStore(db),
    now,
    log,
  });
  return {
    switch: stealthSwitch,
    matcher: serverStealthMatcher({
      settings,
      db,
      ratingOption: config.ratingOption,
      switch: stealthSwitch,
      log,
      now,
    }),
    seats: settings === undefined ? undefined : { secret: settings.secret },
  };
}

export function createAppServer({
  gracefullyShutdown = true,
  config = loadConfig(),
  db: injected,
  now = Date.now,
  telemetryLimits,
  game,
  tokens = tokenVerifierFor(config, now),
  matchmaking: matchmakingOptions = {},
  rooms: roomsOptions = {},
}: AppServerOptions = {}) {
  let database = injected;
  const openDb = (): Db => {
    if (database === undefined) throw new Error('The database is not open yet');
    return database.db;
  };
  const matchmakingNow = matchmakingOptions.now ?? game?.now ?? Date.now;
  const log = game?.log ?? consoleGameLog;
  // The stealth bot [D90]: off unless STEALTH_BOT_ENABLED and the admin switch both say on.
  const stealth = serverStealth(config, openDb, { log, now: matchmakingNow });
  // Ranked games (stage 9): one matchmaking for the process; its matches open rated game rooms.
  const matchmaking = new MatchmakingService({
    store: dbMatchmakingStore(openDb),
    games: colyseusMatchGames(),
    ratingOption: config.ratingOption,
    now: matchmakingNow,
    scheduler: matchmakingOptions.scheduler ?? game?.scheduler ?? systemScheduler,
    newId: randomUUID,
    log,
    config: { ...DEFAULT_MATCHMAKING, ...matchmakingOptions.config },
    stealth: stealth.matcher,
  });
  // "The app is too old" [R46]: no minimum unless the admin site or MIN_APP_VERSION_* set one.
  const appVersionGate = new AppVersionGate({
    floor: config.appVersion?.floor,
    store: dbMinAppVersionStore(openDb),
    now,
    log,
  });
  const storeUrls = config.friends?.links.storeUrls;
  // Blocks and unblocks (spec §3.5): told by the HTTP routes, heard by the game rooms.
  const blockWatch = new BlockWatch();
  const gameDeps = gameDepsFor(
    config,
    { matches: matchmaking, ...(stealth.seats && { stealth: stealth.seats }), ...game },
    { tokens, db: openDb, blockWatch },
  );
  // The permanent rooms (phase A1): one service for the process, shared by the HTTP routes, the rooms,
  // matchmaking and the admin site. Its games are stored through the ranked games' persistence (unrated,
  // games.mode 'friends', with games.room_id).
  const ranked = gameDeps.ranked;
  const rooms =
    ranked === undefined
      ? undefined
      : new RoomsService({
          db: openDb,
          now: gameDeps.now,
          random: roomsOptions.random ?? randomInt,
          newId: randomUUID,
          log: gameDeps.log,
          ratingOption: config.ratingOption,
          colyseus: colyseusRooms(),
          backSecret: config.rooms?.backSecret ?? randomUUID() + randomUUID(),
          queue: matchmaking,
          budget: roomsOptions.budget ?? config.rooms?.maxConnections,
          rules: roomsOptions.rules,
          limits: roomsOptions.limits ?? config.rooms?.limits,
          gameRules: roomsOptions.gameRules,
          countdownMs: roomsOptions.countdownMs ?? COUNTDOWN_MS,
          gameJoinMs: roomsOptions.gameJoinMs,
        });
  const server = defineServer({
    greet: false,
    gracefullyShutdown,
    // Our own HTTP server, guarded: a malformed Host or X-Forwarded-Proto must not reach Colyseus (http/guard);
    // and an app below the minimum version is answered there, on Colyseus's routes and Express's alike.
    transport: new WebSocketTransport({
      server: guardHttpServer(createServer(), {
        appTooOld: (req) => appVersionVerdict(req, appVersionGate, storeUrls),
        onError: (message, error) => log.error(message, error),
      }),
      ...HEARTBEAT,
    }),
    rooms: {
      game: defineRoom(createGameRoom(gameDeps)),
      [MATCHMAKING_ROOM_NAME]: defineRoom(
        createMatchmakingRoom({
          service: matchmaking,
          identity: matchmakingIdentityVerifier({ config, tokens, db: openDb }),
          log: gameDeps.log,
          ...(rooms === undefined ? null : { rooms }),
          ...MATCHMAKING_ROOM_DEFAULTS,
        }),
      ),
      ...(rooms === undefined || ranked === undefined
        ? {}
        : {
            [ROOM_LOBBY_NAME]: defineRoom(
              createRoomLobby({
                service: rooms,
                now: gameDeps.now,
                scheduler: gameDeps.scheduler,
                log: gameDeps.log,
                blocks: gameDeps.blocks,
              }),
            ),
            [ROOM_GAME_NAME]: defineRoom(createRoomGame(gameDeps, { service: rooms, ranked })),
          }),
      echo: defineRoom(EchoRoom),
    },
    routes: createRouter({
      health: createEndpoint('/health', { method: 'GET' }, async () => Promise.resolve(health())),
      // Cheap numbers for the debug screen and load checks; not in production.
      devMetrics: createEndpoint('/dev/metrics', { method: 'GET' }, async (ctx) => {
        if (config.nodeEnv === 'production') throw ctx.error('NOT_FOUND');
        return Promise.resolve({ ...gameDeps.metrics.report(), rooms: rooms?.report() ?? null });
      }),
    }),
    // Colyseus runs these in order inside listen(): beforeListen, then express.
    beforeListen: async () => {
      database ??= await createDb(config);
      // Games that were running when the server stopped are gone with their rooms: ended, unrated.
      const interrupted = await endInterruptedGames(database.db, new Date(now()));
      if (interrupted.length > 0)
        console.warn(
          `[server] ${interrupted.length} ranked game(s) cut short by the restart: ended as serverRestart, ` +
            `no rating change (${interrupted.join(', ')})`,
        );
      // Room sessions a crash left open are closed as an update's: their guests' seats wait 90 s (§15).
      await closeOrphanSessions(database.db, now()).catch((error: unknown) =>
        log.error('[rooms] the open sessions of the last run could not be closed', error),
      );
      // The minimum app version, read once before the first request (it never throws: a failed read is logged,
      // and nobody is refused until one succeeds).
      await appVersionGate.state().catch(() => undefined);
      if (config.nodeEnv !== 'test') {
        const sizes = await rankedPoolSizes(database.db);
        const empty = Object.entries(sizes).filter(([, n]) => n === 0);
        if (empty.length > 0)
          console.warn(
            `[server] no ranked puzzles for ${empty.map(([t]) => t).join(', ')}: ranked games of that type ` +
              `can't start. Load the pool with npm run db:seed-puzzles.`,
          );
      }
    },
    express: (app) => {
      if (database === undefined) throw new Error('The database must be open before the HTTP routes');
      configureHttp(app, {
        config,
        db: database.db,
        now,
        telemetryLimits,
        tokens,
        blockWatch,
        rooms,
        ...(roomsOptions.floodLimit === undefined ? null : { roomsFloodLimit: roomsOptions.floodLimit }),
        stealthSwitch: stealth.switch,
        appVersionGate,
        appTooOld: (req) => judgeAppVersion(req, appVersionGate, storeUrls),
      });
    },
  });
  // An update: every room session is told "roomClosed" (serverRestart) before the rooms go (§15).
  server.onBeforeShutdown(async () => {
    await rooms?.shutdown();
  });
  server.onShutdown(async () => {
    matchmaking.close();
    if (injected === undefined) await database?.close();
  });
  return server;
}
