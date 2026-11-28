import type { Clock, PlayerId } from '@sudoku-fight/engine';
import {
  ROOM_RULES,
  type RoomBan,
  type RoomLeftGuest,
  type RoomsResult,
  type RoomView,
} from '@sudoku-fight/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AvatarIdOrNone } from '../../avatars';
import { Icon } from '../../components/Icon';
import { Avatar } from '../../components/player/Avatar';
import { ltr } from '../../components/player/format';
import { Button } from '../../components/ui/Button';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { SkeletonGroup, SkeletonLine } from '../../components/ui/Skeleton';
import { Text } from '../../components/ui/Text';
import { systemClock } from '../../game/clock';
import { color, radius, size, space, text, tokens } from '../../theme';
import { isolateName } from '../game/hit/hitModel';
import { SwitchRow } from '../home/SettingControls';
import { ScreenHeader } from '../home/parts';
import type { RoomsT } from './roomsModel';
import { kickQuestionOf } from './tableModel';

/** "חסומים" as read: loading, an error, or the list (newest first). */
export type BansState = { kind: 'loading' } | { kind: 'error' } | { kind: 'bans'; bans: readonly RoomBan[] };

/** A row's state word: "חסום", or "הוצא · עוד ⁦23⁩ שעות" (whole hours left, at least one). */
export function banStateOf(t: RoomsT, ban: RoomBan, now: number): string {
  if (ban.kind === 'ban' || ban.until === null) return t('settings.bans.banned');
  const hours = Math.max(1, Math.ceil((ban.until - now) / 3_600_000));
  return t('settings.bans.kicked', { count: hours });
}

/** Bans only count toward the cap (7.1): kicks never fill it. */
export const banCountOf = (bans: readonly RoomBan[]): number => bans.filter((b) => b.kind === 'ban').length;

export interface RoomSettingsScreenProps {
  /** The room as the table has it (the owner's copy: `locked`, `left`); null when my room is closed. */
  view: RoomView | null;
  /** The owner's name, for the subtitle ("החדר של Dana"). */
  ownerName: string;
  loadBans: () => Promise<RoomsResult<RoomBan[]>>;
  liftBan: (playerId: PlayerId) => Promise<RoomsResult<void>>;
  onLock: (locked: boolean) => void;
  /** "חסום מהחדר" on a guest of "היו כאן במפגש הזה" (asked first). */
  onBanLeft: (playerId: PlayerId) => void;
  onBack: () => void;
  toast: (message: string) => void;
  clock?: Clock;
}

/**
 * The room's settings, phase A1 (rooms spec 7.1 [R68], 5.1; boards 16–18): "נעל את החדר" at the top, then
 * "חסומים" with its line on the one-tap return, each row "בטל" (asked first: "השאר חסום" is the gold one), and "היו
 * כאן במפגש הזה" with "חסום מהחדר" on each guest who left. Phase A2 moves "חסומים" to a screen of its own.
 */
export function RoomSettingsScreen({
  view,
  ownerName,
  loadBans,
  liftBan,
  onLock,
  onBanLeft,
  onBack,
  toast,
  clock = systemClock,
}: RoomSettingsScreenProps) {
  const { t } = useTranslation('rooms');
  const { top, bottom } = useSafeAreaInsets();
  const [bans, setBans] = useState<BansState>({ kind: 'loading' });
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  // The latest loader, so the list is read once on mount (and on a real change below), never again because the
  // parent re-rendered with a new function (every roomState does): GET bans shares a small limit with "בטל".
  const loader = useRef(loadBans);
  useEffect(() => {
    loader.current = loadBans;
  });
  const read = useCallback(() => {
    void loader.current().then((out) => {
      if (!live.current) return;
      setBans(out.ok ? { kind: 'bans', bans: out.value } : { kind: 'error' });
    });
  }, []);
  useEffect(() => read(), [read]);
  const retry = () => {
    setBans({ kind: 'loading' });
    read();
  };

  // The list again when someone new is banned from the room (a guest of "היו כאן" banned here, or at the table).
  const leftIds = (view?.left ?? []).map((g) => g.id).join(',');
  const firstLeft = useRef(leftIds);
  useEffect(() => {
    if (leftIds === firstLeft.current) return;
    firstLeft.current = leftIds;
    read();
  }, [leftIds, read]);

  const [lifting, setLifting] = useState<RoomBan | null>(null);
  const [liftOpen, setLiftOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banning, setBanning] = useState<RoomLeftGuest | null>(null);
  const [banOpen, setBanOpen] = useState(false);

  const lift = async () => {
    if (!lifting || busy) return;
    setBusy(true);
    const out = await liftBan(lifting.playerId);
    if (!live.current) return;
    setBusy(false);
    setLiftOpen(false);
    if (!out.ok) {
      toast(t('settings.lift.failed'));
      return;
    }
    setBans((b) =>
      b.kind === 'bans' ? { kind: 'bans', bans: b.bans.filter((x) => x.playerId !== lifting.playerId) } : b,
    );
  };

  const now = clock.now();
  const list = bans.kind === 'bans' ? bans.bans : [];
  const banCount = banCountOf(list);
  const full = banCount >= ROOM_RULES.maxBans;
  const left = view?.left ?? [];
  const liftName = lifting ? isolateName(lifting.name) : '';
  const banQuestion = banning ? kickQuestionOf(t, 'ban', banning.name) : null;

  return (
    <View style={[styles.root, { paddingTop: top }]} testID="room-settings-screen">
      <ScreenHeader
        title={t('settings.title')}
        subtitle={t('settings.subtitle', { name: isolateName(ownerName) })}
        onBack={onBack}
        style={styles.header}
      />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + space[12] }]}>
        <View style={styles.card}>
          {view ? (
            <SwitchRow
              title={t('settings.lock')}
              hint={t('settings.lockHint')}
              value={view.locked}
              onChange={onLock}
              testID="room-settings-lock"
            />
          ) : (
            <View style={styles.closedRow} testID="room-settings-lock-closed">
              <Text style={styles.rowTitle}>{t('settings.lock')}</Text>
              <Text style={styles.muted}>{t('settings.lockClosed')}</Text>
            </View>
          )}
        </View>

        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            {t('settings.bans.title')}
          </Text>
          {bans.kind === 'bans' ? (
            <Text style={styles.muted} testID="room-settings-ban-count">
              {t('settings.bans.count', {
                n: ltr(String(banCount)),
                max: ltr(String(ROOM_RULES.maxBans)),
              })}
            </Text>
          ) : null}
        </View>
        <Text style={styles.explain} testID="room-settings-explain">
          {t('settings.bans.explain')}
        </Text>
        {full ? (
          <Text style={styles.full} testID="room-settings-full">
            {t('settings.bans.full', { count: ROOM_RULES.maxBans })}
          </Text>
        ) : null}
        <View style={styles.card} testID="room-settings-bans">
          {bans.kind === 'loading' ? (
            <SkeletonGroup label={t('settings.bans.loading')} testID="room-settings-bans-loading">
              <SkeletonLine width="70%" />
              <SkeletonLine width="50%" />
            </SkeletonGroup>
          ) : bans.kind === 'error' ? (
            <View style={styles.error} testID="room-settings-bans-error">
              <Text style={styles.muted}>{t('settings.bans.loadError')}</Text>
              <Button
                variant="ghost"
                label={t('settings.bans.retry')}
                onPress={retry}
                testID="room-settings-bans-retry"
              />
            </View>
          ) : list.length === 0 ? (
            <Text style={styles.empty} testID="room-settings-bans-empty">
              {t('settings.bans.empty')}
            </Text>
          ) : (
            list.map((ban) => {
              const state = banStateOf(t, ban, now);
              return (
                <PersonRow
                  key={ban.playerId}
                  name={ban.name}
                  avatarId={ban.avatarId}
                  state={state}
                  stateIcon={ban.kind === 'ban' ? 'block' : 'history'}
                  label={t('settings.bans.rowLabel', { name: isolateName(ban.name), state })}
                  action={
                    <Button
                      label={t('settings.bans.lift')}
                      variant="secondary"
                      size="sm"
                      accessibilityHint={t('settings.bans.liftHint', { name: isolateName(ban.name) })}
                      onPress={() => {
                        setLifting(ban);
                        setLiftOpen(true);
                      }}
                      testID={`room-settings-lift-${ban.playerId}`}
                    />
                  }
                  testID={`room-settings-ban-${ban.playerId}`}
                />
              );
            })
          )}
        </View>

        <Text style={[styles.sectionTitle, styles.sectionGap]} accessibilityRole="header">
          {t('settings.left.title')}
        </Text>
        <View style={styles.card} testID="room-settings-left">
          {left.length === 0 ? (
            <Text style={styles.empty} testID="room-settings-left-empty">
              {t('settings.left.empty')}
            </Text>
          ) : (
            left.map((guest) => (
              <PersonRow
                key={guest.id}
                name={guest.name}
                avatarId={guest.avatarId}
                label={isolateName(guest.name)}
                action={
                  <Button
                    label={t('settings.left.ban')}
                    variant="danger"
                    size="sm"
                    disabled={full}
                    onPress={() => {
                      setBanning(guest);
                      setBanOpen(true);
                    }}
                    testID={`room-settings-ban-left-${guest.id}`}
                  />
                }
                testID={`room-settings-left-${guest.id}`}
              />
            ))
          )}
        </View>
      </ScrollView>

      <ConfirmModal
        visible={liftOpen}
        tone="danger"
        placement="center"
        icon="block"
        title={
          lifting?.kind === 'kick'
            ? t('settings.lift.kickTitle', { name: liftName })
            : t('settings.lift.banTitle', { name: liftName })
        }
        body={t('settings.lift.banBody')}
        cancelLabel={lifting?.kind === 'kick' ? t('settings.lift.kickKeep') : t('settings.lift.banKeep')}
        confirmLabel={lifting?.kind === 'kick' ? t('settings.lift.kickLift') : t('settings.lift.banLift')}
        confirmLoading={busy}
        onConfirm={() => void lift()}
        onCancel={() => {
          if (!busy) setLiftOpen(false);
        }}
        testID="room-settings-lift-question"
      />
      {banQuestion ? (
        <ConfirmModal
          visible={banOpen}
          tone="danger"
          placement="center"
          icon="block"
          title={banQuestion.title}
          body={banQuestion.body}
          confirmLabel={banQuestion.confirm}
          cancelLabel={banQuestion.cancel}
          onConfirm={() => {
            if (banning) onBanLeft(banning.id);
            setBanOpen(false);
          }}
          onCancel={() => setBanOpen(false)}
          testID="room-settings-ban-question"
        />
      ) : null}
    </View>
  );
}

function PersonRow({
  name,
  avatarId,
  state,
  stateIcon,
  label,
  action,
  testID,
}: {
  name: string;
  avatarId: AvatarIdOrNone;
  state?: string;
  stateIcon?: 'block' | 'history';
  label: string;
  action: React.ReactNode;
  testID: string;
}) {
  return (
    <View style={styles.row} testID={testID}>
      <View style={styles.who} accessible accessibilityLabel={label}>
        <Avatar avatarId={avatarId} size="card" />
        <View style={styles.texts}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {name}
          </Text>
          {state ? (
            <View style={styles.stateRow}>
              {stateIcon ? (
                <Icon
                  name={stateIcon}
                  size={space[6]}
                  color={stateIcon === 'block' ? color.danger : color.textMuted}
                />
              ) : null}
              <Text style={[styles.state, stateIcon === 'block' && styles.stateBanned]}>{state}</Text>
            </View>
          ) : null}
        </View>
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingHorizontal: tokens.layout.gutterGame },
  content: { paddingHorizontal: tokens.layout.gutterGame, gap: space[4] },
  card: {
    borderRadius: radius.card,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.border,
    paddingHorizontal: space[6],
    paddingVertical: space[2],
  },
  closedRow: { minHeight: size.listRow, justifyContent: 'center' },
  sectionHead: {
    marginTop: space[8],
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  sectionTitle: { ...text('h2'), color: color.text },
  sectionGap: { marginTop: space[8] },
  explain: { ...text('caption'), color: color.textMuted },
  full: { ...text('label'), color: color.danger },
  muted: { ...text('caption'), color: color.textMuted },
  empty: { ...text('body'), color: color.textMuted, textAlign: 'center', paddingVertical: space[8] },
  error: { alignItems: 'center', paddingVertical: space[4] },
  row: {
    minHeight: size.listRow,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    borderBottomWidth: tokens.border.hairline,
    borderBottomColor: color.border,
  },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[6] },
  texts: { flex: 1 },
  rowTitle: { ...text('rowTitle'), color: color.text },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  state: { ...text('micro'), color: color.textMuted },
  stateBanned: { color: color.danger },
});
