import { roomCodeOf } from '@sudoku-fight/protocol';
import * as Clipboard from 'expo-clipboard';
import { type Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useToast } from '../../src/components/ui/toastStore';
import { ROOM_TABLE_ROUTE } from '../../src/config/rooms';
import { goBack } from '../../src/screens/home/navigation';
import { JoinCodeScreen } from '../../src/screens/rooms';
import { useRoomStore } from '../../src/state/roomStore';

/** The clipboard's text for "הדבק"; null when there is none (or it can't be read). */
const readClipboard = async (): Promise<string | null> => {
  const text = await Clipboard.getStringAsync();
  return text || null;
};

const toast = (message: string) => useToast.getState().show({ variant: 'info', message });

/**
 * /friends/join: "הצטרף עם קוד" (rooms spec 3.2, 8.8), from "משחק חדש", a room that closed, or a link of before
 * the permanent room (`?old=1`: "הקישור הזה כבר לא פעיל", no call; `&n=`: one that came while the app ran).
 * `?code=`: prefilled (any case; the protocol's normaliser reads it). Every entry goes through the room store (state/roomStore.ts): in, the table
 * replaces this screen. Leaving the screen before the server answered calls the entry off (roomStore.cancel()):
 * a late ticket enters nothing. The list "חדרים שהייתי בהם" is read again every ROOMS_UI.listRefreshMs while this
 * screen shows and the app is in front.
 */
export default function RoomJoinRoute() {
  const { code, old, n } = useLocalSearchParams<{ code?: string; old?: string; n?: string }>();
  const [focused, setFocused] = useState(true);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
        if (useRoomStore.getState().entering !== null) useRoomStore.getState().cancel();
      };
    }, []),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => sub.remove();
  }, []);

  const store = useRoomStore.getState;
  return (
    <JoinCodeScreen
      // A link that arrives while this screen shows (`n`, config/links.ts oldLinkPathNow) starts it over: its
      // line and empty boxes, not the last refusal (M11).
      key={`${old ?? ''}|${code ?? ''}|${n ?? ''}`}
      onJoin={(c, opts) => store().joinByCode(c, opts)}
      onJoinVisited={(roomId, opts) => store().joinVisited(roomId, opts)}
      loadVisited={() => store().visited()}
      removeVisited={(roomId) => store().removeVisited(roomId)}
      onEntered={() => router.replace(ROOM_TABLE_ROUTE as Href)}
      toast={toast}
      readClipboard={readClipboard}
      onBack={goBack}
      initialCode={typeof code === 'string' ? roomCodeOf(code) : null}
      oldLink={old === '1'}
      active={focused && foreground}
    />
  );
}
