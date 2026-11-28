import type { PlayerId } from '@sudoku-fight/engine';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tokens } from '../../theme';
import { ScreenHeader } from '../home/parts';
import { type GoLobby, goSubtitleOf } from './goModel';
import { RoomCountdown } from './RoomCountdown';

export interface RoomGoFrameProps {
  lobby: GoLobby;
  myId: PlayerId | null;
  /** When GO! was first shown on the room screen (phone time): its slam goes on from where it is by then. */
  shownAt: number;
}

/**
 * A room's GO! (its header with no back, the players, GO!), for the game screen to open on while the game mounts
 * under it (GoCover; QA go-hold-joiner, loop 13), so GO!'s slam goes on, never again from 1.4. Moved from the
 * 1.0.4 friends room (stage 18, D168); kept apart from the table so the game screen loads only this.
 */
export function RoomGoFrame({ lobby, myId, shownAt }: RoomGoFrameProps) {
  const { t } = useTranslation('friends');
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: top }]} testID="room-go-frame">
      <ScreenHeader title={t('title')} subtitle={goSubtitleOf(t, lobby)} style={styles.header} />
      <RoomCountdown lobby={lobby} myId={myId} step="go" goShownAt={shownAt} cover />
    </View>
  );
}

/** The table's `screen` and `header` padding. */
const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: tokens.layout.gutterGame },
});
