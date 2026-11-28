import { isOldRoomCode, type RoomsProblem, roomCodeOf } from '@sudoku-fight/protocol';
import { type Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { needsNewName } from '../../src/api/me';
import { useAuth } from '../../src/auth/authStore';
import { useAfterExit } from '../../src/components/ui/afterExit';
import { Spinner } from '../../src/components/ui/Spinner';
import { StateView } from '../../src/components/ui/StateView';
import { Text } from '../../src/components/ui/Text';
import { useToast } from '../../src/components/ui/toastStore';
import { OLD_LINK_PATH } from '../../src/config/links';
import { JOIN_CODE_ROUTE, ROOM_TABLE_ROUTE } from '../../src/config/rooms';
import {
  failureText,
  InRoomDialog,
  inRoomQuestionOf,
  type InRoomQuestion,
  isRetryable,
} from '../../src/screens/rooms';
import { useRoomStore } from '../../src/state/roomStore';
import { color, size, space, text, tokens } from '../../src/theme';

type Phase =
  | { kind: 'entering' }
  | { kind: 'asking'; question: InRoomQuestion }
  | { kind: 'failed'; problem: RoomsProblem };

/**
 * /room/[code]: straight into a room by its code [D88 א] (a room link: app/+native-intent.tsx when the app
 * starts from one; auth/InviteLinkPrompt.tsx once whatever was under way is answered for and gone, §6.6). The
 * entry is the room store's (POST /v1/rooms/code/join, `via: link`); in, the table replaces this screen. `?leave=1`:
 * the player already agreed to leave the room this phone is in (InviteLinkPrompt's "לעבור לחדר?"), so it goes in
 * with leaveRoom. Otherwise an `inRoom` answer asks here first (9.7).
 *
 * - The entry waits for the sign-in to be restored (a link that starts the app mounts this screen under the
 *   Splash, before the auth store knows the player): only a ready player goes in. Signed out, mid-registration or
 *   before a new name, the auth gate takes the invite through the sign-in and brings the player back here.
 * - A code of before the permanent room (six digits): "הצטרף עם קוד" with its own line, no call (3.5). Not a code
 *   at all: "הקישור לא תקין", Home.
 * - Leaving the screen before the server answered calls the entry off (roomStore.cancel()).
 * - A refusal is said here, in the words of 8.6, with "נסה שוב" when trying again can help, "הצטרף עם קוד" and
 *   "לבית".
 * - The question's answers run once it has left the screen, never as it closes (components/ui/afterExit.ts).
 */
export default function RoomByCodeRoute() {
  const { t } = useTranslation('rooms');
  const { t: tf } = useTranslation('friends');
  const { top, bottom } = useSafeAreaInsets();
  const params = useLocalSearchParams<{ code?: string; leave?: string }>();
  const raw = typeof params.code === 'string' ? params.code : '';
  const code = roomCodeOf(raw);
  const ready = useAuth((s) => s.status === 'ready' && !needsNewName(s.me));
  const [phase, setPhase] = useState<Phase>({ kind: 'entering' });
  const [asking, setAsking] = useState(false);
  const focused = useRef(true);
  const askExit = useAfterExit();

  /** In (the phase is already "entering": the caller set it, or the screen opened so). */
  const enter = useCallback(
    (c: string, leaveRoom: boolean) => {
      void useRoomStore
        .getState()
        .joinByCode(c, { via: 'link', ...(leaveRoom && { leaveRoom: true }) })
        .then((out) => {
          if (!focused.current) return;
          if (out.ok) {
            router.replace(ROOM_TABLE_ROUTE as Href);
            return;
          }
          if (out.problem.code === 'inRoom') {
            setPhase({ kind: 'asking', question: inRoomQuestionOf(t, out.problem, 'room') });
            setAsking(true);
            return;
          }
          setPhase({ kind: 'failed', problem: out.problem });
        });
    },
    [t],
  );

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
        if (useRoomStore.getState().entering !== null) useRoomStore.getState().cancel();
      };
    }, []),
  );

  // In at once, as the screen opens ("נכנס לחדר…"), once the sign-in is restored.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    if (!code) {
      started.current = true;
      if (isOldRoomCode(raw)) router.replace(OLD_LINK_PATH as Href);
      else {
        useToast.getState().show({ variant: 'warning', message: tf('link.badCode') });
        router.replace('/');
      }
      return;
    }
    if (!ready) return;
    started.current = true;
    enter(code, params.leave === '1');
  }, [code, enter, params.leave, raw, ready, tf]);

  const home = () => router.dismissTo('/');
  const withCode = () =>
    router.replace({ pathname: JOIN_CODE_ROUTE, params: code ? { code } : {} } as unknown as Href);

  if (phase.kind === 'failed') {
    const retryable = isRetryable(phase.problem.code);
    return (
      <View style={[styles.screen, { paddingTop: top, paddingBottom: bottom }]} testID="room-entry-failed">
        <StateView
          icon="alert"
          tone="danger"
          title={t('entry.failedTitle')}
          body={failureText(t, phase.problem)}
          actions={[
            ...(retryable && code
              ? [
                  {
                    label: t('entry.retry'),
                    onPress: () => {
                      setPhase({ kind: 'entering' });
                      enter(code, false);
                    },
                    variant: 'primary' as const,
                    testID: 'room-entry-retry',
                  },
                ]
              : []),
            { label: t('entry.joinWithCode'), onPress: withCode, testID: 'room-entry-code' },
            { label: t('entry.home'), onPress: home, variant: 'ghost' as const, testID: 'room-entry-home' },
          ]}
          style={styles.state}
          testID="room-entry-state"
        />
      </View>
    );
  }
  return (
    <View style={[styles.screen, { paddingTop: top, paddingBottom: bottom }]} testID="room-entering">
      <View style={styles.center} accessibilityLiveRegion="polite">
        <Spinner color={color.accent} size={size.icon.card} />
        <Text style={styles.entering}>{t('entry.entering')}</Text>
      </View>
      <InRoomDialog
        question={phase.kind === 'asking' ? phase.question : null}
        visible={asking}
        onLeave={() => {
          if (askExit.waiting()) return;
          setAsking(false);
          const again = code && phase.kind === 'asking' && !phase.question.notice ? code : null;
          askExit.after(() => {
            if (!again) return home();
            setPhase({ kind: 'entering' });
            enter(again, true);
          });
        }}
        onStay={() => {
          if (askExit.waiting()) return;
          setAsking(false);
          // Staying: back at the table of the room this phone is in, else Home (the place is another device's).
          askExit.after(() => {
            if (useRoomStore.getState().view) router.replace(ROOM_TABLE_ROUTE as Href);
            else home();
          });
        }}
        onExited={askExit.onExited}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[5] },
  entering: { ...text('rowTitle'), color: color.text },
  state: { flex: 1, paddingHorizontal: tokens.layout.gutterGame },
});
