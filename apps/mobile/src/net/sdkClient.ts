import { Client, type EndpointSettings } from '@colyseus/sdk';

import { appVersionHeaders } from './appFetch';

/**
 * The app's Colyseus client (rooms spec §16.3, protocol appVersion.ts): the one place a client is made
 * (src/__tests__/appVersionSites.test.ts), so each carries the app's version. The SDK puts these headers on its
 * `/matchmake/*` requests, where a server whose minimum is above this app answers 426; the SDK turns that into
 * MatchMakeError(message, 426) without the body, which net/errors.ts recognises (onlineErrorOf → 'appTooOld',
 * and a check of the app's version for the body).
 *
 * Nothing may depend on these headers at the WebSocket upgrade: React Native's WebSocket drops them, and the
 * server never judges an upgrade (a running game is not cut by a minimum raised meanwhile).
 */
export function createSdkClient(endpoint: string | EndpointSettings): Client {
  return new Client(endpoint, { headers: appVersionHeaders() });
}
