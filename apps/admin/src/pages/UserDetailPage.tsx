import type {
  AdminCheatFlag,
  AdminRating,
  AdminRoomDetail,
  AdminSanctions,
  AdminUserDetail,
  AdminUserGame,
} from '@sudoku-fight/protocol';
import { type ReactNode, useCallback, useState } from 'react';

import { AvatarImg } from '../components/AvatarImg';
import { type Column, DataTable } from '../components/DataTable';
import {
  AccountActions,
  ActionButton,
  type Moderation,
  ModerationBadges,
  RoomActions,
  StealthBadge,
  useModeration,
} from '../components/moderation';
import {
  PublicBlockDialog,
  type SanctionAsk,
  SanctionDialog,
  SanctionsTable,
} from '../components/publicRooms';
import {
  AsyncView,
  DateTime,
  Empty,
  Facts,
  Ltr,
  Num,
  PageHeader,
  RatingChange,
  RelativeTime,
  Section,
  usePlayerStatus,
} from '../components/ui';
import { toApiError } from '../api';
import { type AsyncResult, useApi, useAsync } from '../data';
import { formatNumber, formatPercent } from '../format';
import { Rich, useI18n } from '../i18n';
import { routeHref } from '../router';
import { installColumns } from './InstallsPage';

/**
 * Spec §27.3: a user's profile, level and XP (spec §15), ratings, game history and stats, the installs they
 * used, and the anomaly flags of their ranked games (spec §21: for review only). And their moderation state
 * (spec §3.5) with its actions: reset the name, suspend the account or lift the suspension. A stealth bot's
 * persona (stealth-bot.md §8) says so, and its games against people are its only games; a person's games
 * against the stealth bot carry its tag. And the player's permanent room (rooms spec §16.8, A2), never its code,
 * with "סגור את החדר" and "הפוך לפרטי". And the public rooms (stage 20, rooms spec §13.3) [R52]: the player's
 * public-rooms blocks, automatic or by an admin, with "חסימת חדרים ציבוריים" (how long, and why), "בטל" and "הארך".
 */
export function UserDetailPage({ id }: { id: string }) {
  const { t } = useI18n();
  const api = useApi();
  const load = useCallback(() => api.user(id), [api, id]);
  const result = useAsync(load);
  // The player's room (A2), read beside the profile: a 404 is "no room yet".
  const loadRoom = useCallback(
    () =>
      api.roomOfOwner(id).catch((error: unknown): AdminRoomDetail | null => {
        if (toApiError(error).code === 'notFound') return null;
        throw error;
      }),
    [api, id],
  );
  const room = useAsync(loadRoom);
  const { reload: reloadUser } = result;
  const { reload: reloadRoom } = room;
  const reload = useCallback(() => {
    reloadUser();
    reloadRoom();
  }, [reloadUser, reloadRoom]);
  const moderation = useModeration({ reload, loading: result.loading || room.loading });
  const user = result.data?.id === id ? result.data : null;
  const name = user?.displayName ?? null;
  const badges = user && {
    deleted: user.deletedAt !== null,
    suspended: (user.suspendedAt ?? null) !== null,
    nameReset: user.nameResetRequired ?? false,
    persona: user.persona ?? false,
  };

  return (
    <>
      <PageHeader
        title={name === null ? t('user.profile') : <bdi>{name}</bdi>}
        docTitle={name ?? t('user.profile')}
        back={{ href: routeHref({ name: 'users' }), label: t('user.back') }}
      >
        {badges && (badges.deleted || badges.suspended || badges.nameReset || badges.persona) && (
          <div className="head-badges">
            <ModerationBadges {...badges} />
          </div>
        )}
      </PageHeader>
      {moderation.notice}
      <AsyncView result={result}>
        {(data) => (
          <UserBody data={data} room={room} moderation={moderation} busy={result.loading || room.loading} />
        )}
      </AsyncView>
      {moderation.dialog}
    </>
  );
}

/** Suspension, the name's state, open reports, and the actions (none on a deleted account). */
function ModerationSection({
  data,
  moderation,
  busy,
}: {
  data: AdminUserDetail;
  moderation: Moderation;
  busy: boolean;
}) {
  const { t } = useI18n();
  const deleted = data.deletedAt !== null;
  const suspendedAt = data.suspendedAt ?? null;
  const persona = data.persona ?? false;
  return (
    <Section
      title={t('user.moderation')}
      hint={deleted ? t('user.deletedNoActions') : t('user.moderationHint')}
    >
      {persona && <p className="hint">{t('user.personaNote')}</p>}
      <Facts
        items={[
          {
            label: t('user.suspension'),
            value:
              suspendedAt === null ? (
                t('user.notSuspended')
              ) : (
                <Rich k="user.suspendedSince" nodes={{ date: <DateTime ms={suspendedAt} /> }} />
              ),
          },
          {
            label: t('user.displayName'),
            value: (
              <>
                <bdi>{data.displayName}</bdi>
                <span className="fact-note">
                  {data.nameResetRequired ? t('user.nameResetPending') : t('user.nameOwn')}
                </span>
              </>
            ),
          },
          {
            label: t('user.openReports'),
            value: (
              <>
                <Num value={data.openReports ?? 0} />
                <span className="fact-note">
                  <a href={routeHref({ name: 'reports' })}>{t('user.toReports')}</a>
                  {' · '}
                  <a href={routeHref({ name: 'audit' })}>{t('user.toAudit')}</a>
                </span>
              </>
            ),
          },
        ]}
      />
      <div className="section-actions">
        <AccountActions
          user={{ id: data.id, name: data.displayName, suspended: suspendedAt !== null, deleted, persona }}
          disabled={busy}
          onAsk={moderation.ask}
        />
      </div>
    </Section>
  );
}

function UserBody({
  data,
  room,
  moderation,
  busy,
}: {
  data: AdminUserDetail;
  room: AsyncResult<AdminRoomDetail | null>;
  moderation: Moderation;
  busy: boolean;
}) {
  const i18n = useI18n();
  const { t, lang, label } = i18n;
  const playerStatus = usePlayerStatus();
  const none = <span className="muted">{t('common.none')}</span>;

  const ratingColumns: Column<AdminRating>[] = [
    { id: 'key', header: t('col.ratingKey'), cell: (r) => <Ltr className="mono">{r.key}</Ltr> },
    { id: 'rating', header: t('col.rating'), numeric: true, cell: (r) => <Num value={r.rating} /> },
    { id: 'games', header: t('col.games'), numeric: true, cell: (r) => <Num value={r.games} /> },
    {
      id: 'provisional',
      header: t('col.provisional'),
      cell: (r) => (r.provisional ? t('common.yes') : t('common.no')),
    },
    { id: 'peak', header: t('col.peak'), numeric: true, cell: (r) => <Num value={r.peak} /> },
  ];

  const gameColumns: Column<AdminUserGame>[] = [
    {
      id: 'started',
      header: t('col.started'),
      cell: (g) => (
        <a href={routeHref({ name: 'game', id: g.gameId })}>
          <DateTime ms={g.startedAt} />
        </a>
      ),
    },
    {
      id: 'mode',
      header: t('col.mode'),
      cell: (g) => (
        <>
          {label('mode', g.mode)}
          {g.stealth && <StealthBadge label={t('games.stealth')} />}
        </>
      ),
    },
    { id: 'type', header: t('col.type'), cell: (g) => label('gameType', g.gameType) },
    { id: 'players', header: t('col.players'), numeric: true, cell: (g) => <Num value={g.playerCount} /> },
    { id: 'place', header: t('col.place'), numeric: true, cell: (g) => <Num value={g.place} /> },
    {
      id: 'score',
      header: t('col.score'),
      numeric: true,
      cell: (g) => <Num value={g.finalScore} digits={1} />,
    },
    { id: 'mistakes', header: t('col.mistakes'), numeric: true, cell: (g) => <Num value={g.mistakes} /> },
    { id: 'status', header: t('col.status'), cell: (g) => playerStatus(g.status, g.endedAt !== null) },
    {
      id: 'rating',
      header: t('col.ratingChange'),
      cell: (g) => <RatingChange before={g.ratingBefore} after={g.ratingAfter} />,
    },
  ];

  const flagColumns: Column<AdminCheatFlag>[] = [
    {
      id: 'when',
      header: t('col.time'),
      cell: (f) =>
        f.gameId === null ? (
          <DateTime ms={f.createdAt} />
        ) : (
          <a href={routeHref({ name: 'game', id: f.gameId })}>
            <DateTime ms={f.createdAt} />
          </a>
        ),
    },
    { id: 'reason', header: t('col.reason'), cell: (f) => label('cheat', f.reason) },
    {
      id: 'value',
      header: t('col.value'),
      cell: (f) =>
        f.value === null
          ? none
          : f.reason === 'fastThinking'
            ? t('user.flagSeconds', { n: formatNumber(lang, f.value / 1000, 2) })
            : formatNumber(lang, f.value, 1),
    },
  ];

  const stats: { label: string; value: string }[] = [
    { label: t('stats.level'), value: formatNumber(lang, data.level) },
    { label: t('stats.xp'), value: formatNumber(lang, data.xp) },
    { label: t('stats.games'), value: formatNumber(lang, data.stats.games) },
    { label: t('stats.wins'), value: formatNumber(lang, data.stats.wins) },
    { label: t('stats.losses'), value: formatNumber(lang, data.stats.losses) },
    {
      label: t('stats.winRate'),
      value: data.stats.winRate === null ? t('common.none') : formatPercent(lang, data.stats.winRate),
    },
    {
      label: t('stats.avgMistakes'),
      value:
        data.stats.avgMistakes === null ? t('common.none') : formatNumber(lang, data.stats.avgMistakes, 1),
    },
    {
      label: t('stats.avgScore'),
      value: data.stats.avgScore === null ? t('common.none') : formatNumber(lang, data.stats.avgScore, 1),
    },
    // Staged practice (1.0.2): only when the account synced any.
    ...(data.levels
      ? [
          { label: t('stats.levelsPlayed'), value: formatNumber(lang, data.levels.played) },
          { label: t('stats.levelStars'), value: formatNumber(lang, data.levels.stars) },
        ]
      : []),
  ];

  return (
    <>
      <Section title={t('user.profile')}>
        <Facts
          items={[
            { label: t('col.id'), value: <Ltr className="mono">{data.id}</Ltr> },
            { label: t('col.email'), value: data.email ? <bdi>{data.email}</bdi> : none },
            { label: t('col.country'), value: data.country ?? none },
            {
              label: t('col.avatar'),
              value: (
                <span className="avatar-fact">
                  <AvatarImg id={data.avatarId} size={56} />
                  {data.avatarId ? <Ltr className="mono">{data.avatarId}</Ltr> : none}
                </span>
              ),
            },
            { label: t('col.joined'), value: <DateTime ms={data.createdAt} /> },
            { label: t('col.lastSeen'), value: <RelativeTime ms={data.lastSeen} /> },
            ...(data.deletedAt !== null
              ? [{ label: t('col.deleted'), value: <DateTime ms={data.deletedAt} /> }]
              : []),
          ]}
        />
      </Section>

      <ModerationSection data={data} moderation={moderation} busy={busy} />

      <RoomSection room={room} moderation={moderation} busy={busy} />

      <PublicRoomsSection userId={data.id} name={data.displayName} deleted={data.deletedAt !== null} />

      <Section title={t('user.stats')}>
        <dl className="stats stats-compact">
          {stats.map((s) => (
            <div key={s.label} className="stat card">
              <dt>{s.label}</dt>
              <dd className="stat-value">{s.value}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section title={t('user.ratings')}>
        {data.ratings.length === 0 ? (
          <Empty>{t('user.noRatings')}</Empty>
        ) : (
          <DataTable
            caption={t('user.ratings')}
            columns={ratingColumns}
            rows={data.ratings}
            rowKey={(r) => r.key}
          />
        )}
      </Section>

      <Section title={t('user.games')}>
        {data.recentGames.length === 0 ? (
          <Empty>{t('user.noGames')}</Empty>
        ) : (
          <DataTable
            caption={t('user.games')}
            columns={gameColumns}
            rows={data.recentGames}
            rowKey={(g) => g.gameId}
            rowHref={(g) => routeHref({ name: 'game', id: g.gameId })}
          />
        )}
      </Section>

      <Section title={t('user.flags')}>
        {data.cheatFlags.length === 0 ? (
          <Empty>{t('user.noFlags')}</Empty>
        ) : (
          <DataTable
            caption={t('user.flags')}
            columns={flagColumns}
            rows={data.cheatFlags}
            rowKey={(f) => `${f.gameId ?? ''}-${f.reason}-${f.createdAt}`}
          />
        )}
      </Section>

      <Section title={t('user.installs')}>
        {data.installs.length === 0 ? (
          <Empty>{t('user.noInstalls')}</Empty>
        ) : (
          <DataTable
            caption={t('user.installs')}
            columns={installColumns(i18n)}
            rows={data.installs}
            rowKey={(r) => r.id}
            rowHref={(r) => routeHref({ name: 'install', id: r.id })}
          />
        )}
      </Section>
    </>
  );
}

/**
 * The player's permanent room (rooms spec §16.8, A2), by its owner: open or closed now, its visibility, its style,
 * the code changes of the last 30 days, its bans, who keeps it in "חדרים שהייתי בהם"; and its actions. Never the
 * code. No room yet: says so.
 */
function RoomSection({
  room: result,
  moderation,
  busy,
}: {
  room: AsyncResult<AdminRoomDetail | null>;
  moderation: Moderation;
  busy: boolean;
}) {
  const { t, lang, label } = useI18n();
  return (
    <Section title={t('user.room')} hint={t('user.roomHint')}>
      <AsyncView result={result}>
        {(room) =>
          room === null ? (
            <Empty>{t('user.noRoom')}</Empty>
          ) : (
            <>
              <Facts
                items={[
                  {
                    label: t('room.state'),
                    value: room.live ? (
                      <>
                        {t('room.openNow', {
                          state: label('roomState', room.live.phase),
                          players: formatNumber(lang, room.live.members),
                          max: formatNumber(lang, room.live.maxMembers),
                        })}
                        {room.live.closing && <span className="fact-note">{t('rooms.closing')}</span>}
                      </>
                    ) : (
                      t('room.closedNow')
                    ),
                  },
                  { label: t('room.visibility'), value: label('visibility', room.visibility) },
                  { label: t('room.tagline'), value: label('tagline', room.tagline ?? 'none') },
                  { label: t('room.rotations'), value: <Num value={room.codeRotations30d} /> },
                  {
                    label: t('room.bans'),
                    value: t('room.bansValue', {
                      bans: formatNumber(lang, room.bans),
                      kicks: formatNumber(lang, room.kicks),
                    }),
                  },
                  { label: t('room.visits'), value: <Num value={room.visits} /> },
                  { label: t('room.created'), value: <DateTime ms={room.createdAt} /> },
                  {
                    label: t('room.lastOpened'),
                    value:
                      room.lastOpenedAt === null ? (
                        t('room.neverOpened')
                      ) : (
                        <DateTime ms={room.lastOpenedAt} />
                      ),
                  },
                ]}
              />
              <div className="section-actions">
                <RoomActions
                  room={{
                    roomId: room.roomId,
                    owner: room.ownerName,
                    live: room.live !== null,
                    closing: room.live?.closing ?? false,
                    visibility: room.visibility,
                  }}
                  disabled={busy}
                  onAsk={moderation.ask}
                />
              </div>
            </>
          )
        }
      </AsyncView>
    </Section>
  );
}

/**
 * "חדרים ציבוריים" (rooms spec §13.3) [R52]: the player's public-rooms blocks, newest first (in force, lifted or
 * over; the server's automatic ones say so), "חסימת חדרים ציבוריים" when none is in force, and "בטל" / "הארך" on
 * the one that is. A server without sanctions (404) leaves the section out.
 */
function PublicRoomsSection({ userId, name, deleted }: { userId: string; name: string; deleted: boolean }) {
  const { t } = useI18n();
  const api = useApi();
  const load = useCallback(
    () =>
      api.userSanctions(userId).catch((error: unknown): AdminSanctions | null => {
        if (toApiError(error).code === 'notFound') return null;
        throw error;
      }),
    [api, userId],
  );
  const result = useAsync(load);
  const [blocking, setBlocking] = useState(false);
  const [asking, setAsking] = useState<SanctionAsk | null>(null);
  const [notice, setNotice] = useState<ReactNode>(null);
  // Nothing until the server answered: a server without sanctions (404) leaves the section out.
  if (result.data === null || (result.data === undefined && result.error === undefined)) return null;
  const done = (outcome: ReactNode) => {
    setNotice(outcome);
    setBlocking(false);
    setAsking(null);
    result.reload();
  };
  return (
    <Section title={t('user.publicRooms')} hint={t('user.publicRoomsHint')}>
      {/* Always there (empty without a message), so screen readers hear each new one. */}
      <div className={notice === null ? 'notice-slot' : 'notice-slot notice'}>
        <p className="notice-text" role="status">
          {notice}
        </p>
      </div>
      <AsyncView result={result}>
        {(data) => {
          if (data === null) return null;
          const inForce = data.sanctions.some((s) => s.active && s.kind === 'publicRooms');
          return (
            <>
              {data.sanctions.length === 0 ? (
                <Empty>{t('user.noSanctions')}</Empty>
              ) : (
                <SanctionsTable
                  caption={t('user.publicRooms')}
                  rows={data.sanctions}
                  busy={result.loading}
                  onAsk={setAsking}
                />
              )}
              {!deleted && !inForce && (
                <div className="section-actions">
                  <ActionButton
                    label={t('action.publicBlock')}
                    target={name}
                    danger
                    disabled={result.loading}
                    onClick={() => setBlocking(true)}
                  />
                </div>
              )}
            </>
          );
        }}
      </AsyncView>
      {blocking && (
        <PublicBlockDialog
          userId={userId}
          name={name}
          onClose={() => setBlocking(false)}
          onFailed={result.reload}
          onDone={done}
        />
      )}
      {asking !== null && (
        <SanctionDialog ask={asking} onClose={() => setAsking(null)} onFailed={result.reload} onDone={done} />
      )}
    </Section>
  );
}
