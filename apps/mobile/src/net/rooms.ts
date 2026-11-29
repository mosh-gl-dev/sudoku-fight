import type { PlayerId } from '@sudoku-fight/engine';
import {
  AVATAR_CATALOG,
  AVATAR_CATALOG_HEADER,
  type MyRoom,
  publicRoomsPath,
  type PublicRoomsQuery,
  type PublicRoomsResponse,
  readMyRoom,
  readPublicRooms,
  readRoomBans,
  readRoomsProblem,
  readRoomTicket,
  readVisitedRooms,
  roomBanPath,
  type RoomBackRequest,
  type RoomBan,
  type RoomCodeJoinRequest,
  type RoomEnterMineRequest,
  type RoomPatchMineRequest,
  type RoomPublicJoinRequest,
  ROOMS_PATHS,
  type RoomsProblem,
  type RoomsResult,
  type RoomTicket,
  type RoomVisitedJoinRequest,
  type VisitedRoom,
  visitedRoomPath,
} from '@sudoku-fight/protocol';

import type { AccountFetch } from '../api/accountApi';

/**
 * The permanent rooms' HTTP routes (rooms spec 16.3, protocol rooms.ts ROOMS_PATHS), the app's side. Every call
 * carries the sign-in's ID token (a 401 refreshes it and tries once more) and the avatars this app knows; the
 * app's version goes on through the fetch it is given (net/appFetch.ts on the phone, phase 0).
 *
 * Nothing here throws: each call resolves with `{ ok: true, value }` or `{ ok: false, problem }`, the refusal
 * read by protocol readRoomsProblem (a 404 without `rooms: true` is a server before A1: `notAvailable`; 426 is
 * `appTooOld`). No answer, or none in time: `network`. Nobody signed in: `unauthorized`. An answer this app
 * can't read: `internal`, never half used.
 *
 * The code is sent as typed (the server reads it with the same normaliser); the app never keeps it (16.3).
 *
 * Pure: fetch, the token and the timers come in.
 */

export interface RoomsHttpDeps {
  /** The server's HTTP origin, no trailing slash (config/server.ts httpBaseUrl()). */
  baseUrl: string;
  /** The sign-in's ID token, refreshed when `forceRefresh`; null when nobody is signed in. */
  getToken: (forceRefresh: boolean) => Promise<string | null>;
  fetch: AccountFetch;
  timeoutMs: number;
  setTimeout?: (callback: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

export interface RoomsHttp {
  enterMine(body: RoomEnterMineRequest): Promise<RoomsResult<RoomTicket>>;
  codeJoin(body: RoomCodeJoinRequest): Promise<RoomsResult<RoomTicket>>;
  back(body: RoomBackRequest): Promise<RoomsResult<RoomTicket>>;
  visitedJoin(body: RoomVisitedJoinRequest): Promise<RoomsResult<RoomTicket>>;
  mine(): Promise<RoomsResult<MyRoom | null>>;
  bans(): Promise<RoomsResult<RoomBan[]>>;
  liftBan(playerId: PlayerId): Promise<RoomsResult<void>>;
  visited(): Promise<RoomsResult<VisitedRoom[]>>;
  removeVisited(roomId: string): Promise<RoomsResult<void>>;
  /** PATCH /v1/rooms/mine: the tagline (A2), the visibility, the gate, settled only and the language (B). */
  patchMine(body: RoomPatchMineRequest): Promise<RoomsResult<MyRoom>>;
  /** GET /v1/rooms/public (phase B): a page of the Rooms tab's list. */
  publicList(query: PublicRoomsQuery): Promise<RoomsResult<PublicRoomsResponse>>;
  /** POST /v1/rooms/public/join (phase B): "הצטרף" on a card. */
  publicJoin(body: RoomPublicJoinRequest): Promise<RoomsResult<RoomTicket>>;
  /** POST /v1/rooms/mine/code (A2): "החלף קוד". A cap answer keeps `cap` and `retryAfterSec`. */
  rotateCode(): Promise<RoomsResult<MyRoom>>;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

const fail = (problem: RoomsProblem): { ok: false; problem: RoomsProblem } => ({ ok: false, problem });
const problemOf = (code: RoomsProblem['code']) => fail({ code });

function parseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Retry-After in delta-seconds (what our server sends); null when missing or unreadable. */
function retryAfterHeader(header: string | null): number | null {
  const value = header?.trim();
  return value && /^\d+$/.test(value) && Number(value) > 0 ? Number(value) : null;
}

export function createRoomsHttp(deps: RoomsHttpDeps): RoomsHttp {
  const set = deps.setTimeout ?? ((cb, ms) => setTimeout(cb, ms));
  const clear = deps.clearTimeout ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));

  async function call(method: Method, path: string, body?: object): Promise<RoomsResult<unknown>> {
    const attempt = async (forceRefresh: boolean) => {
      const token = await deps.getToken(forceRefresh).catch(() => null);
      if (!token) return null;
      const controller = new AbortController();
      const timer = set(() => controller.abort(), deps.timeoutMs);
      try {
        const response = await deps.fetch(`${deps.baseUrl}${path}`, {
          method,
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            ...(body !== undefined && { 'Content-Type': 'application/json' }),
            [AVATAR_CATALOG_HEADER]: String(AVATAR_CATALOG),
          },
          ...(body !== undefined && { body: JSON.stringify(body) }),
          signal: controller.signal,
        });
        return {
          status: response.status,
          retryAfter: response.headers.get('Retry-After'),
          data: parseJson(await response.text()),
        };
      } catch {
        return 'network' as const;
      } finally {
        clear(timer);
      }
    };
    let result = await attempt(false);
    // An expired or revoked token: a fresh one, once.
    if (result !== null && result !== 'network' && result.status === 401) result = await attempt(true);
    if (result === null) return problemOf('unauthorized');
    if (result === 'network') return problemOf('network');
    if (result.status >= 200 && result.status < 300) return { ok: true, value: result.data };
    const problem = readRoomsProblem(result.status, result.data);
    if (problem.code === 'tooManyRequests' && problem.retryAfterSec === undefined) {
      const header = retryAfterHeader(result.retryAfter);
      if (header !== null) problem.retryAfterSec = header;
    }
    return fail(problem);
  }

  /** The answer read whole by `read`, or `internal`. */
  const as =
    <T>(read: (v: unknown) => T | null) =>
    (result: RoomsResult<unknown>): RoomsResult<T> => {
      if (!result.ok) return result;
      const value = read(result.value);
      return value === null ? problemOf('internal') : { ok: true, value };
    };
  const none = (result: RoomsResult<unknown>): RoomsResult<void> =>
    result.ok ? { ok: true, value: undefined } : result;
  const ticket = as(readRoomTicket);
  /** A MyRoomResponse whose room is there (PATCH and POST answer one only for a room that exists). */
  const myRoom = as((v): MyRoom | null => readMyRoom(v)?.room ?? null);

  return {
    enterMine: (body) => call('POST', ROOMS_PATHS.mineEnter, body).then(ticket),
    codeJoin: (body) => call('POST', ROOMS_PATHS.codeJoin, body).then(ticket),
    back: (body) => call('POST', ROOMS_PATHS.back, body).then(ticket),
    visitedJoin: (body) => call('POST', ROOMS_PATHS.visitedJoin, body).then(ticket),
    mine: () =>
      call('GET', ROOMS_PATHS.mine)
        .then(as((v) => readMyRoom(v)))
        .then(mapOk((r) => r.room)),
    bans: () =>
      call('GET', ROOMS_PATHS.mineBans)
        .then(as(readRoomBans))
        .then(mapOk((r) => r.bans)),
    liftBan: (playerId) => call('DELETE', roomBanPath(playerId)).then(none),
    visited: () =>
      call('GET', ROOMS_PATHS.visited)
        .then(as(readVisitedRooms))
        .then(mapOk((r) => r.rooms)),
    removeVisited: (roomId) => call('DELETE', visitedRoomPath(roomId)).then(none),
    patchMine: (body) => call('PATCH', ROOMS_PATHS.mine, body).then(myRoom),
    rotateCode: () => call('POST', ROOMS_PATHS.mineCode).then(myRoom),
    publicList: (query) => call('GET', publicRoomsPath(query)).then(as(readPublicRooms)),
    publicJoin: (body) => call('POST', ROOMS_PATHS.publicJoin, body).then(ticket),
  };
}

const mapOk =
  <A, B>(f: (a: A) => B) =>
  (result: RoomsResult<A>): RoomsResult<B> =>
    result.ok ? { ok: true, value: f(result.value) } : result;
