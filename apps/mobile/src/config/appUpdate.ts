import type { AppPlatform } from '@sudoku-fight/protocol';

/**
 * "The app is too old" on the phone (rooms spec §3.5, §16.3, §16.9, §19; work plan stage 16) [R46, R54]: when
 * the app asks the game server whether it is still new enough, what it does while a game is on, and where
 * "עדכן בחנות" leads. Each value is a default built as a setting (CLAUDE.md), read by the code it names
 * (state/appUpdate.ts, screens/update).
 *
 * The mechanism is off until a server sets a minimum: with none, no request is ever answered 426 and nothing
 * here does anything but ask.
 */
export interface AppUpdateSettings {
  /** A check (GET /health with the app's version) gives up after this long; no answer changes nothing. */
  checkTimeoutMs: number;
  /**
   * While the "update required" screen is shown and the app is in the foreground, it asks again this often, so
   * a minimum the admin lowered lets the app back in within a minute (and at once on a return to the
   * foreground).
   */
  recheckMs: number;
  /**
   * A verdict that arrives while an online game is being played waits for that game's end: the server never
   * cuts a running game for a minimum raised meanwhile, and neither does the app. False: the screen shows at
   * once.
   */
  deferDuringOnlineGame: boolean;
  /**
   * A verdict that was still waiting for a game's end when the app was closed (Android killed it in the
   * background, a crash) is kept on the phone as waiting. At the next start it waits this long for that game to
   * come back (the ranked game's quiet rejoin, the friends room's way back; the server never refuses either for
   * the version) [R77]. A game that comes back holds it to its end; none by then: the screen shows.
   */
  heldAtStartMs: number;
  /**
   * The alternative of rooms spec §20.9, which keeps original spec §25 (practice without internet) whole: the
   * screen gets a second line, "המשך לאימון", that puts it away for this run. Practice, bot practice and staged
   * practice work; anything online is still refused by the server, and the next start shows the screen again.
   * False (R54 as approved): the screen is the whole app.
   */
  allowPracticeWhenBlocked: boolean;
}

export const APP_UPDATE: AppUpdateSettings = {
  checkTimeoutMs: 5000,
  recheckMs: 60_000,
  deferDuringOnlineGame: true,
  heldAtStartMs: 60_000,
  allowPracticeWhenBlocked: false,
};

/** The app's id in Google Play (app.json android.package). */
export const ANDROID_PACKAGE = 'com.mosheg.sudokufight';

/** A numeric App Store id, or null. */
export function iosStoreIdOf(value: string | undefined): string | null {
  const id = value?.trim() ?? '';
  return /^\d{5,15}$/.test(id) ? id : null;
}

/**
 * Where the store's page of this app is when the server's answer names none (its STORE_URL_* are not set), in
 * the order to try:
 * - Android: the Play app itself, then Play's web page;
 * - iOS: the App Store app, when the build knows the app's id there (EXPO_PUBLIC_IOS_APP_STORE_ID; there is no
 *   iOS build yet), else nothing: the screen then says to update from the App Store, with no button.
 */
export function builtInStoreLinks(
  platform: AppPlatform | null,
  // By its name: Metro inlines EXPO_PUBLIC_* only when read this way.
  iosStoreId: string | null = iosStoreIdOf(process.env.EXPO_PUBLIC_IOS_APP_STORE_ID),
): readonly string[] {
  if (platform === 'android')
    return [
      `market://details?id=${ANDROID_PACKAGE}`,
      `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`,
    ];
  if (platform === 'ios' && iosStoreId !== null) return [`itms-apps://apps.apple.com/app/id${iosStoreId}`];
  return [];
}

/**
 * The links "עדכן בחנות" tries, in order: the server's (https, protocol appTooOldOf) first, then the built-in
 * ones. Empty: there is nowhere to send the player, and the screen shows no button.
 */
export function storeLinksOf(
  storeUrl: string | null,
  platform: AppPlatform | null,
  iosStoreId?: string | null,
): readonly string[] {
  const builtIn = builtInStoreLinks(platform, iosStoreId);
  return storeUrl === null ? builtIn : [storeUrl, ...builtIn.filter((link) => link !== storeUrl)];
}
