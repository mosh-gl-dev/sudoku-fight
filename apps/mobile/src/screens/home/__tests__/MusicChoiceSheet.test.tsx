import 'react-native-reanimated';

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import Storage from 'expo-sqlite/kv-store';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useAuth } from '../../../auth/authStore';
import { usePendingInvite } from '../../../auth/pendingInvite';
import { ltr } from '../../../components/player';
import { directionProblems } from '../../../components/ui/testing/layout';
import { MUSIC_CONFIG } from '../../../config/music';
import i18n from '../../../i18n';
import { claimOf, useMusicScenes } from '../../../music/musicScene';
import { useRoomStore } from '../../../state/roomStore';
import { useSettings } from '../../../state/settings';
import { type MusicChoiceMoment, musicChoiceWanted } from '../musicChoice';
import { MusicChoiceSheet } from '../MusicChoiceSheet';

/**
 * The first-run music choice (Moshe 28.11.2026: "למשתמש חדש יש להציג את ההגדרות האלו כהחלטה ראשונית"): once, on
 * Home, for a new install, when nothing else of the start is coming; the two sliders on their defaults; any way
 * out keeps them and marks the choice made.
 */

const METRICS = {
  frame: { x: 0, y: 0, width: 320, height: 568 },
  insets: { top: 20, left: 0, right: 0, bottom: 34 },
};

/** Every condition met: the sheet may show. */
const FREE: MusicChoiceMoment = {
  done: false,
  signedIn: true,
  homeShown: true,
  splashGone: true,
  startSettled: true,
  linkBusy: false,
  roomEntering: false,
  gameUnderWay: false,
  updateRequired: false,
};

describe('musicChoiceWanted', () => {
  it('shows for a new player on Home once the start has settled with nothing else coming', () => {
    expect(musicChoiceWanted(FREE)).toBe(true);
  });

  it.each([
    ['the choice was made already (or the player upgraded)', { done: true }],
    ['signed out, or a name to choose first', { signedIn: false }],
    ['another screen over Home', { homeShown: false }],
    ['the Splash still covers Home', { splashGone: false }],
    ['the start has not settled (a way back to a room may come)', { startSettled: false }],
    ['a room link on its way or asked about', { linkBusy: true }],
    ['entering a room (the way back to it)', { roomEntering: true }],
    ['a game, a search or a practice under way (the way back to a ranked game)', { gameUnderWay: true }],
    ['"update required" in place of the app', { updateRequired: true }],
  ])('not when %s', (_why, change) => {
    expect(musicChoiceWanted({ ...FREE, ...change })).toBe(false);
  });
});

describe('MusicChoiceSheet', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await i18n.changeLanguage('he');
    useSettings.setState({
      reduceMotion: 'on',
      menuMusicVolume: MUSIC_CONFIG.defaultVolume.menus,
      gameMusicVolume: MUSIC_CONFIG.defaultVolume.games,
      musicChoiceDone: false,
    });
    useAuth.setState({ status: 'ready', me: null });
    usePendingInvite.setState({ started: true, arrival: null, prompt: null, going: null });
    useRoomStore.setState({ entering: null });
    useMusicScenes.setState({ claims: {} });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const show = async () => {
    await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <MusicChoiceSheet />
      </SafeAreaProvider>,
    );
  };
  const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));

  it('comes a moment after the start settles, with both sliders on their defaults', async () => {
    await show();
    expect(screen.queryByTestId('music-choice')).toBeNull();
    await wait(MUSIC_CONFIG.choiceDelayMs - 1);
    expect(screen.queryByTestId('music-choice')).toBeNull();
    await wait(1);
    expect(screen.getByTestId('music-choice')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'מוזיקת רקע' })).toBeTruthy();
    expect(screen.getByText('אפשר לשנות את זה בכל זמן בהגדרות.')).toBeTruthy();
    expect(screen.getByRole('adjustable', { name: 'מוזיקה בתפריטים' })).toHaveProp('accessibilityValue', {
      min: 0,
      max: 100,
      now: 30,
      text: ltr('30%'),
    });
    expect(screen.getByRole('adjustable', { name: 'מוזיקה במשחקים' })).toHaveProp('accessibilityValue', {
      min: 0,
      max: 100,
      now: 60,
      text: ltr('60%'),
    });
    expect(directionProblems(screen.getByTestId('music-choice-games'))).toEqual([]);
  });

  it('"המשך" keeps what the sliders say and marks the choice made, on disk too', async () => {
    await show();
    await wait(MUSIC_CONFIG.choiceDelayMs);
    // Music only in games: the menus off.
    for (let i = 0; i < 3; i++)
      await fireEvent(screen.getByRole('adjustable', { name: 'מוזיקה בתפריטים' }), 'accessibilityAction', {
        nativeEvent: { actionName: 'decrement' },
      });
    await fireEvent(screen.getByRole('adjustable', { name: 'מוזיקה במשחקים' }), 'accessibilityAction', {
      nativeEvent: { actionName: 'increment' },
    });
    // The games slider is heard while it moves: Home claims the games preview.
    expect(claimOf(useMusicScenes.getState().claims, '/')).toEqual({ kind: 'preview' });
    await fireEvent.press(screen.getByTestId('music-choice-confirm'));
    expect(useSettings.getState()).toMatchObject({
      menuMusicVolume: 0,
      gameMusicVolume: 0.7,
      musicChoiceDone: true,
    });
    expect(JSON.parse(Storage.getItemSync('settings')!)).toMatchObject({
      state: { menuMusicVolume: 0, gameMusicVolume: 0.7, musicChoiceDone: true },
    });
    await wait(1000);
    expect(screen.queryByTestId('music-choice')).toBeNull();
    // Gone with the sheet: the preview's claim too.
    expect(claimOf(useMusicScenes.getState().claims, '/')).toBeNull();
  });

  it('closing it any other way (the close button, the scrim, back) counts as the choice too', async () => {
    for (const way of ['music-choice-close', 'music-choice-scrim', 'back'] as const) {
      useSettings.setState({ musicChoiceDone: false });
      await show();
      await wait(MUSIC_CONFIG.choiceDelayMs);
      if (way === 'back') await fireEvent(screen.getByTestId('music-choice'), 'requestClose');
      // The scrim is hidden from screen readers (the close button says "סגירה"), not from a finger.
      else await fireEvent.press(screen.getByTestId(way, { includeHiddenElements: true }));
      expect({ way, done: useSettings.getState().musicChoiceDone }).toEqual({ way, done: true });
      expect(useSettings.getState()).toMatchObject({ menuMusicVolume: 0.3, gameMusicVolume: 0.6 });
      await screen.unmount();
    }
  });

  it('never shows once made (a restart reads it from disk), nor over what the start still does', async () => {
    useSettings.setState({ musicChoiceDone: true });
    await show();
    await wait(MUSIC_CONFIG.choiceDelayMs * 3);
    expect(screen.queryByTestId('music-choice')).toBeNull();
    await screen.unmount();

    // A room being entered at the start: it waits, and comes once that is over.
    useSettings.setState({ musicChoiceDone: false });
    useRoomStore.setState({ entering: 'back' });
    await show();
    await wait(MUSIC_CONFIG.choiceDelayMs * 3);
    expect(screen.queryByTestId('music-choice')).toBeNull();
    await act(async () => useRoomStore.setState({ entering: null }));
    await wait(MUSIC_CONFIG.choiceDelayMs);
    expect(screen.getByTestId('music-choice')).toBeTruthy();
    // A room link's question comes meanwhile: the sheet steps aside (not done), and is back after it.
    await act(async () =>
      usePendingInvite.setState({ prompt: { question: 'invite', code: 'K7M4QX', open: true } }),
    );
    await wait(1000);
    expect(screen.queryByTestId('music-choice')).toBeNull();
    expect(useSettings.getState().musicChoiceDone).toBe(false);
    await act(async () => usePendingInvite.setState({ prompt: null }));
    await wait(MUSIC_CONFIG.choiceDelayMs);
    expect(screen.getByTestId('music-choice')).toBeTruthy();
  });
});
