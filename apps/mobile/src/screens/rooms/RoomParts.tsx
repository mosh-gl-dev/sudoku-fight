import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type LayoutChangeEvent, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Icon } from '../../components/Icon';
import { Button } from '../../components/ui/Button';
import { IconButton } from '../../components/ui/IconButton';
import { Spinner } from '../../components/ui/Spinner';
import { Text } from '../../components/ui/Text';
import { ROOMS_UI } from '../../config/rooms';
import { color, radius, size, space, text, tokens } from '../../theme';
import { ROOM_SIZE } from '../../theme/rooms';
import {
  type BannerModel,
  codeFloorOf,
  type GoldButtonModel,
  type PlateFit,
  plateFitOf,
  type PlateModel,
} from './tableModel';

/**
 * The table's rows around the scene (17.5): the room's sign (its visibility, the code, copy and share), the one
 * bar that takes the sign's row while it shows, and the one gold button with its line.
 */

export interface RoomPlateProps {
  plate: PlateModel;
  onBadge: () => void;
  onCopy: () => void;
  onShare: () => void;
  /** The owner's tag can't open the settings now (the count, a lost connection: 17.5). */
  badgeDisabled?: boolean;
}

/**
 * The sign, one compact row: "פרטי" · "קוד ⁦K7M 4QX⁩" · copy · share; or "הקוד מוצג רק למוזמנים" [R43]; or, for a
 * guest in by a code the owner has since changed, "הקוד הוחלף" (A2).
 */
export function RoomPlate({ plate, onBadge, onCopy, onShare, badgeDisabled = false }: RoomPlateProps) {
  const { t, i18n } = useTranslation('rooms');
  const word = t(`table.badge.${plate.badge}`);
  const fit = usePlateFit(`${i18n.language}|${word}|${plate.code ?? ''}`);
  const badgeColor = plate.badge === 'public' ? color.success : color.textMuted;
  const badge = (
    <View style={[styles.badge, plate.badge === 'public' && styles.badgePublic]}>
      <Icon name={plate.badgeIcon} size={size.icon.inline - 2} color={badgeColor} />
      {fit.fit === 'iconOnly' ? null : (
        <Text style={[styles.badgeText, { color: badgeColor }]} numberOfLines={1} testID="room-badge-word">
          {word}
        </Text>
      )}
    </View>
  );
  return (
    <View style={styles.plate} testID="room-plate">
      {plate.badgeOpensSettings ? (
        <Pressable
          onPress={onBadge}
          disabled={badgeDisabled}
          accessibilityRole="button"
          accessibilityState={{ disabled: badgeDisabled }}
          accessibilityLabel={word}
          accessibilityHint={t('table.badgeHint')}
          hitSlop={space[4]}
          style={styles.badgeHit}
          testID={`room-badge-${plate.badge}`}
        >
          {badge}
        </Pressable>
      ) : (
        <View
          accessible
          accessibilityLabel={word}
          style={styles.badgeHit}
          testID={`room-badge-${plate.badge}`}
        >
          {badge}
        </View>
      )}
      {plate.code !== null ? (
        <View
          style={styles.codeBox}
          accessible
          accessibilityLabel={t('table.codeA11y', { code: plate.code })}
          onLayout={fit.onBox}
          testID="room-plate-code"
        >
          {fit.fit === 'full' ? (
            <Text style={styles.codeLabel} onLayout={fit.onLabel} testID="room-plate-code-label">
              {t('table.codeLabel')}
            </Text>
          ) : null}
          <Text
            style={[styles.code, fit.floor !== null && { minWidth: fit.floor }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={s.codeMinFontScale}
            testID="room-plate-code-text"
          >
            {plate.code}
          </Text>
        </View>
      ) : plate.codeRotated ? (
        // In by the code before the owner changed it (3.2): no code, no copy, no share.
        <Text
          style={styles.hidden}
          numberOfLines={2}
          accessibilityLabel={t('table.plate.codeRotatedA11y')}
          testID="room-plate-code-rotated"
        >
          {t('table.plate.codeRotated')}
        </Text>
      ) : (
        <Text style={styles.hidden} numberOfLines={2} testID="room-plate-code-hidden">
          {t('table.codeHidden')}
        </Text>
      )}
      {plate.code !== null ? (
        <View style={styles.actions}>
          <IconButton
            icon="copy"
            plain
            accessibilityLabel={t('table.copy')}
            onPress={onCopy}
            disabled={!plate.canShare}
            testID="room-copy"
          />
          <IconButton
            icon="share"
            plain
            accessibilityLabel={t('table.share')}
            onPress={onShare}
            disabled={!plate.canShare}
            testID="room-share"
          />
        </View>
      ) : null}
      {plate.code !== null ? (
        // The code at full size, unseen and never read out: the width its floor is taken from.
        <Text
          style={[styles.code, styles.measure]}
          numberOfLines={1}
          onLayout={fit.onCode}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          testID="room-plate-code-measure"
        >
          {plate.code}
        </Text>
      ) : null}
    </View>
  );
}

interface PlateSizes {
  box: number | null;
  label: number | null;
  code: number | null;
}

/** The sign's widths as laid out, and the step they call for (tableModel plateFitOf). */
function usePlateFit(content: string) {
  const { width, fontScale } = useWindowDimensions();
  const key = `${width}|${fontScale}|${content}`;
  const [sizes, setSizes] = useState<PlateSizes>({ box: null, label: null, code: null });
  const [stepped, setStepped] = useState<{ key: string; fit: PlateFit }>({ key, fit: 'full' });
  const current: PlateFit = stepped.key === key ? stepped.fit : 'full';
  const next =
    sizes.box === null || sizes.code === null
      ? current
      : plateFitOf(current, {
          box: sizes.box,
          label: (sizes.label ?? 0) + space[3],
          code: sizes.code,
          minScale: s.codeMinFontScale,
        });
  if (next !== current) setStepped({ key, fit: next });
  const measure = (part: keyof PlateSizes) => (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setSizes((was) => (was[part] === w ? was : { ...was, [part]: w }));
  };
  return {
    fit: next,
    floor: sizes.code === null ? null : codeFloorOf(sizes.code, s.codeMinFontScale),
    onBox: measure('box'),
    onLabel: measure('label'),
    onCode: measure('code'),
  };
}

export interface RoomBannerProps {
  banner: BannerModel;
  reduce: boolean;
  /** The bar's action ("הפוך לפרטי"). */
  onAction?: () => void;
  /** Its close (×). */
  onClose?: () => void;
}

/** The bar in the sign's row (17.5): one at a time; a spinner (reduced motion: three still dots) while working. */
export function RoomBanner({ banner, reduce, onAction, onClose }: RoomBannerProps) {
  const { t } = useTranslation('ui');
  const tone =
    banner.tone === 'error' ? color.danger : banner.tone === 'warning' ? color.warning : color.textMuted;
  // The public notice (phase B): the globe, the sentence, "הפוך לפרטי" and a close; heard once as it comes.
  if (banner.action) {
    return (
      <View
        style={[styles.plate, styles.banner, { borderColor: color.border }]}
        testID={`room-banner-${banner.kind}`}
      >
        <View
          style={styles.bannerWords}
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          accessibilityLabel={banner.text}
        >
          <Icon name="globe" size={size.icon.inline} color={color.success} />
          <Text style={styles.bannerText} numberOfLines={2}>
            {banner.text}
          </Text>
        </View>
        <Button
          label={banner.action}
          variant="ghost"
          size="sm"
          onPress={() => onAction?.()}
          testID={`room-banner-${banner.kind}-action`}
        />
        <IconButton
          icon="close"
          plain
          accessibilityLabel={t('sheet.close')}
          onPress={() => onClose?.()}
          testID={`room-banner-${banner.kind}-close`}
        />
      </View>
    );
  }
  return (
    <View
      style={[styles.plate, styles.banner, { borderColor: tone }]}
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={banner.text}
      testID={`room-banner-${banner.kind}`}
    >
      {banner.working ? (
        reduce ? (
          <Text style={[styles.bannerDots, { color: tone }]} testID="room-banner-dots">
            …
          </Text>
        ) : (
          <Spinner size={size.icon.inline} color={tone} />
        )
      ) : (
        <Icon name={banner.tone === 'error' ? 'alert' : 'warning'} size={size.icon.inline} color={tone} />
      )}
      <Text style={styles.bannerText} numberOfLines={2}>
        {banner.text}
      </Text>
    </View>
  );
}

export interface RoomGoldButtonProps {
  button: GoldButtonModel | null;
  hint: string | null;
  onPress: () => void;
}

/**
 * The one gold button, always in the same place (17.5 [R70]): 56 high (ROOM_SIZE.buttonRoom), the line over it.
 * Off: not gold (a quiet slate). "מוכן · הקש לביטול": green with ✓ and a border, not gold.
 */
export function RoomGoldButton({ button, hint, onPress }: RoomGoldButtonProps) {
  return (
    <View style={styles.bottom}>
      <View style={styles.hintRow}>
        {hint ? (
          <Text style={styles.hint} numberOfLines={1} testID="room-hint">
            {hint}
          </Text>
        ) : null}
      </View>
      <View style={styles.buttonRow}>
        {button === null ? null : button.look === 'readyOn' ? (
          <Pressable
            onPress={button.enabled ? onPress : undefined}
            disabled={!button.enabled}
            accessibilityRole="button"
            accessibilityLabel={button.label}
            accessibilityState={{ checked: true, disabled: !button.enabled }}
            style={({ pressed }) => [
              styles.readyOn,
              pressed && styles.readyOnPressed,
              !button.enabled && styles.off,
            ]}
            testID="room-gold-readyOn"
          >
            <Icon name="check" size={size.icon.card} color={color.success} />
            <Text style={styles.readyOnText}>{button.label}</Text>
          </Pressable>
        ) : (
          <Button
            label={button.label}
            size="room"
            variant={button.look === 'gold' ? 'primary' : 'secondary'}
            icon={button.action === 'share' ? 'share' : undefined}
            disabled={!button.enabled}
            onPress={onPress}
            style={styles.fill}
            testID={`room-gold-${button.look}`}
          />
        )}
      </View>
    </View>
  );
}

const s = ROOMS_UI.table;

const styles = StyleSheet.create({
  plate: {
    height: s.plateHeight,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    paddingHorizontal: space[4],
    borderRadius: radius.card,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.border,
  },
  badgeHit: { minHeight: size.touch, justifyContent: 'center' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[4],
    paddingVertical: space[1],
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surface2,
  },
  badgePublic: { borderColor: color.success },
  badgeText: { ...text('badge') },
  // The code shrinks rather than reach copy (T10 at a very large display size), down to its floor (minWidth, set
  // once measured); below that the label and then the tag's word give way (usePlateFit).
  codeBox: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', gap: space[3] },
  codeLabel: { ...text('micro'), color: color.textMuted, flexShrink: 0 },
  code: { ...text('cellRef'), color: color.text, writingDirection: 'ltr', flexShrink: 1 },
  measure: { position: 'absolute', top: 0, start: 0, opacity: 0 },
  hidden: { ...text('caption'), color: color.textMuted, flex: 1 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  banner: { gap: space[4], paddingHorizontal: space[6] },
  bannerText: { ...text('label'), color: color.text, flex: 1 },
  bannerWords: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[3] },
  // The working dots stand where the spinner does: their own width, never half the bar (T4, reduced motion).
  bannerDots: { ...text('label'), flexShrink: 0 },
  bottom: { gap: space[4] },
  hintRow: { height: s.hintHeight, justifyContent: 'center', alignItems: 'center' },
  hint: { ...text('micro'), color: color.textMuted, textAlign: 'center' },
  buttonRow: { height: ROOM_SIZE.buttonRoom, justifyContent: 'center' },
  fill: { alignSelf: 'stretch' },
  readyOn: {
    height: ROOM_SIZE.buttonRoom,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[4],
    borderRadius: radius.button,
    borderWidth: 2,
    borderColor: color.success,
    backgroundColor: color.surface,
  },
  readyOnPressed: { backgroundColor: color.surface2 },
  readyOnText: { ...text('h2'), color: color.success },
  off: { opacity: tokens.opacity.inactivePlayer },
});
