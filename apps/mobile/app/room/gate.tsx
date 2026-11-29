import { useCallback } from 'react';

import { useAuth } from '../../src/auth/authStore';
import { useToast } from '../../src/components/ui/toastStore';
import { goBack } from '../../src/screens/home/navigation';
import { RoomGateScreen } from '../../src/screens/rooms/RoomGateScreen';
import { useRoomStore } from '../../src/state/roomStore';

/**
 * /room/gate: my room's "שער הדירוג" (rooms spec 8.2, 8.3; stage 20), from the settings' row. The owner's only (it
 * edits my own room, open or not). Read from GET /v1/rooms/mine; "שמור" is PATCH /v1/rooms/mine { gate,
 * settledOnly } through the room store.
 */
export default function RoomGateRoute() {
  const myName = useAuth((s) => s.me?.displayName ?? '');
  const ratings = useAuth((s) => s.me?.ratings ?? null);
  const loadMine = useCallback(() => useRoomStore.getState().myRoom(), []);
  return (
    <RoomGateScreen
      ownerName={myName}
      loadMine={loadMine}
      updateMine={(patch) => useRoomStore.getState().updateMine(patch)}
      myRatings={ratings}
      onBack={goBack}
      toast={(message, variant) => useToast.getState().show({ variant, message })}
    />
  );
}
