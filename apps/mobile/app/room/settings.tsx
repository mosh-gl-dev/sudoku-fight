import { type Href, router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useAuth } from '../../src/auth/authStore';
import { useToast } from '../../src/components/ui/toastStore';
import { ROOM_BANS_ROUTE, ROOM_GATE_ROUTE } from '../../src/config/rooms';
import { goBack } from '../../src/screens/home/navigation';
import { RoomSettingsScreen } from '../../src/screens/rooms/RoomSettingsScreen';
import { useRoomStore } from '../../src/state/roomStore';
import { useRoomsPublic } from '../../src/state/serverFeatures';

/**
 * /room/settings: my room's settings, phase A2 (rooms spec 7.1, 3.2, 3.4, 16.9; D161): the lock, "סגנון החדר",
 * "קוד החדר" with "החלף קוד", and "חסומים · N" (its own screen, /room/bans), from the table's settings icon or the
 * owner's tap on the sign's tag. The owner's only: a guest's view (never linked from the table) goes back. My room
 * (code, tagline, rotations) is read from GET /v1/rooms/mine; the lock is a room command. With the public rooms on
 * (stage 20): "מי יכול להיכנס" too, "שער הדירוג" on its own screen (/room/gate).
 */
export default function RoomSettingsRoute() {
  const { i18n } = useTranslation();
  const roomsPublic = useRoomsPublic();
  const view = useRoomStore((s) => s.view);
  const bans = useRoomStore((s) => s.bansSeen);
  const myName = useAuth((s) => s.me?.displayName ?? '');
  const mine = view === null || view.isOwner;
  useEffect(() => {
    if (!mine) goBack();
  }, [mine]);
  const owner = view?.members.find((m) => m.id === view.ownerId);
  // Stable: the screen reads my room and "חסומים" on mount, not on every roomState.
  const loadMine = useCallback(() => useRoomStore.getState().myRoom(), []);
  const loadBans = useCallback(() => useRoomStore.getState().bans(), []);
  // Back in front (from "שער הדירוג", which saves there): my room is read again.
  const [reread, setReread] = useState(0);
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) setReread((n) => n + 1);
      focusedOnce.current = true;
    }, []),
  );
  return (
    <RoomSettingsScreen
      view={view?.isOwner ? view : null}
      ownerName={owner?.name ?? myName}
      loadMine={loadMine}
      loadBans={loadBans}
      bans={bans}
      updateMine={(patch) => useRoomStore.getState().updateMine(patch)}
      roomsPublic={roomsPublic}
      appLanguage={i18n.language}
      onGate={() => router.push(ROOM_GATE_ROUTE as Href)}
      reread={reread}
      onVerifyEmail={() => router.push('/verify-email')}
      rotateCode={() => useRoomStore.getState().rotateCode()}
      onLock={(locked) => useRoomStore.getState().send({ type: 'setLocked', locked })}
      onBans={() => router.push(ROOM_BANS_ROUTE as Href)}
      onBack={goBack}
      toast={(message, variant) => useToast.getState().show({ variant, message })}
    />
  );
}
