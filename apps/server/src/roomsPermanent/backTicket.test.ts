import { ROOM_BACK_MAX_LENGTH, ROOM_RULES } from '@sudoku-fight/protocol';

import { fakeClock, type FakeClock } from '../testing';
import { BackTicketSigner } from './backTicket';

/** "אישור חזרה" (§15) [S13]: signed, 10 minutes, of one account, room, session and way in. */

const ANA = 'u-ana';
const ROOM = 'c0ffee00-0000-4000-8000-000000000001';

let clock: FakeClock;
let signer: BackTicketSigner;
beforeEach(() => {
  clock = fakeClock();
  signer = new BackTicketSigner({ secret: 'test-secret', now: clock.now });
});

const sign = (via: 'owner' | 'code' | 'list' = 'code', codeGen = 0) =>
  signer.sign({ roomId: ROOM, sessionId: 's1', playerId: ANA, via, codeGen });

describe('S13 the return ticket', () => {
  it('reads back what it was signed with, until 10 minutes pass', () => {
    const ticket = sign('list');
    expect(ticket.startsWith('rb1.')).toBe(true);
    expect(ticket.length).toBeLessThanOrEqual(ROOM_BACK_MAX_LENGTH);
    expect(signer.verify(ticket, { playerId: ANA, roomId: ROOM })).toEqual({
      roomId: ROOM,
      sessionId: 's1',
      playerId: ANA,
      via: 'list',
      codeGen: 0,
      expiresAt: clock.now() + ROOM_RULES.backTicketMs,
    });
    clock.advance(ROOM_RULES.backTicketMs - 1);
    expect(signer.verify(ticket, { playerId: ANA, roomId: ROOM })).not.toBeNull();
    clock.advance(1);
    expect(signer.verify(ticket, { playerId: ANA, roomId: ROOM })).toBeNull();
  });

  it("another account's or another room's ticket is refused", () => {
    const ticket = sign();
    expect(signer.verify(ticket, { playerId: 'u-ben', roomId: ROOM })).toBeNull();
    expect(
      signer.verify(ticket, { playerId: ANA, roomId: 'c0ffee00-0000-4000-8000-000000000002' }),
    ).toBeNull();
  });

  it('a changed ticket, a ticket of another secret, and anything that is not one are refused', () => {
    const ticket = sign();
    const [v, payload, mac] = ticket.split('.') as [string, string, string];
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), v: 'code', e: 9e15 }),
    ).toString('base64url');
    expect(signer.verify(`${v}.${forged}.${mac}`, { playerId: ANA, roomId: ROOM })).toBeNull();
    const other = new BackTicketSigner({ secret: 'another', now: clock.now });
    expect(other.verify(ticket, { playerId: ANA, roomId: ROOM })).toBeNull();
    for (const bad of [undefined, null, 42, '', 'rb1..', `rb2.${payload}.${mac}`, 'x'.repeat(2000)])
      expect(signer.verify(bad, { playerId: ANA, roomId: ROOM })).toBeNull();
  });

  it('a fresh ticket (roomState.back) lasts 10 minutes from its own signing', () => {
    clock.advance(ROOM_RULES.backRefreshMs);
    const fresh = sign();
    clock.advance(ROOM_RULES.backTicketMs - 1);
    expect(signer.verify(fresh, { playerId: ANA, roomId: ROOM })).not.toBeNull();
  });
});

describe('S37 the code generation inside the ticket (A2, D158)', () => {
  const payloadOf = (ticket: string) =>
    JSON.parse(Buffer.from(ticket.split('.')[1]!, 'base64url').toString()) as Record<string, unknown>;
  const forge = (ticket: string, change: Record<string, unknown>) => {
    const [v, payload, mac] = ticket.split('.') as [string, string, string];
    const body = { ...JSON.parse(Buffer.from(payload, 'base64url').toString()), ...change };
    return `${v}.${Buffer.from(JSON.stringify(body)).toString('base64url')}.${mac}`;
  };

  it('`k` round-trips: 0 for a code never rotated, the time of the last rotation after one', () => {
    const rotatedAt = Date.UTC(2026, 10, 28, 9);
    expect(signer.verify(sign('code', 0), { playerId: ANA, roomId: ROOM })?.codeGen).toBe(0);
    const ticket = sign('code', rotatedAt);
    expect(payloadOf(ticket).k).toBe(rotatedAt);
    expect(signer.verify(ticket, { playerId: ANA, roomId: ROOM })?.codeGen).toBe(rotatedAt);
  });

  it('the MAC covers it: a changed `k` (a guest claiming the new generation) is refused, as is a bad one', () => {
    const ticket = sign('code', 0);
    expect(
      signer.verify(forge(ticket, { k: Date.UTC(2026, 10, 28) }), { playerId: ANA, roomId: ROOM }),
    ).toBeNull();
    // Even with a good MAC, a payload without a whole, non-negative `k` is not a ticket.
    const unsigned = new BackTicketSigner({ secret: 'test-secret', now: clock.now });
    for (const k of [undefined, -1, 1.5, '0', null]) {
      const raw = forge(ticket, { k });
      const [v, payload] = raw.split('.') as [string, string, string];
      const mac = (unsigned as unknown as { mac(p: string): string }).mac(payload);
      expect([k, unsigned.verify(`${v}.${payload}.${mac}`, { playerId: ANA, roomId: ROOM })]).toEqual([
        k,
        null,
      ]);
    }
  });
});
