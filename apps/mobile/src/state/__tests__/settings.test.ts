import Storage from 'expo-sqlite/kv-store';

import { musicPrefsOf, useSettings } from '../settings';

/**
 * The settings are read and written synchronously (work plan stage 13): the language is there from the
 * first render, and a change is on disk before the app restarts for it. From 1.1.0 the language may be
 * "שפת המכשיר" ('system'), and where the choice came from is saved too (localization plan 0א, D102).
 */

const onDisk = () =>
  JSON.parse(Storage.getItemSync('settings') ?? 'null') as { state: object; version: number } | null;

describe('settings persistence', () => {
  it('starts on "שפת המכשיר" (D102), and writes a change at once', () => {
    expect(useSettings.getState()).toMatchObject({ language: 'system', languageSource: 'default' });
    useSettings.getState().setLanguage('en');
    useSettings.getState().setReduceMotion('on');
    expect(onDisk()).toEqual({
      state: {
        language: 'en',
        languageSource: 'app',
        appLocalesSeen: null,
        systemLocaleSeen: null,
        sound: true,
        haptics: true,
        reduceMotion: 'on',
        menuMusicVolume: 0.3,
        gameMusicVolume: 0.6,
        musicChoiceDone: false,
      },
      version: 5,
    });
    useSettings.getState().setLanguage('he');
    expect(onDisk()?.state).toMatchObject({ language: 'he' });
    useSettings.getState().setLanguage('system', 'system');
    expect(onDisk()?.state).toMatchObject({ language: 'system', languageSource: 'system' });
  });

  it('reads the saved settings without waiting', () => {
    useSettings.setState({ language: 'he', sound: true });
    // Another run saved these (setState above wrote too: the store saves every change).
    Storage.setItemSync(
      'settings',
      JSON.stringify({
        state: { language: 'en', languageSource: 'app', sound: false, haptics: true, reduceMotion: 'on' },
        version: 3,
      }),
    );
    void useSettings.persist.rehydrate();
    // No await: already there.
    expect(useSettings.getState()).toMatchObject({ language: 'en', sound: false, reduceMotion: 'on' });
    expect(useSettings.persist.hasHydrated()).toBe(true);
  });

  it("a player's settings from before 1.1.0 keep their language, as their own choice (D102)", () => {
    Storage.setItemSync(
      'settings',
      JSON.stringify({
        state: { language: 'he', sound: false, haptics: true, reduceMotion: 'on' },
        version: 1,
      }),
    );
    void useSettings.persist.rehydrate();
    expect(useSettings.getState()).toMatchObject({
      language: 'he',
      languageSource: 'migrated',
      appLocalesSeen: null,
      systemLocaleSeen: null,
      sound: false,
      reduceMotion: 'on',
    });
    expect(onDisk()).toMatchObject({ state: { language: 'he', languageSource: 'migrated' }, version: 5 });
  });

  it('reduced motion starts off (Moshe, 31.10.2026), and an older record that held the old default takes it', () => {
    expect(useSettings.getInitialState().reduceMotion).toBe('off');
    const saved = { language: 'en', languageSource: 'app', appLocalesSeen: null, systemLocaleSeen: null };
    Storage.setItemSync(
      'settings',
      JSON.stringify({ state: { ...saved, sound: true, haptics: true, reduceMotion: 'system' }, version: 2 }),
    );
    void useSettings.persist.rehydrate();
    expect(useSettings.getState()).toMatchObject({
      language: 'en',
      languageSource: 'app',
      reduceMotion: 'off',
    });
    expect(onDisk()).toMatchObject({ state: { reduceMotion: 'off' }, version: 5 });
    // A choice the player made stays: 'on' from before, and 'system' chosen from now on.
    Storage.setItemSync(
      'settings',
      JSON.stringify({ state: { ...saved, sound: true, haptics: true, reduceMotion: 'on' }, version: 2 }),
    );
    void useSettings.persist.rehydrate();
    expect(useSettings.getState().reduceMotion).toBe('on');
    Storage.setItemSync(
      'settings',
      JSON.stringify({ state: { ...saved, sound: true, haptics: true, reduceMotion: 'system' }, version: 3 }),
    );
    void useSettings.persist.rehydrate();
    expect(useSettings.getState().reduceMotion).toBe('system');
  });

  it("the music's volumes (28.11.2026): menus 30% and games 60% to start, each kept in 0..1", () => {
    expect(useSettings.getInitialState()).toMatchObject({
      menuMusicVolume: 0.3,
      gameMusicVolume: 0.6,
      musicChoiceDone: false,
    });
    useSettings.getState().setMenuMusicVolume(0.35);
    useSettings.getState().setGameMusicVolume(0.8);
    expect(onDisk()).toMatchObject({ state: { menuMusicVolume: 0.35, gameMusicVolume: 0.8 }, version: 5 });
    useSettings.getState().setMenuMusicVolume(3);
    expect(useSettings.getState().menuMusicVolume).toBe(1);
    useSettings.getState().setGameMusicVolume(-1);
    expect(useSettings.getState()).toMatchObject({ menuMusicVolume: 1, gameMusicVolume: 0 });
    // Not a number (NaN would be saved as null): ignored, by both.
    useSettings.getState().setGameMusicVolume(Number.NaN);
    useSettings.getState().setMenuMusicVolume(Number.POSITIVE_INFINITY);
    expect(useSettings.getState()).toMatchObject({ menuMusicVolume: 1, gameMusicVolume: 0 });
    expect(onDisk()).toMatchObject({ state: { menuMusicVolume: 1, gameMusicVolume: 0 } });
    // The same value again writes nothing new (the slider sends each step of a drag).
    const before = useSettings.getState();
    useSettings.getState().setGameMusicVolume(0);
    useSettings.getState().setMusicChoiceDone(before.musicChoiceDone);
    expect(useSettings.getState()).toBe(before);
    // The first-run choice, made and kept.
    useSettings.getState().setMusicChoiceDone(true);
    expect(onDisk()).toMatchObject({ state: { musicChoiceDone: true } });
  });

  describe('an older record is not a new player: the first-run choice counts as made', () => {
    const saved = { language: 'en', languageSource: 'app', appLocalesSeen: null, systemLocaleSeen: null };
    const rehydrate = (state: object, version: number) => {
      // The store held something else before: the record decides.
      useSettings.setState({ menuMusicVolume: 0.9, gameMusicVolume: 0.1, musicChoiceDone: false });
      Storage.setItemSync('settings', JSON.stringify({ state, version }));
      void useSettings.persist.rehydrate();
    };

    it('version 3 (no music yet): the defaults, and the choice made', () => {
      rehydrate({ ...saved, sound: false, haptics: true, reduceMotion: 'on' }, 3);
      expect(useSettings.getState()).toMatchObject({
        menuMusicVolume: 0.3,
        gameMusicVolume: 0.6,
        musicChoiceDone: true,
        sound: false,
        reduceMotion: 'on',
      });
      expect(onDisk()).toMatchObject({
        state: { menuMusicVolume: 0.3, gameMusicVolume: 0.6, musicChoiceDone: true },
        version: 5,
      });
      expect(onDisk()?.state).not.toHaveProperty('musicVolume');
    });

    it('version 4: its one volume is the games’, and the menus’ up to 30% (off stays off in both)', () => {
      const v4 = { ...saved, sound: true, haptics: true, reduceMotion: 'on' };
      rehydrate({ ...v4, musicVolume: 0.8 }, 4);
      expect(useSettings.getState()).toMatchObject({
        menuMusicVolume: 0.3,
        gameMusicVolume: 0.8,
        musicChoiceDone: true,
      });
      expect(onDisk()).toMatchObject({
        state: { menuMusicVolume: 0.3, gameMusicVolume: 0.8, musicChoiceDone: true },
        version: 5,
      });
      expect(onDisk()?.state).not.toHaveProperty('musicVolume');

      rehydrate({ ...v4, musicVolume: 0.2 }, 4);
      expect(useSettings.getState()).toMatchObject({ menuMusicVolume: 0.2, gameMusicVolume: 0.2 });

      rehydrate({ ...v4, musicVolume: 0 }, 4);
      expect(useSettings.getState()).toMatchObject({
        menuMusicVolume: 0,
        gameMusicVolume: 0,
        musicChoiceDone: true,
      });

      // No volume, or one that is not a volume: the defaults (the choice still made).
      for (const musicVolume of [undefined, null, 'loud', 1.5, -0.1]) {
        rehydrate({ ...v4, musicVolume }, 4);
        expect(useSettings.getState()).toMatchObject({
          menuMusicVolume: 0.3,
          gameMusicVolume: 0.6,
          musicChoiceDone: true,
        });
      }
    });

    it('version 5 keeps what was saved; a value that is not a volume takes its default', () => {
      const v5 = { ...saved, sound: true, haptics: true, reduceMotion: 'off' };
      rehydrate({ ...v5, menuMusicVolume: 0, gameMusicVolume: 0.45, musicChoiceDone: false }, 5);
      expect(useSettings.getState()).toMatchObject({
        menuMusicVolume: 0,
        gameMusicVolume: 0.45,
        musicChoiceDone: false,
      });
      rehydrate({ ...v5, menuMusicVolume: 0.7, gameMusicVolume: 0, musicChoiceDone: true }, 5);
      expect(useSettings.getState()).toMatchObject({
        menuMusicVolume: 0.7,
        gameMusicVolume: 0,
        musicChoiceDone: true,
      });
      rehydrate({ ...v5, menuMusicVolume: null, gameMusicVolume: 7, musicChoiceDone: false }, 5);
      expect(useSettings.getState()).toMatchObject({
        menuMusicVolume: 0.3,
        gameMusicVolume: 0.6,
        musicChoiceDone: false,
      });
    });
  });

  describe('no record: a new install, unless the app ran here before (the install id)', () => {
    afterEach(() => Storage.removeItemSync('telemetry.installId'));

    const rehydrateWithoutRecord = () => {
      useSettings.setState({ menuMusicVolume: 0.3, gameMusicVolume: 0.6, musicChoiceDone: false });
      Storage.removeItemSync('settings');
      void useSettings.persist.rehydrate();
    };

    it('an older install that never wrote settings (Android 12 and older) is not asked', () => {
      Storage.setItemSync('telemetry.installId', '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b');
      rehydrateWithoutRecord();
      expect(useSettings.getState()).toMatchObject({
        menuMusicVolume: 0.3,
        gameMusicVolume: 0.6,
        musicChoiceDone: true,
      });
    });

    it('a new install (no install id yet) is asked', () => {
      rehydrateWithoutRecord();
      expect(useSettings.getState().musicChoiceDone).toBe(false);
    });

    it('the record is written on the first start, so the next start is not taken for an older install', () => {
      const id = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
      // A fresh run of the app: the settings module loaded anew (the key-value store mock is shared, so the
      // keys are cleared by hand).
      const startApp = () => {
        let store: typeof useSettings | undefined;
        jest.isolateModules(() => {
          // eslint-disable-next-line @typescript-eslint/no-require-imports -- a new copy of the module, as on a start
          store =(require('../settings') as typeof import('../settings')).useSettings;
        });
        return store!;
      };
      Storage.removeItemSync('settings');
      startApp();
      expect(onDisk()).toMatchObject({
        state: { menuMusicVolume: 0.3, gameMusicVolume: 0.6, musicChoiceDone: false },
        version: 5,
      });
      // Telemetry made the install id later in that run; the app was killed with the choice still open.
      Storage.setItemSync('telemetry.installId', id);
      expect(startApp().getState().musicChoiceDone).toBe(false);

      // An older install's first start of this version: the record it writes says the choice is made.
      Storage.removeItemSync('settings');
      expect(startApp().getState().musicChoiceDone).toBe(true);
      expect(onDisk()).toMatchObject({ state: { musicChoiceDone: true }, version: 5 });
    });
  });

  it('the music part of a record, by its version (musicPrefsOf)', () => {
    const done = { musicChoiceDone: true };
    expect(musicPrefsOf({}, 1)).toEqual({ menuMusicVolume: 0.3, gameMusicVolume: 0.6, ...done });
    expect(musicPrefsOf({ musicVolume: 0.5 }, 3)).toEqual({
      menuMusicVolume: 0.3,
      gameMusicVolume: 0.6,
      ...done,
    });
    expect(musicPrefsOf({ musicVolume: 0.5 }, 4)).toEqual({
      menuMusicVolume: 0.3,
      gameMusicVolume: 0.5,
      ...done,
    });
    expect(musicPrefsOf({ musicVolume: 0.1 }, 4)).toEqual({
      menuMusicVolume: 0.1,
      gameMusicVolume: 0.1,
      ...done,
    });
    expect(musicPrefsOf({ musicVolume: 1 }, 4)).toEqual({
      menuMusicVolume: 0.3,
      gameMusicVolume: 1,
      ...done,
    });
    expect(musicPrefsOf(null, 4)).toEqual({ menuMusicVolume: 0.3, gameMusicVolume: 0.6, ...done });
    expect(musicPrefsOf({ menuMusicVolume: 0.25, gameMusicVolume: 1, musicChoiceDone: false }, 5)).toEqual({
      menuMusicVolume: 0.25,
      gameMusicVolume: 1,
      musicChoiceDone: false,
    });
    // A version 5 record without the flag was not written by this app: not a new player either.
    expect(musicPrefsOf({ menuMusicVolume: 0.25 }, 5)).toEqual({
      menuMusicVolume: 0.25,
      gameMusicVolume: 0.6,
      ...done,
    });
  });
});
