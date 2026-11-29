import i18n from '../../../i18n';
import { myRoomOf } from '../../../net/testing/fakeRooms';
import { setUp } from '../../game/connection/testing/setup';
import {
  applyMinimum,
  applyNearMe,
  canStep,
  draftChanged,
  draftError,
  draftOf,
  gatePatchOf,
  rowError,
  setOption,
  setSettledOnly,
  stepBound,
} from '../gateModel';
import type { RoomsT } from '../roomsModel';
import {
  gateSummaryText,
  LANGUAGE_CHOICES,
  publicCardOf,
  roomLanguageMark,
  roomLanguageName,
  roomLanguageValueOf,
  settingsRefusalText,
} from '../settingsModel';

/**
 * M29 (the "מי יכול להיכנס" card's model) and M30 (the gate's model): rooms spec 4, 8.2, 8.3 [R2, R10, R11, R13,
 * R25, R58]; stage 20, DEC-10, DEC-17, DEC-18.
 */

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;
let t: RoomsT;
let restore: () => void;

beforeAll(async () => {
  const env = await setUp('he');
  restore = () => env.restore();
  t = i18n.getFixedT('he', 'rooms') as unknown as RoomsT;
});
afterAll(() => restore());

describe('M30 the gate as the screen edits it', () => {
  it('a stored gate: four options per type, the numbers kept (1100–1400 where none)', () => {
    const d = draftOf({ fast: { min: 1250 }, hard: { min: 900, max: 1500 } }, true);
    expect(d.rows.fast).toEqual({ option: 'min', min: 1250, max: 1400 });
    expect(d.rows.normal).toEqual({ option: 'none', min: 1100, max: 1400 });
    expect(d.rows.hard).toEqual({ option: 'range', min: 900, max: 1500 });
    expect(d.settledOnly).toBe(true);
    expect(draftChanged(d, { fast: { min: 1250 }, hard: { min: 900, max: 1500 } }, true)).toBe(false);
  });

  it.each(['none', 'min', 'max', 'range'] as const)(
    'option %s on each type saves only what it shows',
    (o) => {
      for (const type of ['fast', 'normal', 'hard'] as const) {
        const d = setOption(draftOf({}, false), type, o);
        const expected =
          o === 'none'
            ? {}
            : o === 'min'
              ? { [type]: { min: 1100 } }
              : o === 'max'
                ? { [type]: { max: 1400 } }
                : { [type]: { min: 1100, max: 1400 } };
        expect(gatePatchOf(d)).toEqual({ gate: expected, settledOnly: false });
      }
    },
  );

  it('steppers: steps of 50, within 800–2400; the other bound is not pushed', () => {
    let d = setOption(draftOf({}, false), 'fast', 'range');
    d = stepBound(d, 'fast', 'min', 1);
    expect(d.rows.fast.min).toBe(1150);
    d = stepBound(d, 'fast', 'max', -1);
    expect(d.rows.fast.max).toBe(1350);
    const low = draftOf({ fast: { min: 800 } }, false);
    expect(canStep(low, 'fast', 'min', -1)).toBe(false);
    expect(stepBound(low, 'fast', 'min', -1).rows.fast.min).toBe(800);
    const high = draftOf({ fast: { max: 2400 } }, false);
    expect(canStep(high, 'fast', 'max', 1)).toBe(false);
  });

  it('a range upside down is an error: "שמור" has nothing to send', () => {
    let d = draftOf({ fast: { min: 1400, max: 1400 } }, false);
    d = stepBound(d, 'fast', 'min', 1);
    expect(rowError(d, 'fast')).toBe(true);
    expect(draftError(d)).toBe(true);
    expect(gatePatchOf(d)).toBeNull();
    // Hidden by "מינימום" the max does not count.
    expect(rowError(setOption(d, 'fast', 'min'), 'fast')).toBe(false);
  });

  it('league shortcuts set a minimum (a range keeps its max); "קרוב אליי" fills a range once', () => {
    let d = applyMinimum(draftOf({}, false), 'normal', 1250);
    expect(d.rows.normal).toMatchObject({ option: 'min', min: 1250 });
    d = applyMinimum(setOption(d, 'normal', 'range'), 'normal', 1400);
    expect(d.rows.normal).toEqual({ option: 'range', min: 1400, max: 1400 });
    expect(applyNearMe(draftOf({}, false), 'hard', 1180).rows.hard).toEqual({
      option: 'range',
      min: 1050,
      max: 1350,
    });
    expect(applyNearMe(draftOf({}, false), 'hard', 2390).rows.hard).toEqual({
      option: 'range',
      min: 2250,
      max: 2400,
    });
  });

  it('settled only is its own change', () => {
    const d = setSettledOnly(draftOf({}, false), true);
    expect(draftChanged(d, {}, false)).toBe(true);
    expect(gatePatchOf(d)).toEqual({ gate: {}, settledOnly: true });
  });

  it('the summary line: left to right, "ללא הגבלה" with none', () => {
    expect(gateSummaryText(t, {})).toBe('ללא הגבלה');
    expect(gateSummaryText(t, { fast: { min: 1100, max: 1400 }, normal: { max: 1400 } })).toBe(
      `מהיר ${iso('1100–1400')} · רגיל עד ${iso('1400')}`,
    );
  });
});

describe('M29 "מי יכול להיכנס"', () => {
  it('private, everything there: "ציבורי" can be picked; the gate is dimmed while private', () => {
    const card = publicCardOf(
      t,
      myRoomOf({ publicCheck: { ok: true, missing: null, xp: 900, needXp: 600, level: 4, needLevel: 3 } }),
    );
    expect(card).toMatchObject({
      visibility: 'private',
      canOpen: true,
      missing: null,
      level: null,
      gateDim: true,
    });
    expect(card.line).toBe('רק מי שיש לו את הקוד או את הקישור.');
  });

  it('public: the line of the list, the gate not dimmed', () => {
    const card = publicCardOf(
      t,
      myRoomOf({
        visibility: 'public',
        publicCheck: { ok: true, missing: null, xp: 900, needXp: 600, level: 4, needLevel: 3 },
      }),
    );
    expect(card).toMatchObject({ visibility: 'public', canOpen: true, gateDim: false });
  });

  it('under the level: locked, "נפתח ברמה 3" and the XP bar', () => {
    const card = publicCardOf(
      t,
      myRoomOf({
        publicCheck: { ok: false, missing: 'level', xp: 420, needXp: 600, level: 2, needLevel: 3 },
      }),
    );
    expect(card.canOpen).toBe(false);
    expect(card.level).toEqual({ title: `נפתח ברמה ${iso('3')}`, xp: iso('420 / 600 XP'), fill: 0.7 });
    // The app's one XP wording (progress:common.xpOf), digits grouped as everywhere else.
    const big = publicCardOf(
      t,
      myRoomOf({
        publicCheck: { ok: false, missing: 'level', xp: 1250, needXp: 2400, level: 4, needLevel: 5 },
      }),
    );
    expect(big.level?.xp).toBe(iso('1,250 / 2,400 XP'));
  });

  it('no verified email; blocked', () => {
    const email = publicCardOf(
      t,
      myRoomOf({
        publicCheck: { ok: false, missing: 'email', xp: 900, needXp: 600, level: 4, needLevel: 3 },
      }),
    );
    expect([email.missing, email.line]).toEqual(['email', 'כדי לפתוח לציבור צריך לאמת את המייל.']);
    const blocked = publicCardOf(
      t,
      myRoomOf({
        publicCheck: {
          ok: false,
          missing: 'blocked',
          xp: 900,
          needXp: 600,
          level: 4,
          needLevel: 3,
          blockedUntil: null,
        },
      }),
    );
    expect(blocked.line).toBe('אי אפשר לפתוח את החדר לציבור כרגע.');
  });

  it('the switch off: a stored public room shows private (the card itself is not shown then)', () => {
    const card = publicCardOf(t, myRoomOf({ visibility: 'public' }));
    expect(card.visibility).toBe('private');
  });

  it('each refusal of the PATCH has its words', () => {
    expect(settingsRefusalText(t, { code: 'levelTooLow', need: { level: 3 } })).toBe(
      `כדי לפתוח לציבור צריך רמה ${iso('3')}.`,
    );
    expect(settingsRefusalText(t, { code: 'emailNotVerified' })).toBe('כדי לפתוח לציבור צריך לאמת את המייל.');
    expect(settingsRefusalText(t, { code: 'publicRoomsBlocked' })).toBe('אי אפשר לפתוח את החדר לציבור כרגע.');
    expect(settingsRefusalText(t, { code: 'notAvailable' })).toBe('חדרים ציבוריים לא זמינים כרגע.');
    expect(settingsRefusalText(t, { code: 'network' })).toBe('לא הצלחנו לשמור. נסה שוב.');
  });

  it('the language: automatic first, then the 19, each in its own name; the card’s mark', () => {
    expect(LANGUAGE_CHOICES).toHaveLength(20);
    expect(LANGUAGE_CHOICES[0]).toBeNull();
    expect(roomLanguageName('ru')).toBe('Русский');
    expect(roomLanguageValueOf(t, null, 'he')).toBe('אוטומטי · עברית');
    expect(roomLanguageValueOf(t, 'en', 'he')).toBe('English');
    expect(roomLanguageMark('pt-BR')).toBe('PT');
  });
});
