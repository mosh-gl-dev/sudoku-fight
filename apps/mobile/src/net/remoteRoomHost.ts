import { INTERFERENCE_KINDS, type PlayerId } from '@sudoku-fight/engine';
import {
  type CurrentRoom,
  currentRoomOf,
  gateSummary,
  isEnterableVisitedState,
  isRoomLanguage,
  type MatchSeatReservation,
  type MyRoom,
  normalizeRoomCode,
  type PublicRoomsQuery,
  type PublicRoomsResponse,
  readRoomServerMessage,
  ROOM_SERVER_MESSAGE_TYPES,
  type RoomBan,
  type RoomClosedReason,
  type RoomCommand,
  type RoomCloseReason,
  type RoomEnterVia,
  type RoomEntryOptions,
  roomEnterResultOf,
  type RoomEventName,
  type RoomHost,
  type RoomHostEvent,
  type RoomPatchMineRequest,
  type RoomsProblem,
  type RoomsResult,
  type RoomTicket,
  type RoomView,
  roomViewOf,
  type VisitedRoom,
} from '@sudoku-fight/protocol';

import { ROOMS_UI } from '../config/rooms';
import type { RoomsHttp } from './rooms';

/**
 * The app's RoomHost (rooms spec 16.2, 16.4א; protocol rooms.ts): the permanent room as the screens use it.
 *
 * - Entering (enterMine, joinByCode, joinVisited, returnTo): the HTTP route answers a RoomTicket, whose
 *   reservation joins the waiting room (`room` in Colyseus) at once. From then on every `roomState` (each
 *   receiver its own copy) comes as a RoomView through subscribe(), and the other messages (gameTicket,
 *   commandRefused, gameFailed, roomClosed) through onEvent(). A code is checked here first: anything that is
 *   not a code (six digits too, D167) is `badRequest`, with no call (3.2).
 * - The current room is kept as { roomId, back, until, mine } (current()), never the code (16.3): `back` is the
 *   latest return ticket (the ticket's, then each roomState's), `until` how long the server holds the place.
 * - The connection dropped (not closed by the server): `connection: lost`, and the way back is tried after the
 *   waits of ROOMS_UI.returnRetryMs (POST /v1/rooms/back; my own room: mine/enter) until the place is gone
 *   (`until`). `roomClosed serverRestart`: `connection: serverUpdating`, the same tries for
 *   ROOMS_UI.serverUpdateWindowMs (a guest's `notOpen` meanwhile only means the owner is not back yet). Back
 *   in: `connection: back`. Out for good: a roomClosed event (`kicked` when the return said so; else
 *   `closed`), and the room is forgotten. The table keeps its last picture while it tries.
 * - leave(): `leave` to the server, the connection closed, the room forgotten.
 *
 * Analytics (protocol telemetry.ts, generation 4; never a code, an id or a name): room_enter {via, result} per
 * entry asked for (a return of the same connection is not one); room_open when my own room's session opens
 * with my entry; room_close {reason, sec, games, peakMembers} once this phone is out of the room (`left` on
 * purpose); room_game_start {players, members, waitedSec} per gameTicket; room_ready, room_lock and room_kick
 * as the commands go; rooms_visited {shown, open} per list read; room_ban_lift per ban lifted; room_settings
 * {tagline, visibility, limitedKeys} per settings change the server took (A2, B), and room_code_rotate {left} per
 * rotation (A2); room_game_back {sec} when the results' "חזרה לחדר" takes the phone back to the table (gameBack()).
 * Phase B (the public rooms): room_enter {via: 'list'} and, on a refusal, rooms_join_refused {reason} per
 * "הצטרף" (joinPublic); rooms_list {shown, joinable} and rooms_search {results} when the Rooms tab asks for them
 * (publicRooms' `report`). room_open carries the visibility the ticket says.
 *
 * My own room's entry (enterMine, and its way back) sends the app's language (`appLanguage`, a ROOM_LANGUAGES id):
 * the room's language for the session while "שפת החדר" is automatic [R25].
 *
 * Pure: the routes, the connection, the clock and the timers come in (net/roomsDevice.ts on the phone, fakes
 * in tests).
 */

/** A joined waiting room, as the host uses it. */
export interface RoomConnection {
  /** Every message of the room, by its Colyseus type. */
  onMessage(listener: (type: string, payload: unknown) => void): void;
  /** The connection is gone (closed by the server, or dropped). */
  onLeave(listener: (code: number) => void): void;
  send(type: string, payload: object): void;
  /** Closes it on purpose. */
  leave(): Promise<void>;
}

/** Joins the waiting room with a ticket's reservation. Rejects when it can't. */
export type RoomConnector = (reservation: MatchSeatReservation) => Promise<RoomConnection>;

export type RoomTrack = (name: RoomEventName, props: Record<string, string | number | boolean>) => void;

export interface RemoteRoomHostDeps {
  /** The routes for whoever is signed in now; null when nobody is (`unauthorized`). */
  http: () => RoomsHttp | null;
  connect: RoomConnector;
  /** The phone's clock (epoch ms). */
  now: () => number;
  setTimeout?: (callback: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
  /** The interference kinds this app can show [D47]; every kind of the engine by default. */
  interferenceKinds?: readonly string[];
  track?: RoomTrack;
  /** Diagnostics: never a code, a token or a name. */
  log?: (line: string) => void;
  /** The app's language now (i18n), sent with my own room's entry; anything not a ROOM_LANGUAGES id is left out. */
  appLanguage?: () => string | null;
  settings?: Pick<typeof ROOMS_UI, 'returnRetryMs' | 'serverUpdateWindowMs'>;
}

/** How a code entry began, for room_enter: typed or pasted, or a room link. */
export interface RoomCodeEntryOptions extends RoomEntryOptions {
  via?: 'code' | 'link';
}

/** The way back to a room, as the phone keeps it; `mine`: my own room (mine/enter). */
export type RoomReturn = Pick<CurrentRoom, 'roomId' | 'back'> & { mine?: boolean };

type Returning = { reason: 'lost' | 'serverUpdating'; deadline: number; tries: number; timer: unknown };

/** What room_close and room_game_start count, from this phone's entry into a room to its way out. */
type Stay = { roomId: string; since: number; games: number; peakMembers: number; waitingSince: number };

const failed = (code: RoomsProblem['code']): { ok: false; problem: RoomsProblem } => ({
  ok: false,
  problem: { code },
});

/** Answers that say nothing about the place: the way back is tried again. */
const PASSING: readonly RoomsProblem['code'][] = [
  'network',
  'unavailable',
  'internal',
  'roomsBusy',
  'tooManyRequests',
  'disabled',
];

export class RemoteRoomHost implements RoomHost {
  private view: RoomView | null = null;
  private room: { roomId: string; back: string; mine: boolean; until: number } | null = null;
  private connection: RoomConnection | null = null;
  /** Grows with every connection made or dropped: an older one's messages are not heard. */
  private generation = 0;
  private returning: Returning | null = null;
  private stay: Stay | null = null;
  /** The kinds of the bans read last ("חסומים"), for room_ban_lift. */
  private banKinds = new Map<string, 'kick' | 'ban'>();
  private readonly viewListeners = new Set<(view: RoomView | null) => void>();
  private readonly eventListeners = new Set<(event: RoomHostEvent) => void>();
  private readonly kinds: string[];
  private readonly settings: Pick<typeof ROOMS_UI, 'returnRetryMs' | 'serverUpdateWindowMs'>;

  constructor(private readonly deps: RemoteRoomHostDeps) {
    this.kinds = [...(deps.interferenceKinds ?? INTERFERENCE_KINDS)];
    this.settings = deps.settings ?? ROOMS_UI;
  }

  // -- entering -------------------------------------------------------------------------------------------

  enterMine(opts: RoomEntryOptions = {}): Promise<RoomsResult<RoomTicket>> {
    return this.enter('mine', true, (http) => http.enterMine({ ...this.mineBody(), ...leaveOf(opts) }));
  }

  joinByCode(code: string, opts: RoomCodeEntryOptions = {}): Promise<RoomsResult<RoomTicket>> {
    const via = opts.via ?? 'code';
    const read = normalizeRoomCode(code);
    if (read.kind !== 'code') {
      const out = failed('badRequest');
      this.trackEnter(via, out.problem.code);
      return Promise.resolve(out);
    }
    return this.enter(via, false, (http) =>
      http.codeJoin({ code: read.code, interferenceKinds: this.kinds, ...leaveOf(opts) }),
    );
  }

  joinVisited(roomId: string, opts: RoomEntryOptions = {}): Promise<RoomsResult<RoomTicket>> {
    return this.enter('visited', false, (http) =>
      http.visitedJoin({ roomId, interferenceKinds: this.kinds, ...leaveOf(opts) }),
    );
  }

  /** "הצטרף" on a card of the Rooms tab (phase B): by the room's id, never a code. */
  async joinPublic(roomId: string, opts: RoomEntryOptions = {}): Promise<RoomsResult<RoomTicket>> {
    const result = await this.enter('list', false, (http) =>
      http.publicJoin({ roomId, interferenceKinds: this.kinds, ...leaveOf(opts) }),
    );
    if (!result.ok) this.track('rooms_join_refused', { reason: roomEnterResultOf(result.problem.code) });
    return result;
  }

  /** POST /v1/rooms/back with the room as the phone keeps it; my own room: mine/enter. */
  returnTo(current: RoomReturn): Promise<RoomsResult<RoomTicket>> {
    if (current.mine) return this.enter('back', true, (http) => http.enterMine(this.mineBody()));
    return this.enter('back', false, (http) =>
      http.back({ roomId: current.roomId, back: current.back, interferenceKinds: this.kinds }),
    );
  }

  // -- in the room ----------------------------------------------------------------------------------------

  state(): RoomView | null {
    return this.view;
  }

  /** The room this phone is in, as it keeps it (never the code); null outside a room. */
  current(): CurrentRoom | null {
    const r = this.room;
    return r ? { roomId: r.roomId, back: r.back, until: r.until, mine: r.mine } : null;
  }

  /** Trying to get back into the room (a lost connection, a server update). */
  get reconnecting(): 'lost' | 'serverUpdating' | null {
    return this.returning?.reason ?? null;
  }

  subscribe(listener: (view: RoomView | null) => void): () => void {
    this.viewListeners.add(listener);
    return () => this.viewListeners.delete(listener);
  }

  onEvent(listener: (event: RoomHostEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  send(command: RoomCommand): void {
    const connection = this.connection;
    if (!connection) return;
    try {
      connection.send(command.type, command);
    } catch {
      this.log(`room: could not send ${command.type}`);
      return;
    }
    this.trackCommand(command);
  }

  async leave(): Promise<void> {
    const connection = this.connection;
    this.endStay('left');
    this.forget();
    if (!connection) return;
    try {
      connection.send('leave', { type: 'leave' });
    } catch {
      // closing the connection leaves too
    }
    await connection.leave().catch(() => undefined);
  }

  /** Back in the foreground: a way back that is waiting is tried now. */
  wake(): void {
    const r = this.returning;
    if (!r) return;
    this.clearTimer();
    this.tryReturn();
  }

  /** Lets go of everything without telling the server (tests, a sign-out). */
  close(): void {
    const connection = this.connection;
    this.forget();
    void connection?.leave().catch(() => undefined);
  }

  // -- lists ----------------------------------------------------------------------------------------------

  visited(): Promise<RoomsResult<VisitedRoom[]>> {
    return this.http((h) => h.visited()).then((result) => {
      if (result.ok)
        this.track('rooms_visited', {
          shown: result.value.length,
          open: result.value.filter((r) => isEnterableVisitedState(r.state)).length,
        });
      return result;
    });
  }

  removeVisited(roomId: string): Promise<RoomsResult<void>> {
    return this.http((h) => h.removeVisited(roomId));
  }

  /**
   * A page of the Rooms tab's list (phase B). `report`: the tab's first page as it opens (rooms_list) or a search
   * the server answered (rooms_search); a refresh or the next page reports nothing.
   */
  publicRooms(
    query: PublicRoomsQuery = {},
    report?: 'list' | 'search',
  ): Promise<RoomsResult<PublicRoomsResponse>> {
    return this.http((h) => h.publicList(query)).then((result) => {
      if (result.ok && report === 'list')
        this.track('rooms_list', {
          shown: result.value.rooms.length,
          joinable: result.value.rooms.filter((r) => r.state === 'open' || r.state === 'playing').length,
        });
      if (result.ok && report === 'search') this.track('rooms_search', { results: result.value.total });
      return result;
    });
  }

  myRoom(): Promise<RoomsResult<MyRoom | null>> {
    return this.http((h) => h.mine());
  }

  bans(): Promise<RoomsResult<RoomBan[]>> {
    return this.http((h) => h.bans()).then((result) => {
      if (result.ok) this.banKinds = new Map(result.value.map((b) => [b.playerId, b.kind]));
      return result;
    });
  }

  liftBan(playerId: PlayerId): Promise<RoomsResult<void>> {
    return this.http((h) => h.liftBan(playerId)).then((result) => {
      const kind = this.banKinds.get(playerId);
      if (result.ok && kind) this.track('room_ban_lift', { kind });
      return result;
    });
  }

  // -- my room's settings (A2) ----------------------------------------------------------------------------

  /** My room's settings (any of them); room_settings with what the room has now (never the gate's numbers). */
  updateMine(patch: RoomPatchMineRequest): Promise<RoomsResult<MyRoom>> {
    return this.http((h) => h.patchMine(patch)).then((result) => {
      if (result.ok)
        this.track('room_settings', {
          tagline: result.value.tagline ?? 'none',
          visibility: result.value.visibility,
          limitedKeys: gateSummary(result.value.gate).length,
        });
      return result;
    });
  }

  /** "החלף קוד": the new code comes in the answer and in the next roomState; the host keeps none (16.3). */
  rotateCode(): Promise<RoomsResult<MyRoom>> {
    return this.http((h) => h.rotateCode()).then((result) => {
      if (result.ok) {
        this.log('room: code rotated');
        this.track('room_code_rotate', { left: result.value.rotations.left });
      }
      return result;
    });
  }

  /** The results' "חזרה לחדר" (9.6): back at the table `sinceMs` after the game ended. */
  gameBack(sinceMs: number): void {
    this.track('room_game_back', { sec: Math.max(0, Math.round(sinceMs / 1000)) });
  }

  // -- inside ---------------------------------------------------------------------------------------------

  /** mine/enter's body: the interference kinds, and the app's language when it is a room language [R25]. */
  private mineBody(): { interferenceKinds: string[]; appLanguage?: string } {
    let language: string | null = null;
    try {
      language = this.deps.appLanguage?.() ?? null;
    } catch {
      language = null;
    }
    return isRoomLanguage(language)
      ? { interferenceKinds: this.kinds, appLanguage: language }
      : { interferenceKinds: this.kinds };
  }

  private http<T>(call: (http: RoomsHttp) => Promise<RoomsResult<T>>): Promise<RoomsResult<T>> {
    const http = this.deps.http();
    if (!http) return Promise.resolve(failed('unauthorized'));
    return call(http).catch(() => failed('internal'));
  }

  private async enter(
    via: RoomEnterVia,
    mine: boolean,
    call: (http: RoomsHttp) => Promise<RoomsResult<RoomTicket>>,
  ): Promise<RoomsResult<RoomTicket>> {
    const result = await this.http(call);
    if (!result.ok) {
      this.trackEnter(via, result.problem.code);
      this.log(`room: entry refused: ${result.problem.code}`);
      return result;
    }
    const joined = await this.attach(result.value, mine);
    if (joined === 'failed') this.forget();
    this.trackEnter(via, joined === 'ok' ? 'ok' : 'network');
    // My own room, and nobody else in it: this entry opened its session.
    if (joined === 'ok' && mine && via === 'mine' && result.value.room.members <= 1)
      this.track('room_open', { visibility: result.value.room.visibility });
    return joined === 'ok' ? result : failed('network');
  }

  /**
   * Joins the waiting room with a ticket: `ok`, `failed` (the connection could not be made; the caller decides
   * what is left), or `stale` (a newer entry or a leave came meanwhile).
   */
  private async attach(ticket: RoomTicket, mine: boolean): Promise<'ok' | 'failed' | 'stale'> {
    const mineNow = ++this.generation;
    this.stopReturning();
    const previous = this.connection;
    this.connection = null;
    // Another room (the server moved this account with leaveRoom), or the same one again: the old connection
    // goes without a word; its last messages are not heard any more.
    void previous?.leave().catch(() => undefined);
    let connection: RoomConnection;
    try {
      connection = await this.deps.connect(ticket.reservation);
    } catch {
      this.log('room: could not join the waiting room');
      return mineNow === this.generation ? 'failed' : 'stale';
    }
    if (mineNow !== this.generation) {
      void connection.leave().catch(() => undefined);
      return 'stale';
    }
    if (this.view && this.view.roomId !== ticket.room.roomId) this.setView(null);
    if (this.stay && this.stay.roomId !== ticket.room.roomId) this.endStay('left');
    if (!this.stay) {
      const now = this.deps.now();
      this.stay = { roomId: ticket.room.roomId, since: now, games: 0, peakMembers: 1, waitingSince: now };
    }
    this.connection = connection;
    this.room = {
      roomId: ticket.room.roomId,
      back: ticket.back,
      mine,
      until: currentRoomOf(ticket.room.roomId, ticket.back, mine ? 'owner' : 'guest', this.deps.now()).until,
    };
    connection.onMessage((type, payload) => {
      if (mineNow === this.generation) this.onMessage(type, payload);
    });
    connection.onLeave((code) => {
      if (mineNow === this.generation) this.onDrop(code);
    });
    return 'ok';
  }

  private onMessage(type: string, payload: unknown): void {
    const message = readRoomServerMessage(type, payload);
    if (!message) {
      this.log(
        `room: unreadable message ${(ROOM_SERVER_MESSAGE_TYPES as readonly string[]).includes(type) ? type : 'unknown'}`,
      );
      return;
    }
    switch (message.type) {
      case 'roomState': {
        const view = roomViewOf(message, this.deps.now());
        const role = view.isOwner ? 'owner' : 'guest';
        this.room = {
          roomId: message.roomId,
          back: message.back,
          mine: view.isOwner,
          until: currentRoomOf(message.roomId, message.back, role, this.deps.now(), message.visibility).until,
        };
        if (this.stay) this.stay.peakMembers = Math.max(this.stay.peakMembers, message.members.length);
        this.setView(view);
        return;
      }
      case 'gameTicket': {
        const stay = this.stay;
        if (stay) {
          const now = this.deps.now();
          stay.games++;
          this.track('room_game_start', {
            players: this.view?.game?.players.length ?? this.view?.lit ?? 0,
            members: this.view?.members.length ?? 0,
            waitedSec: Math.max(0, Math.round((now - stay.waitingSince) / 1000)),
          });
          stay.waitingSince = now;
        }
        this.emit(message);
        return;
      }
      case 'roomClosed':
        if (message.reason === 'serverRestart') {
          this.dropConnection();
          this.startReturning('serverUpdating');
          return;
        }
        this.closeWith(message.reason);
        return;
      default:
        this.emit(message);
    }
  }

  /** The connection is gone without a roomClosed: the place is held; the way back is tried. */
  private onDrop(code: number): void {
    this.log(`room: connection lost (${code})`);
    this.dropConnection();
    if (this.room) this.startReturning('lost');
  }

  private dropConnection(): void {
    this.generation++;
    this.connection = null;
  }

  private startReturning(reason: Returning['reason']): void {
    const room = this.room;
    if (!room) return;
    this.stopReturning();
    const now = this.deps.now();
    const deadline = reason === 'serverUpdating' ? now + this.settings.serverUpdateWindowMs : room.until;
    this.returning = { reason, deadline, tries: 0, timer: null };
    this.emit({ type: 'connection', state: reason });
    this.schedule();
  }

  private schedule(): void {
    const r = this.returning;
    if (!r) return;
    const waits = this.settings.returnRetryMs;
    const wait = waits[Math.min(r.tries, waits.length - 1)] ?? 0;
    const set = this.deps.setTimeout ?? ((cb, ms) => setTimeout(cb, ms));
    r.timer = set(() => {
      r.timer = null;
      this.tryReturn();
    }, wait);
  }

  private tryReturn(): void {
    const r = this.returning;
    const room = this.room;
    if (!r || !room) return;
    if (this.deps.now() > r.deadline) {
      this.closeWith('closed');
      return;
    }
    r.tries++;
    const asked = r;
    const call = (http: RoomsHttp) =>
      room.mine
        ? http.enterMine(this.mineBody())
        : http.back({ roomId: room.roomId, back: room.back, interferenceKinds: this.kinds });
    void this.http(call).then(async (result) => {
      if (this.returning !== asked) return;
      if (result.ok) {
        const joined = await this.attach(result.value, room.mine);
        if (joined === 'ok') {
          this.log(`room: back after ${asked.reason}`);
          this.emit({ type: 'connection', state: 'back' });
        } else if (joined === 'failed' && this.room) {
          this.returning = { ...asked, timer: null };
          this.schedule();
        }
        return;
      }
      const code = result.problem.code;
      const waitsForOwner = asked.reason === 'serverUpdating' && code === 'notOpen' && !room.mine;
      if (PASSING.includes(code) || waitsForOwner) {
        this.schedule();
        return;
      }
      this.log(`room: no way back: ${code}`);
      this.closeWith(code === 'kicked' ? 'kicked' : 'closed');
    });
  }

  private stopReturning(): void {
    this.clearTimer();
    this.returning = null;
  }

  private clearTimer(): void {
    const timer = this.returning?.timer;
    if (timer == null) return;
    (this.deps.clearTimeout ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)))(timer);
    if (this.returning) this.returning.timer = null;
  }

  /** Out of the room for good: the room is forgotten, and the screens told why. */
  private closeWith(reason: RoomClosedReason): void {
    const connection = this.connection;
    this.endStay(reason);
    this.forget();
    void connection?.leave().catch(() => undefined);
    this.emit({ type: 'roomClosed', reason });
  }

  private forget(): void {
    this.stopReturning();
    this.generation++;
    this.connection = null;
    this.room = null;
    this.setView(null);
  }

  private setView(view: RoomView | null): void {
    if (view === this.view) return;
    this.view = view;
    for (const listener of [...this.viewListeners]) {
      try {
        listener(view);
      } catch {
        this.log('room: a view listener failed');
      }
    }
  }

  private emit(event: RoomHostEvent): void {
    for (const listener of [...this.eventListeners]) {
      try {
        listener(event);
      } catch {
        this.log('room: an event listener failed');
      }
    }
  }

  private trackEnter(via: RoomEnterVia, code: string): void {
    this.track('room_enter', { via, result: roomEnterResultOf(code) });
  }

  /** room_close, once per stay. */
  private endStay(reason: RoomCloseReason): void {
    const stay = this.stay;
    if (!stay) return;
    this.stay = null;
    this.track('room_close', {
      reason,
      sec: Math.max(0, Math.round((this.deps.now() - stay.since) / 1000)),
      games: stay.games,
      peakMembers: stay.peakMembers,
    });
  }

  private trackCommand(command: RoomCommand): void {
    switch (command.type) {
      case 'setReady':
        this.track('room_ready', { on: command.ready, waiting: this.view?.phase === 'playing' });
        return;
      case 'setLocked':
        this.track('room_lock', { on: command.locked });
        return;
      case 'kick': {
        const inRoom = this.view?.members.some((m) => m.id === command.playerId) ?? false;
        this.track('room_kick', { kind: command.kind, from: inRoom ? 'seat' : 'left' });
        return;
      }
      default:
    }
  }

  private track(name: RoomEventName, props: Record<string, string | number | boolean>): void {
    try {
      this.deps.track?.(name, props);
    } catch {
      // analytics never breaks a room
    }
  }

  private log(line: string): void {
    this.deps.log?.(line);
  }
}

const leaveOf = (opts: RoomEntryOptions): RoomEntryOptions => (opts.leaveRoom ? { leaveRoom: true } : {});
