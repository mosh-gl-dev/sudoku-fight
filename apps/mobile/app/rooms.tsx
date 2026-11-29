import { type Href, router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';

import type { IconName } from '../src/components/Icon';
import { useToast } from '../src/components/ui/toastStore';
import { JOIN_CODE_ROUTE, MY_ROOM_ROUTE, ROOM_SETTINGS_ROUTE, ROOM_TABLE_ROUTE } from '../src/config/rooms';
import { useConnectivityWatch } from '../src/net/connectivity';
import { goToTab } from '../src/screens/home';
import { RoomsTabScreen } from '../src/screens/rooms/tab/RoomsTabScreen';
import { tabEntries } from '../src/screens/rooms/tab/tabEntries';
import { useRoomStore } from '../src/state/roomStore';
import { useRoomsPublic } from '../src/state/serverFeatures';

/**
 * /rooms: the Rooms tab (rooms spec 10; stage 20), second in the bottom bar while the server's public rooms are on
 * (state/serverFeatures.ts). With them off there is no tab: a link or a stale screen lands on Home. Everything goes
 * through the room store (state/roomStore.ts): an entry that succeeds opens the table over the tab. Leaving the tab
 * before the server answered calls off an entry the tab started (roomStore.cancel()), never the table's own.
 */
export default function RoomsTabRoute() {
  const { i18n } = useTranslation();
  const on = useRoomsPublic();
  const [focused, setFocused] = useState(true);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const connectivity = useConnectivityWatch();
  // Entries this tab started, the only ones leaving it calls off ("כנס לחדר" is the table's own: tabEntries.ts).
  const [entries] = useState(tabEntries);

  useEffect(() => {
    if (!on) goToTab('home', 'rooms');
  }, [on]);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
        if (entries.callOffOnLeave(useRoomStore.getState().entering)) useRoomStore.getState().cancel();
      };
    }, [entries]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => sub.remove();
  }, []);

  // Two plain selectors (a new object per read would render forever).
  const mineMembers = useRoomStore((s) => (s.view?.isOwner ? s.view.members.length : null));
  const mineVisibility = useRoomStore((s) => s.view?.visibility ?? 'private');
  const inMine = mineMembers === null ? null : { members: mineMembers, visibility: mineVisibility };
  const store = useRoomStore.getState;
  const toast = (message: string, icon?: IconName) =>
    useToast.getState().show({ variant: 'info', message, ...(icon && { icon }) });
  if (!on) return null;
  return (
    <RoomsTabScreen
      loadMine={() => store().myRoom()}
      inMine={inMine}
      loadVisited={() => store().visited()}
      removeVisited={(roomId) => store().removeVisited(roomId)}
      loadList={(query, report) => store().publicRooms(query, report)}
      joinPublic={(roomId, opts) => entries.track(store().joinPublic(roomId, opts))}
      joinVisited={(roomId, opts) => entries.track(store().joinVisited(roomId, opts))}
      joinCode={(code, opts) => entries.track(store().joinByCode(code, opts))}
      appLanguage={i18n.language}
      offline={connectivity.status === 'offline'}
      live={focused && foreground}
      onEnterMine={() => router.push(MY_ROOM_ROUTE as unknown as Href)}
      onJoinWithCode={() => router.push(JOIN_CODE_ROUTE as Href)}
      onJoined={() => router.push(ROOM_TABLE_ROUTE as Href)}
      onOpenPublic={() => {
        // My room opens, and its settings over it (where "ציבורי" is).
        router.push(MY_ROOM_ROUTE as unknown as Href);
        router.push(ROOM_SETTINGS_ROUTE as Href);
      }}
      onPlayRanked={() => router.push('/modes')}
      onVerifyEmail={() => router.push('/verify-email')}
      onTab={(tab) => goToTab(tab, 'rooms')}
      toast={toast}
    />
  );
}
