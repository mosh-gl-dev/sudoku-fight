/**
 * Playing with friends (1.0.4; docs/handoff/2026-10-19/friends-room.md §3): the waiting room and its pure model
 * (app/friends/room.tsx, with net/friends.ts). LEGACY: the permanent room replaces it (docs/05-ROOMS-SPEC.md,
 * phase A1); joining with a code moved to screens/rooms/ (step 8), and the table replaces the rest (step 9).
 */
export { FriendsCountdown, type FriendsCountdownProps } from './FriendsCountdown';
export {
  type FriendsRoomPhase,
  FriendsRoomScreen,
  type FriendsRoomScreenProps,
  type LobbyRefusal,
} from './FriendsRoomScreen';
export {
  boxesOf,
  changeText,
  closedText,
  type CodeDigits,
  codeOf,
  EMPTY_CODE,
  failureText,
  type FriendsFailure,
  type FriendsLobby,
  type FriendsPlayer,
  type FriendsSeat,
  type FriendsT,
  isolateCode,
  isRetryable,
  type LobbyChange,
  lobbyChanges,
  lobbyRefusalText,
  seatsOf,
  shareMessageOf,
  spellDigits,
  type StartModel,
  startModelOf,
  waitText,
} from './friendsModel';
export { entryFailure, type FriendsEntryState, lobbyOfView, roomScreenPhase } from './roomPhase';
export { RoomSeatRow, type RoomSeatRowProps } from './RoomSeatRow';
