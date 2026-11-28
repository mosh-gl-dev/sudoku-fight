import { create } from 'zustand';

/**
 * Whether the app may let the screen sleep (rooms spec 5.5 [R41], A2): the root layout keeps the screen on while
 * the app is open (spec §22, services/keepAwake.ts) unless a room's table has been idle (screens/rooms/roomIdle.ts).
 * Only the room's table sets it, and it clears it as it goes: no other screen is touched.
 */
export interface ScreenAwakeState {
  /** The room's table has waited ROOMS_UI.keepAwakeIdleMs with no game and no activity. */
  roomIdle: boolean;
  setRoomIdle(idle: boolean): void;
}

export const useScreenAwake = create<ScreenAwakeState>()((set, get) => ({
  roomIdle: false,
  setRoomIdle(idle) {
    if (get().roomIdle !== idle) set({ roomIdle: idle });
  },
}));

/** The root layout's keep-on: as configured (spec §22), except while a room's table is idle (5.5 [R41]). */
export const keepScreenOnWanted = (configured: boolean, roomIdle: boolean): boolean =>
  configured && !roomIdle;
