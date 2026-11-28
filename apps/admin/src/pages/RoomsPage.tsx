import type { AdminRooms, AdminRoomSessionRow } from '@sudoku-fight/protocol';
import { useCallback } from 'react';

import { DailyChart } from '../components/DailyChart';
import { type Column, DataTable } from '../components/DataTable';
import { type Moderation, RoomActions, useModeration } from '../components/moderation';
import { AsyncView, DateTime, DaysSelect, Empty, Ltr, PageHeader, Section } from '../components/ui';
import { useApi, useAsync, useNow } from '../data';
import { fillDays, formatDuration, formatNumber, localDay } from '../format';
import { type I18n, useI18n } from '../i18n';
import { navigate, routeHref } from '../router';

/**
 * The permanent rooms (phases A1, A2; rooms spec §16.8, §16.7) "חדרים": the live sessions, as the server holds them
 * (when each opened, waiting / counting down / playing, seats taken of 4 and how many are away, the owner, the
 * games of the session, locked or closing, how long it has been open), the rooms' connection budget, and per day
 * the games played in rooms and the rooms opened. Never a room's code: an admin sees the room, not the key into it
 * (the server sends none). A2: "סגור את החדר" on each live room (asked first; a game running ends first), and on
 * the owner's page also "הפוך לפרטי" for a public room.
 */
export function RoomsPage({ days }: { days: number }) {
  const { t } = useI18n();
  const api = useApi();
  const load = useCallback(() => api.rooms(days), [api, days]);
  const result = useAsync(load);
  const moderation = useModeration({ reload: result.reload, loading: result.loading });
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
        {(data) => <RoomsBody data={data} moderation={moderation} busy={result.loading} />}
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

function RoomsBody({ data, moderation, busy }: { data: AdminRooms; moderation: Moderation; busy: boolean }) {
  const i18n = useI18n();
  const { t, lang, label } = i18n;
  const now = useNow();
  const today = localDay(now);
  const counts = roomCounts(i18n, data.counts);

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
        <RoomActions
          // The list's rows are live; "הפוך לפרטי" is on the owner's page.
          room={{
            roomId: r.roomId,
            owner: r.ownerName,
            live: true,
            closing: r.closing,
            visibility: 'private',
          }}
          disabled={busy}
          onAsk={moderation.ask}
        />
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

  return (
    <>
      <Section title={t('rooms.openNow')} hint={t('rooms.openNowHint')}>
        <p className="hint">{counts.summary}</p>
        <p className="hint">
          {t('rooms.connections', {
            used: formatNumber(lang, data.connections.used),
            budget: formatNumber(lang, data.connections.budget),
            rooms: formatNumber(lang, data.counts.rooms),
          })}
        </p>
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
      </Section>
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
