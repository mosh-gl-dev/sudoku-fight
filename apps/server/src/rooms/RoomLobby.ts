import {
  type Client,
  CloseCode,
  type Deferred,
  ErrorCode,
  matchMaker,
  Room,
  type RoomException,
  type RoomMethodName,
  ServerError,
} from '@colyseus/core';
import type { PlayerId, Scheduler } from '@sudoku-fight/engine';
import {
  parseDeclaredInterferenceKinds,
  ROOM_COMMAND_TYPES,
  ROOM_GAME_NAME,
  ROOM_LOBBY_NAME,
  ROOM_RULES,
  type RoomClosedReason,
  type RoomCommandRefusal,
  type RoomCommandType,
  roomCommandOf,
  type RoomServerMessage,
} from '@sudoku-fight/protocol';

import type { RateLimiter } from '../http/rateLimiter';
import type { BlockListener } from '../moderation/watch';
import { roomCommandLimiter } from '../roomsPermanent/limits';
import type { RoomMemberProfile } from '../roomsPermanent/rules';
import {
  isRoomSeatAuth,
  type LiveRoom,
  type LobbyControl,
  type RoomGameEvent,
  type RoomsColyseus,
  type RoomsService,
} from '../roomsPermanent/service';
import type { SessionChange } from '../roomsPermanent/session';
import { roomStateFor } from '../roomsPermanent/view';
import { type GameRoomLog, logRoomException } from './GameRoom';

/**
 * A permanent room's waiting room (phase A1; rooms spec §16.4, §16.4א, §17.5): the Colyseus room `room`, one per
 * live session, open while the session is. The rules are the session's (roomsPermanent/session.ts); this room
 * turns connections into its calls, and its answers into messages:
 *
 * - Entered only with a seat reservation from the HTTP routes (POST /v1/rooms/mine/enter, code/join,
 *   visited/join, back), whose auth is the player and their card (RoomSeatAuth). A client's own join or create
 *   is refused, and its id is never the code.
 * - `roomState` to every member on every change, each receiver its own copy (view.ts roomStateFor: the code only
 *   to the owner and code entrants; via, leaving, left[] and sitOut only to the owner), with a fresh return
 *   ticket; again at least every ROOM_RULES.backRefreshMs.
 * - A lost connection holds the place (away, §5.4): Colyseus keeps the reconnection open ("manual") until the
 *   session lets it go. The same account on a new connection takes its place over (`otherDevice` to the old one).
 * - The commands of §16.4א (setReady, leave; the owner's start, setGameType, setSitOut, setLocked, kick), each
 *   rate limited per player; a refusal goes back to the sender only (`commandRefused`).
 * - `start`: a RoomGame (rooms/RoomGame.ts) for the lit lamps, and a `gameTicket` to each of its players; the
 *   connection here stays open through the game. The game room reports GO, a player out, gameOver.
 * - A block between two members, a suspension, an account deletion and a server update reach it through the
 *   service; everyone out of the room gets `roomClosed` with the reason, then the connection closes.
 * - A2: the owner's settings change outside it (the routes: "סגנון החדר", "החלף קוד"), and the admin's "סגור את
 *   החדר"; the service calls `changed` (or `adminClose`), and every copy is built again with the room's code as it
 *   is now and the tagline. A guest by the old code gets `codeRotated` and no code (view.ts).
 * - Phase B (stage 20): the visibility, the gate and the language change the same way (and the switch, a block,
 *   the admin's "הפוך לפרטי": `notice` tells the owner why, `roomNotice`). A public room's "עדיין כאן?" (§5.5) comes
 *   from the session's deadlines like an away place: `idleCheck { deadline }` to the owner, whose `stillHere`
 *   answers it; no answer, and the room turns private (its row through the service) with `roomNotice privateIdle`.
 *   A question the room closed itself (a guest came or went, a game started, the room turned private by its owner,
 *   the owner away): `idleCheck { deadline: null }`, so the owner's dialog goes too.
 */

export interface RoomLobbyDeps {
  service: RoomsService;
  now: () => number;
  scheduler: Scheduler;
  log: GameRoomLog;
  /** Blocks as they change (moderation/watch.ts BlockWatch): a block between two members puts one out. */
  blocks?: { subscribe(listener: BlockListener): () => void };
}

/** The create option of a RoomLobby: `{ roomLobby: <claim id> }`, made by the service only. */
export const ROOM_LOBBY_CLAIM_OPTION = 'roomLobby';
/** The create option of a RoomGame: `{ roomGame: <claim id> }`. */
export const ROOM_GAME_CLAIM_OPTION = 'roomGame';

export function claimIdOf(options: unknown, key: string): string | null {
  if (typeof options !== 'object' || options === null) return null;
  const id = (options as Record<string, unknown>)[key];
  return typeof id === 'string' && id !== '' ? id : null;
}

/** The service's Colyseus side: the rooms are created on the server, then each seat reserved with its auth. */
export function colyseusRooms(lobbyName = ROOM_LOBBY_NAME, gameName = ROOM_GAME_NAME): RoomsColyseus {
  return {
    async openLobby(claimId) {
      const room = await matchMaker.createRoom(lobbyName, { [ROOM_LOBBY_CLAIM_OPTION]: claimId });
      return room.roomId;
    },
    async openGame(claimId) {
      const room = await matchMaker.createRoom(gameName, { [ROOM_GAME_CLAIM_OPTION]: claimId });
      return room.roomId;
    },
    async reserve(roomId, auth, options) {
      const room = await matchMaker.getRoomById(roomId);
      if (!room) throw new Error(`no room ${roomId}`);
      return matchMaker.reserveSeatFor(room, options, auth);
    },
  };
}

const refuse = (code: number, error: string, text: string) => new ServerError(code, `${error}: ${text}`);

/** The room class to register: `defineRoom(createRoomLobby(deps))`. */
export function createRoomLobby(deps: RoomLobbyDeps) {
  return class BoundRoomLobby extends RoomLobby {
    protected override readonly deps = deps;

    /** A client's own join or create: refused. The room is entered with a ticket's seat reservation only. */
    static override onAuth(): Promise<never> {
      return Promise.reject(
        refuse(
          ErrorCode.MATCHMAKE_INVALID_CRITERIA,
          'badOptions',
          'a room is entered with a ticket from POST /v1/rooms/…',
        ),
      );
    }
  };
}

/** Lets a held reconnection go (its Deferred's reject): Colyseus then calls onLeave for it. */
type LetGo = (reason: Error) => void;

export abstract class RoomLobby extends Room {
  protected abstract readonly deps: RoomLobbyDeps;

  private live: LiveRoom | null = null;
  /** Each member's connection now. */
  private readonly clientOf = new Map<PlayerId, Client>();
  /** The member each connection is for. */
  private readonly playerOf = new Map<string, PlayerId>();
  /** Each member's card (the auth of the last ticket), for a reconnection. */
  private readonly profiles = new Map<PlayerId, RoomMemberProfile>();
  /** The interference kinds each member's app declared [D47], for its game seat. */
  private readonly kinds = new Map<PlayerId, string[] | undefined>();
  /** Reconnections held for away members, by connection. */
  private readonly holds = new Map<string, LetGo>();
  /** Connections this room put out itself: their onLeave changes nothing more. */
  private readonly dismissed = new Set<string>();
  /** The players of the running game whose connection was sent its gameTicket. */
  private readonly ticketed = new Set<PlayerId>();
  private timer: unknown = null;
  /** Phase B: the deadline of the "עדיין כאן?" the owner was sent and that is still open (null: none). */
  private idleAsked: number | null = null;
  private refreshTimer: unknown = null;
  private commands: RateLimiter | null = null;
  private stopBlocks: (() => void) | null = null;
  private closed = false;

  private get log(): string {
    return `[room ${this.live?.roomId ?? '?'}]`;
  }

  // -- lifecycle -----------------------------------------------------------------------------------------

  override async onCreate(options: unknown): Promise<void> {
    const claimId = claimIdOf(options, ROOM_LOBBY_CLAIM_OPTION);
    const live = claimId === null ? undefined : this.deps.service.claimLobby(claimId, this.control());
    if (live === undefined)
      throw refuse(ErrorCode.MATCHMAKE_INVALID_CRITERIA, 'badOptions', 'no room session waiting to open');
    this.live = live;
    this.autoDispose = false;
    this.maxClients = ROOM_RULES.maxMembers * 2;
    this.seatReservationTimeout = ROOM_RULES.lastSeatHoldMs / 1000;
    this.commands = roomCommandLimiter(this.deps.now);
    await this.setPrivate(true);
    for (const type of ROOM_COMMAND_TYPES)
      this.onMessage(type, (client: Client, message: unknown) => {
        void this.onCommand(client, type, message);
      });
    this.onMessage('*', () => undefined);
    this.watchBlocks();
    this.schedule();
    this.scheduleRefresh();
  }

  override onJoin(client: Client, options?: unknown): void {
    const live = this.live!;
    const auth: unknown = client.auth;
    if (!isRoomSeatAuth(auth)) throw refuse(ErrorCode.AUTH_FAILED, 'unauthenticated', 'no ticket');
    const id = auth.userId;
    // One place per account (§9.7): the place is set when the connection is in, so two entries within a ticket's
    // life (two devices, the ranked queue) both passed it. The later connection is refused, and its seat freed.
    if (this.deps.service.placeElsewhere(live, id) !== null) {
      live.session.cancel(id);
      this.changed();
      throw refuse(ErrorCode.APPLICATION_ERROR, 'inRoom', 'this account is in another place');
    }
    const r = live.session.connect(auth.profile);
    if (!r.ok) throw refuse(ErrorCode.APPLICATION_ERROR, 'notOpen', 'this room is not open');
    this.profiles.set(id, auth.profile);
    const declared =
      typeof options === 'object' && options !== null
        ? (options as { interferenceKinds?: unknown }).interferenceKinds
        : undefined;
    this.kinds.set(id, parseDeclaredInterferenceKinds(declared));
    const earlier = this.clientOf.get(id);
    if (earlier !== undefined && earlier !== client) this.dismissConnection(earlier, 'otherDevice');
    this.clientOf.set(id, client);
    this.playerOf.set(client.sessionId, id);
    this.deps.service.memberIn(live, id);
    this.deps.log.info(`${this.log} ${id} ${r.returning ? 'is back' : 'came in'} (${live.session.taken} in)`);
    this.changed();
    // A player of the running game back on a new connection (the app was killed): a new seat in the game.
    if (live.session.presenceOf(id) === 'inGame') void this.offerGameSeat(id);
  }

  /** A lost connection holds the place, away (§5.4), until the session lets it go. */
  override onDrop(client: Client): void {
    const id = this.playerOf.get(client.sessionId);
    if (id === undefined || this.clientOf.get(id) !== client || this.closed) return;
    this.live!.session.drop(id);
    const hold = this.allowReconnection(client, 'manual');
    const reject = (hold as Partial<Deferred<Client>>).reject;
    if (typeof reject === 'function') {
      this.holds.set(client.sessionId, (reason) => {
        reject.call(hold, reason);
      });
      hold.then(
        () => undefined,
        () => undefined,
      );
    }
    this.deps.log.info(`${this.log} ${id} is away; the place is held`);
    this.changed();
  }

  /**
   * A held connection came back (Colyseus's manual reconnection). Colyseus hands over a NEW Client object with
   * the same sessionId (the old one's socket now points at it): it becomes the member's connection.
   */
  override onReconnect(client: Client): void {
    this.holds.delete(client.sessionId);
    const id = this.playerOf.get(client.sessionId);
    const profile = id === undefined ? undefined : this.profiles.get(id);
    const held = id === undefined ? undefined : this.clientOf.get(id);
    if (id === undefined || profile === undefined || held?.sessionId !== client.sessionId) return;
    this.clientOf.set(id, client);
    if (!this.live!.session.connect(profile).ok) return this.dismissConnection(client, 'closed');
    this.deps.log.info(`${this.log} ${id} reconnected`);
    this.changed();
    // A player of the running game whose gameTicket was held back while the connection was lost (it dropped
    // while the game opened): its seat now. One that got its ticket keeps playing on it.
    if (this.live!.session.presenceOf(id) === 'inGame' && !this.ticketed.has(id)) void this.offerGameSeat(id);
  }

  /**
   * A connection closed. One this room put out: nothing more. Otherwise it is a lost connection without a
   * reconnection (the app closed its socket): the place is held as away, and the app comes back with `back`.
   * Leaving on purpose is the `leave` command.
   */
  override onLeave(client: Client): void {
    this.holds.delete(client.sessionId);
    const id = this.playerOf.get(client.sessionId);
    this.playerOf.delete(client.sessionId);
    if (this.dismissed.delete(client.sessionId) || id === undefined) return;
    if (this.clientOf.get(id) !== client) return;
    this.clientOf.delete(id);
    if (this.closed) return;
    this.live!.session.drop(id);
    this.changed();
  }

  /** An update: everyone is told `serverRestart` before the server goes (§15). */
  override onBeforeShutdown(): void {
    if (this.live !== null && !this.closed) this.apply(this.live.session.close('serverRestart'));
    super.onBeforeShutdown();
  }

  override onUncaughtException(exception: RoomException, method: RoomMethodName): void {
    logRoomException(this.deps.log, this.log, exception, method);
  }

  override onDispose(): void {
    this.clearTimers();
    this.stopBlocks?.();
    this.stopBlocks = null;
    this.releaseHolds();
    if (this.live !== null) this.deps.service.lobbyGone(this.live);
  }

  // -- what the service does to it -----------------------------------------------------------------------

  private control(): LobbyControl {
    return {
      changed: () => {
        if (!this.closed) this.changed();
      },
      leave: (id) => this.leaveFor(id),
      remove: (id, reason) => this.removeFor(id, reason),
      suspend: (id) => this.suspendFor(id),
      close: (reason) => {
        if (this.live !== null && !this.closed) this.apply(this.live.session.close(reason));
      },
      adminClose: () => {
        if (this.live !== null && !this.closed) this.apply(this.live.session.adminClose());
      },
      notice: (notice) => this.tellOwner({ type: 'roomNotice', notice }),
      game: (event) => this.onGameEvent(event),
    };
  }

  /** A message to the owner's connection, when it is connected (phase B: roomNotice, idleCheck). */
  private tellOwner(message: RoomServerMessage): void {
    const live = this.live;
    if (live === null || this.closed) return;
    const client = this.clientOf.get(live.ownerId);
    if (client !== undefined && !this.holds.has(client.sessionId)) this.tell(client, message);
  }

  /** `leaveRoom` elsewhere (9.7): a guest leaves; the owner's room closes (`closed`), or "closing" in a game. */
  private leaveFor(id: PlayerId): void {
    const session = this.live?.session;
    if (session === undefined || this.closed || !session.holds(id)) return;
    if (id === session.ownerId && session.phase === 'waiting') {
      this.apply(session.close('closed', id));
      return;
    }
    const change = session.leave(id);
    if (id === session.ownerId) this.dismissMember(id, null);
    this.apply(change);
  }

  /** The account is gone (deleted): out, told `reason`. */
  private removeFor(id: PlayerId, reason: RoomClosedReason): void {
    const session = this.live?.session;
    if (session === undefined || this.closed || !session.holds(id)) return;
    if (id === session.ownerId) return this.apply(session.close(reason));
    const change = session.leave(id);
    this.apply({ ...change, out: change.out.map((o) => ({ id: o.id, reason })) });
  }

  /** A suspension (§15, [R53]): a guest goes (at gameOver when it plays); the owner's room closes or is closing. */
  private suspendFor(id: PlayerId): void {
    const session = this.live?.session;
    if (session === undefined || this.closed) return;
    const change = session.suspend(id);
    if (change === null) return;
    if (id === session.ownerId && change.closing === true) this.dismissMember(id, 'closed');
    this.apply(change);
  }

  // -- the commands (16.4א) ------------------------------------------------------------------------------

  private async onCommand(client: Client, type: RoomCommandType, message: unknown): Promise<void> {
    const id = this.playerOf.get(client.sessionId);
    const live = this.live;
    if (id === undefined || live === null || this.closed || this.clientOf.get(id) !== client) return;
    const refused = (reason: RoomCommandRefusal) =>
      this.tell(client, { type: 'commandRefused', command: type, reason });
    if (!this.commands!.take(id).ok) return refused('tooManyRequests');
    const command = roomCommandOf(type, message);
    if (command === null) return refused('badCommand');
    const s = live.session;
    switch (command.type) {
      case 'setReady': {
        const r = s.setReady(id, command.ready);
        if (!r.ok) return refused(r.reason);
        return this.changed();
      }
      case 'setSitOut': {
        const r = s.setSitOut(id, command.sitOut);
        if (!r.ok) return refused(r.reason);
        return this.changed();
      }
      case 'setLocked': {
        const r = s.setLocked(id, command.locked);
        if (!r.ok) return refused(r.reason);
        this.deps.log.info(`${this.log} ${command.locked ? 'locked' : 'unlocked'}`);
        return this.changed();
      }
      case 'setGameType': {
        const r = s.setGameType(id, command.gameType);
        if (!r.ok) return refused(r.reason);
        this.deps.service.saveGameType(live, r.value);
        return this.changed();
      }
      case 'leave': {
        const change = s.leave(id);
        this.deps.log.info(`${this.log} ${id} left`);
        this.dismissMember(id, null);
        return this.apply(change);
      }
      case 'stillHere': {
        const r = s.stillHere(id);
        if (!r.ok) return refused(r.reason);
        if (r.value) this.deps.log.info(`${this.log} the owner is still here`);
        // Answered: the owner's dialog is gone already, nothing to tell.
        this.idleAsked = null;
        return this.changed();
      }
      case 'kick': {
        const r = await this.deps.service.kick(live, id, command.playerId, command.kind);
        if (this.closed) return;
        if (!r.ok) return refused(r.reason);
        this.deps.log.info(`${this.log} ${command.playerId}: ${command.kind} (${r.value.effective})`);
        return this.apply(r.value.change);
      }
      case 'start': {
        const r = s.start(id);
        if (!r.ok) return refused(r.reason);
        this.deps.log.info(`${this.log} the owner started a game: ${r.value.players.join(', ')}`);
        this.changed();
        return this.launchGame(r.value.players);
      }
    }
  }

  /** The game room for the lit lamps, and a seat in it for each player (§9.3). */
  private async launchGame(players: PlayerId[]): Promise<void> {
    const live = this.live!;
    this.ticketed.clear();
    const tickets = await this.deps.service.startGame(
      live,
      players.map((id) => ({ id, name: this.profiles.get(id)?.name ?? id, kinds: this.kinds.get(id) })),
    );
    if (this.closed) return;
    if (tickets === null) return this.gameFailed();
    for (const [id, reservation] of tickets) {
      const client = this.clientOf.get(id);
      // One held (lost while the game opened) gets its seat when it reconnects (onReconnect) or comes back.
      if (client !== undefined && !this.holds.has(client.sessionId) && !this.ticketed.has(id)) {
        this.ticketed.add(id);
        this.tell(client, { type: 'gameTicket', reservation });
      }
    }
  }

  /** A player of the running game on a new connection here: a new seat in the game. */
  private async offerGameSeat(id: PlayerId): Promise<void> {
    const live = this.live!;
    const reservation = await this.deps.service.gameTicketFor(live, id, this.profiles.get(id)?.name ?? id);
    const client = this.clientOf.get(id);
    if (reservation !== null && client !== undefined && !this.closed) {
      this.ticketed.add(id);
      this.tell(client, { type: 'gameTicket', reservation });
    }
  }

  private onGameEvent(event: RoomGameEvent): void {
    const s = this.live?.session;
    if (s === undefined || this.closed) return;
    switch (event.type) {
      case 'countdown':
        s.countdown(event.startsAt);
        return this.changed();
      case 'started':
        s.gameStarted();
        return this.changed();
      case 'playerLeft':
        s.playerLeftGame(event.playerId);
        return this.changed();
      case 'returnedToTable':
        s.returnedToTable(event.playerId);
        return this.changed();
      case 'over':
        return this.apply(s.gameOver());
      case 'failed':
        return this.gameFailed();
      case 'closed':
        for (const id of s.memberIds()) if (s.presenceOf(id) === 'inResults') s.returnedToTable(id);
        return this.changed();
    }
  }

  /** The game room did not open (or nobody came): waiting again, the lamps kept (§9.3). */
  private gameFailed(): void {
    const s = this.live!.session;
    if (s.phase === 'waiting') return;
    const change = s.gameFailed();
    for (const client of this.clientOf.values())
      if (!this.holds.has(client.sessionId)) this.tell(client, { type: 'gameFailed' });
    this.deps.log.warn(`${this.log} the game did not start`);
    this.apply(change);
  }

  // -- the state -----------------------------------------------------------------------------------------

  /** `roomState` to every connected member, each its own copy with a fresh return ticket. */
  private changed(): void {
    const live = this.live!;
    const snap = live.session.snapshot();
    const now = this.deps.now();
    for (const member of snap.members) {
      const client = this.clientOf.get(member.id);
      if (client === undefined || this.holds.has(client.sessionId)) continue;
      // live.code is read on every send: a rotation (A2) shows at once.
      const state = roomStateFor(snap, member.id, {
        code: live.code,
        back: this.deps.service.backFor(live, member.id, member.entry, member.codeStale),
        serverTime: now,
      });
      if (state !== null) this.tell(client, state);
    }
    this.schedule();
  }

  /**
   * A change made by the session: who is out goes, told why; a closed session closes the room. Phase B: the idle
   * question goes to the owner; no answer in time, the room is private now (the row through the service).
   */
  private apply(change: SessionChange): void {
    for (const { id, reason } of change.out) this.dismissMember(id, reason);
    if (change.closed !== null) return this.closeRoom(change.closed);
    if (change.idleCheck !== undefined) {
      this.idleAsked = change.idleCheck;
      this.tellOwner({ type: 'idleCheck', deadline: change.idleCheck });
    }
    if (change.idlePrivate === true) {
      this.idleAsked = null;
      this.deps.service.idleWentPrivate(this.live!);
      this.tellOwner({ type: 'roomNotice', notice: 'privateIdle' });
    }
    this.changed();
  }

  /** A member out: `roomClosed` (when there is a reason), then the connection closes; a held one is let go. */
  private dismissMember(id: PlayerId, reason: RoomClosedReason | null): void {
    const client = this.clientOf.get(id);
    this.clientOf.delete(id);
    this.deps.service.memberOut(this.live!, id);
    if (client !== undefined) this.dismissConnection(client, reason);
  }

  private dismissConnection(client: Client, reason: RoomClosedReason | null): void {
    this.dismissed.add(client.sessionId);
    const hold = this.holds.get(client.sessionId);
    if (hold !== undefined) {
      this.holds.delete(client.sessionId);
      hold(new Error('the place was let go'));
      return;
    }
    if (reason !== null) this.tell(client, { type: 'roomClosed', reason });
    client.leave(CloseCode.CONSENTED);
  }

  private closeRoom(reason: RoomClosedReason): void {
    if (this.closed) return;
    this.closed = true;
    this.clearTimers();
    this.deps.log.info(`${this.log} closed (${reason})`);
    this.deps.service.sessionClosed(this.live!, reason);
    this.releaseHolds();
    this.disconnect(CloseCode.CONSENTED).catch((error: unknown) =>
      this.deps.log.error(`${this.log} close`, error),
    );
  }

  /** The timer of the next deadline (an away place or a reservation running out). */
  private schedule(): void {
    if (this.timer !== null) this.deps.scheduler.clearTimeout(this.timer);
    this.timer = null;
    if (this.closed) return;
    const at = this.live!.session.nextDeadline();
    // nextDeadline() brought the idle clock up to date: a question it closed is taken off the owner's screen.
    if (this.idleAsked !== null && this.live!.session.idleAsking !== this.idleAsked) {
      this.idleAsked = null;
      this.tellOwner({ type: 'idleCheck', deadline: null });
    }
    if (at === null) return;
    this.timer = this.deps.scheduler.setTimeout(
      () => {
        this.timer = null;
        if (this.closed) return;
        const change = this.live!.session.expire();
        if (
          change.out.length === 0 &&
          change.closed === null &&
          change.closing !== true &&
          change.idleCheck === undefined &&
          change.idlePrivate !== true
        )
          return this.schedule();
        this.apply(change);
      },
      Math.max(0, at - this.deps.now()),
    );
  }

  /** The return tickets are signed again every ROOM_RULES.backRefreshMs (15). */
  private scheduleRefresh(): void {
    this.refreshTimer = this.deps.scheduler.setTimeout(() => {
      this.refreshTimer = null;
      if (this.closed) return;
      this.changed();
      this.scheduleRefresh();
    }, ROOM_RULES.backRefreshMs);
  }

  private clearTimers(): void {
    if (this.timer !== null) this.deps.scheduler.clearTimeout(this.timer);
    if (this.refreshTimer !== null) this.deps.scheduler.clearTimeout(this.refreshTimer);
    this.timer = null;
    this.refreshTimer = null;
  }

  /** [D85c] A block between two members: one of them is out, told only "removed". */
  private watchBlocks(): void {
    const blocks = this.deps.blocks;
    if (blocks === undefined) return;
    this.stopBlocks = blocks.subscribe((change) => {
      if (!change.blocked || this.closed) return;
      const r = this.live!.session.block(change.blockerId, change.blockedId);
      if (r === null) return;
      this.apply(r);
    });
  }

  private releaseHolds(): void {
    const holds = [...this.holds.entries()];
    this.holds.clear();
    for (const [sessionId, letGo] of holds) {
      this.dismissed.add(sessionId);
      letGo(new Error('the room closed'));
    }
  }

  private tell(client: Client, message: RoomServerMessage): void {
    client.send(message.type, message);
  }
}
