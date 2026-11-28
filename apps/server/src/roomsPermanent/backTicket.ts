import { createHmac, timingSafeEqual } from 'node:crypto';

import type { PlayerId } from '@sudoku-fight/engine';
import { PLAYER_ID_PATTERN, ROOM_BACK_MAX_LENGTH, ROOM_RULES } from '@sudoku-fight/protocol';

import type { RoomEntryVia } from './rules';

/**
 * "אישור חזרה" (§15) [S13]: a ticket the server signs on every entry, and again at least every
 * ROOM_RULES.backRefreshMs inside roomState.back, good for ROOM_RULES.backTicketMs. It names the room, the
 * session, the account and how the account came in (the `via` of 7.2: one who came from the list stays "from
 * the list" after a return). The phone keeps it, opaque, and hands it to POST /v1/rooms/back.
 *
 * What the ticket proves is only "this account was in this session of this room, this way, a moment ago":
 * entry.ts decides what it is worth (a return after a server update only), and the bans, blocks and the
 * suspension are checked there every time.
 *
 * The ticket also carries the room's code generation (`k`, A2 D158: rooms.code_set_at in ms, 0 when the code was
 * never rotated): a guest who came in by code and returns after a server update with a ticket of an older
 * generation comes back without the code (entry.ts), as it would have stayed in the session itself.
 *
 * Format `rb1.<payload>.<mac>`: base64url of a small JSON {r, s, p, v, k, e} and the base64url HMAC-SHA256 of
 * `rb1.<payload>`. The key is derived from the server's secret; a new secret (a restart without a fixed one)
 * makes every ticket unknown, which is "no ticket". Time is injected.
 */

const VERSION = 'rb1';
const TICKET = /^rb1\.([A-Za-z0-9_-]{1,800})\.([A-Za-z0-9_-]{43})$/;
const VIAS: readonly RoomEntryVia[] = ['owner', 'code', 'list'];

export interface BackTicket {
  roomId: string;
  /** room_sessions.id of the session it was signed in. */
  sessionId: string;
  playerId: PlayerId;
  via: RoomEntryVia;
  /** The room's code generation when it was signed (rooms.code_set_at ms; 0: never rotated). */
  codeGen: number;
  /** Epoch ms after which it is worth nothing. */
  expiresAt: number;
}

export interface BackTicketSignerOptions {
  /** The server's secret (ROOMS_BACK_SECRET, or a random one per boot). */
  secret: string | Buffer;
  now: () => number;
  /** Default ROOM_RULES.backTicketMs (10 minutes). */
  ttlMs?: number;
}

export class BackTicketSigner {
  private readonly key: Buffer;
  private readonly ttlMs: number;

  constructor(private readonly o: BackTicketSignerOptions) {
    this.key = createHmac('sha256', o.secret).update(`sudoku-fight room back ${VERSION}`).digest();
    this.ttlMs = o.ttlMs ?? ROOM_RULES.backTicketMs;
  }

  /** A fresh ticket for this member of this session, good for ttlMs from now. */
  sign(t: Omit<BackTicket, 'expiresAt'>): string {
    const body: Record<string, unknown> = {
      r: t.roomId,
      s: t.sessionId,
      p: t.playerId,
      v: t.via,
      k: t.codeGen,
      e: this.o.now() + this.ttlMs,
    };
    const payload = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
    const ticket = `${VERSION}.${payload}.${this.mac(payload)}`;
    if (ticket.length > ROOM_BACK_MAX_LENGTH) throw new RangeError('A back ticket is too long');
    return ticket;
  }

  /**
   * The ticket's content when it is well formed, signed by this server, unexpired, and of this account and
   * room; null for anything else (a ticket of another account or room is refused, not reinterpreted).
   */
  verify(ticket: unknown, expected: { playerId: PlayerId; roomId: string }): BackTicket | null {
    if (typeof ticket !== 'string' || ticket.length > ROOM_BACK_MAX_LENGTH) return null;
    const m = TICKET.exec(ticket);
    if (m === null) return null;
    const [, payload, mac] = m as unknown as [string, string, string];
    const want = Buffer.from(this.mac(payload), 'base64url');
    const got = Buffer.from(mac, 'base64url');
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    const read = readPayload(payload);
    if (read === null) return null;
    if (read.expiresAt <= this.o.now()) return null;
    if (read.playerId !== expected.playerId || read.roomId !== expected.roomId) return null;
    return read;
  }

  private mac(payload: string): string {
    return createHmac('sha256', this.key).update(`${VERSION}.${payload}`).digest('base64url');
  }
}

function readPayload(payload: string): BackTicket | null {
  let v: unknown;
  try {
    v = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (
    typeof o.r !== 'string' ||
    o.r.length === 0 ||
    typeof o.s !== 'string' ||
    o.s.length === 0 ||
    typeof o.p !== 'string' ||
    !PLAYER_ID_PATTERN.test(o.p) ||
    !VIAS.includes(o.v as RoomEntryVia) ||
    typeof o.k !== 'number' ||
    !Number.isSafeInteger(o.k) ||
    o.k < 0 ||
    typeof o.e !== 'number' ||
    !Number.isFinite(o.e)
  )
    return null;
  return {
    roomId: o.r,
    sessionId: o.s,
    playerId: o.p,
    via: o.v as RoomEntryVia,
    codeGen: o.k,
    expiresAt: o.e,
  };
}
