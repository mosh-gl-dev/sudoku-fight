import 'react-native-reanimated';

import type { RatingEntry } from '@sudoku-fight/protocol';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { AVATAR_SIZES, metrics } from '../../../components/player/metrics';
import {
  expectRoom,
  fixedT,
  layoutLanguages,
  PHONE,
  setWindow,
  widthIn,
} from '../../../components/ui/testing/layout';
import i18n from '../../../i18n';
import { useSettings } from '../../../state/settings';
import { size, space, text, tokens } from '../../../theme';
import { xpText, type ProgressT } from '../../player/playerCardModel';
import { ProfileCard } from '../ProfileCard';
import { PROFILE_CARD_FIT, profileCardFitOf, profileCardInner, statLabelText } from '../profileCardFit';

/**
 * Home's profile card on a narrow screen (29.11.2026, rooms device checks T10): the Galaxy A16 at display size 600
 * (`wm density 600`: 1080 px / 3.75 = 288 dp), in English, cut the name ("אח…"), the XP ("603 / 1,80…") and
 * "Provisional" ("Provisio…"), and its three 44 numbers touched ("973 12001200"). Below PROFILE_CARD_FIT.narrowBelow
 * the card takes its narrow layout; here it is drawn, and its words measured in every layout language, at 288 dp.
 * At 360 and above nothing changes (homeFit.test and largeTextChips.test hold the design's card).
 */

type Style = ViewStyle & TextStyle;
const flat = (style: unknown) => (StyleSheet.flatten(style as Style) ?? {}) as Style;
const font = (style: TextStyle) => ({
  fontFamily: style.fontFamily,
  fontWeight: style.fontWeight,
  fontSize: style.fontSize!,
});
const named = (name: Parameters<typeof text>[0]) => font(text(name));
/**
 * The pieces a line may break between, as the phone breaks it (ICU's word breaks: spaces, and inside Japanese,
 * Chinese and Thai), less the spaces themselves.
 */
const piecesOf = (lang: string, line: string) =>
  [...new Intl.Segmenter(lang, { granularity: 'word' }).segment(line)]
    .map((s) => s.segment.trim())
    .filter(Boolean);
const hidden = { includeHiddenElements: true };

/** The A16 at display size 600. */
const LARGE_DISPLAY = 288;

beforeEach(async () => {
  await i18n.changeLanguage('he');
  useSettings.setState({ reduceMotion: 'on' });
});

const ratings: RatingEntry[] = [
  { key: 'fast-2p', rating: 973, games: 40, provisional: false, peak: 1010 },
  { key: 'normal-2p', rating: 1200, games: 2, provisional: true, peak: 1200 },
  { key: 'hard-2p', rating: 1200, games: 1, provisional: true, peak: 1200 },
];
const progress = { level: 9, xpIntoLevel: 603, xpForNext: 1800, league: null, leagueRating: null };
const props = {
  name: 'אחוותא',
  avatarId: 'av00' as const,
  country: 'IL',
  gamesPlayed: 140,
  winRate: 0.17,
  streak: 0,
  ratings,
  progress,
  onPress: jest.fn(),
};

describe('the narrow card: below 352 dp', () => {
  it('360 and 352 keep the design; 351, 320 (wm density 540) and 288 (600) are narrow', () => {
    for (const width of [1024, 390, 360, 352]) {
      expect(profileCardFitOf(width)).toMatchObject({
        narrow: false,
        padding: tokens.layout.home.profileCardPadding,
        gap: tokens.layout.home.profileCardGap,
        avatar: 'home',
        chevron: true,
        nameLines: 1,
        xp: 'beside',
        statLabels: 'wrap',
        ratings: 'columns',
      });
    }
    for (const width of [351, 320, LARGE_DISPLAY]) {
      expect(profileCardFitOf(width)).toEqual({
        narrow: true,
        padding: PROFILE_CARD_FIT.narrowPadding,
        gap: PROFILE_CARD_FIT.narrowGap,
        avatar: 'homeNarrow',
        chevron: false,
        nameLines: 2,
        xp: 'under',
        statLabels: 'fit',
        ratings: 'rows',
      });
    }
    // An unknown window (0) is not narrow.
    expect(profileCardFitOf(0).narrow).toBe(false);
    // 288 − 2 × 24 (gutters) − 2 × 1 (edges) − 2 × 14 (padding).
    expect(profileCardInner(LARGE_DISPLAY)).toBe(210);
    expect(profileCardInner(PHONE.width)).toBe(270);
    // The narrow avatar keeps 48 inside: its idle gimmicks still play there.
    expect(AVATAR_SIZES.homeNarrow).toMatchObject({ frame: 56, image: 48 });
  });

  it('at 288 dp: the smaller avatar, no chevron, the name on two lines, the XP under its bar, the ratings as rows', async () => {
    await i18n.changeLanguage('en');
    const restore = setWindow({ ...PHONE, width: LARGE_DISPLAY });
    await render(<ProfileCard {...props} />);
    expect(flat(screen.getByTestId('profile-card').props.style).padding).toBe(PROFILE_CARD_FIT.narrowPadding);
    expect(screen.queryByTestId('icon-chevronForward', hidden)).toBeNull();
    expect(screen.getByTestId('profile-name')).toHaveProp('numberOfLines', 2);
    expect(flat(screen.getByTestId('profile-xp').props.style).flexDirection).toBeUndefined();
    expect(screen.getByTestId('rating-rows')).toBeTruthy();
    for (const type of ['fast', 'normal', 'hard']) {
      expect(flat(screen.getByTestId(`rating-${type}`).props.style)).toMatchObject({ flexDirection: 'row' });
    }
    // The number at 30, its chip beside it while both fit, else under it (wrap).
    expect(screen.getByTestId('rating-normal-value', hidden)).toHaveTextContent(/1200/);
    expect(screen.getByTestId('rating-normal-value-provisional', hidden)).toHaveTextContent('Provisional');
    expect(screen.queryByTestId('rating-fast-value-provisional', hidden)).toBeNull();
    // The numbers row: a one-word label shrinks on its one line rather than break inside the word.
    const games = screen.getByTestId('stat-games').children[1] as ReturnType<typeof screen.getByTestId>;
    expect(games.props).toMatchObject({
      numberOfLines: 1,
      adjustsFontSizeToFit: true,
      minimumFontScale: PROFILE_CARD_FIT.statLabelMinScale,
    });
    // The screen reader's words are the card's, whatever its layout.
    expect(screen.getByTestId('profile-card').props.accessibilityLabel).toMatch(
      /Normal rating 1200, provisional/i,
    );
    await screen.unmount();
    await restore();
  });

  it('at 360 dp the design’s card: 72 avatar, the chevron, one line, the XP beside its bar, three columns', async () => {
    await i18n.changeLanguage('en');
    const restore = setWindow(PHONE);
    await render(<ProfileCard {...props} />);
    expect(flat(screen.getByTestId('profile-card').props.style).padding).toBe(
      tokens.layout.home.profileCardPadding,
    );
    expect(screen.getByTestId('icon-chevronForward', hidden)).toBeTruthy();
    expect(screen.getByTestId('profile-name')).toHaveProp('numberOfLines', 1);
    expect(flat(screen.getByTestId('profile-xp').props.style).flexDirection).toBe('row');
    expect(screen.queryByTestId('rating-rows')).toBeNull();
    const games = screen.getByTestId('stat-games').children[1] as ReturnType<typeof screen.getByTestId>;
    expect(games).toHaveProp('numberOfLines', 2);
    expect(games).not.toHaveProp('adjustsFontSizeToFit');
    await screen.unmount();
    await restore();
  });
});

describe('every word of the narrow card fits at 288 dp, in every layout language', () => {
  const fit = profileCardFitOf(LARGE_DISPLAY);
  const inner = profileCardInner(LARGE_DISPLAY, fit);
  /** The words' column beside the avatar (no chevron). */
  const column = inner - AVATAR_SIZES[fit.avatar].frame - fit.gap;
  /** The name's room: its row less the flag and the gap before it. */
  const nameRoom = column - space[4] - size.flag.home;
  const chipOf = (lang: string, word: string) =>
    widthIn(lang, word, named('plateNameCompact')) +
    2 * metrics.rating.provisionalPaddingX +
    2 * tokens.border.hairline;
  const third = (inner - 2 * tokens.border.hairline) / 3;

  it.each(layoutLanguages())('the name, the XP, the league line (%s)', async (lang) => {
    // Names as players pick them (up to 16): two lines, broken mid-word if they must (Android does).
    for (const name of ['אחוותא', 'Moshe_Glazer', 'שירה_כהן_12', 'Dana.K']) {
      expectRoom(lang, `the name "${name}" in two lines`, widthIn(lang, name, named('h1')), 2 * nameRoom);
    }
    const tProgress = await fixedT(lang, 'progress');
    for (const [into, total] of [
      [603, 1800],
      [12_345, 15_000],
    ] as const) {
      const xp = xpText(into, total, tProgress as unknown as ProgressT);
      expectRoom(lang, `the XP "${xp}"`, widthIn(lang, xp, named('micro')), column);
    }
    // The league line wraps: each of its words whole on a line.
    const tPlayer = await fixedT(lang, 'player');
    const tAccount = await fixedT(lang, 'account');
    const lines = [
      `${tPlayer('league.name', { league: tPlayer('league.bronze') })}${tPlayer('sep')}${tPlayer('league.level', { level: 99 })}`,
      `${tProgress('common.provisional')}${tPlayer('sep')}${tProgress('common.level', { level: 99 })}`,
      tAccount('home.provisional'),
    ];
    for (const line of lines)
      for (const word of piecesOf(lang, line))
        expectRoom(lang, `the league line's "${word}"`, widthIn(lang, word, named('body')), column);
  });

  it.each(layoutLanguages())(
    'a rating row: the game type, "2400" and "Provisional" on one line (%s)',
    async (lang) => {
      const tHome = await fixedT(lang, 'home');
      const tPlayer = await fixedT(lang, 'player');
      const number = widthIn(lang, '2400', font(metrics.rating.homeRowStyle));
      const chip = chipOf(lang, tPlayer('rating.provisional'));
      for (const type of ['fast', 'normal', 'hard']) {
        const label = widthIn(lang, tHome(`gameTypes.${type}.name`), named('label'));
        expectRoom(
          lang,
          `the row "${tHome(`gameTypes.${type}.name`)} 2400 ${tPlayer('rating.provisional')}"`,
          label + space[4] + number + space[2] + chip,
          inner,
        );
      }
    },
  );

  it.each(layoutLanguages())(
    'the numbers row: each label a line a word, shrunk no further than its floor (%s)',
    async (lang) => {
      const t = await fixedT(lang, 'home');
      for (const label of [
        ...[0, 1, 2, 5, 10, 11, 21, 100].map((count) => t('profile.gamesLabel', { count })),
        t('profile.winsLabel'),
        t('profile.streakLabel'),
      ]) {
        const props = statLabelText(label, fit);
        const words = label.trim().split(/\s+/);
        // Its lines (a line a word, two at most), the label shrunk to its floor at the most.
        const lines = words.length <= props.numberOfLines ? words : [label];
        for (const line of lines)
          expectRoom(
            lang,
            `home:profile label "${line}" at ${PROFILE_CARD_FIT.statLabelMinScale}`,
            widthIn(lang, line, named('caption')) * PROFILE_CARD_FIT.statLabelMinScale,
            third,
          );
      }
      expectRoom(lang, 'the number "1000"', widthIn(lang, '1000', named('scoreSm')), third);
    },
  );
});

describe('the design’s columns down to 352 dp, the narrowest that keeps them', () => {
  const inner = profileCardInner(PROFILE_CARD_FIT.narrowBelow);
  const third = (inner - 2 * tokens.border.hairline) / 3;

  it('"2400" at 44 leaves room on both sides in its third (the numbers never touch)', () => {
    const number = widthIn('en', '2400', named('rating'));
    expect(number + 2 * space[2]).toBeLessThanOrEqual(third);
    // One dp less and it would not: 352 is the narrowest.
    const below = (profileCardInner(PROFILE_CARD_FIT.narrowBelow - 1, profileCardFitOf(360)) - 2) / 3;
    expect(number + 2 * space[2]).toBeGreaterThan(below);
  });

  it.each(layoutLanguages())('"Provisional" fits under its number (%s)', async (lang) => {
    const t = await fixedT(lang, 'player');
    const label = t('rating.provisional');
    for (const word of piecesOf(lang, label)) {
      expectRoom(
        lang,
        `player:rating.provisional "${word}" at 352`,
        widthIn(lang, word, named('plateNameCompact')) +
          2 * metrics.rating.provisionalPaddingX +
          2 * tokens.border.hairline,
        third,
      );
    }
  });
});
