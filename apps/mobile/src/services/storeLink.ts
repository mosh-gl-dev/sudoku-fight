import { Linking } from 'react-native';

/** Opens a link in whatever app takes it; rejects when none does (React Native's Linking.openURL). */
export type OpenUrl = (url: string) => Promise<unknown>;

/**
 * "עדכן בחנות" (rooms spec §16.9, config/appUpdate.ts storeLinksOf): opens the first of `links` that opens, in
 * order (Android: the Play app, then Play's web page). False when none did, or there was none: the screen then
 * says so in a line of its own.
 */
export async function openStore(
  links: readonly string[],
  open: OpenUrl = (url) => Linking.openURL(url),
): Promise<boolean> {
  for (const link of links) {
    try {
      await open(link);
      return true;
    } catch {
      // the next one
    }
  }
  return false;
}
