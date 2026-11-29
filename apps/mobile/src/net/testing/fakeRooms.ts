/* Test-only: the permanent rooms' server (rooms spec 16.3, 16.4א) as RemoteRoomHost sees it. */
import type { PlayerId } from '@sudoku-fight/engine';
import type {
  MatchSeatReservation,
  MyRoom,
  PublicRoomCard,
  PublicRoomsResponse,
  RoomBan,
  RoomClosedReason,
  RoomMemberView,
  RoomsProblem,
  RoomsResult,
  RoomStateMessage,
  RoomTicket,
  VisitedRoom,
} from '@sudoku-fight/protocol';

import { RemoteRoomHost, type RemoteRoomHostDeps, type RoomConnection } from '../remoteRoomHost';
import type { RoomsHttp } from '../rooms';

/** A room's id (rooms.id: a lower-case uuid, never the code), its code, and a few players. */
export const ROOM_ID = '0b7c2f8e-4a51-4c7e-9d2a-6f1e3b9c8a01';
export const OTHER_ROOM_ID = '5d1e9a24-7b3c-4f88-a0e2-c4b6d8f0a1b2';
export const ROOM_CODE = 'K7M4QX';
export const ME_ID = 'me';
export const DANA_ID = 'dana';
export const AVI_ID = 'avi';

export const reservationOf = (roomId = 'lobby-1'): MatchSeatReservation => ({
  name: 'room',
  sessionId: `s-${roomId}`,
  roomId,
});

export function ticketOf(
  o: {
    roomId?: string;
    back?: string;
    owner?: string;
    phase?: RoomTicket['room']['phase'];
    visibility?: RoomTicket['room']['visibility'];
    visibilityReset?: RoomTicket['visibilityReset'];
  } = {},
): RoomTicket {
  return {
    ...(o.visibilityReset && { visibilityReset: o.visibilityReset }),
    reservation: reservationOf(),
    room: {
      roomId: o.roomId ?? ROOM_ID,
      owner: { name: o.owner ?? 'Dana', avatarId: 'av00', country: null },
      gameType: 'normal',
      members: 2,
      maxMembers: 4,
      phase: o.phase ?? 'waiting',
      visibility: o.visibility ?? 'private',
    },
    back: o.back ?? 'back-1',
  };
}

export function memberOf(id: PlayerId, o: Partial<RoomMemberView> = {}): RoomMemberView {
  return {
    id,
    name: id === ME_ID ? 'Me' : id[0]!.toUpperCase() + id.slice(1),
    avatarId: 'av00',
    country: null,
    rating: 1200,
    role: 'guest',
    presence: 'here',
    ready: false,
    ...o,
  };
}

/** A roomState as the server sends it to `me` (a guest in Dana's room by default). */
export function roomStateOf(o: Partial<RoomStateMessage> = {}): RoomStateMessage {
  const ownerId = o.ownerId ?? DANA_ID;
  return {
    type: 'roomState',
    roomId: ROOM_ID,
    ownerId,
    me: ME_ID,
    visibility: 'private',
    locked: false,
    gameType: 'normal',
    phase: 'waiting',
    closing: false,
    minPlayers: 2,
    maxMembers: 4,
    members: [
      memberOf(ownerId, { role: 'owner', ready: true }),
      ...(ownerId === ME_ID ? [memberOf(DANA_ID)] : [memberOf(ME_ID)]),
    ],
    back: 'back-2',
    serverTime: 1_000_000,
    ...o,
  };
}

/** My room as GET /v1/rooms/mine answers it (closed, no tagline, every rotation left by default). */
export function myRoomOf(o: Partial<MyRoom> = {}): MyRoom {
  return {
    code: ROOM_CODE,
    gameType: 'normal',
    open: false,
    members: 0,
    maxMembers: 4,
    rotations: { left: 3, max: 3, nextAt: null },
    // Phase B (stage 20): private, no gate, automatic language; the switch off.
    visibility: 'private',
    gate: {},
    settledOnly: false,
    language: null,
    publicCheck: { ok: false, missing: 'switchOff', xp: 0, needXp: 600, level: 1, needLevel: 3 },
    ...o,
  };
}

/** A card of the Rooms tab's list (phase B): Dana's open room by default, two of four seats taken. */
export function publicCardOf(o: Partial<PublicRoomCard> & { name?: string } = {}): PublicRoomCard {
  const { name, ...rest } = o;
  const members = rest.members ?? 2;
  const maxMembers = rest.maxMembers ?? 4;
  return {
    roomId: ROOM_ID,
    owner: { name: name ?? 'Dana', avatarId: 'av00', country: null, league: 'gold', rating: 1318 },
    gameType: 'fast',
    members,
    maxMembers,
    seats: Array.from({ length: maxMembers }, (_, i) => i < members),
    phase: 'waiting',
    state: 'open',
    gate: [],
    settledOnly: false,
    language: 'he',
    playedTogether: false,
    ...rest,
  };
}

/** The code a rotation in the fake gives: always a different one. */
export const ROTATED_CODES = ['P3W8NT', 'H2R7DK', 'X4T9MB', 'C6J3PV'] as const;

/** A joined waiting room the test drives. */
export class FakeRoomConnection implements RoomConnection {
  readonly sent: { type: string; payload: object }[] = [];
  left = false;
  private readonly messageListeners = new Set<(type: string, payload: unknown) => void>();
  private readonly leaveListeners = new Set<(code: number) => void>();

  constructor(readonly reservation: MatchSeatReservation) {}

  onMessage(listener: (type: string, payload: unknown) => void): void {
    this.messageListeners.add(listener);
  }
  onLeave(listener: (code: number) => void): void {
    this.leaveListeners.add(listener);
  }
  send(type: string, payload: object): void {
    this.sent.push({ type, payload });
  }
  leave(): Promise<void> {
    this.left = true;
    return Promise.resolve();
  }

  /** The server says something. */
  emit(type: string, payload: unknown): void {
    for (const l of [...this.messageListeners]) l(type, payload);
  }
  state(o: Partial<RoomStateMessage> = {}): void {
    const { type, ...rest } = roomStateOf(o);
    this.emit(type, rest);
  }
  closed(reason: RoomClosedReason): void {
    this.emit('roomClosed', { reason });
    this.drop(4000);
  }
  /** The connection is gone. */
  drop(code = 1006): void {
    for (const l of [...this.leaveListeners]) l(code);
  }
}

type Route = keyof RoomsHttp;
type Answer = RoomsResult<unknown> | (() => RoomsResult<unknown> | Promise<RoomsResult<unknown>>);

/**
 * The routes and the waiting room. Every route answers `ok` with a sensible value unless `answers` says
 * otherwise (a value or a function, for one call or for all: `once`).
 */
export class FakeRoomsServer {
  readonly calls: { route: Route; body?: unknown }[] = [];
  readonly connections: FakeRoomConnection[] = [];
  /** The next connect() rejects (once each). */
  connectFails = 0;
  visitedRooms: VisitedRoom[] = [];
  myRoomValue: MyRoom | null = null;
  bansValue: RoomBan[] = [];
  /** GET /v1/rooms/public (phase B): every query answers this page unless `answers` says otherwise. */
  publicValue: PublicRoomsResponse = { rooms: [], nextCursor: null, total: 0 };
  private readonly answers = new Map<Route, Answer[]>();
  private readonly always = new Map<Route, Answer>();

  /** The next call of `route` answers this (queued in order). */
  answerOnce(route: Route, answer: Answer): void {
    this.answers.set(route, [...(this.answers.get(route) ?? []), answer]);
  }
  /** Every call of `route` answers this, until changed (null: the default again). */
  answerAlways(route: Route, answer: Answer | null): void {
    if (answer === null) this.always.delete(route);
    else this.always.set(route, answer);
  }
  refuse(route: Route, problem: RoomsProblem, once = true): void {
    const answer: RoomsResult<unknown> = { ok: false, problem };
    if (once) this.answerOnce(route, answer);
    else this.answerAlways(route, answer);
  }

  get last(): FakeRoomConnection | undefined {
    return this.connections[this.connections.length - 1];
  }

  private async answer<T>(route: Route, body: unknown, fallback: () => T): Promise<RoomsResult<T>> {
    this.calls.push(body === undefined ? { route } : { route, body });
    const queued = this.answers.get(route);
    const next = queued?.shift() ?? this.always.get(route);
    if (next === undefined) return { ok: true, value: fallback() };
    const out = typeof next === 'function' ? await next() : next;
    return out as RoomsResult<T>;
  }

  readonly http: RoomsHttp = {
    enterMine: (body) => this.answer('enterMine', body, () => ticketOf({ owner: 'Me' })),
    codeJoin: (body) => this.answer('codeJoin', body, () => ticketOf()),
    back: (body) => this.answer('back', body, () => ticketOf({ roomId: body.roomId })),
    visitedJoin: (body) => this.answer('visitedJoin', body, () => ticketOf({ roomId: body.roomId })),
    mine: () => this.answer('mine', undefined, () => this.myRoomValue),
    bans: () => this.answer('bans', undefined, () => this.bansValue),
    liftBan: (playerId) => this.answer('liftBan', { playerId }, () => undefined),
    visited: () => this.answer('visited', undefined, () => this.visitedRooms),
    removeVisited: (roomId) =>
      this.answer('removeVisited', { roomId }, () => {
        this.visitedRooms = this.visitedRooms.filter((r) => r.roomId !== roomId);
      }),
    // A2 and B: the settings and "החלף קוד" change my room as the server would (myRoomValue, made when there is
    // none). A tagline of null takes it away; every other key given replaces its value.
    patchMine: (body) =>
      this.answer('patchMine', body, () => {
        const { tagline: was, ...rest } = this.myRoomValue ?? myRoomOf();
        const tagline = body.tagline === undefined ? was : body.tagline;
        const room: MyRoom = {
          ...rest,
          ...(body.visibility !== undefined && { visibility: body.visibility }),
          ...(body.gate !== undefined && { gate: body.gate }),
          ...(body.settledOnly !== undefined && { settledOnly: body.settledOnly }),
          ...(body.language !== undefined && { language: body.language }),
        };
        this.myRoomValue = tagline == null ? room : { ...room, tagline };
        return this.myRoomValue;
      }),
    publicList: (query) => this.answer('publicList', query, () => this.publicValue),
    publicJoin: (body) =>
      this.answer('publicJoin', body, () => ticketOf({ roomId: body.roomId, visibility: 'public' })),
    rotateCode: () =>
      this.answer('rotateCode', undefined, () => {
        const room = this.myRoomValue ?? myRoomOf();
        const left = Math.max(0, room.rotations.left - 1);
        const code = ROTATED_CODES.find((c) => c !== room.code) ?? ROTATED_CODES[0];
        this.myRoomValue = {
          ...room,
          code,
          rotations: { ...room.rotations, left, nextAt: room.rotations.nextAt ?? this.rotationNextAt },
        };
        return this.myRoomValue;
      }),
  };

  /** When the fake says the oldest rotation leaves the window (rotations.nextAt after the first one). */
  rotationNextAt = 1_000_000 + 30 * 86_400_000;

  readonly connect = (reservation: MatchSeatReservation): Promise<RoomConnection> => {
    if (this.connectFails > 0) {
      this.connectFails--;
      return Promise.reject(new Error('could not join'));
    }
    const connection = new FakeRoomConnection(reservation);
    this.connections.push(connection);
    return Promise.resolve(connection);
  };
}

/** Timers the test fires by hand. */
export class ManualTimers {
  private next = 1;
  readonly pending = new Map<number, { callback: () => void; ms: number }>();
  readonly setTimeout = (callback: () => void, ms: number): unknown => {
    const id = this.next++;
    this.pending.set(id, { callback, ms });
    return id;
  };
  readonly clearTimeout = (handle: unknown): void => {
    this.pending.delete(handle as number);
  };
  /** Fires every timer due now (its waits are not counted: the test moves the clock itself). */
  fireAll(): void {
    const due = [...this.pending.entries()];
    this.pending.clear();
    for (const [, t] of due) t.callback();
  }
  get waits(): number[] {
    return [...this.pending.values()].map((t) => t.ms);
  }
}

/** A RemoteRoomHost on a FakeRoomsServer, with a clock and timers the test drives. */
export function fakeRoomHost(
  server: FakeRoomsServer,
  o: Partial<RemoteRoomHostDeps> & { clock?: { now: number } } = {},
): { host: RemoteRoomHost; clock: { now: number }; timers: ManualTimers } {
  const clock = o.clock ?? { now: 1_000_000 };
  const timers = new ManualTimers();
  const host = new RemoteRoomHost({
    http: () => server.http,
    connect: server.connect,
    now: () => clock.now,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    ...o,
  });
  return { host, clock, timers };
}

/** Lets pending promises run. */
export const flush = async (times = 5): Promise<void> => {
  for (let i = 0; i < times; i++) await Promise.resolve();
};
