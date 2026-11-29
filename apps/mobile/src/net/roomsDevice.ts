import { type MatchSeatReservation, type RoomEventName, TELEMETRY_EVENT_NAMES } from '@sudoku-fight/protocol';

import { serverEndpoint } from '../config/server';
import { systemClock } from '../game/clock';
import i18n from '../i18n';
import { type AnalyticsEventName, type AnalyticsProps, track } from '../services/analytics';
import { crashReporter } from '../services/crashlytics';
import { onlineErrorOf } from './errors';
import { type RoomConnection, RemoteRoomHost, type RoomTrack } from './remoteRoomHost';
import { signedInRoomsHttp } from './roomsHttpDevice';
import { createSdkClient } from './sdkClient';

/**
 * Permanent rooms wired to the phone (rooms spec 16.2, 16.9; the logic is net/remoteRoomHost.ts and
 * net/rooms.ts): the HTTP routes through phase 0's appFetch (the app's version headers, the 426 gate) with the
 * sign-in's ID token, the waiting room through the Colyseus SDK (net/sdkClient.ts: the version headers on
 * `/matchmake/*`), the wall clock, analytics and Crashlytics' log.
 *
 * Analytics: the room's generation-4 events (protocol telemetry.ts ROOM_EVENT_NAMES) go out only once the
 * protocol lists them among TELEMETRY_EVENT_NAMES (the server's step 6 merges them); until then nothing is sent,
 * so a batch is never refused for a name the server does not know.
 */

// The routes alone (no SDK): net/roomsHttpDevice.ts, so Home's "החדר שלי" reads GET /v1/rooms/mine without loading
// the Colyseus SDK at the start.
export { setRoomsFetch, signedInRoomsHttp } from './roomsHttpDevice';

/** The parts of an SDK room the waiting room uses. */
export interface SdkLobbyRoomLike {
  reconnection: { enabled: boolean };
  onMessage(type: '*', callback: (type: string | number, payload: unknown) => void): unknown;
  onLeave(callback: (code: number) => void): unknown;
  send(type: string, payload: unknown): void;
  leave(consented?: boolean): Promise<unknown>;
}

/** The parts of the SDK client the waiting room uses. */
export interface SdkLobbyClientLike {
  consumeSeatReservation(reservation: MatchSeatReservation): Promise<SdkLobbyRoomLike>;
}

/**
 * The waiting room (`room` in Colyseus) joined with a ticket's reservation. The SDK's own reconnection is off:
 * the way back is RemoteRoomHost's (POST /v1/rooms/back). A refusal goes through net/errors.ts first, so a 426
 * reaches the "update required" check.
 */
export function sdkRoomConnector(
  sdk: () => SdkLobbyClientLike = () => createSdkClient(serverEndpoint) as unknown as SdkLobbyClientLike,
) {
  return async (reservation: MatchSeatReservation): Promise<RoomConnection> => {
    let room: SdkLobbyRoomLike;
    try {
      room = await sdk().consumeSeatReservation(reservation);
    } catch (error) {
      throw onlineErrorOf(error);
    }
    room.reconnection.enabled = false;
    return {
      onMessage: (listener) => void room.onMessage('*', (type, payload) => listener(String(type), payload)),
      onLeave: (listener) => void room.onLeave((code) => listener(code)),
      send: (type, payload) => room.send(type, payload),
      leave: () => room.leave(true).then(() => undefined),
    };
  };
}

/** A room event, sent only once the protocol lists it (see above). */
export const roomTrack: RoomTrack = (name: RoomEventName, props) => {
  if (!(TELEMETRY_EVENT_NAMES as readonly string[]).includes(name)) return;
  track(name as unknown as AnalyticsEventName, props as AnalyticsProps);
};

/** The rooms' log: the console in development, Crashlytics' log everywhere (never a code, a token or a name). */
export function roomsLog(line: string): void {
  if (__DEV__) console.log(`[rooms] ${line}`);
  crashReporter().log(`[rooms] ${line}`);
}

/** The phone's RoomHost. */
export function deviceRoomHost(): RemoteRoomHost {
  return new RemoteRoomHost({
    http: signedInRoomsHttp,
    connect: sdkRoomConnector(),
    now: () => systemClock.now(),
    track: roomTrack,
    log: roomsLog,
    // The room's language while "שפת החדר" is automatic [R25] (a pseudo language is not one: left out).
    appLanguage: () => i18n.language ?? null,
  });
}
