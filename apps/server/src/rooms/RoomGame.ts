import { type Client, ErrorCode, ServerError } from '@colyseus/core';
import type { GameState, PlayerId } from '@sudoku-fight/engine';

import { isIdentity } from '../auth';
import type { GameRoomSetup } from '../game/options';
import { RoomOptionsError } from '../game/options';
import type { GameRoomLink, RankedGames } from '../persistence';
import type { RoomGameLink, RoomsService } from '../roomsPermanent/service';
import { type GameMaker, GameRoom, type GameRoomDeps } from './GameRoom';
import { claimIdOf, ROOM_GAME_CLAIM_OPTION } from './RoomLobby';

/**
 * One game of a permanent room (phase A1; rooms spec §16.4): the Colyseus room `roomGame`, a thin GameRoom.
 * GameRoom.ts itself is not changed; this class uses its hook points (the ones the 1.0.4 friends room added):
 * - roomSetup(): the setup is claimed from the rooms service by a single-use id (the players, the game type, the
 *   rules), and the room keeps Colyseus's own random id (roomIdIsCode false). Nobody gets in without a seat
 *   reservation the waiting room handed out (`gameTicket`); a client's own join or create is refused.
 * - gameMaker(): roomGameMaker: a ranked-pool puzzle, nobody rated, games.mode 'friends' with XP inside the
 *   practice cap, and games.room_id / games.room_public (phase B: the session was public at the start), and no
 *   opponent_history pair with a player who came from the list [R47].
 * - Its lobby: the players take their seats; when all are in, 3… 2… 1… (countDown) and the game at GO. If some
 *   don't come within `joinMs`, the game starts with those who did (2 or more; the others are back at the
 *   table), else it fails and the waiting room says so (`gameFailed`).
 * It reports to the waiting room (§16.4): the countdown, GO, a player out of the game (surrendered, abandoned,
 * or never came), gameOver, a player back at the table (left this room after the end), and its closing.
 */

/**
 * A room's game [D81a] (moved here from the 1.0.4 FriendsRoom.ts, stage 18, D168): a puzzle from the ranked pool by
 * the no-repeat rule (never the offline bank, so the solution stays on the server until the end), nobody rated,
 * stored as games.mode 'friends' with XP inside the practice day's cap, with its room (games.room_id,
 * games.room_public). It may listen to every update of the game (`heard`, fed after the recorder: GO, a player
 * out, the end).
 */
export function roomGameMaker(
  ranked: Pick<RankedGames, 'createFriendsConfig' | 'recordFriends'>,
  room?: GameRoomLink,
  heard?: (state: GameState) => void,
): GameMaker {
  return {
    createConfig: (setup) => ranked.createFriendsConfig(setup),
    record: (config) => {
      const recorder = ranked.recordFriends(config, room);
      if (heard === undefined) return recorder;
      const push = recorder.push.bind(recorder);
      recorder.push = (update) => {
        push(update);
        heard(update.state);
      };
      return recorder;
    },
  };
}

export interface RoomGameDeps {
  service: Pick<RoomsService, 'claimGame'>;
  ranked: RankedGames;
}

const refuse = (code: number, error: string, text: string) => new ServerError(code, `${error}: ${text}`);

/** The room class to register: `defineRoom(createRoomGame(gameDeps, { service, ranked }))`. */
export function createRoomGame(deps: GameRoomDeps, rooms: RoomGameDeps) {
  return class BoundRoomGame extends RoomGame {
    protected override readonly deps = deps;
    protected override readonly rooms = rooms;

    static override onAuth(): Promise<never> {
      return Promise.reject(
        refuse(
          ErrorCode.MATCHMAKE_INVALID_CRITERIA,
          'badOptions',
          'a room game is entered with a gameTicket',
        ),
      );
    }
  };
}

export abstract class RoomGame extends GameRoom {
  protected abstract readonly rooms: RoomGameDeps;

  private link: RoomGameLink | null = null;
  private joinTimer: unknown = null;
  private began = false;
  private started = false;
  private over = false;
  private failed = false;
  private readonly out = new Set<PlayerId>();

  private get players(): PlayerId[] {
    return this.link?.setup.players.map((p) => p.id) ?? [];
  }

  // -- hook points (GameRoom) ----------------------------------------------------------------------------

  protected override roomSetup(options: unknown): GameRoomSetup {
    const claimId = claimIdOf(options, ROOM_GAME_CLAIM_OPTION);
    const link = claimId === null ? undefined : this.rooms.service.claimGame(claimId);
    if (link === undefined) throw new RoomOptionsError('no room game waiting to open');
    this.link = link;
    const { gameType, players, gameRules } = link.setup;
    return { code: null, gameType, playerCount: players.length, rules: gameRules, rated: false };
  }

  protected override roomIdIsCode(): boolean {
    return false;
  }

  protected override gameMaker(): GameMaker {
    const { roomId, roomPublic, listPlayers } = this.link!.setup;
    return roomGameMaker(this.rooms.ranked, { roomId, roomPublic, listPlayers }, (state) =>
      this.heard(state),
    );
  }

  // -- lifecycle -----------------------------------------------------------------------------------------

  override async onCreate(options: unknown): Promise<void> {
    await super.onCreate(options);
    const { players, joinMs } = this.link!.setup;
    // Room for a player's new connection while the old one's seat is still held.
    this.maxClients = players.length * 2;
    this.seatReservationTimeout = Math.ceil(joinMs / 1000) + 1;
    this.joinTimer = this.deps.scheduler.setTimeout(() => {
      this.joinTimer = null;
      this.joinTimeUp();
    }, joinMs);
  }

  override onJoin(client: Client, options?: unknown): void {
    if (this.gamePhase !== 'lobby') return super.onJoin(client, options);
    const identity: unknown = client.auth;
    if (!isIdentity(identity)) throw refuse(ErrorCode.AUTH_FAILED, 'unauthenticated', 'no identity');
    if (!this.players.includes(identity.userId))
      throw refuse(ErrorCode.APPLICATION_ERROR, 'gameStarted', 'this game is for its players');
    const kinds =
      typeof options === 'object' && options !== null
        ? (options as { interferenceKinds?: unknown }).interferenceKinds
        : undefined;
    if (this.sessionOfPlayer(identity.userId) !== undefined)
      this.moveSeat(identity.userId, identity.name, client.sessionId, kinds);
    else this.takeSeat(identity.userId, identity.name, client.sessionId, kinds);
    this.sendLobby();
    if (this.players.every((id) => this.sessionOfPlayer(id) !== undefined)) this.begin();
  }

  override onLeave(client: Client, code?: number): void {
    const id = this.playerOfSession(client.sessionId);
    super.onLeave(client, code);
    // Out of the game room after its end: back at the table (§9.6).
    if (this.over && id !== undefined) this.report({ type: 'returnedToTable', playerId: id });
  }

  override onDispose(): void {
    super.onDispose();
    if (this.joinTimer !== null) this.deps.scheduler.clearTimeout(this.joinTimer);
    this.joinTimer = null;
    if (!this.started && !this.failed) {
      this.failed = true;
      this.report({ type: 'failed' });
    } else if (this.started && !this.over) {
      this.over = true;
      this.report({ type: 'over' });
    }
    this.report({ type: 'closed' });
  }

  // -- the game ------------------------------------------------------------------------------------------

  /** Everyone is in (or the wait is over): 3… 2… 1…, then GO. */
  private begin(): void {
    if (this.began) return;
    this.began = true;
    if (this.joinTimer !== null) this.deps.scheduler.clearTimeout(this.joinTimer);
    this.joinTimer = null;
    const { countdownMs } = this.link!.setup;
    const startsAt = this.deps.now() + countdownMs;
    this.countDown(countdownMs);
    this.report({ type: 'countdown', startsAt });
  }

  /** The players' wait is over: start with those who came (2+), or the game fails. */
  private joinTimeUp(): void {
    if (this.began || this.gamePhase !== 'lobby') return;
    const came = this.players.filter((id) => this.sessionOfPlayer(id) !== undefined);
    if (came.length >= 2) {
      for (const id of this.players)
        if (!came.includes(id)) {
          this.out.add(id);
          this.report({ type: 'playerLeft', playerId: id });
        }
      this.keepSeats(came);
      this.begin();
      return;
    }
    this.failed = true;
    this.report({ type: 'failed' });
    this.deps.log.warn(`[roomGame ${this.roomId}] only ${came.length} came: no game`);
    this.disconnect().catch((error: unknown) =>
      this.deps.log.error(`[roomGame ${this.roomId}] close`, error),
    );
  }

  /** Every update of the game (its recorder's feed): GO, a player out, the end. */
  private heard(state: GameState): void {
    if (!this.started && state.status !== 'waiting') {
      this.started = true;
      this.report({ type: 'started' });
    }
    for (const p of state.players)
      if (p.status !== 'active' && !this.out.has(p.id)) {
        this.out.add(p.id);
        this.report({ type: 'playerLeft', playerId: p.id });
      }
    if (state.status === 'over' && !this.over) {
      this.over = true;
      this.report({ type: 'over' });
    }
  }

  private report(event: Parameters<RoomGameLink['report']>[0]): void {
    try {
      this.link?.report(event);
    } catch (error) {
      this.deps.log.error(`[roomGame ${this.roomId}] the room did not take ${event.type}`, error);
    }
  }
}
