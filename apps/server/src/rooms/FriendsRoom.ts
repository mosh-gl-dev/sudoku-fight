import type { GameState } from '@sudoku-fight/engine';

import type { GameRoomLink, RankedGames } from '../persistence';
import type { GameMaker } from './GameRoom';

/**
 * What is left of the friends room of 1.0.4 (rooms spec §16.4): its game maker. The temporary room itself (its
 * 6-digit code, its waiting room, POST /v1/rooms and /v1/rooms/join) is gone with phase A1: the waiting part moved
 * to the permanent room (RoomLobby, on the rules of roomsPermanent/session.ts), and its game is RoomGame, a thin
 * GameRoom that plays with this maker.
 *
 * A friends game (1.0.4) [D81a]: a puzzle from the ranked pool by the no-repeat rule (never the offline bank, so
 * the solution stays on the server until the end), nobody rated, stored as games.mode 'friends' with XP inside the
 * practice day's cap. A permanent room's game passes its room (games.room_id, games.room_public), and may listen
 * to every update of the game (`heard`, fed after the recorder: GO, a player out, the end).
 */
export function friendsGameMaker(
  ranked: Pick<RankedGames, 'createFriendsConfig' | 'recordFriends'>,
  room?: GameRoomLink,
  heard?: (state: GameState) => void,
): GameMaker {
  return {
    createConfig: (setup) => ranked.createFriendsConfig(setup),
    record: (config) => {
      const recorder = ranked.recordFriends(config, room);
      if (heard === undefined) return recorder;
      const push = recorder.push.bind(recorder);
      recorder.push = (update) => {
        push(update);
        heard(update.state);
      };
      return recorder;
    },
  };
}
