import { AVATAR_CATALOG_HEADER, ROOMS_PATHS } from '@sudoku-fight/protocol';

import type { AccountFetch } from '../../api/accountApi';
import { ROOM_ID, ticketOf } from '../testing/fakeRooms';
import { createRoomsHttp } from '../rooms';

/** M1 (rooms spec 19.5, 16.3): the rooms' HTTP routes as the app calls them. */

type Reply = { status: number; body?: unknown; headers?: Record<string, string> } | 'network';

function setup(
  replies: Reply[],
  token: (force: boolean) => Promise<string | null> = async (f) => (f ? 'fresh' : 'tok'),
) {
  const calls: { url: string; init: Parameters<AccountFetch>[1] }[] = [];
  const fetch: AccountFetch = async (url, init) => {
    calls.push({ url, init });
    const reply = replies.shift() ?? { status: 500 };
    if (reply === 'network') throw new TypeError('Network request failed');
    return {
      status: reply.status,
      ok: reply.status >= 200 && reply.status < 300,
      headers: { get: (name: string) => reply.headers?.[name] ?? null },
      text: async () => (reply.body === undefined ? '' : JSON.stringify(reply.body)),
      json: async () => reply.body,
    } as unknown as Awaited<ReturnType<AccountFetch>>;
  };
  const http = createRoomsHttp({ baseUrl: 'https://s.test', getToken: token, fetch, timeoutMs: 5000 });
  return { http, calls };
}

describe('M1 net/rooms.ts', () => {
  it('POSTs code/join with the token, JSON and the avatar catalog; reads the ticket', async () => {
    const { http, calls } = setup([{ status: 200, body: ticketOf() }]);
    const out = await http.codeJoin({ code: 'K7M4QX' });
    expect(out).toEqual({ ok: true, value: ticketOf() });
    expect(calls[0]!.url).toBe(`https://s.test${ROOMS_PATHS.codeJoin}`);
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.headers).toEqual(
      expect.objectContaining({
        Authorization: 'Bearer tok',
        'Content-Type': 'application/json',
        [AVATAR_CATALOG_HEADER]: expect.any(String),
      }),
    );
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ code: 'K7M4QX' });
  });

  it('a 401 refreshes the token and tries once more', async () => {
    const { http, calls } = setup([
      { status: 401, body: { error: 'unauthorized', rooms: true } },
      { status: 200, body: { room: null } },
    ]);
    expect(await http.mine()).toEqual({ ok: true, value: null });
    expect(calls.map((c) => (c.init.headers as Record<string, string>).Authorization)).toEqual([
      'Bearer tok',
      'Bearer fresh',
    ]);
  });

  it('nobody signed in: unauthorized, no call', async () => {
    const { http, calls } = setup([], async () => null);
    expect(await http.visited()).toEqual({ ok: false, problem: { code: 'unauthorized' } });
    expect(calls).toEqual([]);
  });

  it('no answer: network', async () => {
    const { http } = setup(['network']);
    expect(await http.enterMine({})).toEqual({ ok: false, problem: { code: 'network' } });
  });

  it('a bare 404 (a server before A1): notAvailable; a rooms 404: notOpen; 426: appTooOld', async () => {
    const { http } = setup([
      { status: 404, body: { error: 'notFound' } },
      { status: 404, body: { error: 'notOpen', rooms: true } },
      { status: 426, body: { error: 'appTooOld', minVersion: '9.0.0' } },
    ]);
    const codes = [];
    for (let i = 0; i < 3; i++) {
      const out = await http.codeJoin({ code: 'K7M4QX' });
      codes.push(out.ok ? 'ok' : out.problem.code);
    }
    expect(codes).toEqual(['notAvailable', 'notOpen', 'appTooOld']);
  });

  it('refusals read whole: inRoom with its place and target; 429 with Retry-After', async () => {
    const owner = { name: 'Dana', avatarId: 'av00', country: null };
    const { http } = setup([
      {
        status: 409,
        body: {
          error: 'inRoom',
          rooms: true,
          place: { kind: 'room', role: 'owner', guests: 2 },
          target: owner,
        },
      },
      { status: 429, body: { error: 'tooManyRequests', rooms: true }, headers: { 'Retry-After': '120' } },
      { status: 410, body: { error: 'oldCode', rooms: true } },
    ]);
    expect(await http.codeJoin({ code: 'K7M4QX' })).toEqual({
      ok: false,
      problem: { code: 'inRoom', place: { kind: 'room', role: 'owner', guests: 2 }, target: owner },
    });
    expect(await http.back({ roomId: ROOM_ID, back: 'b' })).toEqual({
      ok: false,
      problem: { code: 'tooManyRequests', retryAfterSec: 120 },
    });
    expect(await http.codeJoin({ code: '123456' })).toEqual({ ok: false, problem: { code: 'oldCode' } });
  });

  it('an answer that does not read is internal, never half used', async () => {
    const { http } = setup([
      { status: 200, body: { reservation: null } },
      { status: 200, body: { rooms: 'x' } },
    ]);
    expect(await http.visitedJoin({ roomId: ROOM_ID })).toEqual({ ok: false, problem: { code: 'internal' } });
    expect(await http.visited()).toEqual({ ok: false, problem: { code: 'internal' } });
  });

  it('DELETE routes answer 204 as ok, with the id in the path', async () => {
    const { http, calls } = setup([{ status: 204 }, { status: 204 }]);
    expect(await http.removeVisited(ROOM_ID)).toEqual({ ok: true, value: undefined });
    expect(await http.liftBan('dana')).toEqual({ ok: true, value: undefined });
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ['DELETE', `https://s.test/v1/rooms/visited/${ROOM_ID}`],
      ['DELETE', 'https://s.test/v1/rooms/mine/bans/dana'],
    ]);
  });
});
