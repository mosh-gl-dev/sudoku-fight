import {
  ROOM_CODE_LENGTH,
  type RoomEntryOptions,
  type RoomsProblem,
  type RoomsResult,
  type RoomTicket,
  type VisitedRoom,
} from '@sudoku-fight/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../../components/Icon';
import { useAfterExit } from '../../components/ui/afterExit';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { Text } from '../../components/ui/Text';
import { ROOMS_UI, type RoomsUiSettings } from '../../config/rooms';
import { cue } from '../../services/feedback';
import { color, size, space, text, tokens } from '../../theme';
import { ScreenHeader } from '../home/parts';
import { CodeInput } from './CodeInput';
import { CodeKeypad } from './CodeKeypad';
import { InRoomDialog } from './InRoomDialog';
import {
  boxesOf,
  type CodeBoxes,
  deleteKey,
  EMPTY_BOXES,
  failureText,
  filledOf,
  inRoomQuestionOf,
  type InRoomQuestion,
  pasteOf,
  rejectedText,
  typedCodeOf,
  typedTextOf,
  typeKey,
  visitedTapToast,
} from './roomsModel';
import { VisitedRooms, type VisitedState } from './VisitedRooms';

type Entry = (opts: RoomEntryOptions) => Promise<RoomsResult<RoomTicket>>;

export interface JoinCodeScreenProps {
  /** POST /v1/rooms/code/join and into the room (state/roomStore.ts joinByCode). */
  onJoin: (code: string, opts: RoomEntryOptions) => Promise<RoomsResult<RoomTicket>>;
  /** A row of "חדרים שהייתי בהם": POST /v1/rooms/visited/join (roomStore joinVisited). */
  onJoinVisited: (roomId: string, opts: RoomEntryOptions) => Promise<RoomsResult<RoomTicket>>;
  /** GET /v1/rooms/visited (roomStore visited). */
  loadVisited: () => Promise<RoomsResult<VisitedRoom[]>>;
  /** DELETE /v1/rooms/visited/:roomId (roomStore removeVisited). */
  removeVisited: (roomId: string) => Promise<RoomsResult<void>>;
  /** In: the route goes on to the table. */
  onEntered: () => void;
  /** A short message over the screen (the toast store on the phone). */
  toast: (message: string) => void;
  /** The clipboard's text for "הדבק" (expo-clipboard on the phone); left out, no button. */
  readClipboard?: () => Promise<string | null>;
  onBack: () => void;
  /** A code to start from (a link's): the boxes come filled. */
  initialCode?: string | null;
  /** Opened by a link of before the permanent room (3.5): its own line, no call. */
  oldLink?: boolean;
  /** The screen shows and the app is in front: the list is read again every listRefreshMs. */
  active?: boolean;
  settings?: Pick<
    RoomsUiSettings,
    'codeKeypad' | 'autoJoin' | 'listRefreshMs' | 'messageLineHeight' | 'keypadKeyHeight' | 'keypadGap'
  >;
}

type Message = { text: string; tone: 'error' | 'warning' } | null;

/**
 * "הצטרף עם קוד" (rooms spec 3.2, 8.8; phase A1), top to bottom on one screen with no modes: the message line
 * (a fixed 36 dp, so a refusal moves nothing), the six boxes, "הדבק" ("קוד, קישור או הודעה שלמה"), "חדרים שהייתי
 * בהם" (as many rows as fit, up to three), and the code keypad, always left to right. The phone's keyboard never
 * opens (ROOMS_UI.codeKeypad 'system' brings it back: one hidden field, the look-alikes read, a refused character
 * named in the message line).
 *
 * - Once the sixth symbol is in, the entry starts by itself (ROOMS_UI.autoJoin; "כנס לחדר" does it too).
 * - An old six-digit code, typed or pasted, and an old link: their own line, with no call to the server.
 * - A refusal (8.6) in the message line, in words and with an icon; the boxes red. A full or closed row: a Toast;
 *   a row that closed or filled since the list was read: the same words as for a code, and the list again.
 * - `inRoom` (9.7): the question first ("לעבור לחדר של Dana?"); the answer goes in again with leaveRoom, once the
 *   question has left the screen (its success replaces this screen: components/ui/afterExit.ts).
 * - The list is read when the screen opens and every listRefreshMs while it shows; a removal is at once, with
 *   "החדר הוסר מהרשימה".
 */
export function JoinCodeScreen({
  onJoin,
  onJoinVisited,
  loadVisited,
  removeVisited,
  onEntered,
  toast,
  readClipboard,
  onBack,
  initialCode = null,
  oldLink = false,
  active = true,
  settings = ROOMS_UI,
}: JoinCodeScreenProps) {
  const { t } = useTranslation('rooms');
  const { top, bottom } = useSafeAreaInsets();
  const [boxes, setBoxes] = useState<CodeBoxes>(() => (initialCode ? boxesOf(initialCode) : EMPTY_BOXES));
  const [message, setMessage] = useState<Message>(
    oldLink ? { text: t('join.oldLink'), tone: 'warning' } : null,
  );
  const [red, setRed] = useState(false);
  const [joining, setJoining] = useState(false);
  const [visited, setVisited] = useState<VisitedState>({ kind: 'loading' });
  const [question, setQuestion] = useState<{ model: InRoomQuestion; retry: Entry } | null>(null);
  const [asking, setAsking] = useState(false);
  const askExit = useAfterExit();
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  // -- the list ---------------------------------------------------------------------------------------

  /** Reads the list; `quiet`: a refresh that keeps what is shown when it fails. */
  const reload = useCallback(
    (quiet: boolean) => {
      void loadVisited()
        .catch((): RoomsResult<VisitedRoom[]> => ({ ok: false, problem: { code: 'internal' } }))
        .then((out) => {
          if (!mounted.current) return;
          if (out.ok) setVisited({ kind: 'rooms', rooms: out.value });
          else if (!quiet) setVisited((v) => (v.kind === 'rooms' ? v : { kind: 'error' }));
        });
    },
    [loadVisited],
  );

  useEffect(() => reload(false), [reload]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => reload(true), settings.listRefreshMs);
    return () => clearInterval(timer);
  }, [active, reload, settings.listRefreshMs]);

  // -- entering -----------------------------------------------------------------------------------------

  const refused = useCallback(
    (problem: RoomsProblem, entry: Entry, fromList: boolean) => {
      if (problem.code === 'inRoom') {
        setQuestion({ model: inRoomQuestionOf(t, problem, 'room'), retry: entry });
        setAsking(true);
        return;
      }
      cue('formError');
      setMessage({ text: failureText(t, problem), tone: 'error' });
      setRed(!fromList);
      // A row that closed or filled since the list was read: the list again (8.8).
      if (fromList || problem.code === 'notOpen' || problem.code === 'roomFull') reload(true);
    },
    [reload, t],
  );

  const run = useCallback(
    (entry: Entry, opts: RoomEntryOptions, fromList: boolean) => {
      if (busy.current) return;
      busy.current = true;
      setJoining(true);
      setRed(false);
      cue('primaryPress');
      void entry(opts)
        .catch((): RoomsResult<RoomTicket> => ({ ok: false, problem: { code: 'internal' } }))
        .then((out) => {
          busy.current = false;
          if (!mounted.current) return;
          setJoining(false);
          if (out.ok) {
            setMessage(null);
            onEntered();
            return;
          }
          refused(out.problem, entry, fromList);
        });
    },
    [onEntered, refused],
  );

  /** The six boxes, once filled: in, or why not (an old code, no code at all: no call). */
  const submit = useCallback(
    (next: CodeBoxes) => {
      const typed = typedCodeOf(next);
      if (typed.kind === 'incomplete') return;
      if (typed.kind === 'oldCode') {
        cue('formError');
        setRed(true);
        setMessage({ text: t('join.oldCode'), tone: 'error' });
        return;
      }
      if (typed.kind === 'invalid') {
        cue('formError');
        setRed(true);
        setMessage({ text: t('errors.badRequest'), tone: 'error' });
        return;
      }
      run((opts) => onJoin(typed.code, opts), {}, false);
    },
    [onJoin, run, t],
  );

  // A link's code: in at once (the boxes come filled).
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !initialCode || !settings.autoJoin) return;
    started.current = true;
    submit(boxesOf(initialCode));
  }, [initialCode, settings.autoJoin, submit]);

  /** The boxes changed: the old line goes, and a whole code goes in (autoJoin). */
  const change = (next: CodeBoxes, keepMessage: Message = null) => {
    setBoxes(next);
    setRed(false);
    setMessage(keepMessage);
    if (settings.autoJoin && filledOf(next) !== null) submit(next);
  };

  const paste = () => {
    if (!readClipboard) return;
    void readClipboard()
      .catch(() => null)
      .then((clip) => {
        if (!mounted.current) return;
        const read = pasteOf(clip);
        if (read.kind === 'code') change(read.boxes);
        else if (read.kind === 'oldCode') {
          cue('formError');
          setBoxes(EMPTY_BOXES);
          setRed(true);
          setMessage({ text: t('join.oldCode'), tone: 'error' });
        } else setMessage({ text: t('join.pasteNone'), tone: 'warning' });
      });
  };

  const systemText = (typed: string) => {
    const read = typedTextOf(boxes, typed);
    if (read.oldCode) {
      cue('formError');
      setBoxes(EMPTY_BOXES);
      setRed(true);
      setMessage({ text: t('join.oldCode'), tone: 'error' });
      return;
    }
    if (read.missed) {
      setMessage({ text: t('join.pasteNone'), tone: 'warning' });
      return;
    }
    change(read.boxes, read.rejected ? { text: rejectedText(t), tone: 'warning' } : null);
  };

  const pick = (room: VisitedRoom) => {
    const said = visitedTapToast(t, room.state);
    if (said) {
      toast(said);
      return;
    }
    run((opts) => onJoinVisited(room.roomId, opts), {}, true);
  };

  const remove = (room: VisitedRoom) => {
    setVisited((v) =>
      v.kind === 'rooms' ? { kind: 'rooms', rooms: v.rooms.filter((r) => r.roomId !== room.roomId) } : v,
    );
    void removeVisited(room.roomId)
      .catch((): RoomsResult<void> => ({ ok: false, problem: { code: 'internal' } }))
      .then((out) => {
        if (!mounted.current) return;
        if (out.ok) toast(t('visited.removed'));
        else {
          toast(t('visited.removeFailed'));
          reload(true);
        }
      });
  };

  const hasList =
    visited.kind === 'rooms'
      ? visited.rooms.length > 0
      : visited.kind === 'loading' || visited.kind === 'error';
  const full = filledOf(boxes) !== null;
  const system = settings.codeKeypad === 'system';

  const pasteRow = readClipboard ? (
    <View style={styles.pasteRow}>
      <Button
        label={t('join.paste')}
        onPress={paste}
        variant="secondary"
        size="sm"
        disabled={joining}
        testID="join-paste"
      />
      <Text style={styles.pasteHint}>{t('join.pasteHint')}</Text>
      {full && !joining && (!settings.autoJoin || message !== null) ? (
        <Button label={t('join.submit')} onPress={() => submit(boxes)} size="sm" testID="join-submit" />
      ) : null}
    </View>
  ) : null;

  return (
    <View style={[styles.screen, { paddingTop: top, paddingBottom: bottom + space[4] }]} testID="room-join">
      <ScreenHeader title={t('join.title')} onBack={onBack} style={styles.gutter} />
      <View style={[styles.gutter, styles.body]}>
        <Text style={styles.prompt}>{t('join.prompt', { count: ROOM_CODE_LENGTH })}</Text>
        <View
          style={[styles.message, { height: settings.messageLineHeight }]}
          accessibilityLiveRegion="polite"
          testID="join-message"
        >
          {joining ? (
            <>
              <Spinner color={color.accent} size={size.icon.inline} />
              <Text style={styles.messageText}>{t('join.joining')}</Text>
            </>
          ) : message ? (
            <>
              <Icon
                name={message.tone === 'error' ? 'alert' : 'warning'}
                size={size.icon.inline}
                color={message.tone === 'error' ? color.danger : color.warning}
              />
              <Text
                style={[styles.messageText, message.tone === 'error' ? styles.errorText : styles.warningText]}
                numberOfLines={2}
                testID="join-message-text"
              >
                {message.text}
              </Text>
            </>
          ) : null}
        </View>
        <CodeInput
          boxes={boxes}
          error={red}
          disabled={joining}
          onSystemText={system ? systemText : undefined}
          autoFocus={system && !initialCode}
          testID="room-code"
        />
        {hasList ? pasteRow : <Text style={styles.hint}>{t('join.hint')}</Text>}
        <View style={styles.middle}>
          {hasList ? (
            <VisitedRooms
              state={visited}
              onPick={pick}
              onRemove={remove}
              onRetry={() => {
                setVisited({ kind: 'loading' });
                reload(false);
              }}
              disabled={joining}
            />
          ) : null}
        </View>
        {hasList ? null : pasteRow}
        {system ? null : (
          <CodeKeypad
            onKey={(symbol) => change(typeKey(boxes, symbol))}
            onDelete={() => change(deleteKey(boxes))}
            disabled={joining}
            settings={settings}
          />
        )}
      </View>
      <InRoomDialog
        question={question?.model ?? null}
        visible={asking}
        // The entry again once the question has left the screen: its success replaces this screen
        // (components/ui/afterExit.ts: never under a closing dialog).
        onLeave={() => {
          if (askExit.waiting()) return;
          setAsking(false);
          const retry = question?.retry;
          const again = retry && !question?.model.notice ? retry : null;
          askExit.after(() => {
            if (again) run(again, { leaveRoom: true }, false);
          });
        }}
        onStay={() => {
          if (askExit.waiting()) return;
          setAsking(false);
        }}
        onExited={() => {
          askExit.onExited();
          setQuestion(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  gutter: { paddingHorizontal: tokens.layout.gutterGame },
  body: { flex: 1, gap: space[5] },
  prompt: { ...text('rowTitle'), color: color.text, textAlign: 'center', marginTop: space[4] },
  message: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[3] },
  messageText: { ...text('body'), color: color.text, flexShrink: 1, textAlign: 'center' },
  errorText: { color: color.danger },
  warningText: { color: color.warning },
  hint: { ...text('caption'), color: color.textMuted, textAlign: 'center' },
  pasteRow: { flexDirection: 'row', alignItems: 'center', gap: space[5] },
  pasteHint: { ...text('caption'), color: color.textMuted, flex: 1 },
  middle: { flex: 1, minHeight: 0 },
});
