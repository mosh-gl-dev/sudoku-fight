// First: expo-router's testing library swaps Reanimated for its old mock (no useReducedMotion), unless the real
// module is already in place as the mock (see the jest.mock below).
import 'react-native-reanimated';
import { appTooOldBody } from '@sudoku-fight/protocol';
import { router } from 'expo-router';
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import * as SplashScreen from 'expo-splash-screen';
import Storage from 'expo-sqlite/kv-store';

import RootLayout from '../../app/_layout';
import Index from '../../app/index';
import LoginRoute from '../../app/login';
import SettingsRoute from '../../app/settings';
import { setAuthDeps, signOut, useAuth } from '../auth/authStore';
import { installSignedInPlayer } from '../auth/testing/testAuth';
import { memoryDb, type SqlJsDb } from '../game/testing/sqlJsDb';
import i18n from '../i18n';
import type { AppIdentity } from '../net/appFetch';
import { resetSystemSplash, systemSplashPhase } from '../services/systemSplash';
import {
  APP_UPDATE_STORE_KEY,
  type CheckFetch,
  checkAppVersion,
  clearAppUpdate,
  rehydrateAppUpdate,
  reportAppTooOld,
  resetAppUpdate,
  setAppUpdateDeps,
  useAppUpdate,
} from '../state/appUpdate';
import { useSettings } from '../state/settings';

/**
 * "The app is too old" through the app's real root layout (rooms spec §16.9; phase-0 plan tests 59 and 60) [R46,
 * R54]:
 * - with no verdict (always, while no server sets a minimum) the app is exactly as it was;
 * - with a verdict on the phone, a start shows "צריך לעדכן את האפליקציה" and nothing of the app: no screens, no
 *   room-link prompt, no toasts, no music, no Splash over it, and the system splash goes even when the sign-in
 *   never settles;
 * - a verdict that arrives while the app runs takes its place at once, and the app comes back when the server
 *   takes this version again.
 */

const mockApp: { db: SqlJsDb | null } = { db: null };

jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated'));
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: async () => mockApp.db }));
jest.mock('../services/analytics', () => ({ track: jest.fn() }));
// A development build, as on the phones (Jest otherwise runs as Expo Go, which has no splash handoff).
jest.mock('expo', () => ({ ...jest.requireActual('expo'), isRunningInExpoGo: () => false }));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => true),
  hideAsync: jest.fn(async () => undefined),
  hide: jest.fn(),
  setOptions: jest.fn(),
}));
type NativeMocks = typeof import('../screens/home/testing/nativeMocks');
jest.mock(
  'expo-audio',
  () => jest.requireActual<NativeMocks>('../screens/home/testing/nativeMocks').expoAudio,
);
jest.mock(
  'expo-haptics',
  () => jest.requireActual<NativeMocks>('../screens/home/testing/nativeMocks').expoHaptics,
);
// The parts of the root layout that draw nothing of their own while idle: each leaves a mark, so the test can
// tell mounted from not mounted.
jest.mock('../music/MusicDirector', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { MusicDirector: () => createElement(View, { testID: 'probe-music' }) };
});
jest.mock('../auth/InviteLinkPrompt', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { InviteLinkPrompt: () => createElement(View, { testID: 'probe-invite' }) };
});
jest.mock('../components/ui', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    ...jest.requireActual<object>('../components/ui'),
    ToastViewport: () => createElement(View, { testID: 'probe-toasts' }),
  };
});

jest.setTimeout(90_000);

const ROUTES = { _layout: RootLayout, index: Index, settings: SettingsRoute, login: LoginRoute };
const HIDDEN = { includeHiddenElements: true } as const;
const hideAsync = SplashScreen.hideAsync as jest.Mock;

const SERVER = 'https://game.example:443';
const ME: AppIdentity = { version: '1.2.0', platform: 'android' };
const VERDICT = { minVersion: '1.3.0', storeUrl: null, server: SERVER };

/** What an earlier run left on the phone, read as a start reads it. */
function startWithVerdict(): void {
  Storage.setItemSync(APP_UPDATE_STORE_KEY, JSON.stringify({ state: { verdict: VERDICT }, version: 1 }));
  rehydrateAppUpdate();
}

/**
 * Everything of the app that the screen replaces. The navigator stays mounted under the screen, hidden (so a
 * navigation never lands on expo-router's "+not-found" in its place): its screens count as seen only when they
 * are visible.
 */
const appParts = () => ({
  home: screen.queryByTestId('home-scroll') !== null,
  ambient: screen.queryByTestId('ambient', HIDDEN) !== null,
  splash: screen.queryByTestId('splash-overlay', HIDDEN) !== null,
  music: screen.queryByTestId('probe-music', HIDDEN) !== null,
  invite: screen.queryByTestId('probe-invite', HIDDEN) !== null,
  toasts: screen.queryByTestId('probe-toasts', HIDDEN) !== null,
});
const NOTHING_OF_THE_APP = {
  home: false,
  ambient: false,
  splash: false,
  music: false,
  invite: false,
  toasts: false,
};

beforeAll(async () => {
  mockApp.db = await memoryDb();
});

beforeEach(async () => {
  Storage.removeItemSync(APP_UPDATE_STORE_KEY);
  resetAppUpdate({ identity: () => ME, server: () => SERVER });
  // No system splash (Jest lays nothing out, so a held one would keep the Splash over Home): the test of the
  // update screen at a cold start holds it itself.
  resetSystemSplash();
  hideAsync.mockClear();
  await i18n.changeLanguage('he');
  // Reduced Motion: Reanimated's frame loop is one per module, and an ambient canvas left drawing by an earlier
  // test would tie it to that test's fake clock.
  useSettings.setState({ language: 'he', languageSource: 'app', reduceMotion: 'on' });
});

afterEach(() => {
  setAuthDeps(null);
  resetSystemSplash();
  resetAppUpdate();
});

describe('no verdict (no server set a minimum): the app as it was', () => {
  it('Home, with every part of the root layout, and no update screen', async () => {
    await installSignedInPlayer();
    await renderRouter(ROUTES, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByTestId('home-scroll')).toBeOnTheScreen());
    expect(screen.queryByTestId('update-required')).toBeNull();
    expect(appParts()).toMatchObject({ home: true, ambient: true, music: true, invite: true, toasts: true });
    expect(useAppUpdate.getState()).toEqual({
      verdict: null,
      held: false,
      restored: false,
      dismissed: false,
    });
    screen.unmount();
  });

  it('a server that takes this version, an unreachable one, and one whose minimum this app meets change nothing', async () => {
    await installSignedInPlayer();
    let respond: () => ReturnType<CheckFetch> = async () => ({ status: 200 });
    resetAppUpdate({ identity: () => ME, server: () => SERVER, fetch: () => respond() });
    await renderRouter(ROUTES, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByTestId('home-scroll')).toBeOnTheScreen());

    respond = () => Promise.reject(new TypeError('Network request failed'));
    await act(async () => void (await checkAppVersion()));
    respond = async () => ({ status: 503 });
    await act(async () => void (await checkAppVersion()));
    respond = async () => ({ status: 426, text: async () => JSON.stringify(appTooOldBody('1.2.0', null)) });
    await act(async () => void (await checkAppVersion()));
    respond = async () => ({ status: 426, text: async () => '<html>Upgrade Required</html>' });
    await act(async () => void (await checkAppVersion()));

    expect(screen.queryByTestId('update-required')).toBeNull();
    expect(screen.getByTestId('home-scroll')).toBeOnTheScreen();
    screen.unmount();
  });
});

describe('a start with the verdict on the phone', () => {
  it('the update screen is the app: nothing else is mounted, and the system splash goes though the sign-in never settles', async () => {
    const auth = await installSignedInPlayer();
    // A sign-in that never answers (offline with a slow store): the Splash would stay up for ever.
    auth.provider.restore = () => new Promise(() => undefined);
    // A build's cold start: the system splash is held (as the root layout's import leaves it).
    resetSystemSplash('held');
    startWithVerdict();

    await renderRouter(ROUTES, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByTestId('update-required')).toBeOnTheScreen());
    expect(screen.getByRole('header', { name: 'צריך לעדכן את האפליקציה' })).toBeOnTheScreen();
    expect(screen.getByTestId('update-required-versions')).toHaveTextContent(/1\.2\.0.*1\.3\.0/);
    expect(screen.getByRole('button', { name: 'עדכן בחנות' })).toBeOnTheScreen();

    expect(useAuth.getState().status).toBe('loading');
    expect(appParts()).toEqual(NOTHING_OF_THE_APP);
    // Not left under the system splash.
    expect(hideAsync).toHaveBeenCalledTimes(1);
    expect(systemSplashPhase()).toBe('done');
    screen.unmount();
  });

  it('signed in or not, offline or not: still the screen, and practice is not reachable', async () => {
    await installSignedInPlayer();
    startWithVerdict();
    const app = renderRouter(ROUTES, { initialUrl: '/' });
    await app;
    await waitFor(() => expect(screen.getByTestId('update-required')).toBeOnTheScreen());
    await waitFor(() => expect(useAuth.getState().status).toBe('ready'));
    expect(appParts()).toEqual(NOTHING_OF_THE_APP);
    expect(screen.getAllByRole('button')).toHaveLength(1);

    // A room link, or anything else that navigates, changes nothing while it is up: the navigation happens in
    // the hidden navigator (never expo-router's "+not-found" in the screen's place).
    await act(async () => {
      router.push('/settings');
    });
    expect(app.getPathname()).toBe('/settings');
    expect(screen.getByTestId('update-required')).toBeOnTheScreen();
    expect(appParts()).toEqual(NOTHING_OF_THE_APP);
    expect(screen.getAllByRole('button')).toHaveLength(1);

    // The sign-in changing under it (the gate's replace to the login) does not bring a screen of the app up
    // either.
    await act(async () => {
      await signOut();
    });
    await waitFor(() => expect(app.getPathname()).toBe('/login'));
    expect(screen.getByTestId('update-required')).toBeOnTheScreen();
    expect(appParts()).toEqual(NOTHING_OF_THE_APP);
    expect(screen.getAllByRole('button')).toHaveLength(1);

    // The server takes this version again: the app is back where the navigation left it, whole.
    await act(async () => {
      clearAppUpdate();
    });
    await waitFor(() => expect(screen.queryByTestId('update-required')).toBeNull());
    expect(await screen.findByRole('header', { name: 'חוזרים לזירה' })).toBeOnTheScreen();
    expect(appParts()).toMatchObject({ music: true, invite: true, toasts: true });
    screen.unmount();
  });

  it('the app was updated: the same record on the phone means nothing, and the app opens as usual', async () => {
    await installSignedInPlayer();
    resetAppUpdate({ identity: () => ({ version: '1.3.0', platform: 'android' }), server: () => SERVER });
    startWithVerdict();
    expect(useAppUpdate.getState().verdict).toBeNull();
    await renderRouter(ROUTES, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByTestId('home-scroll')).toBeOnTheScreen());
    expect(screen.queryByTestId('update-required')).toBeNull();
    screen.unmount();
  });
});

describe('a verdict while the app runs', () => {
  it('takes the app’s place at once; when the server takes this version again, the app is back', async () => {
    await installSignedInPlayer();
    await renderRouter(ROUTES, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByTestId('home-scroll')).toBeOnTheScreen());

    // Any call's 426 (net/appFetch.ts) with a minimum above this app.
    await act(async () => {
      reportAppTooOld(appTooOldBody('1.3.0', null));
    });
    expect(screen.getByTestId('update-required')).toBeOnTheScreen();
    expect(appParts()).toEqual(NOTHING_OF_THE_APP);
    expect(JSON.parse(Storage.getItemSync(APP_UPDATE_STORE_KEY)!)).toEqual({
      state: { verdict: VERDICT, held: false },
      version: 1,
    });

    // The minimum was lowered: the next check is answered 200.
    setAppUpdateDeps({ fetch: async () => ({ status: 200 }) });
    await act(async () => void (await checkAppVersion()));
    await waitFor(() => expect(screen.queryByTestId('update-required')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('home-scroll')).toBeOnTheScreen());
    expect(appParts()).toMatchObject({ home: true, ambient: true, music: true, invite: true, toasts: true });
    screen.unmount();
  });

  it('up, down and up again in one run: the app and the screen each come back whole', async () => {
    await installSignedInPlayer();
    await renderRouter(ROUTES, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByTestId('home-scroll')).toBeOnTheScreen());
    for (let round = 0; round < 2; round++) {
      await act(async () => {
        reportAppTooOld(appTooOldBody('1.3.0', null));
      });
      expect(screen.getByTestId('update-required')).toBeOnTheScreen();
      expect(appParts()).toEqual(NOTHING_OF_THE_APP);
      await act(async () => {
        clearAppUpdate();
      });
      await waitFor(() => expect(screen.getByTestId('home-scroll')).toBeOnTheScreen());
      expect(screen.queryByTestId('update-required')).toBeNull();
    }
    screen.unmount();
  });
});
