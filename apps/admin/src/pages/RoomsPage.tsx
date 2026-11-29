import {
  ADMIN_ROOMS_METRIC_IDS,
  type AdminRooms,
  type AdminRoomsMetricId,
  type AdminRoomsMetrics,
  type AdminRoomsPublicSwitch,
  type AdminRoomSessionRow,
} from '@sudoku-fight/protocol';
import { type ReactNode, useCallback, useState } from 'react';

import { toApiError } from '../api';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DailyChart } from '../components/DailyChart';
import { type Column, DataTable } from '../components/DataTable';
import { ActionButton, Actor, type Moderation, RoomActions, useModeration } from '../components/moderation';
import { GateText, PublicBlockDialog } from '../components/publicRooms';
import { AsyncView, DateTime, DaysSelect, Empty, Facts, Ltr, PageHeader, Section } from '../components/ui';
import { useApi, useAsync, useNow } from '../data';
import { fillDays, formatDay, formatDuration, formatNumber, formatPercent, localDay } from '../format';
import { type I18n, Rich, useI18n } from '../i18n';
import { navigate, routeHref } from '../router';
import type { StringKey } from '../strings';

/**
 * The permanent rooms (phases A1, A2; rooms spec §16.8, §16.7) "חדרים": the live sessions, as the server holds them
 * (when each opened, waiting / counting down / playing, seats taken of 4 and how many are away, the owner, the
 * games of the session, locked or closing, how long it has been open), the rooms' connection budget, and per day
 * the games played in rooms and the rooms opened. Never a room's code: an admin sees the room, not the key into it
 * (the server sends none). A2: "סגור את החדר" on each live room (asked first; a game running ends first), and on
 * the owner's page also "הפוך לפרטי" for a public room.
 *
 * Stage 20 (the public rooms; rooms spec §10.6, §16.7, §16.8, §18.2) [R49]: the `rooms.public` switch (who turned
 * it and when; asked first, audited; off makes every public room private at once and the apps show four tabs);
 * each room's visibility, gate and language, with "הפוך לפרטי" and "חסימת חדרים ציבוריים לבעלים" on a public
 * one; every connection of the server against Fly's hard_limit; and the numbers of 18.2 with the R49 yardstick
 * (Moshe turns production on by it).
 */
export function RoomsPage({ days }: { days: number }) {
  const { t } = useI18n();
  const api = useApi();
  const load = useCallback(() => api.rooms(days), [api, days]);
  const result = useAsync(load);
  const moderation = useModeration({ reload: result.reload, loading: result.loading });
  // The numbers of 18.2, read beside the page: a server without them (404) leaves the section out.
  const loadMetrics = useCallback(
    () =>
      api.roomsMetrics(days).catch((error: unknown): AdminRoomsMetrics | null => {
        if (toApiError(error).code === 'notFound') return null;
        throw error;
      }),
    [api, days],
  );
  const metrics = useAsync(loadMetrics);
  const title = t('rooms.title');

  return (
    <>
      <PageHeader title={title} docTitle={title}>
        <div className="toolbar">
          <DaysSelect days={days} onChange={(d) => navigate({ name: 'rooms', days: d })} />
        </div>
      </PageHeader>
      {moderation.notice}
      <AsyncView result={result}>
        {(data) => (
          <RoomsBody
            data={data}
            moderation={moderation}
            busy={result.loading}
            reload={result.reload}
            metrics={
              metrics.data === null ? null : (
                <AsyncView result={metrics}>
                  {(m) => (m === null ? null : <MetricsSection m={m} />)}
                </AsyncView>
              )
            }
          />
        )}
      </AsyncView>
      {moderation.dialog}
    </>
  );
}

/**
 * The open rooms in words: the total, "2 ממתינים · 1 במשחק" (the overview's card) and "חדרים פתוחים: 3 (2
 * ממתינים, 1 במשחק) · 7 שחקנים בחדרים" (this page).
 */
export function roomCounts(
  { t, lang }: Pick<I18n, 't' | 'lang'>,
  { open, waiting, playing, members }: AdminRooms['counts'],
): { total: string; hint: string; summary: string } {
  const vars = {
    total: formatNumber(lang, open),
    waiting: formatNumber(lang, waiting),
    playing: formatNumber(lang, playing),
    members: formatNumber(lang, members),
  };
  return { total: vars.total, hint: t('rooms.countsHint', vars), summary: t('rooms.summary', vars) };
}

function RoomsBody({
  data,
  moderation,
  busy,
  reload,
  metrics,
}: {
  data: AdminRooms;
  moderation: Moderation;
  busy: boolean;
  reload: () => void;
  metrics: ReactNode;
}) {
  const i18n = useI18n();
  const { t, lang, label } = i18n;
  const now = useNow();
  const today = localDay(now);
  const counts = roomCounts(i18n, data.counts);
  const [blocking, setBlocking] = useState<AdminRoomSessionRow | null>(null);

  const columns: Column<AdminRoomSessionRow>[] = [
    { id: 'opened', header: t('col.roomOpened'), cell: (r) => <DateTime ms={r.openedAt} /> },
    {
      id: 'state',
      header: t('col.roomState'),
      cell: (r) => (
        <span className={r.phase === 'waiting' ? 'badge' : 'badge badge-warn'}>
          {label('roomState', r.phase)}
        </span>
      ),
    },
    {
      id: 'visibility',
      header: t('col.visibility'),
      cell: (r) => (
        <span className={r.visibility === 'public' ? 'badge badge-warn' : 'badge'}>
          {label('visibility', r.visibility)}
        </span>
      ),
    },
    {
      id: 'players',
      header: t('col.players'),
      cell: (r) => (
        <span className="num">
          {t('rooms.seats', {
            players: formatNumber(lang, r.members),
            max: formatNumber(lang, r.maxMembers),
          })}
          {r.away > 0 && (
            <span className="hint"> · {t('rooms.away', { away: formatNumber(lang, r.away) })}</span>
          )}
        </span>
      ),
    },
    {
      id: 'owner',
      header: t('col.owner'),
      cell: (r) => (
        <a href={routeHref({ name: 'user', id: r.ownerId })}>
          <bdi>{r.ownerName}</bdi>
        </a>
      ),
    },
    {
      id: 'games',
      header: t('col.games'),
      cell: (r) => <span className="num">{formatNumber(lang, r.games)}</span>,
    },
    {
      id: 'flags',
      header: t('col.flags'),
      cell: (r) =>
        [r.locked && t('rooms.locked'), r.closing && t('rooms.closing')].filter(Boolean).join(' · '),
    },
    { id: 'gate', header: t('col.gate'), cell: (r) => <GateText gate={r.gate} /> },
    {
      id: 'language',
      header: t('col.roomLanguage'),
      cell: (r) =>
        r.language ? (
          <Ltr className="mono">{r.language}</Ltr>
        ) : (
          <span className="muted">{t('common.none')}</span>
        ),
    },
    {
      id: 'openFor',
      header: t('col.openFor'),
      cell: (r) => <bdi className="num">{formatDuration(now - r.openedAt)}</bdi>,
    },
    { id: 'room', header: t('col.room'), cell: (r) => <Ltr className="mono">{r.roomId}</Ltr> },
    {
      id: 'actions',
      header: t('col.actions'),
      cell: (r) => (
        <>
          <RoomActions
            room={{
              roomId: r.roomId,
              owner: r.ownerName,
              live: true,
              closing: r.closing,
              visibility: r.visibility,
            }}
            disabled={busy}
            onAsk={moderation.ask}
          />
          {r.visibility === 'public' && (
            <div className="actions">
              <ActionButton
                label={t('action.publicBlockOwner')}
                target={r.ownerName}
                danger
                disabled={busy}
                onClick={() => setBlocking(r)}
              />
            </div>
          )}
        </>
      ),
    },
  ];

  const charts = [
    { title: t('chart.roomGames'), series: data.gamesPerDay },
    { title: t('chart.roomSessions'), series: data.sessionsPerDay },
  ].map((c) => {
    const points = fillDays(c.series, data.days, today);
    return { ...c, points, total: points.reduce((sum, p) => sum + p.count, 0) };
  });

  const { total, hardLimit } = data.connections;
  const publicOpen = data.counts.publicOpen;
  return (
    <>
      {data.publicSwitch && <PublicSwitchSection state={data.publicSwitch} busy={busy} reload={reload} />}
      <Section title={t('rooms.openNow')} hint={t('rooms.openNowHint')}>
        <p className="hint">{counts.summary}</p>
        {publicOpen !== undefined && (
          <p className="hint">
            {t('rooms.publicSummary', {
              public: formatNumber(lang, publicOpen),
              private: formatNumber(lang, data.counts.open - publicOpen),
            })}
          </p>
        )}
        <p className="hint">
          {t('rooms.connections', {
            used: formatNumber(lang, data.connections.used),
            budget: formatNumber(lang, data.connections.budget),
            rooms: formatNumber(lang, data.counts.rooms),
          })}
        </p>
        {total !== undefined && hardLimit !== undefined && (
          <p className="hint">
            {t('rooms.connectionsTotal', {
              total: formatNumber(lang, total),
              hardLimit: formatNumber(lang, hardLimit),
            })}
          </p>
        )}
        {data.sessions.length === 0 ? (
          <Empty>{t('rooms.empty')}</Empty>
        ) : (
          <DataTable
            caption={t('rooms.openNow')}
            columns={columns}
            rows={data.sessions}
            rowKey={(r) => r.sessionId}
          />
        )}
        {blocking !== null && (
          <PublicBlockDialog
            userId={blocking.ownerId}
            name={blocking.ownerName}
            ownsPublicRoom
            onClose={() => setBlocking(null)}
            onFailed={reload}
            onDone={(outcome) => {
              moderation.say(outcome);
              setBlocking(null);
              reload();
            }}
          />
        )}
      </Section>
      {metrics}
      <Section title={t('overview.perDay')}>
        <div className="charts">
          {charts.map((c) => (
            <DailyChart
              key={c.title}
              title={c.title}
              points={c.points}
              kind="bar"
              note={t('chart.total', { total: formatNumber(lang, c.total) })}
            />
          ))}
        </div>
      </Section>
    </>
  );
}

/**
 * The `rooms.public` switch (rooms spec §10.6) [R49]: on or off, its default from the server's settings
 * (ROOMS_PUBLIC_DEFAULT), when and by whom it was last turned, and one button that turns it after a confirmation.
 * No restart; the apps learn it at their next /health (start, or back to the foreground).
 */
function PublicSwitchSection({
  state,
  busy,
  reload,
}: {
  state: AdminRoomsPublicSwitch;
  busy: boolean;
  reload: () => void;
}) {
  const { t } = useI18n();
  const api = useApi();
  const [asking, setAsking] = useState<boolean | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const changed =
    state.updatedAt === null ? (
      t('roomsPublic.never', { default: t(state.defaultOn ? 'roomsPublic.on' : 'roomsPublic.off') })
    ) : (
      <Rich
        k="roomsPublic.changedBy"
        nodes={{
          when: <DateTime ms={state.updatedAt} />,
          who: state.updatedBy === null ? t('common.none') : <Actor who={state.updatedBy} />,
        }}
      />
    );
  return (
    <Section title={t('roomsPublic.switch')} hint={t('roomsPublic.switchHint')}>
      {/* Always there (empty without a message), so screen readers hear each new one. */}
      <div className={notice === null ? 'notice-slot' : 'notice-slot notice'}>
        <p className="notice-text" role="status">
          {notice}
        </p>
      </div>
      <Facts
        items={[
          {
            label: t('roomsPublic.state'),
            value: (
              <span className="stealth-state">{t(state.on ? 'roomsPublic.on' : 'roomsPublic.off')}</span>
            ),
          },
          { label: t('roomsPublic.changed'), value: changed },
        ]}
      />
      <div className="section-actions">
        {/* One button that changes its words, so it keeps the focus across the change. */}
        <button
          type="button"
          className={state.on ? 'btn btn-sm' : 'btn btn-sm btn-danger-outline'}
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) setAsking(!state.on);
          }}
        >
          {t(state.on ? 'action.roomsPublicOff' : 'action.roomsPublicOn')}
        </button>
      </div>
      {asking !== null && (
        <ConfirmDialog
          title={t(asking ? 'confirm.roomsPublicOn.title' : 'confirm.roomsPublicOff.title')}
          confirmLabel={t(asking ? 'confirm.roomsPublicOn.confirm' : 'confirm.roomsPublicOff.confirm')}
          danger={asking}
          onClose={() => setAsking(null)}
          onConfirm={async () => {
            const { switch: after, audit } = await api.setRoomsPublic(asking);
            setNotice(
              t(
                audit === null
                  ? 'done.roomsPublicNoChange'
                  : after.on
                    ? 'done.roomsPublicOn'
                    : 'done.roomsPublicOff',
              ),
            );
            setAsking(null);
            reload();
          }}
        >
          <p>{t(asking ? 'confirm.roomsPublicOn.body' : 'confirm.roomsPublicOff.body')}</p>
        </ConfirmDialog>
      )}
    </Section>
  );
}

/** How each row of 18.2 is shown: a share, a mean, or a count. */
const METRIC_FORMAT: Record<AdminRoomsMetricId, 'percent' | 'mean' | 'count'> = {
  gamesPerSession: 'mean',
  sessions2plus: 'percent',
  visitedShare: 'percent',
  kicksPerSession: 'mean',
  kicksLiftedFast: 'percent',
  publicMedianPeak: 'mean',
  listViews: 'count',
  listJoins: 'count',
  gatedRooms: 'count',
  gateRefusals: 'count',
  roomGapAvg: 'mean',
  rankedPerUserBefore: 'mean',
  rankedPerUserAfter: 'mean',
};

const METRIC_LABEL: Record<AdminRoomsMetricId, StringKey> = {
  gamesPerSession: 'roomsMetric.gamesPerSession',
  sessions2plus: 'roomsMetric.sessions2plus',
  visitedShare: 'roomsMetric.visitedShare',
  kicksPerSession: 'roomsMetric.kicksPerSession',
  kicksLiftedFast: 'roomsMetric.kicksLiftedFast',
  publicMedianPeak: 'roomsMetric.publicMedianPeak',
  listViews: 'roomsMetric.listViews',
  listJoins: 'roomsMetric.listJoins',
  gatedRooms: 'roomsMetric.gatedRooms',
  gateRefusals: 'roomsMetric.gateRefusals',
  roomGapAvg: 'roomsMetric.roomGapAvg',
  rankedPerUserBefore: 'roomsMetric.rankedPerUserBefore',
  rankedPerUserAfter: 'roomsMetric.rankedPerUserAfter',
};

/**
 * The numbers of rooms spec 18.2 over the period, and the R49 yardstick of 10.6 over the last 7 days: each day's
 * peak of connected players and private sessions with 2+; met when all 7 days reach both. Counts only, never a
 * code or a name.
 */
function MetricsSection({ m }: { m: AdminRoomsMetrics }) {
  const { t, lang } = useI18n();
  const y = m.yardstick;
  const value = (id: AdminRoomsMetricId): string => {
    const v = m.metrics[id];
    if (v === null) return t('common.none');
    const format = METRIC_FORMAT[id];
    return format === 'percent' ? formatPercent(lang, v) : formatNumber(lang, v, format === 'mean' ? 1 : 0);
  };
  return (
    <Section
      title={t('roomsMetrics.title')}
      hint={t('roomsMetrics.hint', { days: formatNumber(lang, m.days) })}
    >
      <p>
        <span className={y.met ? 'badge' : 'badge badge-warn'}>
          {t(y.met ? 'roomsMetrics.met' : 'roomsMetrics.notMet')}
        </span>{' '}
        {t('roomsMetrics.yardstick', {
          peak: formatNumber(lang, y.needPeak),
          sessions: formatNumber(lang, y.needSessions),
          days: formatNumber(lang, y.needDays),
        })}
      </p>
      <DataTable
        caption={t('roomsMetrics.perDay')}
        columns={[
          { id: 'day', header: t('col.day'), cell: (d) => formatDay(lang, d.day) },
          {
            id: 'peak',
            header: t('col.peakConnected'),
            numeric: true,
            cell: (d) => formatNumber(lang, d.peak),
          },
          {
            id: 'sessions',
            header: t('col.privateSessions2'),
            numeric: true,
            cell: (d) => formatNumber(lang, d.sessions),
          },
        ]}
        rows={y.perDay}
        rowKey={(d) => d.day}
      />
      <p className="hint">{t('roomsMetrics.medianPeak', { n: formatNumber(lang, y.medianPeak, 1) })}</p>
      <Facts items={ADMIN_ROOMS_METRIC_IDS.map((id) => ({ label: t(METRIC_LABEL[id]), value: value(id) }))} />
      <p className="hint">
        {m.lastSample === null ? (
          t('roomsMetrics.noSample')
        ) : (
          <Rich
            k="roomsMetrics.lastSample"
            nodes={{
              when: <DateTime ms={m.lastSample.at} />,
              connections: formatNumber(lang, m.lastSample.connections),
              members: formatNumber(lang, m.lastSample.roomMembers),
              public: formatNumber(lang, m.lastSample.publicRooms),
              queue: formatNumber(lang, m.lastSample.queue),
            }}
          />
        )}
      </p>
    </Section>
  );
}
