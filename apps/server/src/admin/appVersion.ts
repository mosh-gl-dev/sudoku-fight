import {
  ADMIN_APP_VERSION_ACTIVE_DAYS,
  ADMIN_APP_VERSION_MIN_PATH,
  ADMIN_APP_VERSION_PATH,
  type AdminAppVersion,
  type AdminAppVersionInstalls,
  type AdminAppVersionResult,
  APP_PLATFORMS,
  FIRST_GATED_APP_VERSION,
  isAppVersion,
} from '@sudoku-fight/protocol';
import { sql } from 'drizzle-orm';
import { json, type Request, Router } from 'express';
import { z } from 'zod';

import {
  type AppVersionGate,
  type AppVersionGateState,
  type AppVersions,
  MinAppVersionUnreadError,
} from '../appVersion/gate';
import { type Db, queryRows } from '../db';
import { sendError } from '../http/errors';
import { adminName, recordMinAppVersion } from '../moderation/admin';
import type { AdminIdentity } from './session';
import { timestampOf } from './sql';

/**
 * "The app is too old" on the admin site (rooms spec §3.5, §16.3, §22; work plan stage 16) [R46, R54]: the
 * lowest app version this server takes, per platform.
 *
 * GET /admin/api/app-version: what the admin site set, the floor of the server's settings (MIN_APP_VERSION_*),
 * what is enforced (the higher of the two), the store links a refused app gets, and the installs seen in the last
 * ADMIN_APP_VERSION_ACTIVE_DAYS days by platform and version (from the usage reports: installs.app_version), so
 * the site can say how many of them a new minimum would refuse before it is set.
 *
 * POST /admin/api/app-version/min `{"platform": "android"|"ios", "version": "1.2.0"|null}`: sets one platform's
 * minimum through the server's gate (src/appVersion/gate.ts: kept in server_settings, read by every gated
 * request), so it takes effect at once, with no restart or deploy; null clears it, and every app is let in again
 * on its next check. An admin action like the stealth bot's switch: a JSON body, a Google session where Google
 * sign-in is offered (403 `googleRequired`), and an admin_audit row (`minAppVersion`, `{ platform, from, to }`)
 * when it changed. A version that is not three numbers is 400, and nothing is written.
 *
 * The floor is not changed here: it is the server's settings (a deploy).
 */

/** What the admin site reads and sets of the server's gate. */
export type AppVersionControl = Pick<AppVersionGate, 'state' | 'set'>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The installs seen in the last ADMIN_APP_VERSION_ACTIVE_DAYS days, by platform and version; the most first. */
export async function activeInstallsByVersion(db: Db, now: number): Promise<AdminAppVersionInstalls[]> {
  const since = timestampOf(now - ADMIN_APP_VERSION_ACTIVE_DAYS * DAY_MS);
  const rows = await queryRows<{ platform: string; version: string; count: number }>(
    db,
    sql`select platform, app_version as version, count(*)::int as count
        from installs
        where last_seen >= ${since}
        group by platform, app_version
        order by count(*) desc, platform, app_version`,
  );
  return rows.map((r) => ({ platform: r.platform, version: r.version, count: Number(r.count) }));
}

function toAdmin(
  state: AppVersionGateState,
  storeUrls: Partial<AppVersions> | undefined,
  installs: AdminAppVersionInstalls[],
): AdminAppVersion {
  return {
    min: state.min,
    floor: state.floor,
    effective: state.effective,
    storeUrls: { android: storeUrls?.android ?? null, ios: storeUrls?.ios ?? null },
    changedAt: state.updatedAt,
    changedBy: state.updatedBy,
    firstGatedVersion: FIRST_GATED_APP_VERSION,
    activeDays: ADMIN_APP_VERSION_ACTIVE_DAYS,
    installs,
  };
}

export interface AppVersionAdminDeps {
  db: Db;
  now: () => number;
  /** The server's gate (the one its HTTP guard asks). */
  control: AppVersionControl;
  /** STORE_URL_ANDROID / STORE_URL_IOS (config.friends.links.storeUrls): what a refused app is sent to. */
  storeUrls?: Partial<AppVersions>;
  /** The signed-in admin of the request (the session check ran before). */
  adminOf: (req: Request) => AdminIdentity | null;
  /** The server offers Google sign-in: changing the minimum wants a Google session. */
  googleRequired: boolean;
}

const minBody = z.strictObject({
  platform: z.enum(APP_PLATFORMS),
  version: z.string().refine(isAppVersion).nullable(),
});

/** GET /app-version and POST /app-version/min, mounted by admin/router.ts behind its session check. */
export function appVersionAdminRoutes({
  db,
  now,
  control,
  storeUrls,
  adminOf,
  googleRequired,
}: AppVersionAdminDeps): Router {
  const router = Router();

  router.get(ADMIN_APP_VERSION_PATH, async (_req, res) => {
    const [state, installs] = await Promise.all([control.state(), activeInstallsByVersion(db, now())]);
    res.json(toAdmin(state, storeUrls, installs));
  });

  router.post(ADMIN_APP_VERSION_MIN_PATH, json({ limit: 1024 }), async (req, res) => {
    const parsed = minBody.safeParse(req.body);
    if (!parsed.success) {
      return sendError(
        res,
        400,
        'badRequest',
        'send Content-Type: application/json and a body of {"platform": "android"|"ios", "version": "1.2.0"|null}',
      );
    }
    const who = adminOf(req);
    if (who === null) return sendError(res, 401, 'unauthorized');
    if (googleRequired && who.method !== 'google') {
      return sendError(
        res,
        403,
        'googleRequired',
        'admin actions need a Google sign-in (the audit log names the admin)',
      );
    }
    const { platform, version } = parsed.data;
    const admin = adminName(who);
    const from = (await control.state()).min[platform];
    // The same value again writes nothing: not the setting (its "changed by" stays), not the audit log.
    let after: AppVersionGateState;
    try {
      after = from === version ? await control.state() : await control.set(platform, version, admin);
    } catch (error) {
      // The stored value could not be read: nothing was written (the other platform's minimum is safe).
      if (error instanceof MinAppVersionUnreadError) return sendError(res, 503, 'unavailable', error.message);
      throw error;
    }
    // Written after the setting (its own store): a minimum changed and not logged beats a log of a change that failed.
    const audit =
      from === version ? null : await recordMinAppVersion(db, admin, { platform, from, to: version }, now());
    const installs = await activeInstallsByVersion(db, now());
    res.json({ appVersion: toAdmin(after, storeUrls, installs), audit } satisfies AdminAppVersionResult);
  });

  return router;
}
