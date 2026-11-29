import { useEffect, useState } from 'react';

import { ROOMS_UI } from '../../../config/rooms';
import { signedInRoomsHttp } from '../../../net/roomsHttpDevice';
import { useRoomsPublic } from '../../../state/serverFeatures';

/** How often Home asks, while it shows (DEC-31). */
export const TAB_DOT_EVERY_MS = 60_000;

/**
 * The dot on the Rooms tab (rooms spec 10.1, DEC-31): a room of someone I played with is open. Only with
 * ROOMS_UI.tabDot (off by default: no call at all) and the public rooms on; then Home asks the list
 * (`together=1&limit=1`) as it shows and once a minute while it does. Through the routes alone (no SDK).
 */
export function useRoomsTabDot(
  shown: boolean,
  settings: Pick<typeof ROOMS_UI, 'tabDot'> = ROOMS_UI,
): boolean {
  const on = useRoomsPublic() && settings.tabDot && shown;
  const [dot, setDot] = useState(false);
  useEffect(() => {
    if (!on) return;
    let live = true;
    const ask = () => {
      void signedInRoomsHttp()
        ?.publicList({ together: true, limit: 1 })
        .then((out) => {
          if (live && out.ok) setDot(out.value.rooms.length > 0);
        });
    };
    ask();
    const timer = setInterval(ask, TAB_DOT_EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [on]);
  return on && dot;
}
