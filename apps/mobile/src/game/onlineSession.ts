import type {
  Clock,
  GameMode,
  GameState,
  GameType,
  GameView,
  HostUpdate,
  PlayerId,
} from '@sudoku-fight/engine';
import { type MatchSeatReservation, parseQueueKey, type QueueKey } from '@sudoku-fight/protocol';

import type { OnlineError } from '../net/errors';
import type { DevRoomOptions } from '../net/onlineClient';
import type { LobbyInfo, OnlineInfo, RemoteGameHost } from '../net/remoteGameHost';
import { gameEndProps, gameStartProps } from './analyticsProps';

/**
 * A game on the server (work plan stage 7, spec §16–§18), with the surface the game screen uses for a practice
 * session (session.ts): `host` (the GameHost interface: here a RemoteGameHost), `clock` (the SERVER's clock,
 * synced by ping/pong, which every deadline of the view is in), getView, subscribe, close, and endPractice,
 * which in a ranked game is the surrender (spec §6.6: after the player confirmed).
 *
 * Unlike a practice nothing is saved on the phone: the server keeps the ranked game (spec §16.2; stage 9
 * stores it). Analytics (spec §22): game_start when this session sees the game begin (its first snapshot is
 * the game as created, before the start: a rejoin mid-game is not a new start) and game_end when it sees
 * the end; `reconnect` and `latency_sample` come from the host itself. The end (or leaving a running game) also
 * goes to `onEnd`, so the account's rating follows the game however the screens are left.
 *
 * Before the game there is no view: `online` (the host's OnlineInfo) says what to show instead (connecting,
 * the lobby, a refusal). Pure: no React Native; the host comes in ready made (net/device.ts on the phone, a
 * fake server in tests).
 *
 * A permanent room's game (rooms spec 16.4א): the session enters with the seat its `gameTicket` reserved. Its
 * game is a ranked game without ratings: the same analytics, with `friends: true` on game_start and game_end
 * (the history's name for a room's game, D168). Never a code or an id in them.
 */

/**
 * How the session gets into its room: a new private room (dev, stage 7), one by its code, or (stage 9) the
 * seat matchmaking reserved for this player in a ranked match's room (net/matchmaking.ts, at "found").
 */
export type OnlineRequest =
  | { kind: 'create'; options: DevRoomOptions }
  /**
   * `gameType`: what a rejoined match's room plays, before its game says so; `queueKey`: the queue of a ranked
   * match's room joined again by its id (its results' "משחק חדש" searches there again).
   */
  | { kind: 'join'; code: string; gameType?: GameType; queueKey?: QueueKey }
  | { kind: 'match'; queueKey: QueueKey; matchId: string; reservation: MatchSeatReservation }
  | RoomGameRequest;

/**
 * A permanent room's game (rooms spec 16.4א, phase A1): the seat its `gameTicket` reserved in the room's game
 * room (`roomGame`, a GameRoom: the game speaks GameRoom's messages, unchanged). Never rated (`isFriends`); the
 * room itself goes on around it (state/roomStore.ts).
 */
export interface RoomGameRequest {
  kind: 'room';
  /** The permanent room's id (rooms.id), never its code. */
  roomId: string;
  reservation: MatchSeatReservation;
  /** The room's game type, before the game says so. */
  gameType: GameType;
}

/** The connection, as the game screen follows it. */
export interface SessionConnection {
  readonly info: OnlineInfo;
  subscribe(listener: (info: OnlineInfo) => void): () => void;
  /** The game's grace period (its rules; a dev room may shorten it); null before the game. */
  readonly graceMs: number | null;
  /**
   * The game's soft phase before that grace [D42] (rules.softGraceMs; 0 from an older server without one);
   * null before the game.
   */
  readonly softGraceMs: number | null;
}

/** The analytics an online session sends: the game's. */
export type OnlineTrackName = 'game_start' | 'game_end';

export type OnlineTrack = (name: OnlineTrackName, props: Record<string, string | number | boolean>) => void;

/**
 * A player's public profile beyond what the game's config says: their avatar and country. A ranked match has
 * them from matchmaking's "found" (protocol MatchPlayer); the game screen and the results draw opponents with
 * them (screens/game SessionProfile). "found" also gives their name and rating, for the loading card of a
 * match's room (Loading.dc.html) before the game's snapshot names them.
 */
export interface OnlineProfile {
  /** protocol AvatarId, or av00. */
  avatarId: string | null;
  /** ISO alpha-2. */
  country: string | null;
  name?: string;
  /** In the match's rating key. */
  rating?: number;
  /** Still in the first 10 games of that key. */
  provisional?: boolean;
}

export type OnlineProfiles = Readonly<Partial<Record<PlayerId, OnlineProfile>>>;

/**
 * How this session's game ended for this player: it is over (`left` false), or the session closed while it ran
 * (`left` true: the server's grace runs, then abandonment [D32]). The session says it whatever the screens do
 * (Android back from the results, the game screen's home, leaving a running game); what it means for the
 * account's numbers is decided elsewhere (game/rankedEnd.ts, progress/rankedRefresh.ts).
 */
export interface OnlineEnd {
  state: GameState;
  playerId: PlayerId;
  left: boolean;
}

export interface OnlineSessionDeps {
  host: RemoteGameHost;
  request: OnlineRequest;
  track?: OnlineTrack;
  /** Where a failed create or join is reported (the host's `online` shows it too). */
  onError?: (error: OnlineError) => void;
  /** The players' avatars and countries, when known before the game (a ranked match's "found"). */
  profiles?: OnlineProfiles | null;
  /** The game's end, once (see OnlineEnd); a listener that throws breaks nothing. */
  onEnd?: (end: OnlineEnd) => void;
}

let sessions = 0;

export class OnlineSession {
  readonly kind = 'online' as const;
  readonly mode: GameMode = 'ranked';
  /** Unique per session (a retry is a new session): React keys. */
  readonly key: string;
  readonly host: RemoteGameHost;
  readonly request: OnlineRequest;
  /** The server's clock: what the view's deadlines (expiresAt, graceEndsAt) are in. */
  readonly clock: Clock;
  readonly connection: SessionConnection;
  /** Settles once the room is joined or refused (never rejects: the refusal is in `online`). */
  readonly ready: Promise<void>;

  /** The profiles given before the game (a ranked match's "found"); else the lobby's, while it is the same. */
  private readonly given: OnlineProfiles | null;
  private lobbyProfiles: { lobby: LobbyInfo | null; profiles: OnlineProfiles | null } = {
    lobby: null,
    profiles: null,
  };
  private started = false;
  private ended = false;
  private closed = false;
  private readonly unsubscribe: () => void;
  private readonly track: OnlineTrack | undefined;
  private readonly onEnd: ((end: OnlineEnd) => void) | undefined;

  constructor({ host, request, track, onError, profiles = null, onEnd }: OnlineSessionDeps) {
    this.key = `online-${++sessions}`;
    this.host = host;
    this.request = request;
    this.given = profiles;
    this.clock = host.clock;
    this.track = track;
    this.onEnd = onEnd;
    const self = this;
    this.connection = {
      get info() {
        return self.host.online;
      },
      subscribe: (listener) => self.host.subscribeOnline(listener),
      get graceMs() {
        return self.graceMs;
      },
      get softGraceMs() {
        return self.softGraceMs;
      },
    };
    // Before any screen: the start and the end are counted however the screens come and go.
    this.unsubscribe = host.subscribe((update) => this.onUpdate(update));
    const open: Promise<unknown> =
      request.kind === 'create'
        ? host.create(request.options)
        : request.kind === 'join'
          ? host.join(request.code)
          : host.enterReserved(request.reservation);
    this.ready = open.then(
      () => undefined,
      (error: OnlineError) => {
        onError?.(error);
      },
    );
  }

  /**
   * The players' avatars and countries by id, for the game screen and the results: a ranked match's from its
   * "found", else from the lobby when its seats carry them (a match room's, for an app that came back with
   * nothing kept). Null for a dev room (its lobby has names only) and before any lobby.
   */
  get profiles(): OnlineProfiles | null {
    if (this.given) return this.given;
    const lobby = this.host.online.lobby;
    // The same object for the same lobby: the screens memoize on it.
    if (lobby !== this.lobbyProfiles.lobby) this.lobbyProfiles = { lobby, profiles: profilesOfLobby(lobby) };
    return this.lobbyProfiles.profiles;
  }

  /** The game's id once the server sent it; before that, this session's own key. */
  get id(): string {
    return this.host.game?.config.id ?? this.key;
  }

  /** This player, as the server named it ('' until the lobby or the snapshot). */
  get playerId(): PlayerId {
    return this.host.playerId;
  }

  get online(): OnlineInfo {
    return this.host.online;
  }

  /** The game's type: the server's word once the game (or the lobby) came, else what was asked for. */
  get gameType(): GameType {
    return (
      this.host.game?.config.gameType ??
      this.host.online.lobby?.gameType ??
      (this.request.kind === 'create' ? this.request.options.gameType : undefined) ??
      (this.request.kind === 'join' ? this.request.gameType : undefined) ??
      (this.request.kind === 'match' ? parseQueueKey(this.request.queueKey)?.gameType : undefined) ??
      (this.request.kind === 'room' ? this.request.gameType : undefined) ??
      'fast'
    );
  }

  /**
   * A permanent room's game: never rated [D81a], kept in the history with its replay (as games.mode 'friends',
   * D168), and not a game for "עוד סיבוב".
   */
  get isFriends(): boolean {
    return this.request.kind === 'room';
  }

  /** A permanent room's game (rooms spec 16.4א): its room's id; null for any other game. */
  get roomId(): string | null {
    return this.request.kind === 'room' ? this.request.roomId : null;
  }

  /**
   * The matchmaking queue a ranked match came from (stage 9), also when its room was joined again by its id;
   * null for any other room by code.
   */
  get queueKey(): QueueKey | null {
    if (this.request.kind === 'match') return this.request.queueKey;
    return this.request.kind === 'join' ? (this.request.queueKey ?? null) : null;
  }

  /** A game is here: getView() works. */
  get hasGame(): boolean {
    return this.host.game !== null;
  }

  /** The game's grace period (rules.graceMs, a dev room may shorten it); null before the game. */
  get graceMs(): number | null {
    return this.host.game?.config.rules.graceMs ?? null;
  }

  /** The game's soft phase of a lost connection [D42] (0 when its rules have none); null before the game. */
  get softGraceMs(): number | null {
    const rules = this.host.game?.config.rules;
    return rules ? (rules.softGraceMs ?? 0) : null;
  }

  getView(): GameView {
    return this.host.getView();
  }

  subscribe(onUpdate: (update: HostUpdate) => void): () => void {
    return this.host.subscribe(onUpdate);
  }

  subscribeOnline(listener: (info: OnlineInfo) => void): () => void {
    return this.host.subscribeOnline(listener);
  }

  /** Ranked (spec §6.6): the surrender, once the player confirmed; with 2 players an immediate loss. */
  endPractice(): void {
    this.surrender();
  }

  surrender(): void {
    if (this.closed || this.host.game?.status === 'over') return;
    this.host.surrender();
  }

  /** Leaves the room (during a game the server's grace runs, then abandonment [D32]) and stops every timer. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    // Left while the game runs: the server ends it for this player when the grace runs out.
    const game = this.host.game;
    if (!this.ended && game && game.status !== 'over')
      this.ends({ state: game, playerId: this.playerId, left: true });
    this.unsubscribe();
    this.host.close();
  }

  // -----------------------------------------------------------------------------------------------------

  private onUpdate(update: HostUpdate): void {
    if (update.kind !== 'events') return;
    const state = this.host.game;
    if (!state) return;
    // The first snapshot is the game as created ('waiting'): this session sees it begin.
    if (!this.started && update.events.length === 0 && state.status === 'waiting') {
      this.started = true;
      this.send('game_start', {
        ...gameStartProps(state.config.mode, state.config.gameType, players(state)),
        ...this.friendsFlag(),
      });
    }
    if (!this.ended && state.status === 'over' && state.result) {
      this.ended = true;
      this.send('game_end', {
        ...gameEndProps(state.config.mode, state.result, this.playerId),
        ...this.friendsFlag(),
      });
      this.ends({ state, playerId: this.playerId, left: false });
    }
  }

  /** `friends: true` on a room's game_start and game_end (protocol telemetry.ts). */
  private friendsFlag(): { friends?: true } {
    return this.isFriends ? { friends: true } : {};
  }

  private send(name: OnlineTrackName, props: Record<string, string | number | boolean>): void {
    try {
      this.track?.(name, props);
    } catch {
      // Analytics never breaks a game.
    }
  }

  private ends(end: OnlineEnd): void {
    try {
      this.onEnd?.(end);
    } catch {
      // The account's refresh never breaks a game.
    }
  }
}

const players = (state: GameState): number => state.config.players.length;

/**
 * The avatars and countries a lobby's seats carry (a match room's, protocol LobbyPlayer); a dev room's seats
 * have names only: null. Names and ratings stay out: the loading card's are a ranked match's (OnlineProfile).
 */
function profilesOfLobby(lobby: LobbyInfo | null): OnlineProfiles | null {
  const seats = (lobby?.players ?? []).filter((p) => p.avatarId !== undefined || p.country !== undefined);
  if (seats.length === 0) return null;
  return Object.fromEntries(
    seats.map((p) => [p.id, { avatarId: p.avatarId ?? null, country: p.country ?? null }]),
  );
}

/** Whether a session in the store is an online one. */
export const isOnlineSession = (session: unknown): session is OnlineSession =>
  session instanceof OnlineSession;
