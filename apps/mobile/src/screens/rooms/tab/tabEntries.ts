import type { RoomEntryWay } from '../../../state/roomStore';

/**
 * The entries the Rooms tab started ("הצטרף" on a card, a visited row, a typed code) and the server has not answered
 * yet (app/rooms.tsx). Leaving the tab calls off only these (roomStore.cancel()): "כנס לחדר" and the empty state's
 * "פתח את החדר שלך לציבור" open the table, which starts its own entry as the tab blurs under it. Calling that one off
 * left my room a second after it opened, and the table said "אין חיבור לשרת" (29.11.2026, on the phones).
 */
export interface TabEntries {
  /** An entry the tab starts: counted until it settles, either way. */
  track<T>(entry: Promise<T>): Promise<T>;
  /** Leaving the tab with the store `entering`: call it off? Only while one of the tab's own is out. */
  callOffOnLeave(entering: RoomEntryWay | null): boolean;
}

export function tabEntries(): TabEntries {
  let out = 0;
  return {
    track(entry) {
      out++;
      return entry.finally(() => {
        out--;
      });
    },
    callOffOnLeave: (entering) => out > 0 && entering !== null,
  };
}
