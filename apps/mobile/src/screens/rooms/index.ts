/**
 * Permanent rooms (docs/05-ROOMS-SPEC.md, phases A1 and A2): joining with a code and "חדרים שהייתי בהם" (step 8),
 * the table, its sheets, the room's settings and "חסומים" (steps 9–10, A2), Home's "החדר שלי" (step 11), and their
 * pure models. The routes (app/friends/join.tsx, app/room/[code].tsx, app/room/index.tsx, app/room/settings.tsx,
 * app/room/bans.tsx) render them with state/roomStore.ts; the screens never touch the network.
 */
export { CodeInput, type CodeInputProps } from './CodeInput';
export { CodeKeypad, type CodeKeypadProps } from './CodeKeypad';
export { InRoomDialog, type InRoomDialogProps } from './InRoomDialog';
export { JoinCodeScreen, type JoinCodeScreenProps } from './JoinCodeScreen';
export * from './roomsModel';
export { VisitedRooms, type VisitedRoomsProps, type VisitedState } from './VisitedRooms';
export { MyRoomButton, type MyRoomButtonProps, myRoomLineOf } from './MyRoomButton';
export { RoomBansScreen, type RoomBansScreenProps } from './RoomBansScreen';
export { RoomSettingsScreen, type RoomSettingsScreenProps } from './RoomSettingsScreen';
export * from './settingsModel';
export { RoomTableScreen, type RoomTableScreenProps, type RoomTarget } from './RoomTableScreen';
export * from './tableModel';
