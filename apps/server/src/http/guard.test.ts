import { createServer, type IncomingMessage, request } from 'node:http';
import type { AddressInfo } from 'node:net';

import { type AppTooOldBody, appTooOldBody, appTooOldOf } from '@sudoku-fight/protocol';

import { type GuardOptions, guardHttpServer, screenRequest } from './guard';

const req = (headers: Record<string, string>, url = '/health') =>
  ({ headers: { ...headers }, url }) as unknown as IncomingMessage;

describe('screenRequest', () => {
  it('keeps a good Host: a name, an IPv4 or [IPv6] address, with or without a port', () => {
    for (const host of [
      'localhost',
      'localhost:2567',
      'sudoku-fight.fly.dev',
      '10.0.2.2:2567',
      '[::1]:2567',
    ]) {
      expect(screenRequest(req({ host }))).toBe(true);
    }
    expect(screenRequest(req({}))).toBe(true); // HTTP/1.0 without a Host
  });

  it('refuses a Host Colyseus would choke on', () => {
    const bad = ['a b', 'a@b', 'user:pw@localhost', '[', '[:::]', 'localhost:99999', '999.1.1.1', 'a/b', ''];
    for (const host of bad) expect([host, screenRequest(req({ host }))]).toEqual([host, false]);
  });

  it('cuts X-Forwarded-Proto to its first value, and drops one that is not http or https', () => {
    const chain = req({ host: 'localhost', 'x-forwarded-proto': 'HTTPS, http' });
    expect(screenRequest(chain)).toBe(true);
    expect(chain.headers['x-forwarded-proto']).toBe('https');

    const junk = req({ host: 'localhost', 'x-forwarded-proto': 'a b' });
    expect(screenRequest(junk)).toBe(true);
    expect(junk.headers['x-forwarded-proto']).toBeUndefined();
  });
});

describe('guardHttpServer', () => {
  it('answers 400 before any listener sees a bad request, and lets the others through', async () => {
    const seen: string[] = [];
    const server = guardHttpServer(createServer());
    // Like Colyseus's listener: builds a URL from the headers, and would throw on a bad one.
    server.on('request', (r: IncomingMessage, res) => {
      const proto = String(r.headers['x-forwarded-proto'] ?? 'http');
      seen.push(new URL(`${proto}://${r.headers.host}${r.url}`).href);
      res.end('ok');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const send = (headers: Record<string, string>) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const r = request({ host: '127.0.0.1', port, path: '/health', headers, setHost: false }, (res) => {
          let body = '';
          res.on('data', (d: Buffer) => (body += d.toString()));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        });
        r.on('error', reject);
        r.end();
      });

    try {
      expect(await send({ host: 'a b' })).toEqual({
        status: 400,
        body: '{"error":"badRequest","message":"invalid Host header"}',
      });
      expect(await send({ host: 'localhost:1', 'x-forwarded-proto': 'https, http' })).toEqual({
        status: 200,
        body: 'ok',
      });
      expect(seen).toEqual(['https://localhost:1/health']);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

/**
 * "The app is too old" in the guard (rooms spec §16.3, §19.2) [R46]: answered before any listener, requests
 * only, after the Host screen and the preflight, and never the reason a request fails.
 */
describe('guardHttpServer: the app version check', () => {
  const TOO_OLD = appTooOldBody(
    '1.3.0',
    'https://play.google.com/store/apps/details?id=com.mosheg.sudokufight',
  );

  interface Answer {
    status: number;
    body: string;
    headers: Record<string, string | string[] | undefined>;
  }

  /** A guarded server whose one listener answers 200 "ok", and what it and the check saw. */
  async function start(options: GuardOptions | ((judged: string[]) => GuardOptions)) {
    const seen: string[] = [];
    const upgrades: string[] = [];
    const judged: string[] = [];
    const server = guardHttpServer(createServer(), typeof options === 'function' ? options(judged) : options);
    server.on('request', (r: IncomingMessage, res) => {
      seen.push(`${r.method} ${r.url}`);
      r.resume();
      res.end('ok');
    });
    server.on('upgrade', (r: IncomingMessage, socket) => {
      upgrades.push(String(r.url));
      socket.end('HTTP/1.1 101 Switching Protocols\r\nConnection: close\r\n\r\n');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const send = (
      method: string,
      path: string,
      headers: Record<string, string> = {},
      body?: string,
    ): Promise<Answer> =>
      new Promise<Answer>((resolve, reject) => {
        const r = request(
          { host: '127.0.0.1', port, path, method, headers, setHost: headers.host === undefined },
          (res) => {
            let text = '';
            res.on('data', (d: Buffer) => (text += d.toString()));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text, headers: res.headers }));
          },
        );
        r.on('upgrade', (res, socket) => {
          socket.destroy();
          resolve({ status: res.statusCode ?? 0, body: '', headers: res.headers });
        });
        r.on('error', reject);
        r.end(body);
      });
    const close = async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    };
    return { seen, upgrades, judged, send, close };
  }

  /** Refuses everything it is asked about, and notes what it was asked. */
  const refuseAll = (judged: string[]): GuardOptions => ({
    appTooOld: (r) => {
      judged.push(`${r.method} ${r.url}`);
      return TOO_OLD;
    },
  });

  it('answers 426 with the body, no-store, before any listener; the others go through untouched', async () => {
    const t = await start((judged) => ({
      appTooOld: (r) => {
        judged.push(`${r.method} ${r.url}`);
        return r.headers['x-app-version'] === '1.2.0' ? TOO_OLD : null;
      },
    }));
    try {
      const refused = await t.send('GET', '/health', { 'x-app-version': '1.2.0' });
      expect(refused.status).toBe(426);
      expect(refused.headers['content-type']).toBe('application/json; charset=utf-8');
      expect(refused.headers['cache-control']).toBe('no-store');
      expect(refused.headers['content-length']).toBe(String(Buffer.byteLength(JSON.stringify(TOO_OLD))));
      // No Upgrade header: it is a connection-level header, which HTTP/2 (the proxy in front) does not carry.
      expect(refused.headers.upgrade).toBeUndefined();
      const body = JSON.parse(refused.body) as AppTooOldBody;
      expect(body).toEqual(TOO_OLD);
      expect(appTooOldOf(refused.status, body)).toEqual(TOO_OLD);
      expect(t.seen).toEqual([]);

      expect(await t.send('GET', '/health', { 'x-app-version': '1.3.0' })).toMatchObject({
        status: 200,
        body: 'ok',
      });
      expect(await t.send('GET', '/health')).toMatchObject({ status: 200, body: 'ok' });
      expect(t.seen).toEqual(['GET /health', 'GET /health']);
      expect(t.judged).toEqual(['GET /health', 'GET /health', 'GET /health']);
    } finally {
      await t.close();
    }
  });

  it('a refused POST with a body: no listener runs, and the server goes on answering', async () => {
    const t = await start({ appTooOld: (r) => (r.method === 'POST' ? TOO_OLD : null) });
    try {
      const big = JSON.stringify({ junk: 'x'.repeat(50_000) });
      const refused = await t.send(
        'POST',
        '/v1/rooms',
        { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(big)) },
        big,
      );
      expect(refused.status).toBe(426);
      expect(JSON.parse(refused.body)).toEqual(TOO_OLD);
      expect(await t.send('GET', '/health')).toMatchObject({ status: 200, body: 'ok' });
      expect(t.seen).toEqual(['GET /health']);
    } finally {
      await t.close();
    }
  });

  it('a WebSocket upgrade is never judged, whatever its headers say', async () => {
    const t = await start(refuseAll);
    try {
      const upgraded = await t.send('GET', '/abc/def?sessionId=1', {
        connection: 'Upgrade',
        upgrade: 'websocket',
        'x-app-version': '0.0.1',
        'x-app-platform': 'android',
      });
      expect(upgraded.status).toBe(101);
      expect(t.upgrades).toEqual(['/abc/def?sessionId=1']);
      expect(t.judged).toEqual([]);
    } finally {
      await t.close();
    }
  });

  it('the Host screen still runs first: a bad Host is 400, and is not judged', async () => {
    const t = await start(refuseAll);
    try {
      expect(await t.send('GET', '/health', { host: 'a b', 'x-app-version': '0.0.1' })).toMatchObject({
        status: 400,
        body: '{"error":"badRequest","message":"invalid Host header"}',
      });
      expect(t.judged).toEqual([]);
      expect(t.seen).toEqual([]);
    } finally {
      await t.close();
    }
  });

  it('the preflight under /v1 and /admin still answers 204, and is not judged', async () => {
    const t = await start(refuseAll);
    try {
      for (const path of ['/v1/me', '/admin/api/login']) {
        const preflight = await t.send('OPTIONS', path, { 'x-app-version': '0.0.1' });
        expect(preflight.status).toBe(204);
        expect(preflight.headers.allow).toBeDefined();
      }
      expect(t.judged).toEqual([]);
      expect(t.seen).toEqual([]);
    } finally {
      await t.close();
    }
  });

  it('a check that throws never fails the request: it goes on, and the error is reported', async () => {
    const errors: unknown[] = [];
    const t = await start({
      appTooOld: () => {
        throw new Error('the gate broke');
      },
      onError: (_message, error) => errors.push(error),
    });
    try {
      expect(await t.send('GET', '/health', { 'x-app-version': '0.0.1' })).toMatchObject({
        status: 200,
        body: 'ok',
      });
      expect(await t.send('POST', '/v1/rooms', { 'x-app-version': '0.0.1' })).toMatchObject({ status: 200 });
      expect(t.seen).toEqual(['GET /health', 'POST /v1/rooms']);
      expect(errors).toHaveLength(2);
      expect(String(errors[0])).toMatch(/the gate broke/);
    } finally {
      await t.close();
    }
  });

  it('without the option, nothing is judged: every request goes through', async () => {
    const t = await start({});
    try {
      expect(
        await t.send('GET', '/health', { 'x-app-version': '0.0.1', 'x-app-platform': 'android' }),
      ).toMatchObject({ status: 200, body: 'ok' });
    } finally {
      await t.close();
    }
  });
});
