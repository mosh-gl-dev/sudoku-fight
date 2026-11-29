import type { AvatarSize } from '../../components/player/metrics';
import { space, tokens } from '../../theme';

const HOME = tokens.layout.home;

/**
 * Home's profile card on a narrow screen (29.11.2026; the Galaxy A16 at display size 600 is 288 dp wide: in
 * English the name came out "אח…", the XP "603 / 1,80…", "Provisio…" under two ratings, and the three 44 numbers
 * touched, "973 12001200"). A setting, so the line is one place (CLAUDE.md).
 */
export const PROFILE_CARD_FIT = {
  /**
   * A window narrower than this (dp) gets the narrow card. At 352 a third of the card still holds "2400" at 44 with
   * room on both sides, and every language's "Provisional" under it (profileCardFit.test); 360 (Moshe's S22, the
   * A16 at its normal size) keeps the design.
   */
  narrowBelow: 352,
  /** The narrow card's padding and the gap beside its avatar (the design's: 20 and 16). */
  narrowPadding: space[7],
  narrowGap: space[6],
  /**
   * The narrow card's numbers row: a label of one word wider than its third ("pertandingan", "انتصارات") shrinks
   * on its one line rather than break inside the word; this is its floor on iOS (Android has none, so the test
   * holds every language's word to it).
   */
  statLabelMinScale: 0.8,
} as const;

export interface ProfileCardFit {
  narrow: boolean;
  /** The card's padding (dp). */
  padding: number;
  /** Between the avatar and the words (dp). */
  gap: number;
  /** 72 in the design; 56 on a narrow screen (its gimmicks still play at 48 inside). */
  avatar: Extract<AvatarSize, 'home' | 'homeNarrow'>;
  /** The chevron: on a narrow screen its room goes to the name (as RecentGames' rows at a large text size). */
  chevron: boolean;
  /** The name's lines: one in the design, two on a narrow screen (a long name breaks rather than ends in "…"). */
  nameLines: 1 | 2;
  /** The XP number beside its bar, or under it (on a narrow screen the bar takes the line). */
  xp: 'beside' | 'under';
  /**
   * The numbers row's labels: two lines in the design; on a narrow screen a line a word (two at most), a word too
   * wide shrinking on its line (statLabelMinScale) rather than breaking.
   */
  statLabels: 'wrap' | 'fit';
  /**
   * The three ratings: columns of 44 numbers with "Provisional" under each (the design), or on a narrow screen a
   * row each, the game type at the start and the number (30) with its chip at the end.
   */
  ratings: 'columns' | 'rows';
}

/** How Home's profile card lays out in a window `width` dp wide (useWindowDimensions). */
export function profileCardFitOf(width: number): ProfileCardFit {
  const narrow = width > 0 && width < PROFILE_CARD_FIT.narrowBelow;
  return narrow
    ? {
        narrow,
        padding: PROFILE_CARD_FIT.narrowPadding,
        gap: PROFILE_CARD_FIT.narrowGap,
        avatar: 'homeNarrow',
        chevron: false,
        nameLines: 2,
        xp: 'under',
        statLabels: 'fit',
        ratings: 'rows',
      }
    : {
        narrow,
        padding: HOME.profileCardPadding,
        gap: HOME.profileCardGap,
        avatar: 'home',
        chevron: true,
        nameLines: 1,
        xp: 'beside',
        statLabels: 'wrap',
        ratings: 'columns',
      };
}

/** The width inside the card (dp): the window less Home's gutters, the card's hairline edges and its padding. */
export function profileCardInner(width: number, fit: ProfileCardFit = profileCardFitOf(width)): number {
  return width - 2 * tokens.layout.gutterHome - 2 * tokens.border.hairline - 2 * fit.padding;
}

/** A label of the numbers row: its lines, and on a narrow screen its shrink to fit (ProfileCardFit.statLabels). */
export function statLabelText(label: string, fit: ProfileCardFit) {
  if (fit.statLabels === 'wrap') return { numberOfLines: 2 };
  const words = label.trim().split(/\s+/).filter(Boolean).length;
  return {
    numberOfLines: Math.min(2, Math.max(1, words)),
    adjustsFontSizeToFit: true,
    minimumFontScale: PROFILE_CARD_FIT.statLabelMinScale,
  };
}
