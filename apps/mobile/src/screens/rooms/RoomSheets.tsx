import { GAME_TYPES, type GameType } from '@sudoku-fight/engine';
import type { RoomTagline } from '@sudoku-fight/protocol';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import type { AvatarIdOrNone } from '../../avatars';
import { Icon } from '../../components/Icon';
import { Avatar } from '../../components/player/Avatar';
import { Sheet } from '../../components/ui/Sheet';
import { Text } from '../../components/ui/Text';
import { ROOMS_UI } from '../../config/rooms';
import { color, radius, size, space, text, tokens } from '../../theme';
import { Choice, SwitchRow } from '../home/SettingControls';
import { TAGLINE_CHOICES, taglineLabelOf } from './settingsModel';
import type { PlayerAction, PlayerSheetModel } from './tableModel';

/**
 * The table's two sheets (17.5) and the settings' tagline sheet (A2): the player's [R63, R73] (rows of 52 in groups, mine / the owner's / safety,
 * each with its line; no gold), and the game's (the owner's tap on the card: fast, normal or hard, and "אני לא
 * משחק הפעם").
 */

export interface PlayerSheetProps {
  visible: boolean;
  model: PlayerSheetModel | null;
  avatarId: AvatarIdOrNone | null;
  colorIndex: number;
  onAction: (action: PlayerAction) => void;
  onClose: () => void;
  onExited?: () => void;
}

export function PlayerSheet({
  visible,
  model,
  avatarId,
  colorIndex,
  onAction,
  onClose,
  onExited,
}: PlayerSheetProps) {
  const { t } = useTranslation('rooms');
  if (!model) return null;
  const groups = (['owner', 'safety'] as const).filter((g) => model.rows.some((r) => r.group === g));
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onExited={onExited}
      title={model.title}
      subtitle={
        <View style={styles.who}>
          <Avatar avatarId={avatarId} size="card" colorIndex={colorIndex} />
          {model.via ? (
            <Text style={styles.via} testID="player-sheet-via">
              {model.via}
            </Text>
          ) : null}
        </View>
      }
      testID="player-sheet"
    >
      {model.afterGame ? (
        <Text style={styles.note} testID="player-sheet-after-game">
          {model.afterGame}
        </Text>
      ) : null}
      {groups.map((group) => (
        <View key={group} style={styles.group}>
          <Text style={styles.groupTitle} accessibilityRole="header">
            {t(group === 'owner' ? 'table.player.groupOwner' : 'table.player.groupSafety')}
          </Text>
          {model.rows
            .filter((r) => r.group === group)
            .map((row) => (
              <Pressable
                key={row.action}
                onPress={() => onAction(row.action)}
                accessibilityRole="button"
                accessibilityLabel={row.label}
                accessibilityHint={row.hint}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                testID={`player-sheet-${row.action}`}
              >
                <View style={styles.rowIcon}>
                  <Icon
                    name={row.icon}
                    size={size.icon.row}
                    color={row.danger ? color.danger : color.textMuted}
                  />
                </View>
                <View style={styles.rowTexts}>
                  <Text style={[styles.rowTitle, row.danger && styles.danger]}>{row.label}</Text>
                  <Text style={styles.rowHint}>{row.hint}</Text>
                </View>
              </Pressable>
            ))}
        </View>
      ))}
    </Sheet>
  );
}

export interface GameSheetProps {
  visible: boolean;
  gameType: GameType;
  sitOut: boolean;
  onGameType: (gameType: GameType) => void;
  onSitOut: (sitOut: boolean) => void;
  onClose: () => void;
}

export function GameSheet({ visible, gameType, sitOut, onGameType, onSitOut, onClose }: GameSheetProps) {
  const { t } = useTranslation('rooms');
  const { t: tg } = useTranslation('game');
  return (
    <Sheet visible={visible} onClose={onClose} title={t('table.game.title')} testID="game-sheet">
      <View style={styles.gameBody}>
        {/* Under the title, wrapping in a long language (a sheet's subtitle keeps to one line). */}
        <Text style={styles.gameNote} testID="game-sheet-note">
          {t('table.game.subtitle')}
        </Text>
        <Choice
          label={t('table.game.title')}
          options={GAME_TYPES.map((g) => ({ value: g, label: tg(`type.${g}`) }))}
          value={gameType}
          onChange={onGameType}
          ground={color.sheet.bg}
          testID="game-sheet-type"
        />
        <SwitchRow
          title={t('table.game.sitOut')}
          hint={t('table.game.sitOutHint')}
          value={sitOut}
          onChange={onSitOut}
          testID="game-sheet-sit-out"
        />
      </View>
    </Sheet>
  );
}

export interface TaglineSheetProps {
  visible: boolean;
  /** The tagline now (null: none). */
  value: RoomTagline | null;
  /** A row picked (the sheet closes; the screen saves it). */
  onPick: (tagline: RoomTagline | null) => void;
  onClose: () => void;
}

/** "סגנון החדר" (A2, R4; D160): seven radio rows, none first, the current one marked. */
export function TaglineSheet({ visible, value, onPick, onClose }: TaglineSheetProps) {
  const { t } = useTranslation('rooms');
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('settings.tagline.sheetTitle')}
      testID="tagline-sheet"
    >
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('settings.tagline.sheetTitle')}
        style={styles.taglines}
      >
        {TAGLINE_CHOICES.map((choice) => {
          const checked = choice === value;
          const label = taglineLabelOf(t, choice);
          return (
            <Pressable
              key={choice ?? 'none'}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked }}
              onPress={() => onPick(choice)}
              style={({ pressed }) => [styles.taglineRow, pressed && styles.pressed]}
              testID={`tagline-sheet-${choice ?? 'none'}`}
            >
              <View style={[styles.radio, checked && styles.radioChecked]}>
                {checked ? <View style={styles.radioDot} /> : null}
              </View>
              <Text style={[styles.rowTitle, styles.taglineText]} numberOfLines={2}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

const ROW = ROOMS_UI.table.sheetRowHeight;
const RADIO = space[9];
const DOT = space[5];

const styles = StyleSheet.create({
  who: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  via: { ...text('caption'), color: color.textMuted, flexShrink: 1 },
  note: {
    ...text('label'),
    color: color.warning,
    marginBottom: space[4],
  },
  group: { marginBottom: space[4] },
  groupTitle: { ...text('micro'), color: color.textFaint, marginBottom: space[2] },
  row: {
    minHeight: ROW,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[6],
    borderRadius: radius.md,
    paddingHorizontal: space[2],
  },
  pressed: { backgroundColor: color.pressedOverlay },
  rowIcon: {
    width: size.touch - space[4],
    height: size.touch - space[4],
    borderRadius: radius.md,
    backgroundColor: color.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTexts: { flex: 1 },
  rowTitle: { ...text('rowTitle'), color: color.text },
  rowHint: { ...text('micro'), color: color.textMuted },
  danger: { color: color.danger },
  gameBody: { gap: space[8], paddingBottom: space[4] },
  taglines: { paddingBottom: space[4] },
  taglineRow: {
    minHeight: ROW,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[6],
    borderRadius: radius.md,
    paddingHorizontal: space[2],
  },
  taglineText: { flex: 1 },
  radio: {
    width: RADIO,
    height: RADIO,
    borderRadius: radius.pill,
    borderWidth: tokens.border.focus,
    borderColor: color.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioChecked: { borderColor: color.accent },
  radioDot: { width: DOT, height: DOT, borderRadius: radius.pill, backgroundColor: color.accent },
  gameNote: { ...text('caption'), color: color.textMuted },
});
