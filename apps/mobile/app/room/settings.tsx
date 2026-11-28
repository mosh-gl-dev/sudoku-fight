import type { PlayerId } from '@sudoku-fight/engine';
import { useCallback, useEffect } from 'react';

import { useAuth } from '../../src/auth/authStore';
import { useToast } from '../../src/components/ui/toastStore';
import { goBack } from '../../src/screens/home/navigation';
import { RoomSettingsScreen } from '../../src/screens/rooms/RoomSettingsScreen';
import { useRoomStore } from '../../src/state/roomStore';

/**
 * /room/settings: my room's settings, phase A1 (rooms spec 7.1, 16.9): the lock, "חסומים" and "היו כאן במפגש
 * הזה", from the table's settings icon or the owner's tap on the sign's tag. The owner's only: a guest's view
 * (never linked from the table) goes back. "חסומים" is read from GET /v1/rooms/mine/bans; the lock and a ban of a
 * guest who left are room commands.
 */
export default function RoomSettingsRoute() {
  const view = useRoomStore((s) => s.view);
  const myName = useAuth((s) => s.me?.displayName ?? '');
  const mine = view === null || view.isOwner;
  useEffect(() => {
    if (!mine) goBack();
  }, [mine]);
  const owner = view?.members.find((m) => m.id === view.ownerId);
  // Stable: the screen reads "חסומים" on mount, not on every roomState.
  const loadBans = useCallback(() => useRoomStore.getState().bans(), []);
  const liftBan = useCallback((id: PlayerId) => useRoomStore.getState().liftBan(id), []);
  return (
    <RoomSettingsScreen
      view={view?.isOwner ? view : null}
      ownerName={owner?.name ?? myName}
      loadBans={loadBans}
      liftBan={liftBan}
      onLock={(locked) => useRoomStore.getState().send({ type: 'setLocked', locked })}
      onBanLeft={(playerId) => useRoomStore.getState().send({ type: 'kick', playerId, kind: 'ban' })}
      onBack={goBack}
      toast={(message) => useToast.getState().show({ variant: 'error', message })}
    />
  );
}
