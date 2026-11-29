import { isGameType, type PlayerId } from '@sudoku-fight/engine';
import {
  APP_TOO_OLD_STATUS,
  type AppTooOldBody,
  isRoomId,
  isRoomLanguage,
  isRoomTagline,
  isRoomVisibility,
  normalizeRoomCode,
  parseDeclaredInterferenceKinds,
  PLAYER_ID_PATTERN,
  readRoomGate,
  ROOM_BACK_MAX_LENGTH,
  ROOM_RULES,
  ROOMS_ERROR_STATUS,
  ROOMS_PATHS,
  type RoomPatchMineRequest,
  type RoomsError,
  type RoomsErrorCode,
  type RoomsField,
} from '@sudoku-fight/protocol';
import {
  type ErrorRequestHandler,
  json,
  type Request,
  type RequestHandler,
  type Response,
  Router,
} from 'express';

import { findLiveUser } from '../accounts/store';
import { bearerToken, type TokenVerifier, type VerifiedToken } from '../auth/firebaseToken';
import type { Db } from '../db';
import { clientKey } from '../http/clientKey';
import { errorForLog } from '../http/errors';
import { RateLimiter, type RateLimitRule } from '../http/rateLimiter';
import { reportError } from '../monitoring/report';
import { decodeCursor, type ListQuery } from './publicList';
import type { EntryRequest, EntryResult, MyRoomResult, RoomsCaller, RoomsService } from './service';

/**
 * The app's routes of the permanent rooms (phase A1; rooms spec §16.3; the contract: protocol rooms.ts):
 *   POST   /v1/rooms/mine/enter          { interferenceKinds?, leaveRoom? }        → 200 RoomTicket
 *   GET    /v1/rooms/mine                                                          → 200 MyRoomResponse
 *   PATCH  /v1/rooms/mine                { tagline: <ROOM_TAGLINES> | null }       → 200 MyRoomResponse (A2)
 *   POST   /v1/rooms/mine/code                                                     → 200 MyRoomResponse (A2)
 *   GET    /v1/rooms/mine/bans                                                     → 200 RoomBansResponse
 *   DELETE /v1/rooms/mine/bans/:playerId                                           → 204
 *   POST   /v1/rooms/code/join           { code, interferenceKinds?, leaveRoom? }  → 200 RoomTicket
 *   POST   /v1/rooms/back                { roomId, back?, interferenceKinds? }     → 200 RoomTicket
 *   GET    /v1/rooms/visited                                                       → 200 VisitedRoomsResponse
 *   POST   /v1/rooms/visited/join        { roomId, interferenceKinds?, leaveRoom? } → 200 RoomTicket
 *   DELETE /v1/rooms/visited/:roomId                                               → 204
 * Phase B (stage 20; the switch `rooms.public` off: 503 notAvailable):
 *   GET    /v1/rooms/public?type=&q=&lang=&joinable=&together=&cursor=&limit=       → 200 PublicRoomsResponse
 *   POST   /v1/rooms/public/join         { roomId, interferenceKinds?, leaveRoom? } → 200 RoomTicket
 *   PATCH  /v1/rooms/mine                any of { tagline, visibility, gate, settledOnly, language }
 *   POST   /v1/rooms/mine/enter          + { appLanguage? } (the room's language while "שפת החדר" is automatic)
 * The list shares the visited list's limit (30 a minute per account); public/join the joins' limits, and the
 * rooms joined from the list (12 different an hour; a 429 tooManyRequests with Retry-After). A query that is not
 * one (an unknown type or language, a bad cursor, a limit out of 1…60) is 400 badRequest field 'query'.
 *
 * Each request passes, in order: a per-IP flood limit (before the token: checking one costs); the accounts
 * switch (503 `disabled`); the token (401 `unauthorized`); the limits of §8.7 (429 with Retry-After); the body
 * (JSON, ROOMS_BODY_BYTES at most); the live account (404 `notRegistered`). Then the service decides. A code goes
 * through normalizeRoomCode: a code that is not one (six digits too: D167, no 1.0.4 codes) is `badRequest`
 * (400, field code, never counted); a `notOpen` to a code counts against the IP, and past 30 an hour that IP gets an
 * hour with no code joins (§8.7) [S15].
 *
 * "The app is too old" [R77]: the four entries judge it themselves (appVersion/gate.ts exempts them): a player of
 * the room's running game gets back in whatever the version; anyone else, or a request without a token, gets the
 * 426. The GETs and DELETEs are judged by the guard, as every /v1 route is.
 *
 * The owner's settings (A2; §3.2, §3.4) [R3, R4]: PATCH /v1/rooms/mine (the tagline) and POST /v1/rooms/mine/code
 * ("החלף קוד") share the settings limit (20 in 10 minutes) with "חסומים"; a suspended account gets 403; no room
 * row yet, 404 notOpen. "החלף קוד" past its cap (3 in 30 days) is 429 tooManyRequests with `cap: 'codeRotations'`
 * and the Retry-After of the oldest rotation leaving the window; the settings limit's 429 has no `cap`.
 *
 * Every error answer carries `rooms: true` (RoomsError): that is how the app tells a refusal from a server
 * without these routes. Answers are personal: never cached. No code goes to the log from here.
 */

export const ROOMS_BODY_BYTES = 2048;

/** Every /v1/rooms request per IP, before the token is checked: only against floods. */
export const DEFAULT_ROOMS_FLOOD_LIMIT: RateLimitRule = { limit: 120, windowMs: 60_000 };

export interface RoomsRouterDeps {
  db: Db;
  now: () => number;
  tokens: TokenVerifier;
  rooms: RoomsService;
  floodLimit?: RateLimitRule;
  /** appVersion/gate.ts judgeAppVersion for this request, or null; absent or a throw: nobody is refused. */
  appTooOld?: (req: Request) => AppTooOldBody | null;
}

interface FailDetails {
  message?: string;
  field?: RoomsField;
  retryAfterMs?: number;
  cap?: RoomsError['cap'];
  place?: RoomsError['place'];
  target?: RoomsError['target'];
  need?: RoomsError['need'];
  gate?: RoomsError['gate'];
}

const retryAfterSecOf = (ms: number | undefined): number => Math.max(1, Math.ceil((ms ?? 1000) / 1000));

export function sendRoomsError(res: Response, error: RoomsErrorCode, details: FailDetails = {}): void {
  const body: RoomsError = { error, rooms: true };
  if (details.message !== undefined) body.message = details.message;
  if (error === 'badRequest' && details.field !== undefined) body.field = details.field;
  if (error === 'tooManyRequests') {
    body.retryAfterSec = retryAfterSecOf(details.retryAfterMs);
    res.set('Retry-After', String(body.retryAfterSec));
    if (details.cap !== undefined) body.cap = details.cap;
  }
  if (details.place !== undefined) body.place = details.place;
  if (details.target !== undefined) body.target = details.target;
  if (error === 'levelTooLow' && details.need !== undefined) body.need = details.need;
  if (error === 'gateRefused' && details.gate !== undefined) body.gate = details.gate;
  res.status(ROOMS_ERROR_STATUS[error]).json(body);
}

const TOKEN = 'roomsToken';

function tokenOf(res: Response): VerifiedToken {
  const token = res.locals[TOKEN] as VerifiedToken | undefined;
  if (token === undefined) throw new Error('rooms route without the auth step');
  return token;
}

function auth(tokens: TokenVerifier): RequestHandler {
  return async (req, res, next) => {
    const raw = bearerToken(req.get('authorization'));
    if (raw === undefined) {
      res.set('WWW-Authenticate', 'Bearer');
      return sendRoomsError(res, 'unauthorized', { message: 'Sign in: Authorization: Bearer <token>' });
    }
    const result = await tokens.verifyIdToken(raw);
    if (result.ok) {
      res.locals[TOKEN] = result.token;
      return next();
    }
    if (result.failure === 'unavailable')
      return sendRoomsError(res, 'unavailable', { message: result.message });
    res.set('WWW-Authenticate', 'Bearer error="invalid_token"');
    sendRoomsError(res, 'unauthorized', {
      message: `${result.failure === 'expired' ? 'Expired' : 'Invalid'} token: ${result.message}`,
    });
  };
}

function limit(limiter: RateLimiter, key: (req: Request, res: Response) => string): RequestHandler {
  return (req, res, next) => {
    const r = limiter.take(key(req, res));
    if (r.ok) return next();
    sendRoomsError(res, 'tooManyRequests', { retryAfterMs: r.retryAfterMs });
  };
}

// ---- bodies -----------------------------------------------------------------------------------------------------

type Parsed<T> =
  { ok: true; value: T } | { ok: false; error: 'badRequest'; field?: RoomsField; message: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const bad = (field: RoomsField, message: string): Parsed<never> => ({
  ok: false,
  error: 'badRequest',
  field,
  message,
});

/** The fields every entry may have. Keys this server does not know are left out, not refused. */
function parseCommon(
  body: Record<string, unknown>,
  withLeave: boolean,
): Parsed<{ interferenceKinds?: string[]; leaveRoom: boolean }> {
  const value: { interferenceKinds?: string[]; leaveRoom: boolean } = { leaveRoom: false };
  if (body.interferenceKinds !== undefined) {
    const kinds = parseDeclaredInterferenceKinds(body.interferenceKinds);
    if (kinds === undefined)
      return bad(
        'interferenceKinds',
        'a list of at most 16 interference kinds (strings of 32 characters at most)',
      );
    value.interferenceKinds = kinds;
  }
  if (withLeave && body.leaveRoom !== undefined) {
    if (typeof body.leaveRoom !== 'boolean') return bad('leaveRoom', 'true or false');
    value.leaveRoom = body.leaveRoom;
  }
  return { ok: true, value };
}

const objectOf = (raw: unknown, empty: boolean): Record<string, unknown> | null =>
  raw === undefined && empty ? {} : isRecord(raw) ? raw : null;

export function parseEnterMine(raw: unknown): Parsed<EntryRequest> {
  const body = objectOf(raw, true);
  if (body === null) return bad('body', 'expected a JSON object (Content-Type: application/json)');
  const common = parseCommon(body, true);
  if (!common.ok) return common;
  // Phase B [R25]: the app's language (the room's while "שפת החדר" is automatic).
  if (body.appLanguage !== undefined && !isRoomLanguage(body.appLanguage))
    return bad('appLanguage', 'one of the app languages');
  const value: EntryRequest = { route: 'mine', ...common.value };
  if (typeof body.appLanguage === 'string') value.appLanguage = body.appLanguage;
  return { ok: true, value };
}

/** The code as typed (any form normalizeRoomCode reads); anything else is badRequest, field code. */
export function parseCodeJoin(raw: unknown): Parsed<EntryRequest> {
  const body = objectOf(raw, false);
  if (body === null) return bad('body', 'expected a JSON object (Content-Type: application/json)');
  const reading = normalizeRoomCode(body.code);
  if (reading.kind !== 'code') return bad('code', 'a room code: 6 characters, letters and digits');
  const common = parseCommon(body, true);
  if (!common.ok) return common;
  return { ok: true, value: { route: 'code', code: reading.code, ...common.value } };
}

export function parseBack(raw: unknown): Parsed<EntryRequest> {
  const body = objectOf(raw, false);
  if (body === null) return bad('body', 'expected a JSON object (Content-Type: application/json)');
  if (!isRoomId(body.roomId)) return bad('roomId', 'a room id');
  if (
    body.back !== undefined &&
    (typeof body.back !== 'string' || body.back.length === 0 || body.back.length > ROOM_BACK_MAX_LENGTH)
  )
    return bad('back', 'the return ticket the room gave');
  const common = parseCommon(body, false);
  if (!common.ok) return common;
  const value: EntryRequest = { route: 'back', roomId: body.roomId };
  if (typeof body.back === 'string') value.back = body.back;
  if (common.value.interferenceKinds !== undefined) value.interferenceKinds = common.value.interferenceKinds;
  return { ok: true, value };
}

/**
 * PATCH /v1/rooms/mine (A2, B): any of `tagline` (ROOM_TAGLINES or null), `visibility`, `gate` (readRoomGate: steps
 * of 50 in 800–2400, min ≤ max, game types only), `settledOnly`, `language` (ROOM_LANGUAGES or null); at least one.
 * Other keys are left out.
 */
export function parsePatchMine(raw: unknown): Parsed<RoomPatchMineRequest> {
  const body = objectOf(raw, false);
  if (body === null) return bad('body', 'expected a JSON object (Content-Type: application/json)');
  const value: RoomPatchMineRequest = {};
  if ('tagline' in body) {
    if (!(body.tagline === null || isRoomTagline(body.tagline)))
      return bad('tagline', 'one of the room taglines, or null');
    value.tagline = body.tagline;
  }
  if ('visibility' in body) {
    if (!isRoomVisibility(body.visibility)) return bad('visibility', "'private' or 'public'");
    value.visibility = body.visibility;
  }
  if ('gate' in body) {
    const gate = readRoomGate(body.gate);
    if (gate === null)
      return bad('gate', 'by game type: { min?, max? }, steps of 50 between 800 and 2400, min not above max');
    value.gate = gate;
  }
  if ('settledOnly' in body) {
    if (typeof body.settledOnly !== 'boolean') return bad('settledOnly', 'true or false');
    value.settledOnly = body.settledOnly;
  }
  if ('language' in body) {
    if (!(body.language === null || isRoomLanguage(body.language)))
      return bad('language', 'one of the app languages, or null (automatic)');
    value.language = body.language;
  }
  if (Object.keys(value).length === 0)
    return bad('body', 'one of tagline, visibility, gate, settledOnly, language');
  return { ok: true, value };
}

/** POST /v1/rooms/public/join (phase B): `{ roomId }` and the entry's common fields. */
export function parsePublicJoin(raw: unknown): Parsed<EntryRequest> {
  const body = objectOf(raw, false);
  if (body === null) return bad('body', 'expected a JSON object (Content-Type: application/json)');
  if (!isRoomId(body.roomId)) return bad('roomId', 'a room id');
  const common = parseCommon(body, true);
  if (!common.ok) return common;
  return { ok: true, value: { route: 'list', roomId: body.roomId, ...common.value } };
}

/** The longest search the list takes (a display name is 16 at most; room for typing around it). */
export const PUBLIC_QUERY_MAX = 64;

/**
 * GET /v1/rooms/public's query (DEC-15): each key once, as a string. `q` shorter than ROOM_RULES.searchMinChars
 * (after trimming) searches nothing (the whole list); anything malformed is badRequest field 'query'.
 */
export function parsePublicQuery(query: Record<string, unknown>): Parsed<ListQuery> {
  const one = (key: string): string | undefined | null => {
    const v = query[key];
    if (v === undefined) return undefined;
    return typeof v === 'string' ? v : null;
  };
  const flag = (v: string | undefined): boolean | null =>
    v === undefined || v === '0' || v === 'false' ? false : v === '1' || v === 'true' ? true : null;
  const type = one('type');
  const q = one('q');
  const lang = one('lang');
  const joinable = one('joinable');
  const together = one('together');
  const cursor = one('cursor');
  const limit = one('limit');
  if ([type, q, lang, joinable, together, cursor, limit].some((v) => v === null))
    return bad('query', 'each parameter once');
  const value: ListQuery = { after: null, limit: ROOM_RULES.listPageSize };
  if (type !== undefined && type !== null) {
    if (!isGameType(type)) return bad('query', 'type: fast, normal or hard');
    value.type = type;
  }
  if (q !== undefined && q !== null) {
    if (q.length > PUBLIC_QUERY_MAX) return bad('query', `q: at most ${PUBLIC_QUERY_MAX} characters`);
    if (q.trim().length >= ROOM_RULES.searchMinChars) value.q = q.trim();
  }
  if (lang !== undefined && lang !== null) {
    if (!isRoomLanguage(lang)) return bad('query', 'lang: one of the app languages');
    value.lang = lang;
  }
  const joinableOn = flag(joinable ?? undefined);
  const togetherOn = flag(together ?? undefined);
  if (joinableOn === null || togetherOn === null) return bad('query', 'joinable, together: 1 or 0');
  if (joinableOn) value.joinable = true;
  if (togetherOn) value.together = true;
  if (cursor !== undefined && cursor !== null) {
    const after = decodeCursor(cursor);
    if (after === null) return bad('query', 'cursor: the nextCursor of a page');
    value.after = after;
  }
  if (limit !== undefined && limit !== null) {
    const n = /^\d{1,3}$/.test(limit) ? Number(limit) : NaN;
    if (!Number.isInteger(n) || n < 1 || n > ROOM_RULES.listPageMax)
      return bad('query', `limit: 1 to ${ROOM_RULES.listPageMax}`);
    value.limit = n;
  }
  return { ok: true, value };
}

export function parseVisitedJoin(raw: unknown): Parsed<EntryRequest> {
  const body = objectOf(raw, false);
  if (body === null) return bad('body', 'expected a JSON object (Content-Type: application/json)');
  if (!isRoomId(body.roomId)) return bad('roomId', 'a room id');
  const common = parseCommon(body, true);
  if (!common.ok) return common;
  return { ok: true, value: { route: 'visited', roomId: body.roomId, ...common.value } };
}

// ---- errors -----------------------------------------------------------------------------------------------------

function clientStatusOf(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { status, statusCode } = err as { status?: unknown; statusCode?: unknown };
  const s = typeof status === 'number' ? status : statusCode;
  return typeof s === 'number' && s >= 400 && s < 500 ? s : undefined;
}

/** The routes' own last step: a body that can't be read, or a bug, still answers with `rooms: true`. */
const roomsErrorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const status = clientStatusOf(err);
  if (status === 413) return sendRoomsError(res, 'tooLarge');
  if (status !== undefined) {
    const type = (err as { type?: unknown }).type;
    return sendRoomsError(res, 'badRequest', {
      field: 'body',
      message: type === 'entity.parse.failed' ? 'invalid JSON' : 'the body could not be read',
    });
  }
  console.error(`[http] ${req.method} ${req.path} failed`, errorForLog(err));
  const pattern = (req as { route?: { path?: unknown } }).route?.path;
  const route = typeof pattern === 'string' ? `${req.baseUrl}${pattern}` : req.path;
  reportError(err, { area: 'http', tags: { method: req.method, route } });
  sendRoomsError(res, 'internal');
};

// ---- the router -------------------------------------------------------------------------------------------------

/** The paths this router answers (its error handler covers them only; any other /v1/rooms… is the /v1 404). */
const OWN_PATHS = [
  ROOMS_PATHS.mineEnter,
  ROOMS_PATHS.mine,
  ROOMS_PATHS.mineCode,
  ROOMS_PATHS.mineBans,
  ROOMS_PATHS.mineBan,
  ROOMS_PATHS.codeJoin,
  ROOMS_PATHS.back,
  ROOMS_PATHS.visited,
  ROOMS_PATHS.visitedJoin,
  ROOMS_PATHS.visitedRoom,
  ROOMS_PATHS.publicList,
  ROOMS_PATHS.publicJoin,
];

export function createRoomsRouter({
  db,
  now,
  tokens,
  rooms,
  floodLimit = DEFAULT_ROOMS_FLOOD_LIMIT,
  appTooOld,
}: RoomsRouterDeps): Router {
  const flood = new RateLimiter({ ...floodLimit, now });
  const l = rooms.limiters;
  const enabled = tokens.projectId !== null || tokens.devTokens;
  const ipKey = (req: Request) => clientKey(req.ip);
  const accountKey = (_req: Request, res: Response) => tokenOf(res).uid;

  const before: RequestHandler[] = [
    (_req, res, next) => {
      res.set('Cache-Control', 'no-store');
      next();
    },
    limit(flood, ipKey),
    (_req, res, next) => {
      if (enabled) return next();
      sendRoomsError(res, 'disabled', { message: 'Accounts are off: FIREBASE_PROJECT_ID is not set' });
    },
    auth(tokens),
  ];
  const body = json({ limit: ROOMS_BODY_BYTES });

  const tooOldOf = (req: Request): AppTooOldBody | null => {
    try {
      return appTooOld?.(req) ?? null;
    } catch (error) {
      console.error('[rooms] the app version could not be judged; the request goes on', errorForLog(error));
      return null;
    }
  };
  const sendTooOld = (res: Response, tooOld: AppTooOldBody) => {
    res.status(APP_TOO_OLD_STATUS).set('Cache-Control', 'no-store').json(tooOld);
  };
  /** First on an entry: too old without a token is never a player of a running game: 426 at once. */
  const judgeEntry: RequestHandler = (req, res, next) => {
    const tooOld = tooOldOf(req);
    if (tooOld !== null && req.get('authorization') === undefined) return sendTooOld(res, tooOld);
    res.locals.appTooOld = tooOld;
    next();
  };

  async function callerOf(res: Response): Promise<RoomsCaller | undefined> {
    const user = await findLiveUser(db, tokenOf(res).uid);
    if (user === undefined) {
      sendRoomsError(res, 'notRegistered', { message: 'no account: register' });
      return undefined;
    }
    return {
      userId: user.id,
      name: user.displayName,
      suspended: user.suspendedAt !== null,
      emailVerified: tokenOf(res).emailVerified,
    };
  }

  /** The room an entry asks for, if it is live (the 426 exception needs it). */
  const roomIdOf = (r: EntryRequest, userId: PlayerId): string | null => {
    switch (r.route) {
      case 'mine':
        return rooms.liveRoomIdOfOwner(userId);
      case 'code':
        return rooms.liveRoomIdOfCode(r.code);
      default:
        return r.roomId;
    }
  };

  /**
   * Too old [R77]: only a player of the room's running game passes (the way back to its game); a body that can't
   * be read, or a token of no account, is never one.
   */
  async function tooOldRefuses(res: Response, parsed: Parsed<EntryRequest>): Promise<boolean> {
    const tooOld = res.locals.appTooOld as AppTooOldBody | null | undefined;
    if (!tooOld) return false;
    const user = await findLiveUser(db, tokenOf(res).uid);
    if (parsed.ok && user !== undefined && rooms.playsInGame(user.id, roomIdOf(parsed.value, user.id)))
      return false;
    sendTooOld(res, tooOld);
    return true;
  }

  const entry =
    (parse: (raw: unknown) => Parsed<EntryRequest>): RequestHandler =>
    async (req, res) => {
      const ip = ipKey(req);
      const parsed = parse(req.body);
      if (await tooOldRefuses(res, parsed)) return;
      if (!parsed.ok) return sendRoomsError(res, parsed.error, parsed);
      if (parsed.value.route === 'code') {
        const blocked = l.codeMisses.blocked(ip);
        if (blocked !== null)
          return sendRoomsError(res, 'tooManyRequests', { retryAfterMs: blocked.retryAfterMs });
      }
      const caller = await callerOf(res);
      if (caller === undefined) return;
      const result: EntryResult = await rooms.enter(caller, parsed.value);
      if (result.ok) {
        res.status(200).json(result.ticket);
        return;
      }
      if (result.countsAsMiss) l.codeMisses.miss(ip);
      const { error, message, place, target, need, gate, retryAfterMs } = result;
      sendRoomsError(res, error, { message, place, target, need, gate, retryAfterMs });
    };

  const router = Router();
  const joins = [limit(l.joinPerAccount, accountKey), limit(l.joinPerIp, ipKey)];

  router.post(
    ROOMS_PATHS.mineEnter,
    judgeEntry,
    ...before,
    limit(l.enterMine, accountKey),
    body,
    entry(parseEnterMine),
  );
  router.post(ROOMS_PATHS.codeJoin, judgeEntry, ...before, ...joins, body, entry(parseCodeJoin));
  router.post(ROOMS_PATHS.back, judgeEntry, ...before, ...joins, body, entry(parseBack));
  router.post(ROOMS_PATHS.visitedJoin, judgeEntry, ...before, ...joins, body, entry(parseVisitedJoin));
  router.post(ROOMS_PATHS.publicJoin, judgeEntry, ...before, ...joins, body, entry(parsePublicJoin));

  router.get(ROOMS_PATHS.mine, ...before, limit(l.list, accountKey), async (_req, res) => {
    const caller = await callerOf(res);
    if (caller === undefined) return;
    res.json(await rooms.myRoom(caller));
  });

  // Phase B: the Rooms tab's list. Shares the visited list's limit (30 a minute per account).
  router.get(ROOMS_PATHS.publicList, ...before, limit(l.list, accountKey), async (req, res) => {
    const parsed = parsePublicQuery(req.query);
    if (!parsed.ok) return sendRoomsError(res, parsed.error, parsed);
    const caller = await callerOf(res);
    if (caller === undefined) return;
    const result = await rooms.publicList(caller, parsed.value);
    if (result.ok) {
      res.json(result.list);
      return;
    }
    sendRoomsError(res, result.error, { message: result.message });
  });

  /** A settings answer: the room, or the refusal (the cap with its own Retry-After). */
  const sendMyRoom = (res: Response, result: MyRoomResult) => {
    if (result.ok) return res.status(200).json(result.room);
    const { error, message, cap, retryAfterMs, need } = result;
    sendRoomsError(res, error, { message, cap, retryAfterMs, need });
  };
  /** The owner of the request, for a settings change: a live account, not suspended. */
  async function ownerOf(res: Response): Promise<RoomsCaller | undefined> {
    const caller = await callerOf(res);
    if (caller === undefined) return undefined;
    if (caller.suspended) {
      sendRoomsError(res, 'suspended', { message: 'this account is suspended' });
      return undefined;
    }
    return caller;
  }

  router.patch(ROOMS_PATHS.mine, ...before, limit(l.settings, accountKey), body, async (req, res) => {
    const parsed = parsePatchMine(req.body);
    if (!parsed.ok) return sendRoomsError(res, parsed.error, parsed);
    const caller = await ownerOf(res);
    if (caller === undefined) return;
    sendMyRoom(res, await rooms.updateMine(caller, parsed.value));
  });

  router.post(ROOMS_PATHS.mineCode, ...before, limit(l.settings, accountKey), async (_req, res) => {
    const caller = await ownerOf(res);
    if (caller === undefined) return;
    sendMyRoom(res, await rooms.rotateCode(caller.userId, caller));
  });

  router.get(ROOMS_PATHS.mineBans, ...before, limit(l.settings, accountKey), async (_req, res) => {
    const caller = await callerOf(res);
    if (caller === undefined) return;
    res.json(await rooms.bans(caller.userId));
  });

  router.delete(ROOMS_PATHS.mineBan, ...before, limit(l.settings, accountKey), async (req, res) => {
    const playerId = req.params.playerId;
    if (typeof playerId !== 'string' || !PLAYER_ID_PATTERN.test(playerId))
      return sendRoomsError(res, 'badRequest', { field: 'playerId', message: 'a player id' });
    const caller = await callerOf(res);
    if (caller === undefined) return;
    await rooms.liftBan(caller.userId, playerId);
    res.status(204).end();
  });

  router.get(ROOMS_PATHS.visited, ...before, limit(l.list, accountKey), async (_req, res) => {
    const caller = await callerOf(res);
    if (caller === undefined) return;
    res.json(await rooms.visited(caller.userId));
  });

  router.delete(ROOMS_PATHS.visitedRoom, ...before, limit(l.list, accountKey), async (req, res) => {
    const roomId = req.params.roomId;
    if (!isRoomId(roomId))
      return sendRoomsError(res, 'badRequest', { field: 'roomId', message: 'a room id' });
    const caller = await callerOf(res);
    if (caller === undefined) return;
    await rooms.removeVisited(caller.userId, roomId);
    res.status(204).end();
  });

  router.use(OWN_PATHS, roomsErrorHandler);
  return router;
}
