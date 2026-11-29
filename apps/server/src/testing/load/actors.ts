import { Client, type Room } from '@colyseus/sdk';
import type { GameType } from '@sudoku-fight/engine';
import {
  devToken,
  publicRoomsPath,
  type PublicRoomsQuery,
  readMyRoom,
  readPublicRooms,
  readRoomServerMessage,
  readRoomTicket,
  ROOM_SERVER_MESSAGE_TYPES,
  ROOMS_PATHS,
  roomsErrorOf,
  type RoomStateMessage,
} from '@sudoku-fight/protocol';

import { signIn } from '../fakeClient/account';

/**
 * The load test's own actors (rooms spec §16.7; stage 20, A5; scripts/load-rooms.ts), over the network as the app
 * talks: an owner who keeps a public room going (it sits out and starts a game whenever 2 lamps are lit, and times
 * its commands), and a poller of the Rooms tab's list. The guests and the ranked players are FakeClients.
 * Accounts are development tokens with an email (verified), registered on first use.
 */

export interface LoadHttp {
  origin: string;
  /** ws:// of the same server. */
  wsUrl: string;
}

/** A dev token with an email: verified, as the list needs (a server outside production only). */
export const loadToken = (uid: string): string => devToken(uid, `${uid.toLowerCase()}@load.test`);

export interface HttpAnswer {
  status: number;
  json: unknown;
  ms: number;
}

/** One request with the account's token; the time it took. */
export async function request(
  http: LoadHttp,
  method: string,
  path: string,
  token: string,
  body?: unknown,
): Promise<HttpAnswer> {
  const started = performance.now();
  const res = await fetch(http.origin + path, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      connection: 'keep-alive',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text === '' ? null : JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, ms: performance.now() - started };
}

/** Registers the account (once) under this name. */
export async function ensureAccount(http: LoadHttp, uid: string, name: string): Promise<void> {
  await signIn(http.origin, loadToken(uid), { displayName: name, avatarId: 'noam', country: 'IL' });
}

export interface OwnerEvents {
  rtt(ms: number): void;
  gameStarted(): void;
  /** A refusal of an HTTP call (its code). */
  refused(code: string): void;
  log(line: string): void;
}

/**
 * An owner: "כנס לחדר", "פתח לציבור" (PATCH), the room's game type, "אני לא משחק הפעם", and "התחל משחק" when 2
 * lamps are lit; every 5 s `stillHere`, timed until the room's next roomState (its round trip).
 */
export class LoadOwner {
  private room: Room | null = null;
  private state: RoomStateMessage | null = null;
  private startAsked = false;
  private probeAt: number | null = null;
  private probe: ReturnType<typeof setInterval> | null = null;
  private codeWaiters: ((code: string) => void)[] = [];
  stopped = false;

  constructor(
    private readonly http: LoadHttp,
    private readonly uid: string,
    private readonly gameType: GameType,
    private readonly events: OwnerEvents,
  ) {}

  /** Opens the room, public. 'ok', or the refusal's code (roomsBusy past the budget). */
  async open(): Promise<string> {
    const token = loadToken(this.uid);
    const entered = await request(this.http, 'POST', ROOMS_PATHS.mineEnter, token, { appLanguage: 'en' });
    const ticket = entered.status === 200 ? readRoomTicket(entered.json) : null;
    if (ticket === null) {
      const code = roomsErrorOf(entered.status, entered.json);
      this.events.refused(code);
      return code;
    }
    const mine = await request(this.http, 'GET', ROOMS_PATHS.mine, token);
    if (readMyRoom(mine.json)?.room?.visibility !== 'public') {
      const patched = await request(this.http, 'PATCH', ROOMS_PATHS.mine, token, { visibility: 'public' });
      if (patched.status !== 200) {
        const code = roomsErrorOf(patched.status, patched.json);
        this.events.refused(code);
        return code;
      }
    }
    const client = new Client(this.http.wsUrl);
    client.auth.token = token;
    const room = await client.consumeSeatReservation(ticket.reservation);
    room.reconnection.enabled = false;
    this.room = room;
    for (const type of ROOM_SERVER_MESSAGE_TYPES)
      room.onMessage(type, (payload: unknown) => this.onMessage(readRoomServerMessage(type, payload)));
    room.onLeave(() => {
      this.room = null;
    });
    this.probe = setInterval(() => {
      if (this.room === null || this.probeAt !== null) return;
      this.probeAt = performance.now();
      this.room.send('stillHere', {});
    }, 5000);
    return 'ok';
  }

  /** The room's code, once the first roomState came (code guests join with it). */
  code(): Promise<string> {
    const c = this.state?.code;
    if (c !== undefined) return Promise.resolve(c);
    return new Promise((resolve) => this.codeWaiters.push(resolve));
  }

  private onMessage(m: ReturnType<typeof readRoomServerMessage>): void {
    if (m === null || this.room === null) return;
    if (m.type !== 'roomState') return;
    if (this.probeAt !== null) {
      this.events.rtt(performance.now() - this.probeAt);
      this.probeAt = null;
    }
    this.state = m;
    if (m.code !== undefined) for (const w of this.codeWaiters.splice(0)) w(m.code);
    if (m.phase !== 'waiting') {
      this.startAsked = false;
      return;
    }
    if (m.gameType !== this.gameType) this.room.send('setGameType', { gameType: this.gameType });
    if (m.sitOut !== true) this.room.send('setSitOut', { sitOut: true });
    const lit = m.members.filter((p) => p.ready && p.presence !== 'away').length;
    if (lit >= 2 && !this.startAsked) {
      this.startAsked = true;
      this.room.send('start', {});
      this.events.gameStarted();
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.probe !== null) clearInterval(this.probe);
    const room = this.room;
    this.room = null;
    if (room !== null) {
      room.send('leave', {});
      await room.leave().catch(() => undefined);
    }
  }
}

export interface PollerEvents {
  list(ms: number, status: number, rooms: number): void;
  search(ms: number, status: number, results: number): void;
}

/** A Rooms tab open: the list every 10 s with random filters, and a search by a name every 30 s. */
export class LoadPoller {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tick = 0;
  private stopped = false;

  constructor(
    private readonly http: LoadHttp,
    private readonly uid: string,
    private readonly namePrefix: string,
    private readonly random: (n: number) => number,
    private readonly events: PollerEvents,
  ) {}

  start(): void {
    void this.next();
  }

  private async next(): Promise<void> {
    if (this.stopped) return;
    const token = loadToken(this.uid);
    const query: PublicRoomsQuery = {};
    const pick = this.random(4);
    if (pick === 1) query.type = 'fast';
    if (pick === 2) query.joinable = true;
    if (pick === 3) query.lang = 'en';
    try {
      const listed = await request(this.http, 'GET', publicRoomsPath(query), token);
      this.events.list(listed.ms, listed.status, readPublicRooms(listed.json)?.rooms.length ?? 0);
      if (this.tick % 3 === 2) {
        const q = `${this.namePrefix}o${String(this.random(10))}`;
        const found = await request(this.http, 'GET', publicRoomsPath({ q }), token);
        this.events.search(found.ms, found.status, readPublicRooms(found.json)?.total ?? 0);
      }
    } catch {
      this.events.list(0, 0, 0);
    }
    this.tick++;
    if (!this.stopped) this.timer = setTimeout(() => void this.next(), 10_000);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
  }
}
