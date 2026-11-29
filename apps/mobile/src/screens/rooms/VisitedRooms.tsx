import { isEnterableVisitedState, ROOM_RULES, type VisitedRoom } from '@sudoku-fight/protocol';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, PanResponder, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '../../components/Icon';
import { Avatar } from '../../components/player/Avatar';
import { ltr } from '../../components/player/format';
import { useAfterExit } from '../../components/ui/afterExit';
import { Button } from '../../components/ui/Button';
import { IconButton } from '../../components/ui/IconButton';
import { RowButton } from '../../components/ui/RowButton';
import { Sheet } from '../../components/ui/Sheet';
import { SkeletonGroup, SkeletonLine } from '../../components/ui/Skeleton';
import { Text } from '../../components/ui/Text';
import { ROOMS_UI, type RoomsUiSettings } from '../../config/rooms';
import { color, radius, size, space, text, tokens } from '../../theme';
import { type VisitedRowModel, visitedRowOf, visitedRowsThatFit } from './roomsModel';
import { tabVisitedOf } from './tab/roomsTabModel';

/** What the block has to show: the list being read, a list that could not be read, or the rooms. */
export type VisitedState =
  { kind: 'loading' } | { kind: 'error' } | { kind: 'rooms'; rooms: readonly VisitedRoom[] };

export interface VisitedRoomsProps {
  state: VisitedState;
  /** A tap on a row (or its "כנס"): the screen enters, or says why not. */
  onPick: (room: VisitedRoom) => void;
  /** "הסר מהרשימה" (three dots, a swipe, or the screen reader's action). */
  onRemove: (room: VisitedRoom) => void;
  /** "נסה שוב" after a list that could not be read. */
  onRetry: () => void;
  /** The rows the block may show at most (the height it has, ROOMS_UI.visitedMaxRows at most). */
  maxRows?: number;
  /** An entry is under way: no row can be tapped. */
  disabled?: boolean;
  /**
   * 'join' (the code screen, A1): as many rows as fit, in the server's order. 'tab' (the Rooms tab, stage 20
   * [R64], D202): the rooms open now, up to visitedMaxRows: the ones I can enter first, then dimmed the full and
   * the gated ones (with the requirement); all of them closed: one line of visitedClosedLineHeight ("⁦4⁩ חדרים
   * שהייתי בהם · סגורים כרגע · הצג הכל"). "הצג הכל" opens them all.
   */
  mode?: 'join' | 'tab';
  settings?: Pick<
    RoomsUiSettings,
    | 'visitedMaxRows'
    | 'visitedRowHeight'
    | 'visitedTitleHeight'
    | 'visitedSwipeReveal'
    | 'visitedClosedLineHeight'
  >;
  testID?: string;
}

/**
 * "חדרים שהייתי בהם" under the code's boxes (rooms spec 8.8): the rooms this account entered, as the server
 * keeps them (never a code), in the server's order. As many rows as fit, up to three, and "הצג הכל (N)" for a
 * sheet with all of them. Each row: the owner's avatar and "החדר של Dana", the state as a word and a mark (never
 * colour alone), "2/4" while not closed, a small "כנס" where a tap enters, and three dots for "הסר מהרשימה".
 * A swipe sideways shows "הסר" too; a screen reader has it as the row's action. Empty: nothing at all, not even
 * the title. Loading: two skeleton rows; an error: "לא הצלחנו לטעון." and "נסה שוב", inside the block.
 */
export function VisitedRooms({
  state,
  onPick,
  onRemove,
  onRetry,
  maxRows,
  disabled = false,
  mode = 'join',
  settings = ROOMS_UI,
  testID = 'visited',
}: VisitedRoomsProps) {
  const { t } = useTranslation('rooms');
  const [all, setAll] = useState(false);
  const [menu, setMenu] = useState<VisitedRoom | null>(null);
  const [fit, setFit] = useState<number>(settings.visitedMaxRows);
  /**
   * A row tapped in "הצג הכל" that can't be entered: picked once that sheet has left the screen (or the ceiling of
   * useAfterExit, should its exit never be reported); dropped when "הצג הכל" opens again first.
   */
  const afterAll = useAfterExit();
  const rooms = state.kind === 'rooms' ? state.rooms : [];
  if (state.kind === 'rooms' && rooms.length === 0) return null;

  const tab = mode === 'tab' ? tabVisitedOf(rooms, settings.visitedMaxRows) : null;
  const limit = Math.min(maxRows ?? settings.visitedMaxRows, fit);
  const shown = tab ? tab.rows : rooms.slice(0, limit);
  const more = rooms.length > shown.length;

  const row = (room: VisitedRoom, inSheet: boolean) => (
    <VisitedRow
      key={room.roomId}
      room={room}
      model={visitedRowOf(t, room)}
      onPick={() => {
        if (inSheet) setAll(false);
        // A row that can't be entered may open a sheet of its own (a gated row's not-eligible sheet, D202): from
        // "הצג הכל" it waits for this sheet to leave the screen first, never one window rising under another.
        if (inSheet && !isEnterableVisitedState(room.state)) afterAll.after(() => onPick(room));
        else onPick(room);
      }}
      onMenu={() => setMenu(room)}
      onRemove={() => onRemove(room)}
      disabled={disabled}
      settings={settings}
      testID={`${testID}-row-${room.roomId}`}
    />
  );

  const sheets = (
    <>
      <Sheet
        visible={all}
        onClose={() => setAll(false)}
        onExited={afterAll.onExited}
        title={t('visited.title')}
        testID={`${testID}-sheet`}
      >
        <ScrollView style={styles.sheetList}>
          <View style={styles.rows}>{rooms.map((room) => row(room, true))}</View>
        </ScrollView>
        <Text style={styles.footer}>{t('visited.sheetFooter', { count: ROOM_RULES.maxVisited })}</Text>
      </Sheet>

      <Sheet
        visible={menu !== null}
        onClose={() => setMenu(null)}
        title={menu ? visitedRowOf(t, menu).title : ''}
        subtitle={menu ? (visitedRowOf(t, menu).reason ?? visitedRowOf(t, menu).stateWord) : undefined}
        testID={`${testID}-menu`}
      >
        <RowButton
          icon="trash"
          title={t('visited.remove')}
          subtitle={t('visited.removeHint')}
          onPress={() => {
            const room = menu;
            setMenu(null);
            if (room) onRemove(room);
          }}
          testID={`${testID}-menu-remove`}
        />
      </Sheet>
    </>
  );

  const openAll = () => {
    afterAll.cancel();
    setAll(true);
  };

  // The sheets are the first child of either block below: the 10 s refresh may switch between the two, and the
  // sheets keep their place (never remounted on the way out of "הצג הכל").
  // The tab, with rows but all of them closed: one line, so closed rooms never push the list down (8.8 [R64]).
  if (tab && tab.closedLine !== null && state.kind === 'rooms') {
    const line = t('visited.closedLine', { count: tab.closedLine });
    return (
      <View testID={testID}>
        {sheets}
        <Pressable
          onPress={openAll}
          accessibilityRole="button"
          accessibilityLabel={[line, t('visited.showAllShort')].join(t('player:listSep'))}
          style={({ pressed }) => [
            styles.closedLine,
            { minHeight: settings.visitedClosedLineHeight },
            pressed && styles.rowPressed,
          ]}
          testID={`${testID}-closed-line`}
        >
          <Icon name="doorClosed" size={size.icon.inline} color={color.textMuted} />
          <Text style={styles.closedLineText} numberOfLines={1}>
            {line}
          </Text>
          <Text style={styles.showAllText}>{t('visited.showAllShort')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View
      style={tab ? null : styles.block}
      onLayout={(e) =>
        tab ||
        setFit(
          visitedRowsThatFit(e.nativeEvent.layout.height, {
            title: settings.visitedTitleHeight,
            row: settings.visitedRowHeight,
            max: settings.visitedMaxRows,
          }),
        )
      }
      testID={testID}
    >
      {sheets}
      <View style={[styles.titleRow, { minHeight: settings.visitedTitleHeight }]}>
        <Text style={styles.title} accessibilityRole="header">
          {t('visited.title')}
        </Text>
        {more ? (
          <Pressable
            onPress={openAll}
            hitSlop={space[4]}
            accessibilityRole="button"
            style={styles.showAll}
            testID={`${testID}-all`}
          >
            <Text style={styles.showAllText}>{t('visited.showAll', { n: ltr(String(rooms.length)) })}</Text>
          </Pressable>
        ) : null}
      </View>
      {state.kind === 'loading' ? (
        <SkeletonGroup label={t('visited.loading')} testID={`${testID}-loading`}>
          {[0, 1].map((i) => (
            <View key={i} style={[styles.skeletonRow, { height: settings.visitedRowHeight }]}>
              <SkeletonLine width="55%" />
              <SkeletonLine width="30%" />
            </View>
          ))}
        </SkeletonGroup>
      ) : state.kind === 'error' ? (
        <View style={[styles.error, { minHeight: settings.visitedRowHeight }]} testID={`${testID}-error`}>
          <Icon name="alert" size={size.icon.inline} color={color.textMuted} />
          <Text style={styles.errorText}>{t('visited.loadError')}</Text>
          <Button
            label={t('visited.retry')}
            onPress={onRetry}
            variant="ghost"
            size="sm"
            icon="refresh"
            testID={`${testID}-retry`}
          />
        </View>
      ) : (
        <View style={styles.rows}>{shown.map((room) => row(room, false))}</View>
      )}
    </View>
  );
}

interface VisitedRowProps {
  room: VisitedRoom;
  model: VisitedRowModel;
  onPick: () => void;
  onMenu: () => void;
  onRemove: () => void;
  disabled: boolean;
  settings: Pick<RoomsUiSettings, 'visitedRowHeight' | 'visitedSwipeReveal'>;
  testID: string;
}

/**
 * One row. The whole row is the tap; "כנס" does the same. A swipe toward the end side shows "הסר" at the start
 * (the finger moves the row, and it settles open or shut at once: no animation of its own to reduce).
 */
function VisitedRow({ room, model, onPick, onMenu, onRemove, disabled, settings, testID }: VisitedRowProps) {
  const { t } = useTranslation('rooms');
  const reveal = settings.visitedSwipeReveal;
  // In a right-to-left layout the start is the right: the row moves left to show "הסר" there.
  const sign = I18nManager.isRTL ? -1 : 1;
  const [offset, setOffset] = useState(0);
  // Made once. Whether the row stays open lives in the handlers' own closure, read only when they run.
  const [swipe] = useState(() => {
    let open = false;
    const settle = (to: boolean) => {
      open = to;
      setOffset(to ? reveal : 0);
    };
    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderMove: (_, g) => {
        const base = open ? reveal : 0;
        setOffset(Math.max(0, Math.min(reveal, base + sign * g.dx)));
      },
      onPanResponderRelease: (_, g) => settle((open ? reveal : 0) + sign * g.dx > reveal / 2),
      onPanResponderTerminate: () => settle(open),
    });
    return { handlers: pan.panHandlers, settle };
  });

  const close = () => swipe.settle(false);

  return (
    <View style={[styles.rowWrap, { height: settings.visitedRowHeight }]} testID={testID}>
      {offset > 0 ? (
        <Pressable
          onPress={() => {
            close();
            onRemove();
          }}
          style={[styles.swipeRemove, { width: reveal }]}
          accessibilityRole="button"
          accessibilityLabel={t('visited.removeShort')}
          testID={`${testID}-swiped-remove`}
        >
          <Icon name="trash" size={size.icon.inline} color={color.danger} />
          <Text style={styles.swipeRemoveText}>{t('visited.removeShort')}</Text>
        </Pressable>
      ) : null}
      <View
        style={[
          styles.rowFace,
          offset > 0 && styles.faceCovering,
          { transform: [{ translateX: sign * offset }] },
        ]}
        {...swipe.handlers}
        testID={`${testID}-face`}
      >
        <Pressable
          onPress={offset > 0 ? close : onPick}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={model.label}
          accessibilityHint={model.enterable ? t('visited.enterHint') : undefined}
          accessibilityActions={[{ name: 'remove', label: t('visited.remove') }]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'remove') onRemove();
          }}
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
          testID={`${testID}-tap`}
        >
          <View style={model.dim ? styles.dim : null}>
            <Avatar avatarId={room.owner.avatarId} size="list" />
          </View>
          {/* A gated row's requirement stays at full strength, as a gated card's reason does: only the rest dims. */}
          <View style={[styles.rowText, model.dim && !model.reason && styles.dim]}>
            <Text style={[styles.rowTitle, model.reason ? styles.dim : null]} numberOfLines={1}>
              {model.title}
            </Text>
            <View style={styles.stateLine}>
              {model.mark.kind === 'dot' ? (
                <View style={[styles.dot, model.mark.filled ? styles.dotOn : styles.dotOff]} />
              ) : (
                <Icon
                  name={model.mark.icon}
                  size={size.icon.inline}
                  color={model.reason ? color.warning : color.textMuted}
                />
              )}
              {model.reason ? (
                <Text style={[styles.stateText, styles.reason]} numberOfLines={1} testID={`${testID}-reason`}>
                  {model.reason}
                </Text>
              ) : (
                <Text style={[styles.stateText, model.enterable && styles.stateOpen]}>{model.stateWord}</Text>
              )}
              {model.count ? (
                <Text style={[styles.count, model.reason ? styles.dim : null]}>
                  {`${t('player:sep').trimStart()}${model.count}`}
                </Text>
              ) : null}
            </View>
          </View>
          {model.enterable ? (
            <View style={styles.enter} importantForAccessibility="no-hide-descendants">
              <Text style={styles.enterText}>{t('visited.enter')}</Text>
            </View>
          ) : null}
        </Pressable>
        <IconButton
          icon="dots"
          accessibilityLabel={t('visited.more')}
          onPress={onMenu}
          plain
          testID={`${testID}-more`}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { flex: 1, minHeight: 0, overflow: 'hidden' },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { ...text('label'), color: color.textMuted },
  showAll: { minHeight: size.touch, justifyContent: 'center' },
  showAllText: { ...text('label'), color: color.accent },
  rows: { gap: 0 },
  skeletonRow: { justifyContent: 'center', gap: space[3] },
  error: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  errorText: { ...text('body'), color: color.textMuted, flex: 1 },
  rowWrap: { justifyContent: 'center' },
  rowFace: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  // While swiped: the row covers "הסר" behind it.
  faceCovering: { backgroundColor: color.bg },
  row: { flex: 1, minHeight: size.touch, flexDirection: 'row', alignItems: 'center', gap: space[5] },
  rowPressed: { backgroundColor: color.pressedOverlay },
  rowText: { flex: 1, gap: space[1] },
  rowTitle: { ...text('rowTitle'), color: color.text },
  stateLine: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  stateText: { ...text('caption'), color: color.textMuted },
  stateOpen: { color: color.success },
  // A gated row's requirement (D202): the warning tone of a gated card's reason, cut before the count.
  reason: { color: color.warning, flexShrink: 1 },
  count: { ...text('caption'), color: color.textMuted },
  dot: { width: space[4], height: space[4], borderRadius: radius.pill },
  dotOn: { backgroundColor: color.success },
  dotOff: { borderWidth: tokens.border.focus, borderColor: color.textMuted },
  enter: {
    minHeight: size.buttonSm,
    paddingHorizontal: space[6],
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: tokens.border.hairline,
    borderColor: color.border,
    backgroundColor: color.surface,
  },
  enterText: { ...text('buttonSm'), color: color.text },
  dim: { opacity: tokens.opacity.disabled },
  swipeRemove: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    start: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[1],
    backgroundColor: color.dangerSubtle,
    borderRadius: radius.button,
  },
  swipeRemoveText: { ...text('caption'), color: color.danger },
  sheetList: { flexGrow: 0 },
  closedLine: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  closedLineText: { ...text('body'), color: color.textMuted, flex: 1 },
  footer: { ...text('caption'), color: color.textMuted, textAlign: 'center', marginTop: space[4] },
});
