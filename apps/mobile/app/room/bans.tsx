import type { PlayerId } from '@sudoku-fight/engine';
import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '../../src/auth/authStore';
import { useToast } from '../../src/components/ui/toastStore';
import { goBack } from '../../src/screens/home/navigation';
import { RoomBansScreen } from '../../src/screens/rooms/RoomBansScreen';
import { useRoomStore } from '../../src/state/roomStore';

/**
 * /room/bans: "חסומים" and "היו כאן במפגש הזה", my room's, phase A2 (rooms spec 7.1; D161), from the settings'
 * "חסומים · N" row. The owner's only: a guest's view goes back. The list the settings read a moment ago is drawn at
 * once (GET bans shares a small limit); "בטל" is DELETE /v1/rooms/mine/bans/:playerId, and a ban of a guest who
 * left is a room command.
 */
export default function RoomBansRoute() {
  const view = useRoomStore((s) => s.view);
  const myName = useAuth((s) => s.me?.displayName ?? '');
  const [initial] = useState(() => useRoomStore.getState().bansSeen);
  const mine = view === null || view.isOwner;
  useEffect(() => {
    if (!mine) goBack();
  }, [mine]);
  const owner = view?.members.find((m) => m.id === view.ownerId);
  // Stable: the screen reads "חסומים" on a real change only, not on every roomState.
  const loadBans = useCallback(() => useRoomStore.getState().bans(), []);
  const liftBan = useCallback((id: PlayerId) => useRoomStore.getState().liftBan(id), []);
  return (
    <RoomBansScreen
      view={view?.isOwner ? view : null}
      ownerName={owner?.name ?? myName}
      initial={initial}
      loadBans={loadBans}
      liftBan={liftBan}
      onBanLeft={(playerId) => useRoomStore.getState().send({ type: 'kick', playerId, kind: 'ban' })}
      onBack={goBack}
      toast={(message) => useToast.getState().show({ variant: 'error', message })}
    />
  );
}
