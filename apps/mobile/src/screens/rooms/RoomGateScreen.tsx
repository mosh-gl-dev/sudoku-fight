import { GAME_TYPES, type GameType } from '@sudoku-fight/engine';
import {
  GATE_LEAGUE_SHORTCUTS,
  gateRatingOf,
  type MyRoom,
  ROOM_GATE_OPTIONS,
  ROOM_RULES,
  type RoomPatchMineRequest,
  type RoomsResult,
  type RatingEntry,
} from '@sudoku-fight/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../../components/Icon';
import { ltr } from '../../components/player/format';
import { Button } from '../../components/ui/Button';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { SkeletonGroup, SkeletonLine } from '../../components/ui/Skeleton';
import { Text } from '../../components/ui/Text';
import { color, radius, size, space, text, tokens } from '../../theme';
import { isolateName } from '../game/hit/hitModel';
import { Choice, SwitchRow } from '../home/SettingControls';
import { ScreenHeader } from '../home/parts';
import {
  applyMinimum,
  applyNearMe,
  canStep,
  draftChanged,
  draftError,
  draftOf,
  type GateDraft,
  gatePatchOf,
  rowError,
  setOption,
  setSettledOnly,
  stepBound,
} from './gateModel';
import { gameTypeName, gateRangeText, gateSummaryText } from './settingsModel';

export interface RoomGateScreenProps {
  ownerName: string;
  /** GET /v1/rooms/mine: the gate as stored, and settled only. */
  loadMine: () => Promise<RoomsResult<MyRoom | null>>;
  updateMine: (patch: RoomPatchMineRequest) => Promise<RoomsResult<MyRoom>>;
  /** My ratings ("שלך ⁦1342⁩", "קרוב אליי"); null: unknown (no "קרוב אליי"). */
  myRatings: readonly RatingEntry[] | null;
  onBack: () => void;
  toast: (message: string, variant: 'success' | 'error') => void;
}

/** My rating in a game type as the gate checks it (gateRatingOf; the option read from the keys I have). */
export function myGateRating(entries: readonly RatingEntry[], type: GameType): number {
  const option = entries.some((e) => e.key.includes('-')) ? 'A' : 'B';
  return gateRatingOf(entries, option, type).rating;
}

/**
 * "שער הדירוג" (rooms spec 8.2, 8.3 [R10, R11, R58]; board "Rating gate", stage 20): one row per game type, one
 * open at a time; in it the four options and two steppers in steps of 50 between 800 and 2400, with the minimum on
 * the left and the maximum on the right in every language (the row is left to right, as the written range is),
 * the league shortcuts and "קרוב אליי" (fills a range once). "רק שחקנים עם דירוג קבוע" under them. Saved with
 * "שמור" (DEC-10), off while a range is upside down; leaving with a change not saved asks first ("המשך לערוך" is
 * the gold one). The rules are the protocol's (gateModel.ts).
 */
export function RoomGateScreen({
  ownerName,
  loadMine,
  updateMine,
  myRatings,
  onBack,
  toast,
}: RoomGateScreenProps) {
  const { t } = useTranslation('rooms');
  const { top, bottom } = useSafeAreaInsets();
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const [room, setRoom] = useState<MyRoom | null | 'error' | undefined>(undefined);
  const [draft, setDraft] = useState<GateDraft | null>(null);
  const loader = useRef(loadMine);
  // Read once as the screen opens (and again on "נסה שוב"): its answer sets the state, never the call.
  const load = useCallback(() => {
    void loader.current().then((out) => {
      if (!alive.current) return;
      if (!out.ok || out.value === null) return setRoom('error');
      setRoom(out.value);
      setDraft(draftOf(out.value.gate, out.value.settledOnly));
    });
  }, []);
  useEffect(load, [load]);
  const read = () => {
    setRoom(undefined);
    load();
  };

  const [open, setOpen] = useState<GameType>('fast');
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const stored = typeof room === 'object' && room !== null ? room : null;
  const changed = stored !== null && draft !== null && draftChanged(draft, stored.gate, stored.settledOnly);
  const error = draft !== null && draftError(draft);

  const back = () => {
    if (changed) setAsking(true);
    else onBack();
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  });

  const save = async () => {
    if (!draft || saving) return;
    const patch = gatePatchOf(draft);
    if (patch === null) return;
    setSaving(true);
    const out = await updateMine(patch);
    if (!alive.current) return;
    setSaving(false);
    if (!out.ok) return toast(t('gate.failed'), 'error');
    setRoom(out.value);
    setDraft(draftOf(out.value.gate, out.value.settledOnly));
    toast(t('gate.saved'), 'success');
    onBack();
  };

  const summary = draft ? gatePatchOf(draft) : null;

  return (
    <View style={[styles.root, { paddingTop: top }]} testID="room-gate-screen">
      <ScreenHeader
        title={t('gate.title')}
        subtitle={t('settings.subtitle', { name: isolateName(ownerName) })}
        onBack={back}
        style={styles.header}
      />
      {room === 'error' ? (
        <View style={styles.center} testID="room-gate-error">
          <Text style={styles.muted}>{t('settings.loadError')}</Text>
          <Button variant="ghost" label={t('settings.retry')} onPress={read} testID="room-gate-retry" />
        </View>
      ) : draft === null ? (
        <SkeletonGroup label={t('settings.loading')} testID="room-gate-loading">
          <View style={styles.content}>
            <SkeletonLine width="70%" />
            <SkeletonLine width="50%" />
          </View>
        </SkeletonGroup>
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.explain}>
              <Icon name="shield" size={size.icon.inline} color={color.textMuted} />
              <Text style={[styles.muted, styles.flex]}>{t('gate.explain')}</Text>
            </View>
            {GAME_TYPES.map((type, i) => (
              <View key={type} style={styles.gap}>
                {i > 0 ? <Text style={styles.and}>{t('gate.and')}</Text> : null}
                <GateRow
                  type={type}
                  draft={draft}
                  open={open === type}
                  onOpen={() => setOpen(type)}
                  mine={myRatings ? myGateRating(myRatings, type) : null}
                  onChange={setDraft}
                />
              </View>
            ))}
            <View style={styles.card}>
              <SwitchRow
                title={t('gate.settled')}
                hint={t('gate.settledHint')}
                value={draft.settledOnly}
                onChange={(on) => setDraft(setSettledOnly(draft, on))}
                testID="room-gate-settled"
              />
            </View>
            <Text style={styles.muted} testID="room-gate-summary">
              {t('gate.summary', {
                gate: summary ? gateSummaryText(t, summary.gate) : t('gate.error'),
              })}
            </Text>
          </ScrollView>
          <View style={[styles.footer, { paddingBottom: bottom + space[8] }]}>
            <Button
              label={t('gate.save')}
              size="room"
              onPress={() => void save()}
              disabled={error || !changed}
              loading={saving}
              testID="room-gate-save"
            />
          </View>
        </>
      )}
      <ConfirmModal
        visible={asking}
        placement="center"
        icon="warning"
        title={t('gate.leave.title')}
        cancelLabel={t('gate.leave.keep')}
        confirmLabel={t('gate.leave.discard')}
        tone="danger"
        onConfirm={() => {
          setAsking(false);
          onBack();
        }}
        onCancel={() => setAsking(false)}
        testID="room-gate-leave"
      />
    </View>
  );
}

/** A game type's row: closed, its one line; open, the four options, the steppers and the shortcuts. */
function GateRow({
  type,
  draft,
  open,
  onOpen,
  mine,
  onChange,
}: {
  type: GameType;
  draft: GateDraft;
  open: boolean;
  onOpen: () => void;
  mine: number | null;
  onChange: (draft: GateDraft) => void;
}) {
  const { t } = useTranslation('rooms');
  const row = draft.rows[type];
  const name = gameTypeName(t, type);
  const bad = rowError(draft, type);
  const value =
    row.option === 'none'
      ? t('gate.options.none')
      : gateRangeText(t, {
          min: row.option === 'max' ? null : row.min,
          max: row.option === 'min' ? null : row.max,
        });
  return (
    <View style={[styles.card, bad && styles.cardError]} testID={`room-gate-row-${type}`}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={t('gate.rowLabel', { type: name, value })}
        style={styles.rowHead}
        testID={`room-gate-row-${type}-head`}
      >
        <View style={styles.flex}>
          <Text style={styles.rowTitle}>{name}</Text>
          {mine !== null ? (
            <Text style={styles.muted}>{t('gate.mine', { rating: ltr(String(mine)) })}</Text>
          ) : null}
        </View>
        <Text
          style={[styles.value, row.option !== 'none' && styles.valueOn]}
          testID={`room-gate-row-${type}-value`}
        >
          {value}
        </Text>
        <Icon name="chevronDown" size={size.icon.chevron} color={color.iconFaint} />
      </Pressable>
      {open ? (
        <View style={styles.rowBody}>
          <Choice
            label={name}
            options={ROOM_GATE_OPTIONS.map((o) => ({ value: o, label: t(`gate.options.${o}`) }))}
            value={row.option}
            onChange={(o) => onChange(setOption(draft, type, o))}
            ground={color.surface}
            testID={`room-gate-${type}-option`}
          />
          {row.option !== 'none' ? (
            // Minimum on the left, maximum on the right, in every language [R58]: the row is left to right.
            <View style={styles.steppers} testID={`room-gate-${type}-steppers`}>
              {row.option !== 'max' ? (
                <Stepper type={type} which="min" draft={draft} onChange={onChange} />
              ) : null}
              {row.option !== 'min' ? (
                <Stepper type={type} which="max" draft={draft} onChange={onChange} />
              ) : null}
            </View>
          ) : null}
          {bad ? (
            <Text style={styles.error} accessibilityLiveRegion="polite" testID={`room-gate-${type}-error`}>
              {t('gate.error')}
            </Text>
          ) : null}
          <View style={styles.shortcuts}>
            {GATE_LEAGUE_SHORTCUTS.map((s) => (
              <Shortcut
                key={s.league}
                label={t('gate.league', { league: t(`player:league.${s.league}`) })}
                onPress={() => onChange(applyMinimum(draft, type, s.min))}
                testID={`room-gate-${type}-league-${s.league}`}
              />
            ))}
            {mine !== null ? (
              <Shortcut
                label={t('gate.nearMe', { span: ltr(`±${ROOM_RULES.nearMeSpan}`) })}
                onPress={() => onChange(applyNearMe(draft, type, mine))}
                testID={`room-gate-${type}-near`}
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Stepper({
  type,
  which,
  draft,
  onChange,
}: {
  type: GameType;
  which: 'min' | 'max';
  draft: GateDraft;
  onChange: (draft: GateDraft) => void;
}) {
  const { t } = useTranslation('rooms');
  const what = t(`gate.options.${which}`);
  const value = draft.rows[type][which];
  const id = `room-gate-${type}-${which}`;
  return (
    <View
      style={styles.stepper}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={what}
      accessibilityValue={{ text: String(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        const dir = e.nativeEvent.actionName === 'increment' ? 1 : -1;
        if (canStep(draft, type, which, dir)) onChange(stepBound(draft, type, which, dir));
      }}
      testID={id}
    >
      <Text style={styles.stepperLabel}>{what}</Text>
      <View style={styles.stepperRow}>
        <StepButton
          sign="−"
          disabled={!canStep(draft, type, which, -1)}
          onPress={() => onChange(stepBound(draft, type, which, -1))}
          testID={`${id}-down`}
        />
        <Text style={styles.stepperValue} testID={`${id}-value`}>
          {String(value)}
        </Text>
        <StepButton
          sign="+"
          disabled={!canStep(draft, type, which, 1)}
          onPress={() => onChange(stepBound(draft, type, which, 1))}
          testID={`${id}-up`}
        />
      </View>
    </View>
  );
}

function StepButton({
  sign,
  disabled,
  onPress,
  testID,
}: {
  sign: string;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      importantForAccessibility="no"
      accessibilityElementsHidden
      style={({ pressed }) => [styles.step, pressed && styles.pressed, disabled && styles.dim]}
      testID={testID}
    >
      <Text style={styles.stepSign}>{sign}</Text>
    </Pressable>
  );
}

function Shortcut({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}
      testID={testID}
    >
      <Text style={styles.shortcutText} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const STEP = size.touch;

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingHorizontal: tokens.layout.gutterGame },
  content: { paddingHorizontal: tokens.layout.gutterGame, gap: space[4], paddingBottom: space[8] },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, minWidth: 0 },
  gap: { gap: space[2] },
  explain: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  and: { ...text('micro'), color: color.textMuted, textAlign: 'center' },
  card: {
    borderRadius: radius.card,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.border,
    paddingHorizontal: space[6],
    paddingVertical: space[2],
  },
  cardError: { borderColor: color.danger },
  rowHead: { minHeight: size.listRow, flexDirection: 'row', alignItems: 'center', gap: space[4] },
  rowTitle: { ...text('rowTitle'), color: color.text },
  muted: { ...text('caption'), color: color.textMuted },
  value: { ...text('label'), color: color.textMuted },
  valueOn: { color: color.accent },
  rowBody: { gap: space[5], paddingBottom: space[5] },
  steppers: { direction: 'ltr', flexDirection: 'row', justifyContent: 'space-between', gap: space[4] },
  stepper: { flex: 1, alignItems: 'center', gap: space[2] },
  stepperLabel: { ...text('caption'), color: color.textMuted },
  stepperRow: { direction: 'ltr', flexDirection: 'row', alignItems: 'center', gap: space[3] },
  stepperValue: {
    ...text('h1'),
    color: color.text,
    minWidth: space[15],
    textAlign: 'center',
    writingDirection: 'ltr',
  },
  step: {
    width: STEP,
    height: STEP,
    borderRadius: radius.pill,
    borderWidth: tokens.border.hairline,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepSign: { ...text('h1'), color: color.text },
  pressed: { backgroundColor: color.pressedOverlay },
  dim: { opacity: tokens.opacity.disabled },
  error: { ...text('caption'), color: color.danger },
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  shortcut: {
    minHeight: size.touch,
    justifyContent: 'center',
    paddingHorizontal: space[6],
    borderRadius: radius.pill,
    borderWidth: tokens.border.hairline,
    borderColor: color.border,
  },
  shortcutText: { ...text('label'), color: color.text },
  footer: {
    paddingHorizontal: tokens.layout.gutterGame,
    paddingTop: space[6],
    borderTopWidth: tokens.border.hairline,
    borderTopColor: color.border,
  },
});
