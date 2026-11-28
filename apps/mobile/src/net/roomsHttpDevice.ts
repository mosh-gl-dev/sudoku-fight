import type { AccountFetch } from '../api/accountApi';
import { authDeps, useAuth } from '../auth/authStore';
import { accountConfig } from '../config/account';
import { httpBaseUrl } from '../config/server';
import { appFetch } from './appFetch';
import { createRoomsHttp, type RoomsHttp } from './rooms';

/**
 * The permanent rooms' HTTP routes on the phone (rooms spec 16.3), apart from the waiting room's SDK
 * (net/roomsDevice.ts re-exports them): phase 0's appFetch with the sign-in's ID token. Light, so Home's "החדר
 * שלי" can read GET /v1/rooms/mine without loading the Colyseus SDK at the start.
 */

/**
 * The fetch the routes go through. Under Jest (NODE_ENV 'test') there is none unless a test sets one: every
 * call is "no connection", so no test reaches for a real server by accident.
 */
const defaultFetch = (): AccountFetch | null => (process.env.NODE_ENV === 'test' ? null : appFetch);

let roomsFetch: AccountFetch | null = defaultFetch();

/** Tests: the fetch to use instead (null: the default again). */
export function setRoomsFetch(next: AccountFetch | null): void {
  roomsFetch = next ?? defaultFetch();
}

const noConnection: AccountFetch = () => Promise.reject(new TypeError('Network request failed'));

/** The rooms' routes for whoever is signed in now; null when nobody is. */
export function signedInRoomsHttp(): RoomsHttp | null {
  if (useAuth.getState().user === null) return null;
  return createRoomsHttp({
    baseUrl: httpBaseUrl(),
    getToken: async (forceRefresh) => {
      const { provider } = authDeps();
      return provider.currentUser() ? provider.getIdToken(forceRefresh) : null;
    },
    fetch: (url, init) => (roomsFetch ?? noConnection)(url, init),
    timeoutMs: accountConfig.requestTimeoutMs,
  });
}
