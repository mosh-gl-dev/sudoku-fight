/**
 * Permanent rooms (docs/05-ROOMS-SPEC.md, phase A1): joining with a code and "חדרים שהייתי בהם" (step 8), the
 * table, its sheets and the room's settings (steps 9–10), Home's "החדר שלי" (step 11), and their pure models.
 * The routes (app/friends/join.tsx, app/room/[code].tsx, app/room/index.tsx, app/room/settings.tsx) render them
 * with state/roomStore.ts; the screens never touch the network.
 */
export { CodeInput, type CodeInputProps } from './CodeInput';
export { CodeKeypad, type CodeKeypadProps } from './CodeKeypad';
export { InRoomDialog, type InRoomDialogProps } from './InRoomDialog';
export { JoinCodeScreen, type JoinCodeScreenProps } from './JoinCodeScreen';
export * from './roomsModel';
export { VisitedRooms, type VisitedRoomsProps, type VisitedState } from './VisitedRooms';
export { MyRoomButton, type MyRoomButtonProps, myRoomLineOf } from './MyRoomButton';
export { RoomSettingsScreen, type RoomSettingsScreenProps } from './RoomSettingsScreen';
export { RoomTableScreen, type RoomTableScreenProps, type RoomTarget } from './RoomTableScreen';
export * from './tableModel';
