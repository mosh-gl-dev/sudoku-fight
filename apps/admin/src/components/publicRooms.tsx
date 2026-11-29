import {
  ADMIN_PUBLIC_BLOCK_DURATIONS,
  ADMIN_SANCTION_REASON_MAX,
  type AdminRoomSessionRow,
  type AdminSanctionRow,
} from '@sudoku-fight/protocol';
import { type ReactNode, useId, useState } from 'react';

import { useApi } from '../data';
import { formatNumber } from '../format';
import { type I18n, Rich, useI18n } from '../i18n';
import type { StringKey } from '../strings';
import { routeHref } from '../router';
import { ConfirmDialog } from './ConfirmDialog';
import { type Column, DataTable } from './DataTable';
import { ActionButton, Actor } from './moderation';
import { DateTime, Ltr } from './ui';

/**
 * The public rooms on the admin site (stage 20; rooms spec §13.3, §16.8) [R49, R52]: "חסימת חדרים ציבוריים" of a
 * player (24 hours, 7 days, 30 days or permanent, with a reason that stays on the sanction), lifting and extending
 * one, the table of a player's (or the automatic) sanctions, and a room's gate in words. Every action asks first
 * and goes into the audit log; a block of an owner whose room is public makes it private at once (the server).
 */

/** The lengths offered, and null: permanent. */
export const BLOCK_CHOICES: readonly (number | null)[] = [...ADMIN_PUBLIC_BLOCK_DURATIONS, null];
/** The choice a block dialog starts on: 7 days. */
const DEFAULT_CHOICE = ADMIN_PUBLIC_BLOCK_DURATIONS[1];

const DURATION_KEYS: Record<string, StringKey> = {
  [String(ADMIN_PUBLIC_BLOCK_DURATIONS[0])]: 'sanction.duration.day',
  [String(ADMIN_PUBLIC_BLOCK_DURATIONS[1])]: 'sanction.duration.week',
  [String(ADMIN_PUBLIC_BLOCK_DURATIONS[2])]: 'sanction.duration.month',
  null: 'sanction.duration.permanent',
};

/** "24 שעות" / "7 ימים" / "30 יום" / "קבוע". */
export function durationLabel({ t }: Pick<I18n, 't'>, ms: number | null): string {
  const key = DURATION_KEYS[String(ms)];
  return key === undefined ? String(ms) : t(key);
}

/** A sanction's refusals in its own words: 409 notOpen is "not in force", not a closed report. */
const SANCTION_ERRORS = { notOpen: 'error.sanctionNotOpen' } as const;
const BLOCK_ERRORS = { notOpen: 'error.blockInForce' } as const;

/** The duration choice, as radio buttons (a fieldset with its legend). */
function DurationChoice({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const i18n = useI18n();
  const name = useId();
  return (
    <fieldset className="choice">
      <legend>{i18n.t('sanction.duration')}</legend>
      {BLOCK_CHOICES.map((ms) => (
        <label key={String(ms)} className="choice-item">
          <input type="radio" name={name} checked={value === ms} onChange={() => onChange(ms)} />{' '}
          {durationLabel(i18n, ms)}
        </label>
      ))}
    </fieldset>
  );
}

/**
 * "חסימת חדרים ציבוריים" of one player: how long, and why (required; never shown to the player). `onDone` gets
 * the outcome in words.
 */
export function PublicBlockDialog({
  userId,
  name,
  ownsPublicRoom = false,
  onDone,
  onClose,
  onFailed,
}: {
  userId: string;
  name: string;
  /** Asked from a public room's row: the dialog says the room turns private. */
  ownsPublicRoom?: boolean;
  onDone: (outcome: ReactNode) => void;
  onClose: () => void;
  onFailed?: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const api = useApi();
  const reasonId = useId();
  const [duration, setDuration] = useState<number | null>(DEFAULT_CHOICE);
  const [reason, setReason] = useState('');
  const trimmed = reason.trim();
  return (
    <ConfirmDialog
      title={<Rich k="confirm.publicBlock.title" nodes={{ name: <bdi>{name}</bdi> }} />}
      confirmLabel={t('confirm.publicBlock.confirm')}
      danger
      confirmDisabled={trimmed.length === 0}
      errorText={BLOCK_ERRORS}
      onClose={onClose}
      onFailed={(error) => {
        if (error.code === 'notOpen') onFailed?.();
      }}
      onConfirm={async () => {
        const { sanction } = await api.blockPublicRooms(userId, { durationMs: duration, reason: trimmed });
        onDone(
          sanction.until === null ? (
            <Rich k="done.publicBlockPermanent" nodes={{ name: <bdi>{name}</bdi> }} />
          ) : (
            <Rich
              k="done.publicBlock"
              nodes={{ name: <bdi>{name}</bdi>, until: <DateTime ms={sanction.until} /> }}
            />
          ),
        );
      }}
    >
      <p>{t('confirm.publicBlock.body')}</p>
      {ownsPublicRoom && <p>{t('confirm.publicBlock.room')}</p>}
      <DurationChoice value={duration} onChange={setDuration} />
      <div className="field">
        <label htmlFor={reasonId}>{t('sanction.reason')}</label>
        <textarea
          id={reasonId}
          className="input"
          rows={2}
          maxLength={ADMIN_SANCTION_REASON_MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <p className="hint">{t('sanction.reasonHint')}</p>
      </div>
    </ConfirmDialog>
  );
}

export type SanctionAsk = { kind: 'lift' | 'extend'; sanction: AdminSanctionRow };

/** Lift a sanction in force, or give it a new end from now. */
export function SanctionDialog({
  ask,
  onDone,
  onClose,
  onFailed,
}: {
  ask: SanctionAsk;
  onDone: (outcome: ReactNode) => void;
  onClose: () => void;
  onFailed: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const api = useApi();
  const [duration, setDuration] = useState<number | null>(DEFAULT_CHOICE);
  const name = <bdi>{ask.sanction.userName}</bdi>;
  const lift = ask.kind === 'lift';
  return (
    <ConfirmDialog
      title={
        <Rich k={lift ? 'confirm.sanctionLift.title' : 'confirm.sanctionExtend.title'} nodes={{ name }} />
      }
      confirmLabel={t(lift ? 'confirm.sanctionLift.confirm' : 'confirm.sanctionExtend.confirm')}
      danger={!lift}
      errorText={SANCTION_ERRORS}
      onClose={onClose}
      onFailed={(error) => {
        if (error.code === 'notOpen' || error.code === 'notFound') onFailed();
      }}
      onConfirm={async () => {
        if (lift) {
          await api.liftSanction(ask.sanction.id);
          onDone(<Rich k="done.sanctionLift" nodes={{ name }} />);
          return;
        }
        const { sanction } = await api.extendSanction(ask.sanction.id, duration);
        onDone(
          sanction.until === null ? (
            <Rich k="done.publicBlockPermanent" nodes={{ name }} />
          ) : (
            <Rich k="done.sanctionExtend" nodes={{ name, until: <DateTime ms={sanction.until} /> }} />
          ),
        );
      }}
    >
      <p>{t(lift ? 'confirm.sanctionLift.body' : 'confirm.sanctionExtend.body')}</p>
      {!lift && <DurationChoice value={duration} onChange={setDuration} />}
    </ConfirmDialog>
  );
}

/** In force, lifted, or over. */
function SanctionState({ s }: { s: AdminSanctionRow }) {
  const { t } = useI18n();
  if (s.active) return <span className="badge badge-danger">{t('sanction.active')}</span>;
  return <span className="badge">{t(s.liftedAt !== null ? 'sanction.lifted' : 'sanction.over')}</span>;
}

/**
 * The sanctions as a table: (the player,) since, until, by whom (an admin, or the server's automatic block of
 * [R52]), the reason, the state, and "בטל" / "הארך" for one in force.
 */
export function SanctionsTable({
  caption,
  rows,
  showPlayer = false,
  busy,
  onAsk,
}: {
  caption: string;
  rows: AdminSanctionRow[];
  showPlayer?: boolean;
  busy: boolean;
  onAsk: (ask: SanctionAsk) => void;
}) {
  const { t, label } = useI18n();
  const columns: Column<AdminSanctionRow>[] = [
    ...(showPlayer
      ? [
          {
            id: 'player',
            header: t('col.player'),
            cell: (s: AdminSanctionRow) => (
              <a href={routeHref({ name: 'user', id: s.userId })}>
                <bdi>{s.userName}</bdi>
              </a>
            ),
          },
        ]
      : []),
    { id: 'kind', header: t('col.sanctionKind'), cell: (s) => label('sanctionKind', s.kind) },
    { id: 'since', header: t('col.since'), cell: (s) => <DateTime ms={s.createdAt} /> },
    {
      id: 'until',
      header: t('col.until'),
      cell: (s) => (s.until === null ? t('sanction.duration.permanent') : <DateTime ms={s.until} />),
    },
    {
      id: 'by',
      header: t('col.by'),
      cell: (s) => (s.auto || s.by === null ? t('sanction.auto') : <Actor who={s.by} />),
    },
    {
      id: 'reason',
      header: t('col.reason'),
      cell: (s) =>
        s.reason === null ? <span className="muted">{t('common.none')}</span> : <bdi>{s.reason}</bdi>,
    },
    { id: 'state', header: t('col.sanctionState'), cell: (s) => <SanctionState s={s} /> },
    {
      id: 'actions',
      header: t('col.actions'),
      cell: (s) =>
        s.active ? (
          <div className="actions">
            <ActionButton
              label={t('action.sanctionLift')}
              target={s.userName}
              disabled={busy}
              onClick={() => onAsk({ kind: 'lift', sanction: s })}
            />
            <ActionButton
              label={t('action.sanctionExtend')}
              target={s.userName}
              danger
              disabled={busy}
              onClick={() => onAsk({ kind: 'extend', sanction: s })}
            />
          </div>
        ) : null,
    },
  ];
  return <DataTable caption={caption} columns={columns} rows={rows} rowKey={(s) => s.id} />;
}

/** A room's gate in words: "מהיר ⁦1250+⁩ · רגיל ⁦עד 1400⁩"; none: "ללא". The numbers in an LTR run. */
export function GateText({ gate }: { gate: AdminRoomSessionRow['gate'] }) {
  const { t, lang, label } = useI18n();
  if (gate === undefined || gate.length === 0) return <>{t('gate.none')}</>;
  const n = (v: number) => formatNumber(lang, v);
  return (
    <>
      {gate.map((g, i) => (
        <span key={g.gameType}>
          {i > 0 && ' · '}
          {label('gameType', g.gameType)}{' '}
          {g.min === null ? (
            <Rich k="gate.upTo" nodes={{ max: <Ltr>{n(g.max ?? 0)}</Ltr> }} />
          ) : (
            <Ltr>{g.max === null ? `${n(g.min)}+` : `${n(g.min)}–${n(g.max)}`}</Ltr>
          )}
        </span>
      ))}
    </>
  );
}
