import { ROOM_CODE_LENGTH } from '@sudoku-fight/protocol';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ltr } from '../../components/player/format';
import { Text } from '../../components/ui/Text';
import { color, radius, size, space, text, tokens } from '../../theme';
import { type CodeBoxes, nextBoxOf } from './roomsModel';

export interface CodeInputProps {
  /** The six boxes ('' empty): the screen keeps them. */
  boxes: CodeBoxes;
  /** The boxes in red: the last try was refused, or the code is an old one. */
  error?: boolean;
  disabled?: boolean;
  /**
   * `codeKeypad = 'system'` (rooms spec 3.2): the phone's keyboard types into the boxes (capitals, no
   * autocorrect), through one hidden field; each change of its text comes here. Left out: the boxes are no text
   * field at all, and the code keypad types into them.
   */
  onSystemText?: (text: string) => void;
  autoFocus?: boolean;
  testID?: string;
}

/**
 * The six boxes of a room code (rooms spec 3.2): three and three, always left to right (like the board and the
 * keypad, in Hebrew too), capitals in the code's font. The box the next symbol goes into is outlined. Each box
 * is read alone by a screen reader ("תו 3 מתוך 6, K"; "ריק"). With the in-app keypad they are plain boxes (no
 * field, so the phone's keyboard never opens); with the phone's keyboard, one hidden field under them takes
 * the typing and a tap on any box opens it. Nothing moves: no motion to reduce.
 */
export function CodeInput({
  boxes,
  error = false,
  disabled = false,
  onSystemText,
  autoFocus = false,
  testID = 'room-code',
}: CodeInputProps) {
  const { t } = useTranslation('rooms');
  const field = useRef<TextInput | null>(null);
  const next = nextBoxOf(boxes);
  const system = onSystemText !== undefined;

  const row = (
    <View style={styles.boxes} testID={`${testID}-boxes`}>
      {Array.from({ length: ROOM_CODE_LENGTH }, (_, i) => {
        const ch = boxes[i] ?? '';
        const label = t('join.charLabel', { n: ltr(String(i + 1)), total: ltr(String(ROOM_CODE_LENGTH)) });
        return (
          <View
            key={i}
            accessible
            accessibilityLabel={[label, ch === '' ? t('join.charEmpty') : ch].join(t('player:listSep'))}
            style={[
              styles.box,
              i === HALF && styles.secondHalf,
              next === i && !disabled && styles.boxNext,
              error && styles.boxError,
              disabled && styles.disabled,
            ]}
            testID={`${testID}-${i}`}
          >
            <Text style={styles.char} allowFontScaling={false}>
              {ch}
            </Text>
          </View>
        );
      })}
    </View>
  );

  if (!system) return <View testID={testID}>{row}</View>;
  return (
    <Pressable
      onPress={() => field.current?.focus()}
      disabled={disabled}
      accessibilityLabel={t('join.codeLabel')}
      testID={testID}
    >
      {row}
      <TextInput
        ref={field}
        value={boxes.join('')}
        onChangeText={onSystemText}
        editable={!disabled}
        autoFocus={autoFocus}
        autoCapitalize="characters"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="off"
        keyboardType="default"
        caretHidden
        accessibilityLabel={t('join.codeLabel')}
        style={styles.hiddenField}
        testID={`${testID}-field`}
      />
    </Pressable>
  );
}

/** The first box of the second three: a wider gap before it ("K7M 4QX"). */
const HALF = ROOM_CODE_LENGTH / 2;

const styles = StyleSheet.create({
  boxes: { direction: 'ltr', flexDirection: 'row', justifyContent: 'center', gap: space[4] },
  box: {
    width: size.touch,
    height: size.buttonMd,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.button,
    borderWidth: tokens.border.hairline,
    borderColor: color.input.border,
    backgroundColor: color.input.bg,
  },
  secondHalf: { marginStart: space[6] },
  boxNext: { borderColor: color.input.borderFocus, borderWidth: tokens.border.focus },
  boxError: { borderColor: color.input.borderError },
  disabled: { opacity: tokens.opacity.disabled },
  char: { ...text('keyDigit'), color: color.input.text, writingDirection: 'ltr', includeFontPadding: false },
  // The field the phone's keyboard types into: over the boxes, unseen (the boxes draw what it holds).
  hiddenField: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, opacity: 0 },
});
