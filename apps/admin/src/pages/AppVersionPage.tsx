import {
  type AdminAppVersion,
  type AdminAppVersionInstalls,
  APP_PLATFORMS,
  type AppPlatform,
  appPlatformOf,
  compareAppVersions,
  higherAppVersion,
  isAppTooOld,
  isAppVersion,
} from '@sudoku-fight/protocol';
import { type ReactNode, useCallback, useId, useState } from 'react';

import { ConfirmDialog } from '../components/ConfirmDialog';
import { type Column, DataTable } from '../components/DataTable';
import { Actor } from '../components/moderation';
import { AsyncView, DateTime, Empty, Facts, Ltr, Num, PageHeader, Section } from '../components/ui';
import { useApi, useAsync } from '../data';
import { formatNumber } from '../format';
import { Rich, useI18n } from '../i18n';
import { isolate } from '../strings';

/**
 * "The app is too old" (rooms spec §3.5, §16.3; work plan stage 16) [R46, R54] "גרסה מינימלית": the lowest app
 * version this server takes, per platform. An app below it shows the "update required" screen in place of
 * everything, practice included, until it is updated.
 *
 * - Per platform: what was set here, the floor of the server's settings (MIN_APP_VERSION_*, a deploy changes
 *   it), what is enforced (the higher of the two), and the store link a refused app is sent to.
 * - A new minimum, or none: asked first, with how many of the installs seen lately it would refuse, then
 *   POSTed and written to the audit log. In effect at once, with no restart; lowering or removing it lets the
 *   apps in again on their next check.
 * - The installs seen lately by platform and version (as the apps' usage reports say), each marked: refused
 *   now, or too old to say its version (before `firstGatedVersion`: no minimum reaches it).
 */

/** An example for the field's hint and its error: never a default, the admin types the version. */
const EXAMPLE_VERSION = '1.2.0';
/** Three parts of up to five digits, and two dots. */
const VERSION_MAX = 17;

/** What the page asks about before it changes anything: a platform's new minimum, or null for none. */
interface Asking {
  platform: AppPlatform;
  version: string | null;
}

export interface InstallCounts {
  /** The installs of the platform seen lately. */
  total: number;
  /** Those the minimum would refuse. */
  blocked: number;
  /** Those too old to say their version: no minimum reaches them. */
  silent: number;
  /** Those that say their version and are at the minimum or above it: they go on working. */
  newEnough: number;
  /** What the server would enforce: the higher of the floor and the minimum. */
  effective: string | null;
}

/** An install that says no version on its calls: before the first gated version, or a version that is none. */
function isSilent(state: AdminAppVersion, version: string): boolean {
  return !isAppVersion(version) || compareAppVersions(version, state.firstGatedVersion) < 0;
}

/** How many of a platform's installs seen lately a minimum would refuse (with the floor, as the server does). */
export function installCounts(
  state: AdminAppVersion,
  platform: AppPlatform,
  min: string | null,
): InstallCounts {
  const effective = higherAppVersion(state.floor[platform], min);
  const counts: InstallCounts = { total: 0, blocked: 0, silent: 0, newEnough: 0, effective };
  for (const row of state.installs) {
    if (appPlatformOf(row.platform) !== platform) continue;
    counts.total += row.count;
    if (isSilent(state, row.version)) counts.silent += row.count;
    else if (isAppTooOld(row.version, effective)) counts.blocked += row.count;
    else counts.newEnough += row.count;
  }
  return counts;
}

type InstallState = 'blocked' | 'silent' | 'ok';

function installState(state: AdminAppVersion, row: AdminAppVersionInstalls): InstallState {
  const platform = appPlatformOf(row.platform);
  if (platform === null || isSilent(state, row.version)) return 'silent';
  return isAppTooOld(row.version, state.effective[platform]) ? 'blocked' : 'ok';
}

export function AppVersionPage() {
  const { t, label } = useI18n();
  const api = useApi();
  const load = useCallback(() => api.appVersion(), [api]);
  const result = useAsync(load);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [notice, setNotice] = useState<ReactNode>(null);
  const title = t('appVersion.title');
  const state = result.data;

  return (
    <>
      <PageHeader title={title} docTitle={title}>
        <p className="lede">{t('appVersion.intro')}</p>
        {state && (
          <p className="lede">{t('appVersion.introOld', { first: isolate(state.firstGatedVersion) })}</p>
        )}
      </PageHeader>
      {/* Always there (empty without a message), so screen readers hear each new one. */}
      <div className={notice === null ? 'notice-slot' : 'notice-slot notice'}>
        <p className="notice-text" role="status">
          {notice}
        </p>
      </div>
      <AsyncView result={result}>
        {(data) => (
          <>
            {APP_PLATFORMS.map((platform) => (
              <PlatformSection
                key={platform}
                platform={platform}
                state={data}
                busy={result.loading}
                onAsk={setAsking}
              />
            ))}
            <ChangedSection state={data} />
            <InstallsSection state={data} />
          </>
        )}
      </AsyncView>
      {asking !== null && state && (
        <ConfirmDialog
          title={
            asking.version === null
              ? t('confirm.appVersionClear.title', { platform: label('platform', asking.platform) })
              : t('confirm.appVersionSet.title', {
                  platform: label('platform', asking.platform),
                  version: isolate(asking.version),
                })
          }
          confirmLabel={t(
            asking.version === null ? 'confirm.appVersionClear.confirm' : 'confirm.appVersionSet.confirm',
          )}
          danger={asking.version !== null && isRisky(installCounts(state, asking.platform, asking.version))}
          onClose={() => setAsking(null)}
          onConfirm={async () => {
            const { audit } = await api.setMinAppVersion(asking.platform, asking.version);
            const platform = label('platform', asking.platform);
            setNotice(
              audit === null
                ? t('done.appVersionNoChange')
                : asking.version === null
                  ? t('done.appVersionClear', { platform })
                  : t('done.appVersionSet', { platform, version: isolate(asking.version) }),
            );
            setAsking(null);
            result.reload();
          }}
        >
          <ConfirmBody state={state} asking={asking} />
        </ConfirmDialog>
      )}
    </>
  );
}

/**
 * A minimum that refuses someone, or that no install seen lately meets (a typo, or a version that is not in
 * the store yet): the confirm button says so in red.
 */
const isRisky = (counts: InstallCounts): boolean => counts.blocked > 0 || counts.newEnough === 0;

/** What the change would do, in numbers, before it is made. */
function ConfirmBody({ state: s, asking: a }: { state: AdminAppVersion; asking: Asking }) {
  const { t, label, lang } = useI18n();
  const platform = label('platform', a.platform);
  const floor = s.floor[a.platform];
  const counts = installCounts(s, a.platform, a.version);
  const n = (value: number) => formatNumber(lang, value);
  if (a.version === null) {
    return (
      <>
        <p>{t('confirm.appVersionClear.body', { platform })}</p>
        {floor !== null && <p>{t('confirm.appVersionClear.floor', { floor: isolate(floor) })}</p>}
      </>
    );
  }
  return (
    <>
      <p>
        {t('confirm.appVersionSet.body', {
          platform,
          blocked: n(counts.blocked),
          total: n(counts.total),
          days: n(s.activeDays),
        })}
      </p>
      {counts.silent > 0 && (
        <p>
          {t('confirm.appVersionSet.silent', {
            silent: n(counts.silent),
            first: isolate(s.firstGatedVersion),
          })}
        </p>
      )}
      {floor !== null && counts.effective !== a.version && (
        <p>{t('confirm.appVersionSet.floor', { floor: isolate(floor) })}</p>
      )}
      {counts.newEnough === 0 && counts.effective !== null && (
        <p>
          <strong>
            {t('confirm.appVersionSet.noneNewEnough', { platform, version: isolate(counts.effective) })}
          </strong>
        </p>
      )}
    </>
  );
}

/** One platform: its three versions, its store link, and the form that sets or removes its minimum. */
function PlatformSection({
  platform,
  state,
  busy,
  onAsk,
}: {
  platform: AppPlatform;
  state: AdminAppVersion;
  busy: boolean;
  onAsk: (asking: Asking) => void;
}) {
  const { t, label } = useI18n();
  const id = useId();
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const name = label('platform', platform);
  const min = state.min[platform];
  const floor = state.floor[platform];
  const effective = state.effective[platform];
  const store = state.storeUrls[platform];
  const version = (value: string | null, none: string) =>
    value === null ? <span className="muted">{none}</span> : <Ltr className="mono">{value}</Ltr>;

  return (
    <Section title={name}>
      <Facts
        items={[
          { label: t('appVersion.effective'), value: version(effective, t('appVersion.nobody')) },
          { label: t('appVersion.min'), value: version(min, t('appVersion.none')) },
          { label: t('appVersion.floor'), value: version(floor, t('appVersion.noFloor')) },
          {
            label: t('appVersion.storeUrl'),
            value:
              store === null ? (
                <span className="muted">{t('appVersion.noStore')}</span>
              ) : (
                <Ltr className="mono">{store}</Ltr>
              ),
          },
        ]}
      />
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          const value = text.trim();
          if (!isAppVersion(value)) {
            setInvalid(true);
            return;
          }
          setInvalid(false);
          onAsk({ platform, version: value });
        }}
      >
        <div className="toolbar">
          <div className="toolbar-item">
            <label htmlFor={`${id}-version`}>{t('appVersion.field', { platform: name })}</label>
            <input
              id={`${id}-version`}
              className="input"
              dir="ltr"
              value={text}
              maxLength={VERSION_MAX}
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={invalid || undefined}
              aria-describedby={`${id}-hint`}
              onChange={(e) => {
                setText(e.target.value);
                setInvalid(false);
              }}
            />
          </div>
          <div className="toolbar-item">
            <button type="submit" className="btn btn-primary" aria-disabled={busy || undefined}>
              {t('action.appVersionSet')}
            </button>
          </div>
          {min !== null && (
            <div className="toolbar-item">
              <button
                type="button"
                className="btn"
                aria-disabled={busy || undefined}
                onClick={() => {
                  if (!busy) onAsk({ platform, version: null });
                }}
              >
                {t('action.appVersionClear')}
              </button>
            </div>
          )}
        </div>
        <p id={`${id}-hint`} className="hint">
          {t('appVersion.fieldHint', { example: isolate(EXAMPLE_VERSION) })}
        </p>
        {invalid && (
          <p className="form-error" role="alert">
            {t('appVersion.invalid', { example: isolate(EXAMPLE_VERSION) })}
          </p>
        )}
      </form>
    </Section>
  );
}

function ChangedSection({ state }: { state: AdminAppVersion }) {
  const { t } = useI18n();
  return (
    <Section title={t('appVersion.changed')}>
      <p>
        {state.changedAt === null ? (
          t('appVersion.never')
        ) : (
          <Rich
            k="appVersion.changedBy"
            nodes={{
              when: <DateTime ms={state.changedAt} />,
              who: state.changedBy === null ? t('common.none') : <Actor who={state.changedBy} />,
            }}
          />
        )}
      </p>
    </Section>
  );
}

function InstallsSection({ state }: { state: AdminAppVersion }) {
  const { t, label, lang } = useI18n();
  const title = t('appVersion.installs');
  const columns: Column<AdminAppVersionInstalls>[] = [
    { id: 'platform', header: t('col.platform'), cell: (r) => label('platform', r.platform) },
    { id: 'version', header: t('col.version'), cell: (r) => <Ltr className="mono">{r.version}</Ltr> },
    { id: 'installs', header: t('col.installs'), numeric: true, cell: (r) => <Num value={r.count} /> },
    {
      id: 'state',
      header: t('col.appVersionState'),
      cell: (r) => {
        const s = installState(state, r);
        return (
          <span
            className={s === 'blocked' ? 'badge badge-danger' : s === 'silent' ? 'badge badge-warn' : 'badge'}
          >
            {t(`appVersion.state.${s}`)}
          </span>
        );
      },
    },
  ];
  return (
    <Section
      title={title}
      hint={t('appVersion.installsHint', { days: formatNumber(lang, state.activeDays) })}
    >
      {state.installs.length === 0 ? (
        <Empty>{t('appVersion.installsEmpty')}</Empty>
      ) : (
        <DataTable
          caption={title}
          columns={columns}
          rows={state.installs}
          rowKey={(r) => `${r.platform} ${r.version}`}
        />
      )}
    </Section>
  );
}
