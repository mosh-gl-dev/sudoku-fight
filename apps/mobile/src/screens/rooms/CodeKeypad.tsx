import { ROOM_CODE_BACKSPACE, roomCodeKeypadRows } from '@sudoku-fight/protocol';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '../../components/Icon';
import { Text } from '../../components/ui/Text';
import { ROOMS_UI, type RoomsUiSettings } from '../../config/rooms';
import { cue } from '../../services/feedback';
import { color, radius, size, space, text, tokens } from '../../theme';

export interface CodeKeypadProps {
  /** A symbol of the code was pressed. */
  onKey: (symbol: string) => void;
  onDelete: () => void;
  disabled?: boolean;
  settings?: Pick<RoomsUiSettings, 'keypadKeyHeight' | 'keypadGap'>;
  testID?: string;
}

/** The keypad's rows, drawn from the code's own alphabet (protocol roomCodeKeypadRows): read once. */
const ROWS = roomCodeKeypadRows();

/**
 * The code keypad (rooms spec 3.2): 5 × 5, the 24 symbols of ROOM_CODE_ALPHABET in its order (the digits up,
 * then the letters A–Z) and the delete key last. Always left to right, in every language, like the board and
 * the game's keypad; the phone's keyboard never opens, so nothing outside the code can be typed. Each key is a
 * button with its own name (the symbol; "מחק תו" for delete), at least 44 dp each way. No motion: the press
 * only changes the key's colour.
 */
export function CodeKeypad({
  onKey,
  onDelete,
  disabled = false,
  settings = ROOMS_UI,
  testID = 'code-keypad',
}: CodeKeypadProps) {
  const { t } = useTranslation('rooms');
  const height = Math.max(size.touch, settings.keypadKeyHeight);
  return (
    <View
      style={[styles.pad, { gap: settings.keypadGap }]}
      accessibilityLabel={t('join.keypad')}
      testID={testID}
    >
      {ROWS.map((row, r) => (
        <View key={r} style={[styles.row, { gap: settings.keypadGap, height }]}>
          {row.map((key) => {
            const isDelete = key === ROOM_CODE_BACKSPACE;
            return (
              <Pressable
                key={key}
                onPress={() => {
                  cue('keyPress');
                  if (isDelete) onDelete();
                  else onKey(key);
                }}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={isDelete ? t('join.backspace') : key}
                accessibilityState={{ disabled }}
                style={({ pressed }) => [styles.key, pressed && styles.pressed, disabled && styles.disabled]}
                testID={`${testID}-${isDelete ? 'delete' : key}`}
              >
                {isDelete ? (
                  <Icon name="backspace" size={size.icon.card} color={color.keypad.keyText} />
                ) : (
                  <Text style={styles.symbol} allowFontScaling={false}>
                    {key}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { direction: 'ltr' },
  // Always LTR: "2" at the left, in Hebrew and Arabic too.
  row: { direction: 'ltr', flexDirection: 'row' },
  key: {
    flex: 1,
    minWidth: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.keypad.keyBg,
    borderWidth: tokens.border.hairline,
    borderColor: color.keypad.keyBorderIdle,
    borderRadius: radius.key,
    paddingHorizontal: space[1],
  },
  pressed: { backgroundColor: color.keypad.keyPressedBg, borderColor: color.keypad.keyPressedBorder },
  disabled: { opacity: tokens.opacity.disabled },
  symbol: { ...text('keyDigit'), color: color.keypad.keyText, writingDirection: 'ltr' },
});
