import {
  type AuthContext,
  type Client,
  CloseCode,
  ErrorCode,
  Room,
  type RoomException,
  type RoomMethodName,
  ServerError,
} from '@colyseus/core';
import {
  inRoomRefusalText,
  type MatchmakingError,
  type MatchmakingInRoom,
  type MatchmakingServerMessage,
} from '@sudoku-fight/protocol';

import { IdentityError, type IdentityVerifier, isIdentity } from '../auth';
import { reportError } from '../monitoring/report';
import { type GameRoomLog, logRoomException } from '../rooms/GameRoom';
import { MatchmakingRefusal, type MatchmakingService, type MatchSession } from './service';

/**
 * The `matchmaking` room (stage 9, spec §10): the players' connection to matchmaking. All the logic is in
 * the MatchmakingService, one per process, shared by every matchmaking room (Colyseus opens another room
 * when one is full; the queues are the service's, not a room's).
 *
 * `client.joinOrCreate('matchmaking', { queueKey, interferenceKinds })` with the account's ID token as
 * `client.auth.token`: the static onAuth checks the token (registered players only), onJoin puts the player in
 * the queue with the interference kinds the app declared [D47].
 * Messages: `cancel`, `keepSearching`, `ping` (protocol: MatchmakingClientMessage). Leaving the room while
 * searching cancels the search; after "found" it changes nothing [D32].
 */

/**
 * Permanent rooms (rooms spec 9.7) [R18]: one place per account. An account in a room is refused `inRoom` unless
 * its join says `leaveRoom: true`; then it leaves the room first (an owner's room closes). Absent: no rooms.
 */
export interface MatchmakingRoomPlaces {
  /** The account's room (its role, and the others in it), or null. */
  roomOf(userId: string): MatchmakingInRoom | null;
  /** Takes the account out of its room (`leaveRoom`). */
  leaveForQueue(userId: string): void;
}

export interface MatchmakingRoomDeps {
  service: MatchmakingService;
  rooms?: MatchmakingRoomPlaces;
  identity: IdentityVerifier;
  log: GameRoomLog;
  /** Connections per room (Colyseus opens another room beyond it). */
  maxClients: number;
  /** All messages together; above it Colyseus disconnects the client. */
  maxMessagesPerSecond: number;
}

export const MATCHMAKING_ROOM_DEFAULTS = { maxClients: 500, maxMessagesPerSecond: 10 } as const;

const refuse = (code: number, error: MatchmakingError, text: string) =>
  new ServerError(code, `${error}: ${text}`);

export function createMatchmakingRoom(deps: MatchmakingRoomDeps) {
  return class BoundMatchmakingRoom extends MatchmakingRoom {
    protected override readonly deps = deps;

    static override async onAuth(token: string | undefined, options: unknown, context: AuthContext) {
      try {
        return await deps.identity.verify({ token: token || undefined, options, ip: context.ip });
      } catch (error) {
        if (error instanceof IdentityError) {
          // A registered player who has to verify the email first (D22): the app sends them to do it. A
          // suspended one (spec §3.5) is told so.
          const refusal =
            error.code === 'emailNotVerified' || error.code === 'suspended' ? error.code : 'unauthenticated';
          throw refuse(ErrorCode.AUTH_FAILED, refusal, error.message);
        }
        // Not a refusal: the check itself failed (the database, Google's keys). Colyseus tells the client.
        reportError(error, { area: 'rooms', message: '[matchmaking] onAuth failed' });
        throw error;
      }
    }
  };
}

export abstract class MatchmakingRoom extends Room {
  protected abstract readonly deps: MatchmakingRoomDeps;

  override onCreate(): void {
    this.maxClients = this.deps.maxClients;
    this.maxMessagesPerSecond = this.deps.maxMessagesPerSecond;
    this.onMessage('cancel', (client: Client) => this.deps.service.cancel(client.sessionId));
    this.onMessage('keepSearching', (client: Client) => this.deps.service.keepSearching(client.sessionId));
    this.onMessage('ping', (client: Client, message: unknown) => {
      const t = (message as { t?: unknown } | null)?.t;
      if (typeof t !== 'number' || !Number.isFinite(t)) return;
      this.sendTo(client, { type: 'pong', t, serverTime: this.deps.service.now() });
    });
    // Anything else is dropped.
    this.onMessage('*', () => undefined);
  }

  override async onJoin(client: Client, options: unknown): Promise<void> {
    const identity: unknown = client.auth;
    if (!isIdentity(identity)) throw refuse(ErrorCode.AUTH_FAILED, 'unauthenticated', 'no identity');
    const joinOptions = (typeof options === 'object' && options !== null ? options : {}) as {
      queueKey?: unknown;
      interferenceKinds?: unknown;
      leaveRoom?: unknown;
    };
    // One place per account (rooms spec 9.7): a room first, unless the app asked to leave it.
    const inRoom = this.deps.rooms?.roomOf(identity.userId) ?? null;
    if (inRoom !== null) {
      if (joinOptions.leaveRoom !== true)
        throw refuse(ErrorCode.APPLICATION_ERROR, 'inRoom', inRoomRefusalText(inRoom));
      this.deps.rooms?.leaveForQueue(identity.userId);
    }
    const session: MatchSession = {
      id: client.sessionId,
      send: (message) => this.sendTo(client, message),
      close: () => client.leave(CloseCode.CONSENTED),
    };
    try {
      // The kinds the app can show [D47]: the service treats a malformed list as none (the legacy kinds).
      await this.deps.service.enqueue(session, identity, joinOptions.queueKey, joinOptions.interferenceKinds);
    } catch (error) {
      if (error instanceof MatchmakingRefusal) {
        const code = error.error === 'unauthenticated' ? ErrorCode.AUTH_FAILED : ErrorCode.APPLICATION_ERROR;
        throw refuse(code, error.error, error.message);
      }
      this.deps.log.error(`[matchmaking] ${identity.userId} could not join`, error);
      throw error;
    }
  }

  override onLeave(client: Client): void {
    this.deps.service.left(client.sessionId);
  }

  /**
   * A hook or a message handler threw (stage 14): logged and reported, refusals aside. onJoin logs its own
   * failures (with who could not join) before Colyseus hands them here too.
   */
  override onUncaughtException(exception: RoomException, method: RoomMethodName): void {
    if (method === 'onJoin') return;
    logRoomException(this.deps.log, '[matchmaking]', exception, method);
  }

  private sendTo(client: Client, message: MatchmakingServerMessage): void {
    client.send(message.type, message);
  }
}
