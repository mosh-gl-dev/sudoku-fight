import {
  ADMIN_PUBLIC_BLOCK_DURATIONS,
  ADMIN_ROOMS_METRIC_IDS,
  ADMIN_ROOMS_METRICS_PATH,
  ADMIN_ROOMS_PUBLIC_SWITCH_PATH,
  ADMIN_SANCTION_EXTEND_PATH,
  ADMIN_SANCTION_LIFT_PATH,
  ADMIN_SANCTION_REASON_MAX,
  ADMIN_SANCTIONS_PATH,
  ADMIN_USER_PUBLIC_BLOCK_PATH,
  ADMIN_USER_SANCTIONS_PATH,
  type AdminRoomsMetricId,
  type AdminRoomsMetrics,
  type AdminRoomsPublicSwitch,
  type AdminRoomsPublicSwitchResult,
  type AdminSanctionResult,
  type AdminSanctionRow,
  type AdminSanctions,
  type AdminRoomSessionRow,
} from '@sudoku-fight/protocol';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { json, type Request, type Response, Router } from 'express';
import { z } from 'zod';

import { type Db, queryRows } from '../db';
import { users } from '../db/schema';
import { sendError } from '../http/errors';
import { adminName, recordPublicRoomsAction } from '../moderation/admin';
import {
  clearStrikes,
  extendSanction,
  insertSanction,
  liftSanction,
  listSanctions,
  publicBlocksAmong,
  sanctionById,
  type SanctionRow,
  sanctionsOf,
} from '../roomsPermanent/publicStore';
import type { RoomsPublicSwitch } from '../roomsPermanent/publicSwitch';
import { isSanctionActive, sanctionEnd } from '../roomsPermanent/sanctions';
import type { AdminIdentity } from './session';
import { boundsSql, localDay, type StatsWindow, timestampOf } from './sql';

/**
 * The public rooms on the admin site (phase B, stage 20; rooms spec §10.6, §13.3, §16.8, §18.2) [R49, R52]:
 *   GET  /rooms/public-switch                       the switch `rooms.public`
 *   PUT  /rooms/public-switch  { on }                turn it (audit roomsPublicSwitch { from, to })
 *   GET  /rooms/metrics?days=7                      the rows of 18.2 and the R49 yardstick of 10.6
 *   GET  /users/:id/sanctions                       a player's sanctions (the public-rooms blocks)
 *   POST /users/:id/sanctions/public-rooms { durationMs | null, reason }   "חסימת חדרים ציבוריים"
 *   POST /sanctions/:id/lift   {}                   lift one in force (audit sanctionLift)
 *   POST /sanctions/:id/extend { durationMs | null } a new end from now (audit sanctionExtend)
 *   GET  /sanctions?auto=1&open=1                   the automatic blocks to review
 * Every action: a Google session where Google sign-in is offered (403 googleRequired: the audit names the admin),
 * a JSON body, and one admin_audit row. A block of an owner whose room is public makes it private at once
 * (RoomsService.publicBlockBegan). No codes, no names in the audit.
 */

/** The switch's controls (publicSwitch.ts). */
export type RoomsPublicSwitchControl = Pick<RoomsPublicSwitch, 'state' | 'set'>;

/** What these routes need of the rooms service. */
export interface PublicRoomsView {
  publicBlockBegan(userId: string): Promise<void>;
  adminSessions(): AdminRoomSessionRow[];
}

export interface PublicRoomsAdminDeps {
  db: Db;
  now: () => number;
  tz: string;
  control?: RoomsPublicSwitchControl;
  rooms?: PublicRoomsView;
  adminOf: (req: Request) => AdminIdentity | null;
  googleRequired: boolean;
}

const DAY = 86_400_000;

/** The R49 yardstick of 10.6: 30 at the peak, 20 private sessions with 2+ a day, 7 days in a row. */
export const R49_YARDSTICK = { needPeak: 30, needSessions: 20, needDays: 7 } as const;

/** The switch as the admin site shows it. Absent control: off, never turned (a server without rooms). */
export async function getPublicSwitch(
  control: RoomsPublicSwitchControl | undefined,
): Promise<AdminRoomsPublicSwitch> {
  if (control === undefined) return { on: false, defaultOn: false, updatedAt: null, updatedBy: null };
  const s = await control.state();
  return { on: s.on, defaultOn: s.defaultOn, updatedAt: s.updatedAt, updatedBy: s.updatedBy };
}

const median = (values: readonly number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

const ratio = (a: number, b: number): number | null => (b === 0 ? null : a / b);

/**
 * GET /rooms/metrics (18.2; DEC-35): the yardstick over the last 7 local days, the rest over `days` (a rolling
 * window up to now). Counts only, never a code or a name.
 */
export async function getRoomsMetrics(
  db: Db,
  window: StatsWindow,
  live: readonly AdminRoomSessionRow[] = [],
): Promise<AdminRoomsMetrics> {
  const { tz, now, days } = window;
  const week: StatsWindow = { tz, now, days: R49_YARDSTICK.needDays };
  const start = timestampOf(now - days * DAY);
  const before = timestampOf(now - 2 * days * DAY);
  const [perDay, sessions, events, publicPeaks, gap, ranked, lastSample] = await Promise.all([
    queryRows<{ day: string; peak: number; sessions: number }>(db, sqlYardstick(week)),
    queryRows<{ closed: number; games: number; twoPlus: number }>(
      db,
      sql`select count(*)::int as closed, coalesce(sum(games), 0)::int as games,
               count(*) filter (where games >= 2)::int as "twoPlus"
             from room_sessions where closed_at is not null and opened_at >= ${start}`,
    ),
    queryRows<{
      enters: number;
      visited: number;
      listJoins: number;
      kicks: number;
      lifts: number;
      listViews: number;
      gateRefusals: number;
    }>(
      db,
      sql`select
          count(*) filter (where name = 'room_enter' and props->>'result' = 'ok'
            and props->>'via' in ('code', 'link', 'visited', 'list'))::int as enters,
          count(*) filter (where name = 'room_enter' and props->>'result' = 'ok' and props->>'via' = 'visited')::int
            as visited,
          count(*) filter (where name = 'room_enter' and props->>'result' = 'ok' and props->>'via' = 'list')::int
            as "listJoins",
          count(*) filter (where name = 'room_kick')::int as kicks,
          count(*) filter (where name = 'room_ban_lift')::int as lifts,
          count(*) filter (where name = 'rooms_list')::int as "listViews",
          count(*) filter (where name = 'rooms_join_refused' and props->>'reason' = 'gateRefused')::int
            as "gateRefusals"
        from app_events
        where t_server >= ${start}
          and name in ('room_enter', 'room_kick', 'room_ban_lift', 'rooms_list', 'rooms_join_refused')`,
    ),
    queryRows<{ peak: number }>(
      db,
      sql`select max(public_rooms)::int as peak from server_samples where at >= ${start}
             group by ${localDay(sql`at`, tz)}`,
    ),
    queryRows<{ gap: number | null }>(
      db,
      sql`select avg(gap)::float8 as gap from (
               select max(r.rating) - min(r.rating) as gap
               from games g
               join game_players gp on gp.game_id = g.id
               join ratings r on r.user_id = gp.user_id and r.rating_key = g.game_type
               where g.room_public = true and g.started_at >= ${start}
               group by g.id having count(*) >= 2) as x`,
    ),
    queryRows<{ period: string; seats: number; players: number }>(
      db,
      sql`select case when g.started_at >= ${start} then 'after' else 'before' end as period,
               count(*)::int as seats, count(distinct gp.user_id)::int as players
             from games g join game_players gp on gp.game_id = g.id
             where g.mode = 'ranked' and g.started_at >= ${before} and gp.user_id is not null
             group by 1`,
    ),
    queryRows<{ at: number; connections: number; roomMembers: number; publicRooms: number; queue: number }>(
      db,
      sql`select (extract(epoch from at) * 1000)::float8 as at, connections, room_members as "roomMembers",
               public_rooms as "publicRooms", queue
             from server_samples order by at desc limit 1`,
    ),
  ]);
  const s = sessions[0] ?? { closed: 0, games: 0, twoPlus: 0 };
  const e = events[0] ?? {
    enters: 0,
    visited: 0,
    listJoins: 0,
    kicks: 0,
    lifts: 0,
    listViews: 0,
    gateRefusals: 0,
  };
  const rankedOf = (period: 'before' | 'after') => {
    const r = ranked.find((x) => x.period === period);
    return r === undefined ? null : ratio(r.seats, r.players);
  };
  const days7 = perDay.map((d) => ({ day: d.day, peak: Number(d.peak), sessions: Number(d.sessions) }));
  const metrics: Record<AdminRoomsMetricId, number | null> = {
    gamesPerSession: ratio(s.games, s.closed),
    sessions2plus: ratio(s.twoPlus, s.closed),
    visitedShare: ratio(e.visited, e.enters),
    kicksPerSession: ratio(e.kicks, s.closed),
    kicksLiftedFast: ratio(e.lifts, e.kicks),
    publicMedianPeak: publicPeaks.length === 0 ? null : median(publicPeaks.map((p) => Number(p.peak))),
    listViews: e.listViews,
    listJoins: e.listJoins,
    gatedRooms: live.filter((r) => r.visibility === 'public' && (r.gate?.length ?? 0) > 0).length,
    gateRefusals: e.gateRefusals,
    roomGapAvg: gap[0]?.gap ?? null,
    rankedPerUserBefore: rankedOf('before'),
    rankedPerUserAfter: rankedOf('after'),
  };
  for (const id of ADMIN_ROOMS_METRIC_IDS) if (metrics[id] === undefined) metrics[id] = null;
  const last = lastSample[0];
  return {
    days,
    yardstick: {
      ...R49_YARDSTICK,
      perDay: days7,
      medianPeak: median(days7.map((d) => d.peak)),
      met:
        days7.length === R49_YARDSTICK.needDays &&
        days7.every((d) => d.peak >= R49_YARDSTICK.needPeak && d.sessions >= R49_YARDSTICK.needSessions),
    },
    metrics,
    lastSample:
      last === undefined
        ? null
        : {
            at: Number(last.at),
            connections: last.connections,
            roomMembers: last.roomMembers,
            publicRooms: last.publicRooms,
            queue: last.queue,
          },
  };
}

/** The 7 local days of the yardstick, zero-filled, oldest first: each day's peak and private sessions with 2+. */
function sqlYardstick(week: StatsWindow) {
  const tz = week.tz;
  return sql`
    with bounds as (${boundsSql(week)}),
    days as (select b.today - g as day from bounds as b, generate_series(0, ${week.days - 1}::int) as g),
    peaks as (
      select ${localDay(sql`at`, tz)} as day, max(connections) as peak from server_samples
      where at >= (select start from bounds) group by 1),
    sess as (
      select ${localDay(sql`opened_at`, tz)} as day, count(*) as n from room_sessions
      where opened_at >= (select start from bounds) and was_public = false and peak_members >= 2 group by 1)
    select to_char(d.day, 'YYYY-MM-DD') as day, coalesce(p.peak, 0)::int as peak, coalesce(s.n, 0)::int as sessions
    from days as d left join peaks as p on p.day = d.day left join sess as s on s.day = d.day
    order by d.day`;
}

// -- sanctions ------------------------------------------------------------------------------------------------

function rowOf(s: SanctionRow, userName: string, now: number): AdminSanctionRow {
  return {
    id: s.id,
    userId: s.userId,
    userName,
    kind: s.kind,
    level: s.level,
    until: s.until,
    auto: s.auto,
    by: s.by,
    reason: s.reason,
    createdAt: s.createdAt,
    liftedAt: s.liftedAt,
    active: isSanctionActive(s, now),
  };
}

async function liveUserName(db: Db, userId: string): Promise<string | null> {
  const [u] = await db
    .select({ name: users.displayName })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)));
  return u?.name ?? null;
}

const durationSchema = z.union([
  z.null(),
  z.number().refine((v) => (ADMIN_PUBLIC_BLOCK_DURATIONS as readonly number[]).includes(v)),
]);
const blockBody = z.strictObject({
  durationMs: durationSchema,
  reason: z.string().trim().min(1).max(ADMIN_SANCTION_REASON_MAX),
});
const extendBody = z.strictObject({ durationMs: durationSchema });
const switchBody = z.strictObject({ on: z.boolean() });
const emptyBody = z.strictObject({});
const listQuery = z.object({
  auto: z.enum(['0', '1']).optional(),
  open: z.enum(['0', '1']).optional(),
});
const MAX_ID_LENGTH = 200;

/** The routes, mounted by admin/router.ts behind its session check. */
export function publicRoomsAdminRoutes(d: PublicRoomsAdminDeps): Router {
  const router = Router();
  const body = json({ limit: 2048 });

  /** The admin of an action (Google where required); else the answer is sent, null back. */
  function actor(req: Request, res: Response): string | null {
    const who = d.adminOf(req);
    if (who === null) {
      sendError(res, 401, 'unauthorized');
      return null;
    }
    if (d.googleRequired && who.method !== 'google') {
      sendError(
        res,
        403,
        'googleRequired',
        'admin actions need a Google sign-in (the audit log names the admin)',
      );
      return null;
    }
    return adminName(who);
  }

  const idOf = (req: Request): string | null => {
    const id = req.params.id;
    return typeof id === 'string' && id.length > 0 && id.length <= MAX_ID_LENGTH ? id : null;
  };

  router.get(ADMIN_ROOMS_PUBLIC_SWITCH_PATH, async (_req, res) => {
    res.json(await getPublicSwitch(d.control));
  });

  router.put(ADMIN_ROOMS_PUBLIC_SWITCH_PATH, body, async (req, res) => {
    const parsed = switchBody.safeParse(req.body);
    if (!parsed.success)
      return sendError(res, 400, 'badRequest', 'send Content-Type: application/json and {"on": true|false}');
    const admin = actor(req, res);
    if (admin === null) return;
    if (d.control === undefined) return sendError(res, 404, 'notFound');
    const before = await d.control.state();
    const { on } = parsed.data;
    if (before.on === on) {
      const same: AdminRoomsPublicSwitchResult = { switch: await getPublicSwitch(d.control), audit: null };
      res.json(same);
      return;
    }
    await d.control.set(on, admin);
    const audit = await recordPublicRoomsAction(
      d.db,
      admin,
      'roomsPublicSwitch',
      null,
      { from: before.on, to: on },
      d.now(),
    );
    const result: AdminRoomsPublicSwitchResult = { switch: await getPublicSwitch(d.control), audit };
    res.json(result);
  });

  router.get(ADMIN_ROOMS_METRICS_PATH, async (req, res) => {
    const raw = req.query.days;
    const days = raw === undefined ? 7 : typeof raw === 'string' && /^\d{1,3}$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isInteger(days) || days < 1 || days > 90)
      return sendError(res, 400, 'badRequest', 'days: 1 to 90');
    res.json(await getRoomsMetrics(d.db, { tz: d.tz, now: d.now(), days }, d.rooms?.adminSessions() ?? []));
  });

  router.get(ADMIN_USER_SANCTIONS_PATH, async (req, res) => {
    const id = idOf(req);
    if (id === null) return sendError(res, 404, 'notFound');
    const [u] = await d.db.select({ name: users.displayName }).from(users).where(eq(users.id, id));
    if (u === undefined) return sendError(res, 404, 'notFound');
    const now = d.now();
    const result: AdminSanctions = {
      sanctions: (await sanctionsOf(d.db, id)).map((s) => rowOf(s, u.name, now)),
    };
    res.json(result);
  });

  router.post(ADMIN_USER_PUBLIC_BLOCK_PATH, body, async (req, res) => {
    const parsed = blockBody.safeParse(req.body);
    if (!parsed.success)
      return sendError(
        res,
        400,
        'badRequest',
        `{"durationMs": one of ${ADMIN_PUBLIC_BLOCK_DURATIONS.join(', ')} or null, "reason": 1–${ADMIN_SANCTION_REASON_MAX} characters}`,
      );
    const admin = actor(req, res);
    if (admin === null) return;
    const id = idOf(req);
    const name = id === null ? null : await liveUserName(d.db, id);
    if (id === null || name === null) return sendError(res, 404, 'notFound');
    const now = d.now();
    const created = await d.db.transaction(async (tx) => {
      if ((await publicBlocksAmong(tx, [id], now)).has(id)) return null;
      const sanction = await insertSanction(tx, {
        userId: id,
        kind: 'publicRooms',
        until: sanctionEnd(now, parsed.data.durationMs),
        auto: false,
        by: admin,
        reason: parsed.data.reason,
        now,
      });
      const audit = await recordPublicRoomsAction(
        tx,
        admin,
        'publicRoomsBlock',
        id,
        { sanctionId: sanction.id, until: sanction.until },
        now,
      );
      return { sanction, audit };
    });
    if (created === null)
      return sendError(res, 409, 'notOpen', 'a public-rooms block is in force already: extend it instead');
    await d.rooms?.publicBlockBegan(id);
    const result: AdminSanctionResult = {
      sanction: rowOf(created.sanction, name, now),
      audit: created.audit,
    };
    res.json(result);
  });

  router.post(ADMIN_SANCTION_LIFT_PATH, body, async (req, res) => {
    if (!emptyBody.safeParse(req.body).success)
      return sendError(res, 400, 'badRequest', 'send Content-Type: application/json and a body of {}');
    const admin = actor(req, res);
    if (admin === null) return;
    const id = idOf(req);
    if (id === null || (await sanctionById(d.db, id)) === null) return sendError(res, 404, 'notFound');
    const now = d.now();
    const done = await d.db.transaction(async (tx) => {
      const lifted = await liftSanction(tx, id, now);
      if (lifted === null) return null;
      // The automatic block of [R52] lifted: its strikes go too, or the next kick would block again at once.
      if (lifted.kind === 'publicRooms' && lifted.auto) await clearStrikes(tx, lifted.userId);
      const audit = await recordPublicRoomsAction(
        tx,
        admin,
        'sanctionLift',
        lifted.userId,
        { sanctionId: lifted.id, kind: lifted.kind, auto: lifted.auto },
        now,
      );
      return { lifted, audit };
    });
    if (done === null) return sendError(res, 409, 'notOpen', 'this sanction is not in force');
    const name = (await liveUserName(d.db, done.lifted.userId)) ?? '';
    const result: AdminSanctionResult = { sanction: rowOf(done.lifted, name, now), audit: done.audit };
    res.json(result);
  });

  router.post(ADMIN_SANCTION_EXTEND_PATH, body, async (req, res) => {
    const parsed = extendBody.safeParse(req.body);
    if (!parsed.success)
      return sendError(
        res,
        400,
        'badRequest',
        `{"durationMs": one of ${ADMIN_PUBLIC_BLOCK_DURATIONS.join(', ')} or null}`,
      );
    const admin = actor(req, res);
    if (admin === null) return;
    const id = idOf(req);
    if (id === null || (await sanctionById(d.db, id)) === null) return sendError(res, 404, 'notFound');
    const now = d.now();
    const done = await d.db.transaction(async (tx) => {
      const changed = await extendSanction(tx, id, sanctionEnd(now, parsed.data.durationMs), now);
      if (changed === null) return null;
      const audit = await recordPublicRoomsAction(
        tx,
        admin,
        'sanctionExtend',
        changed.after.userId,
        { sanctionId: id, kind: changed.after.kind, from: changed.before.until, to: changed.after.until },
        now,
      );
      return { after: changed.after, audit };
    });
    if (done === null) return sendError(res, 409, 'notOpen', 'this sanction is not in force');
    const name = (await liveUserName(d.db, done.after.userId)) ?? '';
    const result: AdminSanctionResult = { sanction: rowOf(done.after, name, now), audit: done.audit };
    res.json(result);
  });

  router.get(ADMIN_SANCTIONS_PATH, async (req, res) => {
    const q = listQuery.safeParse(req.query);
    if (!q.success) return sendError(res, 400, 'badRequest', 'auto, open: 1 or 0');
    const now = d.now();
    const rows = await listSanctions(d.db, {
      autoOnly: q.data.auto === '1',
      openOnly: q.data.open === '1',
      now,
    });
    const result: AdminSanctions = { sanctions: rows.map((r) => rowOf(r, r.userName, now)) };
    res.json(result);
  });

  return router;
}
