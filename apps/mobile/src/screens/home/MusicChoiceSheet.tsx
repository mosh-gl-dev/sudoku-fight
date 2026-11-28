import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { needsNewName } from '../../api/me';
import { usePendingInvite } from '../../auth/pendingInvite';
import { useAuth } from '../../auth/authStore';
import { useScreenFocused } from '../../avatars/useScreenFocused';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Sheet';
import { Text } from '../../components/ui/Text';
import { MUSIC_CONFIG } from '../../config/music';
import { useGameStore } from '../../game/gameStore';
import { useSystemSplashCovering } from '../../services/systemSplash';
import { shownVerdict, useAppUpdate } from '../../state/appUpdate';
import { useRoomStore } from '../../state/roomStore';
import { useSettings } from '../../state/settings';
import { color, radius, space, text, tokens } from '../../theme';
import { musicChoiceWanted } from './musicChoice';
import { MusicSliders } from './MusicSliders';

/** Home's route: the games slider's preview claims its music (music/useMusicPreview.ts). */
const HOME_ROUTE = '/';

/** Whether the first-run choice may show now (musicChoice.ts), from the app's stores and Home's focus. */
function useMusicChoiceWanted(): boolean {
  const done = useSettings((s) => s.musicChoiceDone);
  const signedIn = useAuth((s) => s.status === 'ready' && !needsNewName(s.me));
  const homeShown = useScreenFocused();
  const splashGone = !useSystemSplashCovering();
  const startSettled = usePendingInvite((s) => s.started);
  const linkBusy = usePendingInvite((s) => s.arrival !== null || s.prompt !== null || s.going !== null);
  const roomEntering = useRoomStore((s) => s.entering !== null);
  const gameUnderWay = useGameStore((s) => s.session !== null || s.online !== null);
  const updateRequired = useAppUpdate((s) => shownVerdict(s) !== null);
  return musicChoiceWanted({
    done,
    signedIn,
    homeShown,
    splashGone,
    startSettled,
    linkBusy,
    roomEntering,
    gameUnderWay,
    updateRequired,
  });
}

/**
 * "מוזיקת רקע", the first-run choice (Moshe 28.11.2026: "למשתמש חדש יש להציג את ההגדרות האלו כהחלטה ראשונית"):
 * a sheet on Home, once, for a new install (state/settings.ts musicChoiceDone; a player from an older version
 * already has music and is not asked). It comes config.choiceDelayMs after the start has settled with Home
 * shown and nothing else coming (musicChoice.ts), so it never races Home's entrance or a way back the start
 * takes. It holds the two sliders of Settings (MusicSliders, the games one heard while it moves) on their
 * defaults (30% and 60%), and "המשך". "המשך", the close button, the scrim, a drag down, Android's back and the
 * iOS escape gesture all keep what the sliders say and mark the choice made; the app killed with it open shows
 * it again next time. The sheet is the design system's (components.md §13; Reduced Motion: a fade).
 */
export function MusicChoiceSheet() {
  const { t } = useTranslation('home');
  const wanted = useMusicChoiceWanted();
  // The delay is waited each time it becomes wanted again (after a room link's question, say). Derived during
  // render: no longer wanted, no longer ready.
  const [ready, setReady] = useState(false);
  if (!wanted && ready) setReady(false);

  useEffect(() => {
    if (!wanted || ready) return;
    const timer = setTimeout(() => setReady(true), MUSIC_CONFIG.choiceDelayMs);
    return () => clearTimeout(timer);
  }, [wanted, ready]);

  const done = () => useSettings.getState().setMusicChoiceDone(true);

  return (
    <Sheet visible={wanted && ready} onClose={done} title={t('musicChoice.title')} testID="music-choice">
      {/* The sliders' gestures inside the sheet's own window (React Native's Modal) need a gesture root there. */}
      <GestureHandlerRootView style={styles.shrink}>
        <ScrollView style={styles.shrink} contentContainerStyle={styles.body} bounces={false}>
          <Text style={styles.line} testID="music-choice-body">
            {t('musicChoice.body')}
          </Text>
          <View style={styles.card}>
            <MusicSliders route={HOME_ROUTE} separator={<View style={styles.rule} />} testID="music-choice" />
          </View>
          <Button label={t('musicChoice.confirm')} size="md" onPress={done} testID="music-choice-confirm" />
        </ScrollView>
      </GestureHandlerRootView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  body: { gap: space[8], paddingTop: space[4] },
  line: { ...text('body'), color: color.textMuted },
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.card,
    overflow: 'hidden',
  },
  rule: { height: tokens.border.hairline, backgroundColor: color.border, marginHorizontal: space[8] },
});
