import { isRoomCode, roomCodeFromLink, ROOMS_APP_SCHEME } from '@sudoku-fight/protocol';

import { serverEndpoint, type ServerEndpoint } from './server';

/**
 * Room links on the phone (1.0.4; docs/handoff/2026-10-19/friends-room.md §6, D87, D88): what a link opens, how
 * long its code waits through a sign-in, and the room the app goes back to after it was closed. Each number is
 * a default built as a setting (CLAUDE.md), read by the code it names.
 *
 * A room's link is `https://<this app's server>/r/K7M4QX` (protocol roomCodeLink; staging and production each
 * have their own), or the app's own `sudokufight://room/K7M4QX` (rooms spec 3.3: any case, the look-alikes
 * S/B/Z read as 5/8/2). app/+native-intent.tsx turns either into ROOM_ROUTE, which goes straight into the room
 * [D88 א]. Anything else on a room link's path (six digits too: D167, no 1.0.4 links any more) is a bad link.
 */
export interface LinksUiSettings {
  /**
   * §6.5: a room code from a link the player opened while signed out (or before the registration ended, or
   * before a new name), kept on the phone, through an app closed meanwhile: after the sign-in it goes straight
   * into the room, not Home (auth/pendingInvite.ts). After this long it is forgotten.
   */
  pendingInviteTtlMs: number;
}

/**
 * (The room this phone is in is kept until the server's own hold of the place runs out: protocol CurrentRoom
 * `until`, from ROOM_RULES' away holds. No setting of the app's.)
 */
export const LINKS_UI: LinksUiSettings = {
  pendingInviteTtlMs: 60 * 60_000,
};

/** The route that goes straight into a room by its code (app/room/[code].tsx); the table is ROOM_TABLE_ROUTE. */
export const ROOM_ROUTE = '/room/[code]';

/**
 * The route of a room by its code (canonical: protocol isRoomCode). `leaveRoom`: the player already agreed to
 * leave the room this phone is in ("לעבור לחדר?", rooms spec 9.7). The way back to the room the app was in is no
 * route: state/roomStore.ts resume(), by the room's id (16.3).
 */
export function roomPath(
  code: string,
  { leaveRoom = false }: { leaveRoom?: boolean } = {},
): `/room/${string}` {
  if (!isRoomCode(code)) throw new RangeError(`not a room code: ${code}`);
  return leaveRoom ? `/room/${code}?leave=1` : `/room/${code}`;
}

/**
 * The screens that are a room, as the auth gate's paths (segments without groups): the room by its code and the
 * table. Reaching one uses up a pending invite (auth/useAuthGate.ts).
 */
export const ROOM_PATHS: readonly string[] = ['room/[code]', 'room'];

/** The host room links are on: this app's own server (staging, production, or this PC's `--server local`). */
export const linkHost = (endpoint: ServerEndpoint = serverEndpoint): string => endpoint.hostname;

/**
 * A URL is a room link's shape: `https://<any host>/r/…`, `sudokufight://room/…`, or a bare `/r/…`, `/room/…`,
 * whatever comes after (a code or not).
 */
const ROOM_LINK_SHAPE = new RegExp(
  `^(?:https?://[^/?#\\s]+/r|${ROOMS_APP_SCHEME}:///?room|/(?:r|room))(?=$|[/?#])`,
  'i',
);

/** What a URL the app was opened with says (roomLinkOf). */
export type RoomLinkKind =
  | { kind: 'room'; code: string }
  /** A room link that leads nowhere (another server, a segment that is no code): "הקישור לא תקין", Home. */
  | { kind: 'badRoom' }
  /** Any other URL (expo-router routes it; app/+not-found.tsx catches the unknown). */
  | { kind: 'other' };

/**
 * What a URL the app was opened with says (app/+native-intent.tsx): a room's canonical code (a link to this
 * app's server, or the app's own scheme), a bad one, or another URL.
 */
export function roomLinkOf(url: string, host: string = linkHost()): RoomLinkKind {
  const read = roomCodeFromLink(url, host);
  if (read?.kind === 'code') return { kind: 'room', code: read.code };
  return ROOM_LINK_SHAPE.test(url.trim()) ? { kind: 'badRoom' } : { kind: 'other' };
}
