import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import { MUSIC_CONFIG } from '../config/music';
import {
  defaultLanguagePrefs,
  type LanguagePrefs,
  languagePrefsOf,
  type LanguageSetting,
  type LanguageSource,
  SETTINGS_STORE_KEY,
  SETTINGS_VERSION,
} from '../i18n/languageRules';
import { INSTALL_ID_KEY } from '../services/telemetry/ids';

/**
 * Read and written synchronously (work plan stage 13). The settings are in the store from the first render,
 * so the root layout never applies the device's language and direction before the player's (which would
 * restart the app into the wrong one), and a language change is on disk before the app restarts for it.
 */
export const syncSettingsStorage: StateStorage = {
  getItem: (name) => Storage.getItemSync(name),
  setItem: (name, value) => Storage.setItemSync(name, value),
  removeItem: (name) => void Storage.removeItemSync(name),
};

/**
 * The player's settings on this phone (spec §4.1 "Settings": sound, haptics, language, reduced motion).
 * Kept in expo-sqlite's key-value store, so they survive restarts.
 *
 * The language (localization plan 0א, D102): 'system' ("שפת המכשיר", where a new install starts) or a language
 * the player chose, with where the choice came from and what the system last said (i18n/languageRules.ts, which
 * also reads this record before the store exists, for i18n/index.ts). Version 2 from 1.1.0: a version 1 record
 * keeps its language as the player's choice (D102). A change of language goes through i18n/languageSync.ts
 * chooseLanguage, which also tells Android 13+; setLanguage alone is for the design system and tests.
 */
export type ReduceMotionSetting = 'system' | 'on' | 'off';

/**
 * Reduced motion starts off, whatever the phone says (Moshe, 31.10.2026: "ברירת מחדל של הפחתת תנועה צריך להיות
 * שלילי"); the player turns it on, or to "כמו במכשיר", in Settings. A record from before (version 2 or older)
 * that still held the old default, 'system', takes the new one.
 */
export const DEFAULT_REDUCE_MOTION: ReduceMotionSetting = 'off';
const REDUCE_MOTION_OFF_SINCE = 3;

/**
 * The music (config/music.ts, services/music.ts). Version 4 (Moshe 26.11.2026: "להחליש עד כיבוי את המוזיקה
 * בסקרול קטן"): one volume, 0..1, 0 off. Version 5 (Moshe 28.11.2026: "הפרדה במוזיקת רקע בתפריטים ובמשחקים ...
 * ברירת מחדל תפריטים 30 משחקים 60. למשתמש חדש יש להציג את ההגדרות האלו כהחלטה ראשונית"): a volume for the
 * menus and one for the games, each 0 = off, and whether the player has made the first-run choice of them
 * (screens/home/MusicChoiceSheet.tsx).
 */
const MUSIC_VOLUME_SINCE = 4;
const MUSIC_SPLIT_SINCE = 5;

/** The music part of the settings. */
export interface MusicPrefs {
  menuMusicVolume: number;
  gameMusicVolume: number;
  /**
   * The first-run choice of the two volumes was made (or closed): it never shows again. False only for a new
   * install until then; a player from before it (a record of version 4 or older) is not a new player.
   */
  musicChoiceDone: boolean;
}

const isVolume = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

/** What a new install starts with: the defaults (30% and 60%), the choice still to make. */
export const defaultMusicPrefs = (): MusicPrefs => ({
  menuMusicVolume: MUSIC_CONFIG.defaultVolume.menus,
  gameMusicVolume: MUSIC_CONFIG.defaultVolume.games,
  musicChoiceDone: false,
});

/**
 * The music part of a saved record of `version` (there is a record: this is not a new install, so the choice
 * counts as made unless the record says otherwise):
 * - before version 4 (no music yet): the defaults;
 * - version 4: its one volume is the games', and the menus' too up to their default (a player who had turned the
 *   music off keeps it off in both; one who had it loud gets the quieter menus); no valid volume: the defaults;
 * - version 5 on: as saved, a value that is not a volume by its default.
 */
export function musicPrefsOf(state: unknown, version: number): MusicPrefs {
  const s = (typeof state === 'object' && state !== null ? state : {}) as Record<string, unknown>;
  const defaults = defaultMusicPrefs();
  if (version < MUSIC_VOLUME_SINCE) return { ...defaults, musicChoiceDone: true };
  if (version < MUSIC_SPLIT_SINCE) {
    const v = s.musicVolume;
    return isVolume(v)
      ? { menuMusicVolume: Math.min(v, defaults.menuMusicVolume), gameMusicVolume: v, musicChoiceDone: true }
      : { ...defaults, musicChoiceDone: true };
  }
  return {
    menuMusicVolume: isVolume(s.menuMusicVolume) ? s.menuMusicVolume : defaults.menuMusicVolume,
    gameMusicVolume: isVolume(s.gameMusicVolume) ? s.gameMusicVolume : defaults.gameMusicVolume,
    musicChoiceDone: typeof s.musicChoiceDone === 'boolean' ? s.musicChoiceDone : true,
  };
}

/**
 * No settings record, yet the app ran on this phone before: until version 5 nothing wrote the record unless the
 * player changed a setting (or the language sync did, only on Android 13+ and iOS), so a long-time player on
 * Android 12 or older can have none, and must not be taken for a new one (Moshe 28.11.2026: "למשתמש חדש").
 * Every earlier build saved the telemetry install id (services/telemetry/ids.ts) on its first run; this build
 * reads it here, before telemetry starts and could make one for a truly new install.
 */
function ranBeforeWithoutRecord(): boolean {
  try {
    return !!Storage.getItemSync(INSTALL_ID_KEY);
  } catch {
    return false;
  }
}

/**
 * A volume setter's change (the sliders send each step of a drag, the same one again too): only a new value is
 * written, in 0..1. Not a number (NaN would be saved as null): ignored.
 */
function volumeChange(
  key: 'menuMusicVolume' | 'gameMusicVolume',
  volume: number,
  s: SettingsState,
): Partial<SettingsState> {
  if (typeof volume !== 'number' || !Number.isFinite(volume)) return s;
  const next = Math.min(1, Math.max(0, volume));
  return next === s[key] ? s : { [key]: next };
}

export interface SettingsState extends LanguagePrefs, MusicPrefs {
  sound: boolean;
  haptics: boolean;
  reduceMotion: ReduceMotionSetting;
  /** The language setting, chosen in the app unless `source` says otherwise. */
  setLanguage: (language: LanguageSetting, source?: LanguageSource) => void;
  /** The language setting's fields, as i18n/languageSync.ts reconciles them with the system. */
  setLanguagePrefs: (prefs: Partial<LanguagePrefs>) => void;
  setSound: (on: boolean) => void;
  setHaptics: (on: boolean) => void;
  setReduceMotion: (value: ReduceMotionSetting) => void;
  /** The menus' music volume, 0..1; 0 is off (the sound effects have their own switch, `sound`). */
  setMenuMusicVolume: (volume: number) => void;
  /** The games' music volume (a game, a stage), 0..1; 0 is off. */
  setGameMusicVolume: (volume: number) => void;
  /** The first-run choice was made (true), or is to be shown again (false: the "בדיקה" section's reset). */
  setMusicChoiceDone: (done: boolean) => void;
}

type Persisted = Pick<
  SettingsState,
  keyof LanguagePrefs | keyof MusicPrefs | 'sound' | 'haptics' | 'reduceMotion'
>;

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      ...defaultLanguagePrefs(),
      sound: true,
      haptics: true,
      reduceMotion: DEFAULT_REDUCE_MOTION,
      ...defaultMusicPrefs(),
      setLanguage: (language, languageSource = 'app') => set({ language, languageSource }),
      setLanguagePrefs: (prefs) => set(prefs),
      setSound: (sound) => set({ sound }),
      setHaptics: (haptics) => set({ haptics }),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      setMenuMusicVolume: (volume) => set((s) => volumeChange('menuMusicVolume', volume, s)),
      setGameMusicVolume: (volume) => set((s) => volumeChange('gameMusicVolume', volume, s)),
      setMusicChoiceDone: (musicChoiceDone) =>
        set((s) => (s.musicChoiceDone === musicChoiceDone ? s : { musicChoiceDone })),
    }),
    {
      name: SETTINGS_STORE_KEY,
      version: SETTINGS_VERSION,
      storage: createJSONStorage(() => syncSettingsStorage),
      // Version 1 (until 1.0.4): { language: 'he' | 'en', sound, haptics, reduceMotion }. Version 2 (1.1.0): the
      // language fields. Version 3: reduced motion's default is off. Version 4: the music's volume (the default
      // for a record from before). Version 5: the menus' and the games' volumes, and the first-run choice
      // (musicPrefsOf: made, for every record from before); the one volume of version 4 goes.
      migrate: (persisted, version) => {
        const { musicVolume: _single, ...saved } = (persisted ?? {}) as Partial<Persisted> & {
          musicVolume?: unknown;
        };
        const oldDefault = version < REDUCE_MOTION_OFF_SINCE && saved.reduceMotion === 'system';
        return {
          ...saved,
          ...languagePrefsOf(persisted, version),
          ...(oldDefault ? { reduceMotion: DEFAULT_REDUCE_MOTION } : {}),
          ...musicPrefsOf(persisted, version),
        };
      },
      // A record of this version is not migrated: its music part is read the same way (a broken volume by its
      // default). No record: a new install (the store's own state, the choice still to make), unless the app ran
      // here before (ranBeforeWithoutRecord: a player from before is not asked).
      merge: (persisted, current) =>
        persisted === undefined || persisted === null
          ? ranBeforeWithoutRecord()
            ? { ...current, musicChoiceDone: true }
            : current
          : {
              ...current,
              ...(persisted as Partial<Persisted>),
              ...musicPrefsOf(persisted, SETTINGS_VERSION),
            },
      partialize: (s): Persisted => ({
        language: s.language,
        languageSource: s.languageSource,
        appLocalesSeen: s.appLocalesSeen,
        systemLocaleSeen: s.systemLocaleSeen,
        sound: s.sound,
        haptics: s.haptics,
        reduceMotion: s.reduceMotion,
        menuMusicVolume: s.menuMusicVolume,
        gameMusicVolume: s.gameMusicVolume,
        musicChoiceDone: s.musicChoiceDone,
      }),
    },
  ),
);

/**
 * The record is on disk from the first run on, even if the player never changes a setting (until version 5 it
 * was written only by a change, or by the language sync on Android 13+ and iOS): the next version bump then
 * meets a record, and a new player who closes the app with the first-run choice still open is asked again
 * (the record says musicChoiceDone false, though the install id is there by then).
 */
try {
  if (syncSettingsStorage.getItem(SETTINGS_STORE_KEY) === null) void useSettings.setState((s) => s);
} catch {
  // No disk: the settings live in memory for this run, as they would anyway.
}

/** The language part of the settings now. */
export const languagePrefs = (s: LanguagePrefs = useSettings.getState()): LanguagePrefs => ({
  language: s.language,
  languageSource: s.languageSource,
  appLocalesSeen: s.appLocalesSeen,
  systemLocaleSeen: s.systemLocaleSeen,
});
