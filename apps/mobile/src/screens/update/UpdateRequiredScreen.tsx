import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, BackHandler, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../../components/Icon';
import { ltr } from '../../components/player/format';
import { Button } from '../../components/ui/Button';
import { Enter } from '../../components/ui/Enter';
import { Text } from '../../components/ui/Text';
import { storeLinksOf } from '../../config/appUpdate';
import type { AppIdentity } from '../../net/appFetch';
import { type OpenUrl, openStore } from '../../services/storeLink';
import { hideSystemSplash } from '../../services/systemSplash';
import { startTelemetry } from '../../services/telemetry';
import {
  appUpdateIdentity,
  type AppUpdateVerdict,
  dismissAppUpdate,
  noteUpdateScreenShown,
  practiceWhenBlocked,
} from '../../state/appUpdate';
import { color, radius, size, space, text, tokens } from '../../theme';
import { useReduceMotion } from '../../theme/motion';

/**
 * "צריך לעדכן את האפליקציה" (rooms spec §16.9; docs/design/rooms/rooms-mockups.html, the board
 * "App · Update required") [R46, R54]: the game server no longer takes this version, so this screen is up in
 * place of the whole app (app/_layout.tsx): nothing of the app seen or reached under it, no bottom navigation, no
 * way back, no practice.
 * Android's back leaves the app. It goes only when the app was updated, or the server takes this version again
 * (state/appUpdate.ts).
 *
 * One action: "עדכן בחנות", gold, 60 high. It opens the store's page of the app: the link the server sent, else
 * the built-in ones (config/appUpdate.ts). A store that would not open is said in a line here (the toasts are
 * not mounted). With nowhere to send the player (an iOS build that does not know its App Store id), there is no
 * button, and a line says to update from the store.
 *
 * With APP_UPDATE.allowPracticeWhenBlocked (off: R54 as approved; rooms spec §20.9, the alternative that keeps
 * original spec §25 whole) a second, quiet line, "המשך לאימון", puts the screen away for this run.
 *
 * The two versions are left-to-right isolates (CLAUDE.md), so "1.2.0" keeps its order in Hebrew and Arabic.
 * The entrance is the app's one (Enter); with Reduced Motion it is simply there.
 */
export interface UpdateRequiredScreenProps {
  verdict: AppUpdateVerdict;
  /** This app (state/appUpdate.ts appUpdateIdentity: the one the verdict was judged by); tests pass theirs. */
  identity?: AppIdentity;
  /** Opens a link (React Native's Linking); tests pass theirs. */
  open?: OpenUrl;
  /** The App Store id of an iOS build (EXPO_PUBLIC_IOS_APP_STORE_ID); tests pass theirs. */
  iosStoreId?: string | null;
  /** "המשך לאימון" is offered (APP_UPDATE.allowPracticeWhenBlocked); tests pass theirs. */
  allowPractice?: boolean;
  testID?: string;
}

export function UpdateRequiredScreen({
  verdict,
  identity,
  open,
  iosStoreId,
  allowPractice,
  testID = 'update-required',
}: UpdateRequiredScreenProps) {
  const practice = allowPractice ?? practiceWhenBlocked();
  const { t } = useTranslation('update');
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const me = useMemo(() => identity ?? appUpdateIdentity(), [identity]);
  const links = useMemo(
    () => storeLinksOf(verdict.storeUrl, me.platform, iosStoreId),
    [verdict.storeUrl, me.platform, iosStoreId],
  );
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);

  const title = t('title');
  const body = t('body');
  const versions = t('versions', { yours: ltr(me.version ?? ''), required: ltr(verdict.minVersion) });
  const line = t('ui:state.line', { title, body });

  // Never left under the system splash: at a start with the verdict on the phone, this is the first screen.
  useEffect(() => hideSystemSplash({ handOver: false }), []);

  // One `app_update_required` per run, and the usage reports start here too: the layout starts them only once
  // the app's first screen is up, which it never is under this one.
  useEffect(() => {
    noteUpdateScreenShown(verdict.minVersion);
    startTelemetry();
  }, [verdict.minVersion]);

  // Android's back leaves the app: there is nothing behind this screen to go back to.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, []);

  // Screen readers hear it as it takes the app's place (iOS: an announcement; Android: the title is a live region).
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(line);
  }, [line]);

  const update = useCallback(() => {
    if (opening) return;
    setOpening(true);
    setFailed(false);
    void openStore(links, open).then((opened) => {
      setFailed(!opened);
      setOpening(false);
    });
  }, [links, open, opening]);

  return (
    <View style={styles.screen} testID={testID}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space[12] }]}
        alwaysBounceVertical={false}
      >
        <Enter kind="rise" enabled={!reduce} style={styles.state}>
          <View style={styles.icon}>
            <Icon name="arrowUp" size={ICON} color={color.accent} />
          </View>
          <Text
            style={styles.title}
            accessibilityRole="header"
            accessibilityLiveRegion="polite"
            testID={`${testID}-title`}
          >
            {title}
          </Text>
          <Text style={styles.body} testID={`${testID}-body`}>
            {body}
          </Text>
          <View style={styles.tag}>
            <Text style={styles.tagText} testID={`${testID}-versions`}>
              {versions}
            </Text>
          </View>
          {links.length === 0 ? (
            <Text style={styles.note} testID={`${testID}-no-store`}>
              {t('noStore')}
            </Text>
          ) : null}
        </Enter>
      </ScrollView>
      {links.length > 0 || practice ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + space[15] }]}>
          {failed ? (
            <Text style={styles.failed} accessibilityLiveRegion="polite" testID={`${testID}-store-failed`}>
              {t('storeFailed')}
            </Text>
          ) : null}
          {links.length > 0 ? (
            <Button
              label={t('button')}
              size="lg"
              loading={opening}
              onPress={update}
              accessibilityHint={t('buttonHint')}
              testID={`${testID}-store`}
            />
          ) : null}
          {practice ? (
            <Button
              label={t('practice')}
              variant="ghost"
              onPress={dismissAppUpdate}
              accessibilityHint={t('practiceHint')}
              testID={`${testID}-practice`}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The screen as the root layout shows it in place of everything else (app/_layout.tsx): the app's ground, the
 * light status bar and the gesture root its button's press needs, and nothing of the app around it: no prompt,
 * no toasts, no music, no Splash.
 *
 * The app's navigator stays mounted under it, out of sight (display none), out of reach (no touches) and out of
 * the screen readers' way. expo-router's root shows only its focused route, so a navigation that no mounted
 * navigator takes (a room link, the sign-in gate's replace on a sign-out) would switch the whole root to the
 * built-in "+not-found" page, this screen with it. With the navigator there, such a navigation happens out of
 * sight, and this screen stays.
 */
export function UpdateRequiredRoot({ verdict }: { verdict: AppUpdateVerdict }) {
  return (
    <GestureHandlerRootView style={styles.screen}>
      <StatusBar style="light" />
      <View
        style={styles.away}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID="update-required-away"
      >
        <Stack screenOptions={{ headerShown: false }} />
      </View>
      {/* Last, so its Android back handler is the newest: back leaves the app, never a screen under it. */}
      <UpdateRequiredScreen verdict={verdict} />
    </GestureHandlerRootView>
  );
}

/** The mockup's 72 circle with a 34 arrow, from the tokens. */
const CIRCLE = size.ctaHero - space[10];
const ICON = size.icon.nav + space[5];

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    // Opaque, as the error screen is: it is up in place of the whole layout, the wandering digits' layer with
    // it, so nothing else paints the ground under it.
    backgroundColor: color.bg,
  },
  away: { display: 'none' },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: tokens.layout.gutterHome,
    paddingBottom: space[10],
  },
  state: { alignItems: 'center', gap: space[6] },
  icon: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.iconBg.warning,
  },
  title: { ...text('h1'), color: color.text, textAlign: 'center', marginTop: space[4] },
  body: { ...text('bodyLong'), color: color.textMuted, textAlign: 'center' },
  tag: {
    marginTop: space[2],
    paddingHorizontal: space[5],
    paddingVertical: space[3],
    borderRadius: radius.xs,
    borderWidth: tokens.border.hairline,
    borderColor: color.border,
    backgroundColor: color.surface2,
  },
  tagText: { ...text('caption'), color: color.textMuted, textAlign: 'center' },
  note: { ...text('bodyLong'), color: color.text, textAlign: 'center', marginTop: space[4] },
  footer: { paddingHorizontal: tokens.layout.gutterHome, gap: space[6] },
  failed: { ...text('bodyLong'), color: color.text, textAlign: 'center' },
});
