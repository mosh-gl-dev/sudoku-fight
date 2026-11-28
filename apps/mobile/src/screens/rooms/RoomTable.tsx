import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon } from '../../components/Icon';
import { Avatar } from '../../components/player/Avatar';
import { ltr } from '../../components/player/format';
import { paletteAt } from '../../components/player/metrics';
import { SeatGlyph } from '../../components/player/SeatGlyph';
import { Text } from '../../components/ui/Text';
import { ROOMS_UI } from '../../config/rooms';
import { color, radius, size, space, text, tokens } from '../../theme';
import { motion } from '../../theme/motion';
import { CHAIR_TINTS, TABLE_RIM_LIT } from '../../theme/rooms';
import { formatClock } from '../game/model';
import type { RoomsT } from './roomsModel';
import {
  type CenterModel,
  type EmptySeat,
  isFarSlot,
  isStartSlot,
  type MemberSeat,
  type SeatModel,
  seatLabelOf,
  type SeatSlot,
} from './tableModel';

type TableSettings = typeof ROOMS_UI.table;

/** Where everything sits in the table's area (17.5): the table, the four places, their lamps and the card. */
export interface TableGeometry {
  /** The table's box (`start` from the area's start edge). */
  table: { start: number; top: number; width: number; height: number; corner: number };
  seatWidth: number;
  /** A place's height, and how far its avatar rises onto the table. */
  seatHeight: number;
  /** The places' starts, by side (start or end half of the table). */
  seatStart: { start: number; end: number };
  farTop: number;
  nearTop: number;
  lampTop: { far: number; near: number };
  /** The area's least height: below it the screen scrolls (the rating has already gone). */
  minHeight: number;
  /** Too low for the places' rating line: it is dropped first (17.5 "מסך נמוך"). */
  compact: boolean;
}

/**
 * The table in an area of `width` × `height` (17.5 "מסך נמוך"): the two far places held to the area's top, the
 * two near ones to its bottom, and the table stretched between them from its full height down to its least.
 * Below that the places lose their rating line, and only then does the screen scroll.
 */
export function tableGeometry(
  width: number,
  height: number,
  s: TableSettings = ROOMS_UI.table,
): TableGeometry {
  const tableWidth = Math.min(s.width, Math.max(0, width - 2 * space[8]));
  const fullBand = s.seatHeight - s.avatarOverlap;
  const compact = height < 2 * fullBand + s.minHeight;
  // The rating line goes first on a low screen.
  const seatHeight = compact ? s.seatHeight - s.ratingLineHeight : s.seatHeight;
  const band = seatHeight - s.avatarOverlap;
  const tableHeight = Math.max(s.minHeight, Math.min(s.height, height - 2 * band));
  const total = 2 * band + tableHeight;
  const top = Math.max(0, (height - total) / 2);
  const tableStart = (width - tableWidth) / 2;
  const seatWidth = Math.min(s.seatWidth, tableWidth / 2 + space[4]);
  const quarter = tableWidth / 4;
  const startCenter = tableStart + quarter;
  const endCenter = tableStart + 3 * quarter;
  const tableTop = top + band;
  return {
    table: {
      start: tableStart,
      top: tableTop,
      width: tableWidth,
      height: tableHeight,
      corner: Math.min(s.corner, tableHeight / 2),
    },
    seatWidth,
    seatHeight,
    seatStart: { start: startCenter - seatWidth / 2, end: endCenter - seatWidth / 2 },
    farTop: top,
    nearTop: tableTop + tableHeight - s.avatarOverlap,
    lampTop: {
      far: tableTop + s.avatarOverlap + s.lamp.inset,
      near: tableTop + tableHeight - s.avatarOverlap - s.lamp.inset - s.lamp.height,
    },
    minHeight: 2 * band + s.minHeight,
    compact,
  };
}

export interface RoomTableProps {
  width: number;
  height: number;
  seats: SeatModel[];
  center: CenterModel;
  rimLit: boolean;
  /** Everything see-through and still while the phone reconnects (17.5 "מתחבר מחדש"). */
  faded: boolean;
  reduce: boolean;
  onSeat: (seat: MemberSeat) => void;
  onInvite: () => void;
  onCard: () => void;
}

/**
 * The scene (17.5): one table, rounded, its rim lit green when every lamp is; four places around it, two across
 * and two on my side, each with its lamp on the table; the game's card in the middle (or the count, or the running
 * game's clock). Places and lamps are plain Views positioned by the area's geometry; `start` and `end` follow the
 * language, so "me" sits at the start edge in every language.
 */
export function RoomTable({
  width,
  height,
  seats,
  center,
  rimLit,
  faded,
  reduce,
  onSeat,
  onInvite,
  onCard,
}: RoomTableProps) {
  const { t } = useTranslation('rooms');
  const g = tableGeometry(width, height);
  return (
    <View style={[styles.area, { minHeight: g.minHeight }, faded && styles.faded]} testID="room-table-area">
      <View
        style={[
          styles.table,
          {
            start: g.table.start,
            top: g.table.top,
            width: g.table.width,
            height: g.table.height,
            borderRadius: g.table.corner,
            borderColor: rimLit ? TABLE_RIM_LIT : color.border,
          },
        ]}
        testID={rimLit ? 'room-table-rim-lit' : 'room-table-rim'}
      >
        <View style={[styles.tableInner, { borderRadius: Math.max(0, g.table.corner - space[5]) }]} />
      </View>
      {seats.map((seat) => (
        <Lamp key={`lamp-${seat.slot}`} seat={seat} g={g} reduce={reduce} />
      ))}
      <View
        style={[
          styles.centerBox,
          { start: g.table.start, top: g.table.top, width: g.table.width, height: g.table.height },
        ]}
        pointerEvents="box-none"
      >
        <CenterCard
          model={center}
          t={t}
          disabled={faded}
          onPress={onCard}
          maxWidth={cardMaxWidth(g.table.width)}
        />
      </View>
      {seats.map((seat) =>
        seat.kind === 'member' ? (
          <Seat
            key={seat.member.id}
            seat={seat}
            g={g}
            t={t}
            reduce={reduce}
            disabled={faded}
            onPress={onSeat}
          />
        ) : (
          <EmptyChair
            key={`empty-${seat.slot}`}
            seat={seat}
            g={g}
            t={t}
            disabled={faded}
            onPress={onInvite}
          />
        ),
      )}
    </View>
  );
}

/**
 * How wide the card in the middle may grow (T10): the table's inside, less the rim's padding and the card's edge
 * on each side; never below its own width (a very narrow table keeps the card as it was).
 */
export function cardMaxWidth(tableWidth: number, s: TableSettings = ROOMS_UI.table): number {
  return Math.max(s.card.width, tableWidth - 2 * (space[5] + space[1] + s.card.edge));
}

/** A place's box: its side of the table, and whether it hangs above the table or rises from under it. */
function seatBox(slot: SeatSlot, g: TableGeometry): ViewStyle {
  return {
    position: 'absolute',
    start: isStartSlot(slot) ? g.seatStart.start : g.seatStart.end,
    top: isFarSlot(slot) ? g.farTop : g.nearTop,
    width: g.seatWidth,
    height: g.seatHeight,
    flexDirection: isFarSlot(slot) ? 'column' : 'column-reverse',
  };
}

function Seat({
  seat,
  g,
  t,
  reduce,
  disabled,
  onPress,
}: {
  seat: MemberSeat;
  g: TableGeometry;
  t: RoomsT;
  reduce: boolean;
  disabled: boolean;
  onPress: (seat: MemberSeat) => void;
}) {
  const m = seat.member;
  const palette = paletteAt(seat.colorIndex);
  const far = isFarSlot(seat.slot);
  const statusWord = t(`table.seat.status.${seat.status}`);
  const tappable = seat.tappable && !disabled;
  return (
    <Pressable
      style={[seatBox(seat.slot, g), styles.seat, seat.dim && styles.dim]}
      onPress={tappable ? () => onPress(seat) : undefined}
      disabled={!tappable}
      accessible
      accessibilityRole={tappable ? 'button' : 'text'}
      accessibilityLabel={seatLabelOf(t, seat)}
      accessibilityHint={tappable ? t('table.seat.actions') : undefined}
      testID={`room-seat-${seat.slot}`}
    >
      <View style={styles.nameRow}>
        <SeatGlyph colorIndex={seat.colorIndex} size={space[5]} />
        <Text style={styles.name} numberOfLines={1} testID={`room-seat-${seat.slot}-name`}>
          {m.name}
        </Text>
        {seat.fromList ? <Icon name="globe" size={size.icon.inline - 4} color={color.success} /> : null}
        {seat.isMe ? (
          <View style={[styles.meTag, { backgroundColor: palette.ring }]} testID="room-seat-me">
            <Text style={[styles.meText, { color: palette.onRing }]}>{t('table.seat.me')}</Text>
          </View>
        ) : (
          <Icon name="dots" size={size.icon.inline} color={color.textMuted} />
        )}
      </View>
      {g.compact ? null : (
        <View style={styles.infoRow}>
          <Text style={styles.rating}>{ltr(String(m.rating))}</Text>
          <Text style={styles.sep}>·</Text>
          {seat.status === 'ready' ? <Icon name="check" size={space[6]} color={color.success} /> : null}
          <Text
            style={[styles.status, seat.status === 'ready' && styles.statusReady]}
            numberOfLines={1}
            testID={`room-seat-${seat.slot}-status`}
          >
            {statusWord}
          </Text>
        </View>
      )}
      <View style={[styles.avatarBox, far ? styles.avatarFar : styles.avatarNear]}>
        <View
          style={[
            styles.chair,
            far ? styles.chairFar : styles.chairNear,
            {
              backgroundColor: seat.dim
                ? CHAIR_TINTS.dim[seat.colorIndex % CHAIR_TINTS.dim.length]
                : CHAIR_TINTS.normal[seat.colorIndex % CHAIR_TINTS.normal.length],
            },
          ]}
          testID={`room-seat-${seat.slot}-chair`}
        />
        <Avatar
          avatarId={m.avatarId}
          size="home"
          colorIndex={seat.colorIndex}
          expression={seat.expression}
          idle={!reduce && !seat.dim}
        />
        {seat.crown ? (
          <View style={styles.crown} testID={`room-seat-${seat.slot}-crown`}>
            <Icon name="crown" size={space[7]} color={color.onAccent} />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

function EmptyChair({
  seat,
  g,
  t,
  disabled,
  onPress,
}: {
  seat: EmptySeat;
  g: TableGeometry;
  t: RoomsT;
  disabled: boolean;
  onPress: () => void;
}) {
  const invite = seat.mode === 'invite' && !disabled;
  const word =
    seat.mode === 'invite' ? t('table.seat.invite') : seat.mode === 'open' ? t('table.seat.open') : null;
  const far = isFarSlot(seat.slot);
  return (
    <Pressable
      style={[seatBox(seat.slot, g), styles.seat]}
      onPress={invite ? onPress : undefined}
      disabled={!invite}
      accessible
      accessibilityRole={invite ? 'button' : 'text'}
      accessibilityLabel={seatLabelOf(t, seat)}
      accessibilityHint={invite ? t('table.seat.inviteHint') : undefined}
      testID={`room-seat-${seat.slot}-empty-${seat.mode}`}
    >
      <View style={styles.nameRow}>
        {word ? (
          <Text style={styles.emptyWord} numberOfLines={1}>
            {word}
          </Text>
        ) : null}
      </View>
      <View style={[styles.avatarBox, far ? styles.avatarFar : styles.avatarNear]}>
        <View style={styles.emptyRing}>
          {seat.mode === 'locked' ? (
            <Icon name="doorClosed" size={size.icon.card} color={color.iconFaint} />
          ) : seat.mode === 'invite' || seat.mode === 'open' ? (
            <Text style={styles.plus}>+</Text>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

/** The lamp on the table in front of a place [R71]: lit with ✓ (it lights over motion's stateChange). */
function Lamp({ seat, g, reduce }: { seat: SeatModel; g: TableGeometry; reduce: boolean }) {
  const lit = seat.kind === 'member' && seat.lampLit;
  const glow = useSharedValue(lit ? 1 : 0);
  useEffect(() => {
    glow.set(reduce ? (lit ? 1 : 0) : withTiming(lit ? 1 : 0, { duration: motion.duration.stateChange }));
  }, [lit, reduce, glow]);
  const litStyle = useAnimatedStyle(() => ({ opacity: glow.get() }));
  if (seat.kind === 'empty') return null;
  const s = ROOMS_UI.table.lamp;
  const center = (isStartSlot(seat.slot) ? g.seatStart.start : g.seatStart.end) + g.seatWidth / 2;
  return (
    <View
      style={[
        styles.lamp,
        {
          start: center - s.width / 2,
          top: isFarSlot(seat.slot) ? g.lampTop.far : g.lampTop.near,
          width: s.width,
          height: s.height,
        },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`room-lamp-${seat.slot}-${lit ? 'on' : 'off'}`}
    >
      <Icon name="check" size={space[7]} color={color.iconFaint} />
      <Animated.View style={[StyleSheet.absoluteFill, styles.lampLit, litStyle]}>
        <Icon name="check" size={space[7]} color={color.onAccent} />
      </Animated.View>
    </View>
  );
}

function CenterCard({
  model,
  t,
  disabled,
  onPress,
  maxWidth,
}: {
  model: CenterModel;
  t: RoomsT;
  disabled: boolean;
  onPress: () => void;
  maxWidth: number;
}) {
  const { t: tm } = useTranslation('match');
  const { t: tg } = useTranslation('game');
  const s = ROOMS_UI.table.card;
  if (model.kind === 'countdown')
    return (
      <View
        style={styles.countdown}
        accessible
        accessibilityLiveRegion="polite"
        accessibilityLabel={model.step === 'go' ? tm('countdown.go') : String(model.step)}
        testID={`room-countdown-${model.step}`}
      >
        <Text style={styles.countdownDigit}>{model.step === 'go' ? tm('countdown.go') : model.step}</Text>
      </View>
    );
  if (model.kind === 'running')
    return (
      <View style={styles.running} accessible testID="room-running">
        <Text style={styles.cardSmall} numberOfLines={1}>
          {t('table.card.running', { count: model.players })}
        </Text>
        <Text style={styles.clock} testID="room-running-clock">
          {ltr(formatClock(model.elapsedMs))}
        </Text>
      </View>
    );
  if (model.kind === 'entering')
    return (
      <View style={[styles.card, { width: s.width, height: s.height }]} testID="room-card-entering">
        <Text style={styles.cardSmall} numberOfLines={1}>
          {t('table.card.entering')}
        </Text>
      </View>
    );
  const typeName = tg(`type.${model.gameType}`);
  const tappable = model.tappable && !disabled;
  // Its words whole (T10, "Standa…" in German): the card grows to them, then they shrink, then "…".
  const fit = { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: s.minFontScale } as const;
  return (
    <Pressable
      style={[styles.card, { minWidth: s.width, maxWidth, height: s.height }]}
      onPress={tappable ? onPress : undefined}
      disabled={!tappable}
      accessibilityRole={tappable ? 'button' : 'text'}
      accessibilityLabel={
        model.ownerChooses
          ? [t('table.card.label', { type: typeName }), t('table.card.ownerChooses')].join(
              t('player:listSep'),
            )
          : t('table.card.label', { type: typeName })
      }
      accessibilityHint={tappable ? t('table.card.hint') : undefined}
      testID="room-card"
    >
      <View style={styles.cardIcon}>
        <Icon name="gridBox" size={size.icon.card} color={color.text} />
      </View>
      <View style={styles.cardTexts}>
        <Text style={styles.cardSmall} {...fit} testID="room-card-next">
          {t('table.card.next')}
        </Text>
        <Text style={styles.cardType} {...fit} testID="room-card-type">
          {typeName}
        </Text>
        {model.ownerChooses ? (
          <Text style={styles.cardSmall} {...fit}>
            {t('table.card.ownerChooses')}
          </Text>
        ) : null}
      </View>
      {model.tappable ? <Icon name="chevronDown" size={size.icon.chevron} color={color.textMuted} /> : null}
    </Pressable>
  );
}

const AVATAR = size.avatar.home.frame;

const styles = StyleSheet.create({
  area: { flex: 1, alignSelf: 'stretch' },
  faded: { opacity: tokens.opacity.inactivePlayer },
  table: {
    position: 'absolute',
    backgroundColor: color.surface,
    borderWidth: space[1],
    padding: space[5],
  },
  tableInner: {
    flex: 1,
    borderWidth: 1,
    borderColor: color.surface2,
    backgroundColor: color.bg,
  },
  centerBox: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  seat: { alignItems: 'center', gap: space[1] },
  dim: { opacity: tokens.opacity.inactivePlayer },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    maxWidth: '100%',
    minHeight: space[10],
  },
  name: { ...text('playerName'), color: color.text, flexShrink: 1 },
  meTag: { borderRadius: radius.pill, paddingHorizontal: space[3] },
  meText: { ...text('badge') },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    maxWidth: '100%',
    minHeight: ROOMS_UI.table.ratingLineHeight,
  },
  rating: { ...text('ratingCompact'), color: color.textMuted },
  sep: { ...text('micro'), color: color.textFaint },
  status: { ...text('micro'), color: color.textMuted, flexShrink: 1 },
  statusReady: { color: color.success },
  avatarBox: { width: AVATAR + space[12], height: AVATAR, alignItems: 'center', justifyContent: 'center' },
  avatarFar: { marginTop: space[1] },
  avatarNear: { marginBottom: space[1] },
  chair: {
    position: 'absolute',
    width: AVATAR + space[12],
    height: AVATAR - space[8],
    borderRadius: radius.xxl,
  },
  chairFar: { top: -space[2] },
  chairNear: { bottom: -space[2] },
  crown: {
    position: 'absolute',
    top: -space[3],
    end: space[5],
    width: space[10],
    height: space[10],
    borderRadius: radius.pill,
    backgroundColor: color.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyRing: {
    width: AVATAR - space[4],
    height: AVATAR - space[4],
    borderRadius: radius.pill,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.textFaint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plus: { ...text('h1'), color: color.text },
  emptyWord: { ...text('label'), color: color.textMuted },
  lamp: {
    position: 'absolute',
    borderRadius: radius.pill,
    backgroundColor: color.surface2,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  lampLit: { backgroundColor: color.success, alignItems: 'center', justifyContent: 'center' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[6],
    paddingHorizontal: space[6],
    borderRadius: radius.card,
    backgroundColor: color.surface2,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  cardIcon: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.md,
    backgroundColor: color.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTexts: { flexShrink: 1, minWidth: 0 },
  cardSmall: { ...text('micro'), color: color.textMuted, textAlign: 'center' },
  cardType: { ...text('h1'), color: color.text },
  countdown: { alignItems: 'center', justifyContent: 'center' },
  countdownDigit: {
    ...text('scoreXL'),
    fontSize: ROOMS_UI.table.countdownSize,
    lineHeight: ROOMS_UI.table.countdownSize,
    color: color.text,
  },
  running: { alignItems: 'center', gap: space[2] },
  clock: { ...text('scoreXL'), color: color.text },
});
