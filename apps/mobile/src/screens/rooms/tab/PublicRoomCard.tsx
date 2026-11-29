import type { PublicRoomCard as Card } from '@sudoku-fight/protocol';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '../../../components/Icon';
import { Avatar } from '../../../components/player/Avatar';
import { Flag } from '../../../components/player/Flag';
import { Text } from '../../../components/ui/Text';
import { ROOMS_UI } from '../../../config/rooms';
import { color, radius, size, space, text, tokens } from '../../../theme';
import type { CardModel } from './roomsTabModel';

export interface PublicRoomCardProps {
  model: CardModel;
  avatarId: Card['owner']['avatarId'];
  /** The owner's flag beside the title (10.3); none for no country. */
  country?: Card['owner']['country'];
  /** "הצטרף" (or a tap on the card): enter, or say why not. */
  onJoin: () => void;
  /** A tap on a gated or full card: the not-eligible sheet, or the full room's Toast. */
  onLocked: () => void;
  /** An entry is under way: nothing can be tapped. */
  disabled?: boolean;
  height?: number;
  testID?: string;
}

/** The seats' shapes in seat order (●▲■◆: never colour alone), filled when taken, outlined when free. */
const SEAT_SHAPES = { taken: ['●', '▲', '■', '◆'], free: ['○', '△', '□', '◇'] } as const;

/**
 * A card of the public list (rooms spec 10.3 [R57]; board "Rooms · Card and small states"): 120 dp, three lines.
 * The owner's avatar, "החדר של Dana" and the flag, the league, rating and game type; the state as a mark and a word, "2/4"
 * and the tagline; the gate in a line, the room's language and "שיחקתם יחד". At the end the small table, its
 * seats as shapes, and "הצטרף" as a pill (DEC-7). Full or not passing the gate: dimmed, no pill (a lock and the
 * reason instead), and a tap explains. One sentence for a screen reader (17.1). Nothing moves on its own.
 */
export function PublicRoomCard({
  model,
  avatarId,
  country = null,
  onJoin,
  onLocked,
  disabled = false,
  height = ROOMS_UI.cardHeight,
  testID = `room-card-${model.roomId}`,
}: PublicRoomCardProps) {
  const { t } = useTranslation('rooms');
  return (
    <Pressable
      onPress={model.joinable ? onJoin : onLocked}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={model.label}
      accessibilityHint={model.joinable ? t('tab.joinHint') : undefined}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.card, { minHeight: height }, pressed && styles.pressed]}
      testID={testID}
    >
      <View style={[styles.main, model.dim && styles.dim]}>
        <Avatar avatarId={avatarId} size="list" />
        <View style={styles.texts}>
          <View style={styles.line}>
            <Text style={[styles.title, styles.shrink]} numberOfLines={1} testID={`${testID}-title`}>
              {model.title}
            </Text>
            {/* The card's one sentence is what a screen reader hears; the flag stays silent. */}
            <Flag country={country} size="compact" decorative />
          </View>
          <Text style={styles.caption} numberOfLines={1}>
            {model.ownerLine}
          </Text>
          <View style={styles.line}>
            {model.mark.kind === 'dot' ? (
              <View style={[styles.dot, model.mark.filled ? styles.dotOn : styles.dotOff]} />
            ) : (
              <Icon name={model.mark.icon} size={size.icon.inline} color={color.textMuted} />
            )}
            <Text style={[styles.caption, model.joinable && styles.open]} numberOfLines={1}>
              {model.stateWord}
            </Text>
            <Text style={styles.caption}>{`${t('player:sep').trimStart()}${model.count}`}</Text>
            {model.tagline ? (
              <Text style={[styles.caption, styles.shrink]} numberOfLines={1}>
                {`${t('player:sep').trimStart()}${model.tagline}`}
              </Text>
            ) : null}
          </View>
        </View>
        <MiniTable seats={model.seats} testID={`${testID}-table`} />
      </View>
      <View style={styles.bottom}>
        {model.reason ? (
          <View style={[styles.line, styles.grow]} testID={`${testID}-reason`}>
            <Icon name="lock" size={size.icon.inline} color={color.warning} />
            <Text style={[styles.caption, styles.reason, styles.shrink]} numberOfLines={1}>
              {model.reason}
            </Text>
          </View>
        ) : (
          <View style={[styles.line, styles.grow, model.dim && styles.dim]}>
            <Icon name={model.gateIcon} size={size.icon.inline} color={color.textMuted} />
            <Text style={[styles.caption, styles.shrink]} numberOfLines={1}>
              {model.gateLine}
            </Text>
          </View>
        )}
        {model.together ? (
          <View style={styles.tag} testID={`${testID}-together`}>
            <Text style={styles.tagText} numberOfLines={1}>
              {t('tab.card.together')}
            </Text>
          </View>
        ) : null}
        {model.language ? (
          <Text style={styles.lang} testID={`${testID}-lang`}>
            {model.language}
          </Text>
        ) : null}
        {model.joinable ? (
          <View style={styles.pill} importantForAccessibility="no-hide-descendants" testID={`${testID}-join`}>
            <Text style={styles.pillText}>{t('tab.join')}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

/** The room's table from above (lounge/room-lounge-final.html), small: a seat at each corner, in the room's order. */
function MiniTable({ seats, testID }: { seats: readonly boolean[]; testID: string }) {
  return (
    <View
      style={styles.mini}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={testID}
    >
      <View style={styles.miniTop}>
        {seats.slice(0, 2).map((taken, i) => (
          <Seat key={i} taken={taken} index={i} testID={`${testID}-seat-${i}`} />
        ))}
      </View>
      <View style={styles.miniBoard} />
      <View style={styles.miniTop}>
        {seats.slice(2, 4).map((taken, i) => (
          <Seat key={i + 2} taken={taken} index={i + 2} testID={`${testID}-seat-${i + 2}`} />
        ))}
      </View>
    </View>
  );
}

function Seat({ taken, index, testID }: { taken: boolean; index: number; testID: string }) {
  const shape = (taken ? SEAT_SHAPES.taken : SEAT_SHAPES.free)[index % 4];
  return (
    <Text style={[styles.seat, !taken && styles.seatFree]} testID={`${testID}-${taken ? 'taken' : 'free'}`}>
      {shape}
    </Text>
  );
}

const PILL_HEIGHT = size.touch;
const MINI = { width: 44, board: 16 } as const;

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.card,
    backgroundColor: color.surface,
    borderWidth: tokens.border.hairline,
    borderColor: color.border,
    paddingHorizontal: space[6],
    paddingVertical: space[4],
    justifyContent: 'space-between',
    gap: space[3],
  },
  pressed: { backgroundColor: color.pressedOverlay },
  main: { flexDirection: 'row', alignItems: 'center', gap: space[5] },
  texts: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: space[1] },
  title: { ...text('rowTitle'), color: color.text },
  caption: { ...text('caption'), color: color.textMuted },
  open: { color: color.success },
  reason: { color: color.warning },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[2], minWidth: 0 },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  dot: { width: space[4], height: space[4], borderRadius: radius.pill },
  dotOn: { backgroundColor: color.success },
  dotOff: { borderWidth: tokens.border.focus, borderColor: color.textMuted },
  dim: { opacity: tokens.opacity.disabled },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: space[4], minHeight: PILL_HEIGHT },
  tag: {
    borderRadius: radius.pill,
    borderWidth: tokens.border.hairline,
    borderColor: color.accent,
    paddingHorizontal: space[3],
  },
  tagText: { ...text('micro'), color: color.accent },
  lang: { ...text('micro'), color: color.textMuted, writingDirection: 'ltr' },
  pill: {
    minHeight: PILL_HEIGHT,
    paddingHorizontal: space[7],
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: tokens.border.hairline,
    borderColor: color.border,
    backgroundColor: color.bg,
  },
  pillText: { ...text('buttonSm'), color: color.text },
  mini: { width: MINI.width, alignItems: 'center', gap: space[1] },
  miniTop: { flexDirection: 'row', justifyContent: 'space-between', alignSelf: 'stretch' },
  miniBoard: {
    alignSelf: 'stretch',
    height: MINI.board,
    borderRadius: space[3],
    borderWidth: tokens.border.hairline,
    borderColor: color.border,
    backgroundColor: color.bg,
  },
  seat: { ...text('micro'), color: color.text },
  seatFree: { color: color.textMuted },
});
