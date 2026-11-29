import { NO_SERVER_FEATURES, readServerFeatures, type ServerFeatures } from '@sudoku-fight/protocol';
import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import { httpBaseUrl } from '../config/server';

/**
 * The game server's switches the app must know (rooms spec 10.1, stage 20; protocol appVersion.ts ServerFeatures):
 * today `roomsPublic`, the public rooms (`rooms.public` on the server). It comes with `GET /health`, which the app
 * already asks at the start and on every return to the foreground (state/appUpdate.ts checkAppVersion), so a switch
 * the admin turned is seen at the next foreground, with no extra call.
 *
 * - Kept on the phone per server (synchronously, like the update verdict), so the bottom bar draws its tabs right
 *   at the start; a record of another server says nothing (staging's switch is not production's).
 * - No answer yet, an answer that can't be read, or another server: everything off. Off is phase A exactly: four
 *   tabs, no public settings ("אין שחקנים ישנים": no other fallback).
 */

export interface ServerFeaturesState {
  /** The server the features were heard from (config/server.ts httpBaseUrl), or null: none heard. */
  server: string | null;
  features: ServerFeatures;
}

export interface ServerFeaturesDeps {
  /** The game server's HTTP address now. */
  server: () => string;
}

const defaultDeps = (): ServerFeaturesDeps => ({ server: () => httpBaseUrl() });
let deps: ServerFeaturesDeps = defaultDeps();

const syncStorage: StateStorage = {
  getItem: (name) => Storage.getItemSync(name),
  setItem: (name, value) => Storage.setItemSync(name, value),
  removeItem: (name) => void Storage.removeItemSync(name),
};

export const SERVER_FEATURES_STORE_KEY = 'server-features';

const NOTHING: ServerFeaturesState = { server: null, features: { ...NO_SERVER_FEATURES } };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export const useServerFeatures = create<ServerFeaturesState>()(
  persist((): ServerFeaturesState => ({ ...NOTHING }), {
    name: SERVER_FEATURES_STORE_KEY,
    version: 1,
    storage: createJSONStorage(() => syncStorage),
    merge: (saved, current) => {
      if (!isRecord(saved) || typeof saved.server !== 'string') return { ...current, ...NOTHING };
      return { ...current, server: saved.server, features: readServerFeatures(saved) };
    },
  }),
);

const currentServer = (): string | null => {
  try {
    return deps.server();
  } catch {
    return null;
  }
};

/** The features in force for the server the app talks to now: off unless that very server said so. */
export function featuresNow(s: ServerFeaturesState = useServerFeatures.getState()): ServerFeatures {
  return s.server !== null && s.server === currentServer() ? s.features : { ...NO_SERVER_FEATURES };
}

/** `GET /health` answered 200 with this body: its features are this server's now (anything unreadable: off). */
export function reportServerFeatures(body: unknown): void {
  const server = currentServer();
  if (server === null) return;
  const features = readServerFeatures(body);
  const s = useServerFeatures.getState();
  if (s.server === server && s.features.roomsPublic === features.roomsPublic) return;
  useServerFeatures.setState({ server, features });
}

/** The public rooms are on, on this server (the Rooms tab, the "מי יכול להיכנס" card). */
export const useRoomsPublic = (): boolean =>
  useServerFeatures((s) => s.server !== null && s.server === currentServer() && s.features.roomsPublic);

/** The same, outside React. */
export const roomsPublicNow = (): boolean => featuresNow().roomsPublic;

/** What the store works with (tests: another server's address). */
export function setServerFeaturesDeps(next: Partial<ServerFeaturesDeps>): void {
  deps = { ...deps, ...next };
}

/** Tests: the deps (with `next` over the defaults), and nothing heard. */
export function resetServerFeatures(next: Partial<ServerFeaturesDeps> = {}): void {
  deps = { ...defaultDeps(), ...next };
  useServerFeatures.setState({ ...NOTHING });
}

/** Tests (and the dev screens): as if this server had said so. */
export function setServerFeaturesForTest(features: Partial<ServerFeatures>): void {
  const server = currentServer();
  useServerFeatures.setState({ server, features: { ...NO_SERVER_FEATURES, ...features } });
}

/** Tests: reads the phone's record again, as a start does. */
export const rehydrateServerFeatures = (): void => void useServerFeatures.persist.rehydrate();
