import type { Clock } from '@sudoku-fight/engine';
import {
  type MyRoom,
  type RoomBan,
  type RoomCodeRotations,
  type RoomsResult,
  type RoomTagline,
  type RoomView,
} from '@sudoku-fight/protocol';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '../../components/Icon';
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
import { codeText } from './roomsModel';
import { TaglineSheet } from './RoomSheets';
import { bansInForce, cappedRotationsOf, rotationsOf, taglineLabelOf } from './settingsModel';

/** My room as read for the settings: loading, an error, or the room (null: never entered, no row yet). */
export type MineState = { kind: 'loading' } | { kind: 'error' } | { kind: 'room'; room: MyRoom | null };

export interface RoomSettingsScreenProps {
  /** The room as the table has it (the owner's copy: `locked`, the code); null when my room is closed. */
  view: RoomView | null;
  /** The owner's name, for the subtitle ("החדר של Dana"). */
  ownerName: string;
  /** GET /v1/rooms/mine: the code, the tagline and the rotations left. */
  loadMine: () => Promise<RoomsResult<MyRoom | null>>;
  /** GET "חסומים", for the row's count (read once, as the screen opens). */
  loadBans: () => Promise<RoomsResult<RoomBan[]>>;
  /** "חסומים" as last read (the room store's; a lift on the bans screen takes its row out). */
  bans: readonly RoomBan[] | null;
  setTagline: (tagline: RoomTagline | null) => Promise<RoomsResult<MyRoom>>;
  rotateCode: () => Promise<RoomsResult<MyRoom>>;
  onLock: (locked: boolean) => void;
  /** "חסומים · N": the bans screen (/room/bans). */
  onBans: () => void;
  onBack: () => void;
  toast: (message: string, variant: 'success' | 'error') => void;
  clock?: Clock;
}

/**
 * The room's settings, phase A2 (rooms spec 7.1 [R68], 3.2 [R3], 3.4 [R4]; board "Room settings · Public"; D161),
 * the owner's: "נעל את החדר" at the top; "סגנון החדר" with its value (a sheet of seven); "קוד החדר" with the code,
 * "החלף קוד" (asked first: "ביטול" is the gold one) and the line of rotations left; "חסומים · N", which opens the
 * bans screen. Public, the rating gate, the language and voice come with their phases.
 */
export function RoomSettingsScreen({
  view,
  ownerName,
  loadMine,
  loadBans,
  bans,
  setTagline,
  rotateCode,
  onLock,
  onBans,
  onBack,
  toast,
  clock = systemClock,
}: RoomSettingsScreenProps) {
  const { t } = useTranslation('rooms');
  const { top, bottom } = useSafeAreaInsets();
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  // My room and "חסומים", each read once as the screen opens (never because the parent re-rendered).
  const [mine, setMine] = useState<MineState>({ kind: 'loading' });
  const loaders = useRef({ loadMine, loadBans });
  useEffect(() => {
    loaders.current = { loadMine, loadBans };
  });
  const read = useCallback(() => {
    void loaders.current.loadMine().then((out) => {
      if (live.current) setMine(out.ok ? { kind: 'room', room: out.value } : { kind: 'error' });
    });
  }, []);
  useEffect(() => {
    read();
    void loaders.current.loadBans();
  }, [read]);
  const retry = () => {
    setMine({ kind: 'loading' });
    read();
  };

  const room = mine.kind === 'room' ? mine.room : null;
  // The tagline as picked (shown at once; back to what it was when the server refuses).
  const [picked, setPicked] = useState<{ tagline: RoomTagline | null } | null>(null);
  const tagline = picked ? picked.tagline : (room?.tagline ?? null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const pick = async (next: RoomTagline | null) => {
    setSheetOpen(false);
    if (next === tagline) return;
    const was = picked;
    setPicked({ tagline: next });
    const out = await setTagline(next);
    if (!live.current) return;
    if (out.ok) {
      setMine({ kind: 'room', room: out.value });
      setPicked(null);
      return;
    }
    setPicked(was);
    toast(t('settings.tagline.failed'), 'error');
  };

  // "החלף קוד": asked first, then the new code from the answer (and the owner's next roomState).
  const [rotations, setRotations] = useState<RoomCodeRotations | null>(null);
  const shownRotations = rotations ?? room?.rotations ?? null;
  const [askRotate, setAskRotate] = useState(false);
  const [rotating, setRotating] = useState(false);
  const rotate = async () => {
    if (rotating) return;
    setRotating(true);
    const out = await rotateCode();
    if (!live.current) return;
    setRotating(false);
    setAskRotate(false);
    if (out.ok) {
      setMine({ kind: 'room', room: out.value });
      setRotations(null);
      toast(t('settings.code.done'), 'success');
      return;
    }
    if (out.problem.cap === 'codeRotations') {
      setRotations(cappedRotationsOf(shownRotations, out.problem.retryAfterSec, clock.now()));
      toast(t('settings.code.cap'), 'error');
      return;
    }
    toast(t('settings.code.failed'), 'error');
  };

  const now = clock.now();
  const code = room?.code ?? view?.code ?? null;
  const rotationsLine = shownRotations ? rotationsOf(t, shownRotations, now) : null;
  const bansCount = bans ? bansInForce(bans) : null;
  const loading = mine.kind === 'loading';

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

        {/* Only the tagline and the code come from my room: "חסומים" is reached whatever its read did. */}
        <View style={styles.card}>
          {mine.kind === 'error' ? (
            <View style={styles.error} testID="room-settings-mine-error">
              <Text style={styles.muted}>{t('settings.loadError')}</Text>
              <Button
                variant="ghost"
                label={t('settings.retry')}
                onPress={retry}
                testID="room-settings-mine-retry"
              />
            </View>
          ) : loading ? (
            <SkeletonGroup label={t('settings.loading')} testID="room-settings-mine-loading">
              <SkeletonLine width="70%" />
              <SkeletonLine width="50%" />
            </SkeletonGroup>
          ) : (
            <>
              <NavRow
                icon="reactions"
                title={t('settings.tagline.title')}
                value={taglineLabelOf(t, tagline)}
                onPress={() => setSheetOpen(true)}
                disabled={room === null}
                testID="room-settings-tagline"
              />
              <View style={[styles.row, styles.divider]} testID="room-settings-code">
                <Icon name="refresh" size={size.icon.row} color={color.textMuted} />
                <View style={styles.texts}>
                  <View style={styles.codeLine}>
                    <Text style={styles.rowTitle}>{t('settings.code.title')}</Text>
                    {code ? (
                      <Text
                        style={styles.code}
                        accessibilityLabel={t('table.codeA11y', { code: codeText(code) })}
                        testID="room-settings-code-text"
                      >
                        {codeText(code)}
                      </Text>
                    ) : null}
                  </View>
                  {rotationsLine ? (
                    <Text style={styles.hint} testID="room-settings-code-line">
                      {rotationsLine.line}
                    </Text>
                  ) : null}
                </View>
                <Button
                  label={t('settings.code.rotate')}
                  variant="ghost"
                  size="sm"
                  disabled={!rotationsLine?.canRotate || room === null}
                  onPress={() => setAskRotate(true)}
                  testID="room-settings-rotate"
                />
              </View>
            </>
          )}
          <NavRow
            icon="block"
            title={t('settings.bans.title')}
            hint={t('settings.bans.rowHint')}
            value={bansCount === null ? null : ltr(String(bansCount))}
            label={
              bansCount === null
                ? t('settings.bans.title')
                : t('settings.bans.row', { n: ltr(String(bansCount)) })
            }
            onPress={onBans}
            divider={!loading}
            testID="room-settings-bans"
          />
        </View>
      </ScrollView>

      <TaglineSheet
        visible={sheetOpen}
        value={tagline}
        onPick={(next) => void pick(next)}
        onClose={() => setSheetOpen(false)}
      />
      <ConfirmModal
        visible={askRotate}
        tone="danger"
        placement="center"
        icon="refresh"
        title={t('settings.code.confirm.title')}
        body={t('settings.code.confirm.body')}
        cancelLabel={t('settings.code.confirm.cancel')}
        confirmLabel={t('settings.code.confirm.confirm')}
        confirmLoading={rotating}
        onConfirm={() => void rotate()}
        onCancel={() => {
          if (!rotating) setAskRotate(false);
        }}
        testID="room-settings-rotate-question"
      />
    </View>
  );
}

/** A settings row that opens something: icon, title (and its line), the value, and the chevron. */
function NavRow({
  icon,
  title,
  hint,
  value,
  label,
  onPress,
  disabled = false,
  divider = false,
  testID,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  value: ReactNode;
  /** What a screen reader says (default: the title and the value). */
  label?: string;
  onPress: () => void;
  disabled?: boolean;
  divider?: boolean;
  testID: string;
}) {
  const { t } = useTranslation('player');
  const said = label ?? (typeof value === 'string' ? [title, value].join(t('listSep')) : title);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={said}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, divider && styles.divider, pressed && styles.pressed]}
      testID={testID}
    >
      <Icon name={icon} size={size.icon.row} color={disabled ? color.iconFaint : color.textMuted} />
      <View style={styles.texts}>
        <Text style={styles.rowTitle}>{title}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      {value === null ? null : (
        <Text style={styles.value} numberOfLines={1} testID={`${testID}-value`}>
          {value}
        </Text>
      )}
      <Icon name="chevronForward" size={size.icon.chevron} color={color.iconFaint} />
    </Pressable>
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
  row: {
    minHeight: size.listRow,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[6],
    paddingVertical: space[3],
  },
  divider: { borderTopWidth: tokens.border.hairline, borderTopColor: color.border },
  pressed: { backgroundColor: color.pressedOverlay },
  texts: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: space[1] },
  codeLine: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: space[3] },
  rowTitle: { ...text('rowTitle'), color: color.text },
  // The code always left to right (CLAUDE.md), as on the table's sign.
  code: { ...text('cellRef'), color: color.text, writingDirection: 'ltr' },
  hint: { ...text('caption'), color: color.textMuted },
  value: { ...text('label'), color: color.textMuted, flexShrink: 1, maxWidth: '45%' },
  muted: { ...text('caption'), color: color.textMuted },
  error: { alignItems: 'center', paddingVertical: space[4] },
});
