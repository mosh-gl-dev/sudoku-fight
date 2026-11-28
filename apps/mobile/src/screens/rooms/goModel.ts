import type { GameType, PlayerId } from '@sudoku-fight/engine';
import { type LobbyPlayer, ROOM_RULES } from '@sudoku-fight/protocol';
import type { TFunction } from 'i18next';

import { type AvatarIdOrNone, NO_AVATAR_ID, normalizeAvatarId } from '../../avatars';
import { colorIndexFor } from '../../components/player/cardModel';

/**
 * The players of a room's game as its 3… 2… 1… and GO! draw them (RoomCountdown, RoomGoFrame; GoCover over the
 * game's mount): pure, no React. Moved from the 1.0.4 friends room's model when that room was deleted (stage 18,
 * D168): only what the count and GO! use.
 */

/** The game that starts, as the room hands it to the count and GO! (app/room/index.tsx goLobbyOf). */
export interface GoLobby {
  gameType: GameType;
  /** In the order they sat down; the first is the owner unless `hostId` says otherwise. */
  players: readonly LobbyPlayer[];
  /** The room's owner. Null or absent: the first player. */
  hostId?: PlayerId | null;
  /** The room's seats (ROOM_RULES.maxMembers when absent). */
  maxPlayers?: number;
}

/** A player in a seat, as the count draws them. */
export interface GoPlayer {
  id: PlayerId;
  name: string;
  avatarId: AvatarIdOrNone;
  isMe: boolean;
  isHost: boolean;
}

export interface GoSeat {
  /** 0-based, in the order the players sat down. */
  seat: number;
  /** The seat's colour and shape on this phone: me 0 (P1, ●), the others 1–3 (▲ ■ ◆) in seat order. */
  colorIndex: number;
  /** Null: an empty seat. */
  player: GoPlayer | null;
}

export const maxPlayersOf = (lobby: GoLobby): number =>
  Math.max(lobby.maxPlayers ?? ROOM_RULES.maxMembers, lobby.players.length);

/** The owner's id: the room's word, else the first one in. */
export const hostIdOf = (lobby: GoLobby): PlayerId | null => lobby.hostId ?? lobby.players[0]?.id ?? null;

/** The GO! frame's subtitle, "מהיר · 2 מתוך 4": the game type, the players in and the seats (friends.json). */
export const goSubtitleOf = (t: TFunction<'friends'>, lobby: GoLobby): string =>
  t('subtitle', {
    type: t(`game:type.${lobby.gameType}`),
    count: lobby.players.length,
    max: maxPlayersOf(lobby),
  });

/** Every seat, the taken ones first in the order they came, then the empty ones. */
export function seatsOf(lobby: GoLobby, myId: PlayerId | null): GoSeat[] {
  const count = maxPlayersOf(lobby);
  const hostId = hostIdOf(lobby);
  const mine = lobby.players.findIndex((p) => p.id === myId);
  const all = Array.from({ length: count }, (_, seat) => seat);
  return all.map((seat) => {
    const p = lobby.players[seat];
    return {
      seat,
      colorIndex: colorIndexFor(seat, mine < 0 ? null : mine, all),
      player: p
        ? {
            id: p.id,
            name: p.name,
            avatarId: p.avatarId === undefined ? NO_AVATAR_ID : normalizeAvatarId(p.avatarId),
            isMe: p.id === myId,
            isHost: p.id === hostId,
          }
        : null,
    };
  });
}
