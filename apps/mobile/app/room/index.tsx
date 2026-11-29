import { ROOM_RULES, roomCodeLink, type RoomsProblem, type RoomView } from '@sudoku-fight/protocol';
import * as Clipboard from 'expo-clipboard';
import { type Href, router, Stack, useLocalSearchParams } from 'expo-router';
import { NavigationContext, NavigationRouteContext } from 'expo-router/react-navigation';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenFocused } from '../../src/avatars/useScreenFocused';
import { useAfterExit } from '../../src/components/ui/afterExit';
import { StateView } from '../../src/components/ui/StateView';
import { useToast } from '../../src/components/ui/toastStore';
import { ROOM_SETTINGS_ROUTE } from '../../src/config/rooms';
import { httpBaseUrl } from '../../src/config/server';
import { systemClock } from '../../src/game/clock';
import { friendsRoomSceneOf } from '../../src/music/musicModel';
import { useMusicScene } from '../../src/music/musicScene';
import { goBack } from '../../src/screens/home/navigation';
import { handGoCover } from '../../src/screens/match/goHandoff';
import { warmGameLater, warmRoomGameSteps } from '../../src/screens/match/warmGame';
import { useModerationFlow } from '../../src/screens/moderation';
import { dropWhenCovered } from '../../src/screens/results/dropWhenCovered';
import {
  codeText,
  failureText,
  InRoomDialog,
  type InRoomQuestion,
  inRoomQuestionOf,
  isRetryable,
} from '../../src/screens/rooms';
import { copyRoomCode } from '../../src/screens/rooms/copyCode';
import type { GoLobby } from '../../src/screens/rooms/goModel';
import { useRoomIdle } from '../../src/screens/rooms/roomIdle';
import { RoomTableScreen } from '../../src/screens/rooms/RoomTableScreen';
import { gamePlayersOf } from '../../src/screens/rooms/tableModel';
import { track } from '../../src/services/analytics';
import { useRoomStore } from '../../src/state/roomStore';
import { tokens } from '../../src/theme';

type Entry = { kind: 'asking'; question: InRoomQuestion } | { kind: 'failed'; problem: RoomsProblem } | null;

/** The players of the game that starts, as the room's GO! frame draws them (GoCover over the game's mount). */
function goLobbyOf(view: RoomView): GoLobby {
  return {
    gameType: view.gameType,
    players: gamePlayersOf(view).map((m) => ({
      id: m.id,
      name: m.name,
      avatarId: m.avatarId,
      country: m.country,
    })),
    hostId: view.ownerId,
  };
}

/**
 * /room: the room's own screen, "שולחן המשחק" (rooms spec 17.5; phase A1 step 9), for the room the room store
 * holds (state/roomStore.ts). `?enter=mine` ("כנס לחדר" on New Game, Home's "החדר שלי"): my own room opens at
 * once as the screen does (an `inRoom` answer asks first, 9.7; a refusal is said here with "נסה שוב" and "לבית").
 *
 * - The room lives above this screen: leaving it any way but "יציאה" (the game taking its place, Home, a link)
 *   keeps the room. "יציאה" leaves it (the owner with guests is asked first, 5.3), as Android's back does.
 * - A gameTicket started the game in the game store: the players go to the game screen at GO! (or at once when
 *   the game already runs), over this screen, which leaves the history once covered; the others stay at the
 *   table and see the running game. Back at the table from the results ("חזרה לחדר").
 * - The room's music (config/music.ts): the menus' while waiting, silence for 3… 2… 1… and GO! (M15).
 * - "שתף" opens the share sheet and sends friends_invite_share {by: host | guest} (never the code).
 * - The screen is kept on, as everywhere, until the room has waited 20 minutes with nothing happening at its
 *   table (5.5 [R41], A2: screens/rooms/roomIdle.ts).
 * - Leaving changes nothing on this screen (28.11.2026: a blank screen after "למסך הבית", components/ui/afterExit.ts):
 *   a dialog's way out runs once the dialog has left the screen; from then the table keeps what it drew (the store
 *   may change under it: "יציאה" empties the room at once); and the closed note is acknowledged only once this
 *   screen is gone. Entered as "my room" (`?enter=mine`), a closed note from before is not this screen's to say:
 *   it is acknowledged here, once the screen that sent me (the results' "לחדר שלי") is gone.
 */
export default function RoomTableRoute() {
  const { t } = useTranslation('rooms');
  const { top, bottom } = useSafeAreaInsets();
  const params = useLocalSearchParams<{ enter?: string }>();
  const view = useRoomStore((s) => s.view);
  const connection = useRoomStore((s) => s.connection);
  const entering = useRoomStore((s) => s.entering);
  const closed = useRoomStore((s) => s.closed);
  const refused = useRoomStore((s) => s.refused);
  const gameFailed = useRoomStore((s) => s.gameFailed);
  const idleCheck = useRoomStore((s) => s.idleCheck);
  const ownerNote = useRoomStore((s) => s.notice);
  const focused = useScreenFocused();
  const navigation = useContext(NavigationContext);
  const routeKey = useContext(NavigationRouteContext)?.key;
  const [entry, setEntry] = useState<Entry>(null);
  const [asking, setAsking] = useState(false);
  const left = useRef(false);
  const moderation = useModerationFlow();
  const askExit = useAfterExit();

  // "כנס לחדר": my own room, once, unless I am in it already.
  const enterMine = useCallback(
    (leaveRoom: boolean) => {
      void useRoomStore
        .getState()
        .enterMine(leaveRoom ? { leaveRoom: true } : undefined)
        .then((out) => {
          if (left.current || out.ok) return;
          if (out.problem.code === 'inRoom') {
            setEntry({ kind: 'asking', question: inRoomQuestionOf(t, out.problem, 'mine') });
            setAsking(true);
            return;
          }
          if (out.problem.code === 'network' && useRoomStore.getState().view) return;
          setEntry({ kind: 'failed', problem: out.problem });
        });
    },
    [t],
  );
  const started = useRef(false);
  useEffect(() => {
    if (started.current || params.enter !== 'mine') return;
    started.current = true;
    if (!useRoomStore.getState().view?.isOwner) enterMine(false);
  }, [params.enter, enterMine]);

  // A closed note that was there before "my room" opened this screen: acknowledged now (the screen that sent me
  // here is gone in this commit), never drawn.
  const [staleClosed] = useState(() =>
    params.enter === 'mine' ? (useRoomStore.getState().closed?.seq ?? null) : null,
  );
  useEffect(() => {
    if (staleClosed !== null && useRoomStore.getState().closed?.seq === staleClosed)
      useRoomStore.getState().ackClosed();
  }, [staleClosed]);
  const shownClosed = closed && !closed.duringGame && closed.seq !== staleClosed ? closed : null;

  // What the table draws: the store's, until this screen starts to go; then what it drew (see above).
  const live = { view, connection, gameFailed, refused, closed: shownClosed };
  const [frozen, setFrozen] = useState<typeof live | null>(null);
  const table = frozen ?? live;
  // What is drawn now (the last commit's), for a way out that runs later than the tap (after a dialog's exit).
  const drawn = useRef(live);
  useEffect(() => {
    drawn.current = table;
  });
  /** Leaving: the table keeps what it draws now; and the closed note waits until this screen is gone. */
  const ackWhenGone = useRef(false);
  const startLeaving = () => {
    left.current = true;
    const now = drawn.current;
    setFrozen((was) => was ?? now);
  };
  useEffect(
    () => () => {
      if (ackWhenGone.current) useRoomStore.getState().ackClosed();
    },
    [],
  );

  // Out of the room (closed, taken out): the report sheet or the block dialog closes with the rest (the table's
  // sheets close as it dims), so no window of this screen is up when a way out is chosen.
  const closeModeration = moderation.closeAll;
  useEffect(() => {
    if (shownClosed) closeModeration();
  }, [shownClosed, closeModeration]);

  // Nothing to show any more (left, or no room and no way in): this screen goes, once it is the one shown. In a
  // room whose first roomState has not come yet (`current` set by the entry): the table shows "נכנסים".
  const inRoom = useRoomStore((s) => s.current !== null);
  const empty = !view && !inRoom && !entering && !closed && entry === null && params.enter !== 'mine';
  useEffect(() => {
    if (!empty || !focused || left.current) return;
    left.current = true;
    goBack();
  }, [empty, focused]);

  // The room's game: a new gameTicket (the store started the game) takes this phone to the game screen at GO!
  // (the count's end, or the server's `playing`), or at once into a game that already runs.
  useEffect(() => {
    let seen = useRoomStore.getState().game?.seq ?? 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = () => {
      const { game: ticket, view: v } = useRoomStore.getState();
      if (!ticket || ticket.seq === seen || !v) return;
      const startsAt = v.game?.startsAt ?? null;
      const wait = startsAt === null ? null : startsAt - (systemClock.now() + v.clockOffsetMs);
      if (v.phase !== 'playing' && (wait === null || wait > 0)) {
        if (wait !== null && timer === null)
          timer = setTimeout(() => {
            timer = null;
            check();
          }, wait);
        return;
      }
      seen = ticket.seq;
      handGoCover({ kind: 'friendsGo', lobby: goLobbyOf(v), myId: v.me, shownAt: systemClock.now() });
      router.push('/game');
      if (navigation && routeKey) void dropWhenCovered(navigation, routeKey);
    };
    const off = useRoomStore.subscribe(check);
    return () => {
      off();
      if (timer !== null) clearTimeout(timer);
    };
  }, [navigation, routeKey]);

  // 5.5 [R41] (A2): a waiting table with nothing happening for 20 minutes lets the phone sleep (roomIdle.ts).
  const idle = useRoomIdle(table.view, focused);

  // While the table waits and is in front: the first game's sounds and code, one step per idle moment, so GO! does
  // not hold on a phone that came by a link right after the launch (warmGame.ts, QA go-hold-long-on-joiner). Stops
  // at the count, and when the settings or the game cover the table.
  const warmNow = focused && table.view?.phase === 'waiting';
  useEffect(() => (warmNow ? warmGameLater(warmRoomGameSteps) : undefined), [warmNow]);

  // M15: the menus' music while waiting, silence for the count and GO! (musicModel friendsRoomSceneOf, D168).
  useMusicScene('/room', friendsRoomSceneOf(view?.phase === 'starting' ? 'countdown' : 'waiting'));

  // The count holds Android's back and the swipe; at other times back is "יציאה" (the screen handles it).
  const counting = view?.phase === 'starting';
  useEffect(() => {
    if (!counting || !focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [counting, focused]);

  const leaveRoom = () => {
    startLeaving();
    void useRoomStore.getState().leave();
    goBack();
  };
  /** "למסך הבית": Home; the closed note is acknowledged once this screen is gone (never while it goes). */
  const home = () => {
    startLeaving();
    ackWhenGone.current = true;
    router.dismissTo('/');
  };
  const share = (code: string) => {
    // friends_invite_share {by} (generation 3, its 1.0.4 name kept: D168): never the code.
    track('friends_invite_share', { by: useRoomStore.getState().view?.isOwner ? 'host' : 'guest' });
    const message = t('table.shareMessage', {
      code: codeText(code),
      link: roomCodeLink(httpBaseUrl(), code),
    });
    Share.share({ message }).catch(() =>
      useToast.getState().show({ variant: 'error', message: t('table.shareFailed') }),
    );
  };

  if (entry?.kind === 'failed') {
    const retryable = isRetryable(entry.problem.code);
    return (
      <View style={[styles.screen, { paddingTop: top, paddingBottom: bottom }]} testID="room-entry-failed">
        <StateView
          icon="alert"
          tone="danger"
          title={t('entry.failedTitle')}
          body={failureText(t, entry.problem)}
          actions={[
            ...(retryable
              ? [
                  {
                    label: t('entry.retry'),
                    onPress: () => {
                      setEntry(null);
                      enterMine(false);
                    },
                    variant: 'primary' as const,
                    testID: 'room-entry-retry',
                  },
                ]
              : []),
            { label: t('entry.home'), onPress: home, variant: 'ghost' as const, testID: 'room-entry-home' },
          ]}
          style={styles.state}
          testID="room-entry-state"
        />
      </View>
    );
  }

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <RoomTableScreen
        view={table.view}
        connection={table.connection}
        gameFailed={table.gameFailed}
        refused={table.refused}
        closed={table.closed}
        onSend={(command) => useRoomStore.getState().send(command)}
        onLeave={leaveRoom}
        onShare={share}
        onCopy={(code) => {
          // One "הקוד הועתק": Android 13+ shows its own (T1), so there only a screen reader hears ours.
          void copyRoomCode(code, t('table.copied'), {
            setString: (text) => Clipboard.setStringAsync(text),
            toast: (message) => useToast.getState().show({ variant: 'success', message }),
          }).catch(() => undefined);
        }}
        onSettings={() => router.push(ROOM_SETTINGS_ROUTE as Href)}
        onBlock={(who) => moderation.openBlock(who)}
        onReport={(who) => moderation.openReport(who)}
        onClosedAction={(action) => {
          if (action === 'home') return home();
          // "לחדר שלי": my own room, here (the table draws it entering).
          useRoomStore.getState().ackClosed();
          enterMine(false);
        }}
        toast={(message) => useToast.getState().show({ variant: 'warning', message })}
        backLeaves={focused && !counting}
        onActivity={idle.touch}
        focused={focused}
        idleCheck={idleCheck}
        onStillHere={() => {
          idle.touch();
          useRoomStore.getState().stillHere();
        }}
        ownerNote={ownerNote}
        onOwnerNoteSeen={() => useRoomStore.getState().ackNotice()}
        onMakePrivate={() => {
          void useRoomStore
            .getState()
            .updateMine({ visibility: 'private' })
            .then((out) => {
              if (!out.ok)
                useToast.getState().show({ variant: 'error', message: t('settings.public.failed') });
            });
        }}
        publicLevel={ROOM_RULES.publicLevel}
      />
      {moderation.view}
      <InRoomDialog
        question={entry?.kind === 'asking' ? entry.question : null}
        visible={asking}
        // Each answer once the question has left the screen (afterExit.ts).
        onLeave={() => {
          if (askExit.waiting()) return;
          setAsking(false);
          const notice = entry?.kind !== 'asking' || entry.question.notice;
          askExit.after(() => {
            if (notice) return home();
            setEntry(null);
            enterMine(true);
          });
        }}
        onStay={() => {
          if (askExit.waiting()) return;
          setAsking(false);
          askExit.after(() => {
            // Staying: the table of the room this phone is in, else back where I came from.
            if (useRoomStore.getState().view) return setEntry(null);
            startLeaving();
            goBack();
          });
        }}
        onExited={askExit.onExited}
      />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  state: { flex: 1, paddingHorizontal: tokens.layout.gutterGame },
});
