import type { GameType } from '@sudoku-fight/engine';
import {
  gateSummary,
  type MyRoom,
  ROOM_LANGUAGES,
  ROOM_RULES,
  ROOM_TAGLINES,
  type RoomBan,
  type RoomCodeRotations,
  type RoomGate,
  type RoomGateLimit,
  type RoomGateRefusal,
  type RoomTagline,
} from '@sudoku-fight/protocol';

import { ltr } from '../../components/player/format';
import { LANGUAGE_NAMES, isLanguage } from '../../i18n/languages';
import { groupDigits } from '../player/playerCardModel';
import type { RoomsT } from './roomsModel';

/**
 * The room's settings in phase A2 as pure data (rooms spec 3.2 [R3], 3.4 [R4], 7.1; board "Room settings ·
 * Public"): the tagline's words and its seven choices, the line under "קוד החדר" (rotations left, or when the next
 * one frees), and the count on the "חסומים" row. The rules are the server's (protocol rooms.ts): this only words them.
 */

const DAY_MS = 86_400_000;

/** The tagline sheet's rows: none first, then the six (ROOM_TAGLINES order). */
export const TAGLINE_CHOICES: readonly (RoomTagline | null)[] = [null, ...ROOM_TAGLINES];

/** "בשביל הכיף"; none: "ללא". */
export const taglineLabelOf = (t: RoomsT, tagline: RoomTagline | null | undefined): string =>
  t(`tagline.${tagline ?? 'none'}`);

/** The days of the rotations' window (30). */
export const rotationWindowDays = (rules = ROOM_RULES.codeRotations): number =>
  Math.round(rules.windowMs / DAY_MS);

/** Whole days until `at`, at least 1 ("בעוד יום" never says 0). */
export const daysUntil = (at: number, now: number): number => Math.max(1, Math.ceil((at - now) / DAY_MS));

export interface RotationsModel {
  /** "נשארו 3 החלפות ב־30 הימים הקרובים", or "אפשר להחליף שוב בעוד 12 ימים". */
  line: string;
  /** "החלף קוד" can be pressed (a rotation is left). */
  canRotate: boolean;
}

/** The line under the code: what is left in the window, or (none left) when one frees. */
export function rotationsOf(t: RoomsT, rotations: RoomCodeRotations, now: number): RotationsModel {
  if (rotations.left > 0)
    return {
      line: t('settings.code.left', { count: rotations.left, days: rotationWindowDays() }),
      canRotate: true,
    };
  // At the cap: nextAt is always set then (protocol readMyRoom); a missing one still says "a day".
  const days = daysUntil(rotations.nextAt ?? now, now);
  return { line: t('settings.code.nextIn', { count: days }), canRotate: false };
}

/**
 * The rotations after the server said the cap was reached (429 `cap: 'codeRotations'`): none left, the next one
 * frees after Retry-After.
 */
export function cappedRotationsOf(
  rotations: RoomCodeRotations | null,
  retryAfterSec: number | undefined,
  now: number,
): RoomCodeRotations {
  const max = rotations?.max ?? ROOM_RULES.codeRotations.max;
  return { left: 0, max, nextAt: now + Math.max(1, retryAfterSec ?? 1) * 1000 };
}

/** "חסומים · N": every row in force, kicks included (the server drops expired kicks before it answers). */
export const bansInForce = (bans: readonly RoomBan[]): number => bans.length;

// ---------------------------------------------------------------------------------------------------------
// Phase B (stage 20): "מי יכול להיכנס", the rating gate's words, the room's language (rooms spec 4, 8.2, [R25])

/** "מהיר", "רגיל", "קשה". */
export const gameTypeName = (t: RoomsT, type: GameType): string => t(`game:type.${type}`);

/** A limit's numbers, left to right in any language: "⁦1100–1400⁩", "⁦1250+⁩", "עד ⁦1400⁩". */
export function gateRangeText(t: RoomsT, limit: Pick<RoomGateLimit, 'min' | 'max'>): string {
  if (limit.min !== null && limit.max !== null) return ltr(`${limit.min}–${limit.max}`);
  if (limit.min !== null) return ltr(`${limit.min}+`);
  if (limit.max !== null) return t('gateText.upTo', { max: ltr(String(limit.max)) });
  return t('gate.options.none');
}

/** One limited category: "מהיר ⁦1100–1400⁩". */
export const gateLimitText = (t: RoomsT, limit: RoomGateLimit): string =>
  t('gateText.limit', { type: gameTypeName(t, limit.gameType), range: gateRangeText(t, limit) });

/** The gate in one line: "מהיר ⁦1100–1400⁩ · רגיל עד ⁦1400⁩", or "ללא הגבלה". */
export function gateSummaryText(t: RoomsT, gate: RoomGate | readonly RoomGateLimit[]): string {
  const limits = Array.isArray(gate) ? (gate as readonly RoomGateLimit[]) : gateSummary(gate as RoomGate);
  if (limits.length === 0) return t('gate.options.none');
  return limits.map((l) => gateLimitText(t, l)).join(t('player:sep'));
}

/**
 * Why the gate refuses me, in one line: "דרוש מהיר ⁦1100–1400⁩" (and "ועוד ⁦1⁩" when more categories failed); a
 * provisional rating: its own line. A gated card's reason, and a gated row of "חדרים שהייתי בהם" (D202).
 */
export function refusalReasonOf(t: RoomsT, refusal: RoomGateRefusal): string {
  const need = refusal.unsettled
    ? t('tab.card.needSettled', { type: gameTypeName(t, refusal.gameType) })
    : t('tab.card.need', { type: gameTypeName(t, refusal.gameType), range: gateRangeText(t, refusal) });
  return refusal.more > 0 ? [need, t('tab.card.more', { n: ltr(String(refusal.more)) })].join(' ') : need;
}

/** "עברית" (a room language in its own name); an id this app does not know: the id. */
export const roomLanguageName = (id: string): string => (isLanguage(id) ? LANGUAGE_NAMES[id] : id);

/** A card's short language mark: "HE", "PT", "ZH" (pt-BR, zh-Hans and zh-Hant by their first part). */
export const roomLanguageMark = (id: string): string => (id.split('-')[0] ?? id).toUpperCase();

/** The language sheet's rows: automatic first, then the 19 (ROOM_LANGUAGES order). */
export const LANGUAGE_CHOICES: readonly (string | null)[] = [null, ...ROOM_LANGUAGES];

/** "שפת החדר"'s value: the language, or "אוטומטי · עברית" (the app's own now). */
export const roomLanguageValueOf = (t: RoomsT, language: string | null, appLanguage: string): string =>
  language === null
    ? t('settings.public.languageAuto', { language: roomLanguageName(appLanguage) })
    : roomLanguageName(language);

/**
 * The "מי יכול להיכנס" card (stage 20; board "Room settings · Stage 20"): whether "ציבורי" can be chosen now, and
 * if not, the one line that says why (in the server's order: blocked, email, level). `xp`: the level's bar.
 */
export interface PublicCardModel {
  visibility: 'private' | 'public';
  /** "ציבורי" can be picked (the room is public already, or nothing is missing). */
  canOpen: boolean;
  missing: 'blocked' | 'email' | 'level' | null;
  /** Under the level: "נפתח ברמה ⁦3⁩" and "⁦420 / 600 XP⁩" with the bar's fill (0–1). */
  level: { title: string; xp: string; fill: number } | null;
  /** The line under the switch. */
  line: string;
  /** "שער הדירוג" is dimmed while private (still editable: it is kept for when the room is public). */
  gateDim: boolean;
}

export function publicCardOf(t: RoomsT, room: Pick<MyRoom, 'visibility' | 'publicCheck'>): PublicCardModel {
  const check = room.publicCheck;
  const missing = check.missing === 'switchOff' ? null : check.missing;
  const isPublic = room.visibility === 'public' && check.missing !== 'switchOff';
  const level =
    missing === 'level'
      ? {
          title: t('settings.public.locked', { level: ltr(String(check.needLevel)) }),
          xp: ltr(
            t('progress:common.xpOf', { into: groupDigits(check.xp), total: groupDigits(check.needXp) }),
          ),
          fill: check.needXp > 0 ? Math.max(0, Math.min(1, check.xp / check.needXp)) : 0,
        }
      : null;
  const line =
    missing === 'blocked'
      ? t('settings.public.blocked')
      : missing === 'email'
        ? t('settings.public.email')
        : isPublic
          ? t('settings.public.publicHint')
          : t('settings.public.privateHint');
  return {
    visibility: isPublic ? 'public' : 'private',
    canOpen: isPublic || check.ok,
    missing: isPublic ? null : missing,
    level: isPublic ? null : level,
    line: isPublic ? t('settings.public.publicHint') : line,
    gateDim: !isPublic,
  };
}

/** The words of a refused settings change (PATCH mine): the opening's own refusals, else "לא הצלחנו לשמור". */
export function settingsRefusalText(t: RoomsT, problem: { code: string; need?: { level: number } }): string {
  switch (problem.code) {
    case 'levelTooLow':
      return t('settings.public.needLevel', {
        level: ltr(String(problem.need?.level ?? ROOM_RULES.publicLevel)),
      });
    case 'emailNotVerified':
      return t('settings.public.email');
    case 'publicRoomsBlocked':
      return t('settings.public.blocked');
    case 'notAvailable':
      return t('tab.notAvailable');
    default:
      return t('settings.public.failed');
  }
}
