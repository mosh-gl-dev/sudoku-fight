import type { Clock, PlayerId } from '@sudoku-fight/engine';
import type {
  RoomClosedReason,
  RoomCommand,
  RoomCommandRefusal,
  RoomMemberView,
  RoomView,
} from '@sudoku-fight/protocol';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo,
  BackHandler,
  type LayoutChangeEvent,
  ScrollView,
  StyleSheet,
  type TextStyle,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAfterExit } from '../../components/ui/afterExit';
import { Button } from '../../components/ui/Button';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { IconButton } from '../../components/ui/IconButton';
import { Text } from '../../components/ui/Text';
import { ROOMS_UI } from '../../config/rooms';
import { systemClock } from '../../game/clock';
import { useNow } from '../../game/useNow';
import { cue } from '../../services/feedback';
import { color, space, text } from '../../theme';
import { useReduceMotion } from '../../theme/motion';
import { ROOM_SIZE } from '../../theme/rooms';
import { RoomBanner, RoomGoldButton, RoomPlate } from './RoomParts';
import { GameSheet, PlayerSheet } from './RoomSheets';
import { RoomTable } from './RoomTable';
import {
  announcementsOf,
  bannerOf,
  centerOf,
  closedDialogOf,
  goldButtonOf,
  headerOf,
  idleSecondsLeft,
  kickQuestionOf,
  leaveQuestionOf,
  type MemberSeat,
  ownerNoteOf,
  type PlayerAction,
  plateOf,
  playerSheetOf,
  publicNoticeTimerOf,
  refusalText,
  rimLitOf,
  seatsOf,
  type TableConnection,
  titleFitOf,
} from './tableModel';

/** A player the safety rows are about. */
export interface RoomTarget {
  id: PlayerId;
  name: string;
}

export interface RoomTableScreenProps {
  /** The room store's view (null while entering). */
  view: RoomView | null;
  connection: TableConnection;
  /** Grows with every `gameFailed`: "לא הצלחנו להתחיל את המשחק. נסה שוב." for ROOMS_UI.table.gameFailedMs. */
  gameFailed: number;
  /** The latest command the server refused (its `seq` grows). */
  refused: { reason: RoomCommandRefusal; seq: number } | null;
  /** The phone is out of the room: the dialog over the dimmed table (17.5 "נסגר, או הוצאתי"). */
  closed: { reason: RoomClosedReason; seq: number } | null;
  onSend: (command: RoomCommand) => void;
  /** "יציאה" (the owner with guests was asked first: once that question has left the screen). */
  onLeave: () => void;
  onShare: (code: string) => void;
  onCopy: (code: string) => void;
  /** The owner's settings icon, and the owner's tap on the sign's tag. */
  onSettings: () => void;
  /** "חסום בכל המשחק" and "דווח" (the app's moderation flow). */
  onBlock: (target: RoomTarget) => void;
  onReport: (target: RoomTarget) => void;
  /**
   * The closed dialog's buttons ("לחדר שלי", "למסך הבית"; also its scrim and Android's back: home), once the
   * dialog has left the screen (components/ui/afterExit.ts).
   */
  onClosedAction: (action: 'myRoom' | 'home') => void;
  toast: (message: string) => void;
  /** Android's back is "יציאה" (the screen shown, not during the count); the closed dialog's back goes home. */
  backLeaves?: boolean;
  /**
   * Any touch on the screen (5.5, A2: the keep-awake's idle clock starts again). Seen as the touch starts, never
   * taking it from what was touched.
   */
  onActivity?: () => void;
  /**
   * The table is the screen in front (false while the settings or "חסומים" are pushed over it): what others change
   * is announced only then (heard later as the table is drawn again), and the public notice's 15 s count only then
   * (D203).
   */
  focused?: boolean;
  /** Phase B, the owner of a public room: "עדיין כאן?" waits for an answer (`deadline` in server ms). */
  idleCheck?: { deadline: number; seq: number } | null;
  /** "אני כאן". */
  onStillHere?: () => void;
  /** Phase B, the owner: a note said once (the room turned private, and why). */
  ownerNote?: { kind: 'notice' | 'reset'; notice?: string; reset?: string; seq: number } | null;
  /** The note was said. */
  onOwnerNoteSeen?: () => void;
  /** "הפוך לפרטי" on the public notice (DEC-21). */
  onMakePrivate?: () => void;
  /** The level "ציבורי" needs (the reset note's "צריך רמה ⁦3⁩"). */
  publicLevel?: number;
  clock?: Clock;
  testID?: string;
}

/**
 * The room's screen, "שולחן המשחק" (rooms spec 17.5 [R70–R75]): the header ("יציאה", "החדר של Dana", the
 * owner's settings), the room's sign or the bar in its row, the table, the line and the one gold button. It only
 * draws the room store's view (tableModel.ts) and says what was tapped; the route talks to the store.
 */
export function RoomTableScreen({
  view,
  connection,
  gameFailed,
  refused,
  closed,
  onSend,
  onLeave,
  onShare,
  onCopy,
  onSettings,
  onBlock,
  onReport,
  onClosedAction,
  toast,
  backLeaves = false,
  onActivity,
  focused = true,
  idleCheck = null,
  onStillHere,
  ownerNote = null,
  onOwnerNoteSeen,
  onMakePrivate,
  publicLevel,
  clock = systemClock,
  testID = 'room-table',
}: RoomTableScreenProps) {
  const { t } = useTranslation('rooms');
  const reduce = useReduceMotion();
  const { top, bottom } = useSafeAreaInsets();

  // The last room drawn: the table stays (dimmed) under the closed dialog, which needs to know who I was there.
  const [lastView, setLastView] = useState<RoomView | null>(view);
  if (view !== null && view !== lastView) setLastView(view);
  const shown = view ?? (closed ? lastView : null);

  // The count, the running game's clock and "עדיין כאן?" tick; nothing else does.
  const ticking = shown?.phase === 'starting' || shown?.phase === 'playing' || idleCheck !== null;
  const phoneNow = useNow(ticking && shown?.game?.startsAt != null ? 100 : 1_000, {
    enabled: ticking,
    clock,
  });
  const serverNow = (ticking ? clock.now() : phoneNow) + (shown?.clockOffsetMs ?? 0);

  // "לא הצלחנו להתחיל את המשחק. נסה שוב." for a few seconds after each gameFailed.
  const [failedSeen, setFailedSeen] = useState(gameFailed);
  const failedShown = gameFailed !== failedSeen;
  useEffect(() => {
    if (!failedShown) return;
    const timer = setTimeout(() => setFailedSeen(gameFailed), ROOMS_UI.table.gameFailedMs);
    return () => clearTimeout(timer);
  }, [failedShown, gameFailed]);

  // A refused command: said once.
  const seenRefused = useRef(refused?.seq ?? 0);
  useEffect(() => {
    if (!refused || refused.seq === seenRefused.current) return;
    seenRefused.current = refused.seq;
    const message = refusalText(t, refused.reason);
    if (message) toast(message);
  }, [refused, t, toast]);

  // "החדר שלך פתוח לציבור" (DEC-21 [R42]): once per entry of mine into a public room, until closed or
  // ROOMS_UI.publicNoticeMs on the table (D203: not while the settings cover it; each return starts it again);
  // heard as it comes (the bar is a live region).
  const ownPublic = shown?.isOwner === true && shown.visibility === 'public' ? shown.roomId : null;
  // The room this screen gave its notice for (one per entry), and whether it is still up.
  const [noticeFor, setNoticeFor] = useState<string | null>(null);
  const [noticeOn, setNoticeOn] = useState(false);
  if (ownPublic !== null && ownPublic !== noticeFor) {
    setNoticeFor(ownPublic);
    setNoticeOn(true);
  }
  const publicShown = noticeOn && ownPublic !== null;
  const setPublicShown = setNoticeOn;
  useEffect(() => {
    const ms = publicNoticeTimerOf({ shown: noticeOn, focused, ms: ROOMS_UI.publicNoticeMs });
    if (ms === null) return;
    const timer = setTimeout(() => setNoticeOn(false), ms);
    return () => clearTimeout(timer);
  }, [noticeOn, focused]);

  const input = {
    view: shown,
    connection: closed ? 'ok' : connection,
    serverNow,
    gameFailed: failedShown,
    publicNotice: publicShown,
  };
  const header = headerOf(t, shown);
  const banner = closed ? null : bannerOf(t, input);
  const seats = seatsOf(input);
  const center = centerOf(input);
  const gold = goldButtonOf(t, input);
  const faded = connection !== 'ok' || closed !== null;
  // During the count nothing but the table's own beat: no settings (the gear, the owner's tag) either (17.5).
  const still = faded || shown?.phase === 'starting';

  // A screen reader hears what others change at the table: "Dana: מוכן", the lock (tableModel announcementsOf).
  const heard = useRef<RoomView | null>(view);
  useEffect(() => {
    const prev = heard.current;
    heard.current = view;
    // Behind the settings or "חסומים": the picture is kept, nothing said (coming back announces nothing old).
    if (!focused) return;
    for (const line of announcementsOf(t, prev, view)) AccessibilityInfo.announceForAccessibility(line);
  }, [view, t, focused]);

  // The count's beats (3, 2, 1, GO), each once.
  const step = center.kind === 'countdown' ? String(center.step) : null;
  const beat = useRef<string | null>(null);
  useEffect(() => {
    if (step === null || step === beat.current) return;
    beat.current = step;
    cue(step === 'go' ? 'go' : 'countdownBeat');
  }, [step]);

  // The area the table has (17.5 "מסך נמוך").
  const [area, setArea] = useState({ width: 0, height: 0 });
  const onArea = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width !== area.width || height !== area.height) setArea({ width, height });
  };

  // The sheets and the questions.
  const [target, setTarget] = useState<MemberSeat | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [question, setQuestion] = useState<{ kind: 'kick' | 'ban'; member: RoomMemberView } | null>(null);
  const [questionOpen, setQuestionOpen] = useState(false);
  const [gameOpen, setGameOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const leaveQuestion = leaveQuestionOf(t, view);
  const pendingAction = useRef<PlayerAction | null>(null);
  // A way out of the screen from a dialog runs once the dialog has left it, never as it closes (afterExit.ts).
  const leaveExit = useAfterExit();
  const closedExit = useAfterExit();
  /** The closed note whose dialog was answered (its seq): it closes, and its answer waits for its exit. */
  const [answered, setAnswered] = useState<number | null>(null);

  // Whoever the sheet is about, as the room has them now (gone: the sheet closes). The phone out, or reconnecting:
  // every sheet and question closes.
  const targetMember =
    target && shown ? (shown.members.find((m) => m.id === target.member.id) ?? null) : null;
  const sheetShown = sheetOpen && targetMember !== null && !faded;

  const runAction = (action: PlayerAction, member: RoomMemberView) => {
    const who = { id: member.id, name: member.name };
    if (action === 'kick' || action === 'ban') {
      setQuestion({ kind: action, member });
      setQuestionOpen(true);
    } else if (action === 'block') onBlock(who);
    else onReport(who);
  };

  const share = () => {
    const code = shown?.code;
    if (code) onShare(code);
  };

  const pressGold = () => {
    const action = gold.button?.action;
    if (!action) return;
    if (action === 'share') share();
    else if (action === 'unlock') onSend({ type: 'setLocked', locked: false });
    else if (action === 'start') onSend({ type: 'start' });
    else onSend({ type: 'setReady', ready: action === 'ready' });
  };

  const leave = () => {
    if (leaveQuestion && !closed) setLeaveOpen(true);
    else onLeave();
  };

  // Android's back: "יציאה", asked first like the button (a dialog open takes the back for itself).
  useEffect(() => {
    if (!backLeaves || closed) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => sub.remove();
  });

  const titleFit = useTitleFit();
  const plate = shown ? plateOf(shown) : null;
  const kickQuestion = question ? kickQuestionOf(t, question.kind, question.member.name) : null;
  const closedDialog =
    closed &&
    closedDialogOf(t, closed.reason, {
      wasOwner: lastView?.isOwner ?? false,
      hadCode: lastView?.code !== undefined,
    });
  const answer = (action: 'myRoom' | 'home') => {
    if (!closed || answered === closed.seq) return;
    setAnswered(closed.seq);
    closedExit.after(() => onClosedAction(action));
  };

  return (
    <View
      style={[styles.root, { paddingTop: top }]}
      onStartShouldSetResponderCapture={() => {
        onActivity?.();
        return false;
      }}
      testID={testID}
    >
      <View style={styles.header}>
        <Button variant="ghost" icon="logout" label={t('table.leave')} onPress={leave} testID="room-leave" />
        <View style={styles.titles} onLayout={titleFit.onBox} testID="room-titles">
          {header.title ? (
            <Text
              accessibilityRole="header"
              // The name alone still reads as the whole title.
              accessibilityLabel={header.title}
              style={[styles.title, titleFit.style]}
              numberOfLines={1}
              // Until both widths are known; then the size is computed (titleFitOf: Android has no floor).
              adjustsFontSizeToFit={titleFit.style === null}
              minimumFontScale={T.titleMinFontScale}
              ellipsizeMode="middle"
              testID="room-title"
            >
              {titleFit.form === 'name' && header.name ? header.name : header.title}
            </Text>
          ) : null}
          {header.title ? (
            // The title and the name alone at full size, unseen and never read out: the widths the fit is taken from.
            <View
              style={styles.titleMeasure}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {/* One line each by its room alone (MEASURE_WIDTH): no numberOfLines, so nothing cuts them. */}
              <Text style={styles.title} onLayout={titleFit.onTitle} testID="room-title-measure">
                {header.title}
              </Text>
              {header.name ? (
                <Text style={styles.title} onLayout={titleFit.onName} testID="room-title-name-measure">
                  {header.name}
                </Text>
              ) : null}
            </View>
          ) : null}
          {header.subtitle ? (
            // "בשביל הכיף · ⁦3⁩ מתוך ⁦4⁩ בחדר": the tagline is the part a narrow line cuts; the count stays whole.
            <View
              style={styles.subtitleRow}
              accessible
              accessibilityLabel={header.subtitleLabel ?? header.subtitle}
              testID="room-subtitle-row"
            >
              {header.tagline ? (
                <>
                  <Text style={[styles.subtitle, styles.tagline]} numberOfLines={1} testID="room-tagline">
                    {header.tagline}
                  </Text>
                  <Text style={styles.subtitle}>{t('table.subtitleSep')}</Text>
                </>
              ) : null}
              <Text style={[styles.subtitle, styles.count]} numberOfLines={1} testID="room-subtitle">
                {header.subtitle}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.headerEnd}>
          {header.settings ? (
            <IconButton
              icon="settings"
              iconSize="header"
              plain
              accessibilityLabel={t('table.settings')}
              onPress={onSettings}
              disabled={still}
              testID="room-settings"
            />
          ) : null}
        </View>
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        bounces={false}
        testID={`${testID}-scroll`}
      >
        <View style={styles.signRow}>
          {banner ? (
            <RoomBanner
              banner={banner}
              reduce={reduce}
              onAction={() => {
                setPublicShown(false);
                onMakePrivate?.();
              }}
              onClose={() => setPublicShown(false)}
            />
          ) : plate ? (
            <RoomPlate
              plate={plate}
              onBadge={onSettings}
              badgeDisabled={still}
              onCopy={() => plate.rawCode && onCopy(plate.rawCode)}
              onShare={share}
            />
          ) : null}
        </View>
        <View style={styles.tableArea} onLayout={onArea} testID="room-table-box">
          {area.width > 0 ? (
            <RoomTable
              width={area.width}
              height={area.height}
              seats={seats}
              center={center}
              rimLit={rimLitOf(shown)}
              faded={faded}
              reduce={reduce}
              onSeat={(seat) => {
                setTarget(seat);
                setSheetOpen(true);
              }}
              onInvite={share}
              onCard={() => setGameOpen(true)}
            />
          ) : null}
        </View>
        <View style={[styles.bottom, { paddingBottom: bottom + ROOM_SIZE.buttonRoomBelow }]}>
          <RoomGoldButton button={gold.button} hint={gold.hint} onPress={pressGold} />
        </View>
      </ScrollView>

      {shown ? (
        <PlayerSheet
          visible={sheetShown}
          model={targetMember ? playerSheetOf(t, shown, targetMember) : null}
          avatarId={targetMember?.avatarId ?? null}
          colorIndex={target?.colorIndex ?? 1}
          onAction={(action) => {
            pendingAction.current = action;
            setSheetOpen(false);
          }}
          onClose={() => {
            pendingAction.current = null;
            setSheetOpen(false);
          }}
          onExited={() => {
            const action = pendingAction.current;
            pendingAction.current = null;
            if (action && targetMember) runAction(action, targetMember);
          }}
        />
      ) : null}
      {shown?.isOwner ? (
        <GameSheet
          visible={gameOpen && !faded}
          gameType={shown.gameType}
          sitOut={shown.sitOut ?? false}
          onGameType={(gameType) => onSend({ type: 'setGameType', gameType })}
          onSitOut={(sitOut) => onSend({ type: 'setSitOut', sitOut })}
          onClose={() => setGameOpen(false)}
        />
      ) : null}
      {kickQuestion ? (
        <ConfirmModal
          visible={questionOpen && !faded}
          tone="danger"
          placement="center"
          icon={question?.kind === 'ban' ? 'block' : 'logout'}
          title={kickQuestion.title}
          body={kickQuestion.body}
          confirmLabel={kickQuestion.confirm}
          cancelLabel={kickQuestion.cancel}
          onConfirm={() => {
            if (question) onSend({ type: 'kick', playerId: question.member.id, kind: question.kind });
            setQuestionOpen(false);
          }}
          onCancel={() => setQuestionOpen(false)}
          testID={`room-${question?.kind ?? 'kick'}-question`}
        />
      ) : null}
      {leaveQuestion ? (
        <ConfirmModal
          visible={leaveOpen}
          tone="danger"
          placement="center"
          icon="logout"
          title={leaveQuestion.title}
          confirmLabel={leaveQuestion.confirm}
          cancelLabel={leaveQuestion.cancel}
          onConfirm={() => {
            if (leaveExit.waiting()) return;
            setLeaveOpen(false);
            leaveExit.after(onLeave);
          }}
          onCancel={() => setLeaveOpen(false)}
          onExited={leaveExit.onExited}
          testID="room-leave-question"
        />
      ) : null}
      {shown?.isOwner && idleCheck ? (
        <ConfirmModal
          visible={!closed && !faded}
          placement="center"
          icon="history"
          title={t('table.idle.title')}
          body={t('table.idle.body', { count: idleSecondsLeft(idleCheck.deadline, serverNow) })}
          confirmLabel={t('table.idle.here')}
          notice
          onConfirm={() => onStillHere?.()}
          onCancel={() => onStillHere?.()}
          testID="room-idle-check"
        />
      ) : null}
      {ownerNote && !closed ? (
        <ConfirmModal
          visible
          placement="center"
          icon="lock"
          notice
          {...ownerNoteOf(t, { ...ownerNote, level: publicLevel })}
          confirmLabel={t('table.reset.ok')}
          onConfirm={() => onOwnerNoteSeen?.()}
          onCancel={() => onOwnerNoteSeen?.()}
          testID={`room-owner-note-${ownerNote.kind}`}
        />
      ) : null}
      {closedDialog ? (
        <ConfirmModal
          visible={answered !== closed?.seq}
          placement="center"
          icon="door"
          title={closedDialog.title}
          body={closedDialog.line ?? undefined}
          confirmLabel={t(closedDialog.primary === 'myRoom' ? 'table.closed.myRoom' : 'table.closed.home')}
          cancelLabel={closedDialog.secondary ? t('table.closed.home') : undefined}
          notice={closedDialog.secondary === null}
          onConfirm={() => answer(closedDialog.primary)}
          onCancel={() => answer('home')}
          onExited={closedExit.onExited}
          testID={`room-closed-${closed?.reason}`}
        />
      ) : null}
    </View>
  );
}

const T = ROOMS_UI.table;

/** Where the unseen copy of the title lays out: wide enough for any title on one line, drawn far above the screen. */
const MEASURE_WIDTH = 4000;
const OFFSCREEN = 10000;

/**
 * The header's title (titleFitOf): the whole title shrunk to fit down to its floor; past that the owner's name
 * alone, shrunk the same way, and only then cut in the middle. Its box's width and the widths of the title and of
 * the name at full size, as laid out. Null style until the box and the title are known (the first frame).
 */
function useTitleFit() {
  const [box, setBox] = useState(0);
  const [title, setTitle] = useState(0);
  const [name, setName] = useState(0);
  const fit = titleFitOf({ box, full: title, name }, T.titleMinFontScale);
  const full = styles.title;
  const style: TextStyle | null =
    box > 0 && title > 0
      ? {
          fontSize: (full.fontSize ?? 0) * fit.scale,
          ...(full.lineHeight !== undefined && { lineHeight: full.lineHeight * fit.scale }),
        }
      : null;
  return {
    style,
    form: fit.form,
    onBox: (e: LayoutChangeEvent) => setBox(e.nativeEvent.layout.width),
    onTitle: (e: LayoutChangeEvent) => setTitle(e.nativeEvent.layout.width),
    onName: (e: LayoutChangeEvent) => setName(e.nativeEvent.layout.width),
  };
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    height: T.headerHeight,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space[4],
    gap: space[2],
  },
  // Shrunk first, then the name alone, then cut in the middle, so the owner's name stays (T10, titleFitOf).
  titles: { flex: 1, minWidth: 0, alignItems: 'center' },
  title: { ...text('sheetTitle'), color: color.text },
  titleMeasure: {
    position: 'absolute',
    top: 0,
    start: 0,
    width: MEASURE_WIDTH,
    flexDirection: 'row',
    opacity: 0,
    transform: [{ translateY: -OFFSCREEN }],
  },
  subtitleRow: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%' },
  subtitle: { ...text('micro'), color: color.textMuted },
  tagline: { flexShrink: 1 },
  count: { flexShrink: 0 },
  headerEnd: { minWidth: T.headerHeight, alignItems: 'flex-end' },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  signRow: { height: T.plateHeight, marginHorizontal: space[8] },
  tableArea: { flex: 1, minHeight: T.minHeight },
  bottom: { paddingHorizontal: space[8], paddingTop: space[4] },
});
