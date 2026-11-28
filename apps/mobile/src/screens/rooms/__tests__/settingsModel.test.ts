import { ROOM_TAGLINES, type RoomBan } from '@sudoku-fight/protocol';

import i18n, { LANGUAGES } from '../../../i18n';
import { setUp } from '../../game/connection/testing/setup';
import type { RoomsT } from '../roomsModel';
import {
  bansInForce,
  cappedRotationsOf,
  daysUntil,
  rotationsOf,
  rotationWindowDays,
  TAGLINE_CHOICES,
  taglineLabelOf,
} from '../settingsModel';

/**
 * M16 (rooms spec 19.6, 3.2 [R3], 3.4 [R4]; D154, D160, D161): the settings' pure model: the tagline's words (six
 * and none), the line under the code for 3, 2, 1 and 0 left (in days, plural), the cap answer, and the count of
 * "חסומים".
 */

const NOW = 1_000_000_000;
const DAY = 86_400_000;

let he: RoomsT;
let en: RoomsT;
let restore: () => void;
beforeAll(async () => {
  const env = await setUp('he');
  restore = () => env.restore();
  he = i18n.getFixedT('he', 'rooms') as unknown as RoomsT;
  en = i18n.getFixedT('en', 'rooms') as unknown as RoomsT;
});
afterAll(() => restore());

const rot = (left: number, nextAt: number | null = left === 3 ? null : NOW + 10 * DAY) => ({
  left,
  max: 3,
  nextAt,
});

describe('M16 the tagline', () => {
  it('seven choices, none first', () => {
    expect(TAGLINE_CHOICES).toEqual([null, ...ROOM_TAGLINES]);
  });

  it('each one in its words, from the board', () => {
    expect(TAGLINE_CHOICES.map((c) => taglineLabelOf(he, c))).toEqual([
      'ללא',
      'כולם מוזמנים',
      'משחקים ברצינות',
      'בשביל הכיף',
      'מתחילים',
      'מהירים בלבד',
      'בלי דיבורים',
    ]);
    expect(taglineLabelOf(he, undefined)).toBe('ללא');
    expect(taglineLabelOf(en, 'forFun')).toBe('Just for fun');
  });
});

describe('M16 the line under the code', () => {
  it('3, 2, 1 left: "נשארו … ב־30 הימים הקרובים", the button on', () => {
    expect(rotationWindowDays()).toBe(30);
    expect(rotationsOf(he, rot(3), NOW)).toEqual({
      line: 'נשארו 3 החלפות ב־30 הימים הקרובים',
      canRotate: true,
    });
    expect(rotationsOf(he, rot(2), NOW).line).toBe('נשארו 2 החלפות ב־30 הימים הקרובים');
    expect(rotationsOf(he, rot(1), NOW).line).toBe('נשארה החלפה אחת ב־30 הימים הקרובים');
    expect(rotationsOf(en, rot(1), NOW).line).toBe('1 change left in the next 30 days');
    expect(rotationsOf(en, rot(2), NOW).line).toBe('2 changes left in the next 30 days');
  });

  it('0 left: when the next frees, in whole days rounded up (at least one), the button off', () => {
    expect(rotationsOf(he, rot(0, NOW + 11.5 * DAY), NOW)).toEqual({
      line: 'אפשר להחליף שוב בעוד 12 ימים',
      canRotate: false,
    });
    expect(rotationsOf(he, rot(0, NOW + 2 * DAY), NOW).line).toBe('אפשר להחליף שוב בעוד יומיים');
    expect(rotationsOf(he, rot(0, NOW + 1), NOW).line).toBe('אפשר להחליף שוב בעוד יום');
    expect(rotationsOf(he, rot(0, NOW - 5), NOW).line).toBe('אפשר להחליף שוב בעוד יום');
    expect(rotationsOf(en, rot(0, NOW + 3 * DAY), NOW).line).toBe('You can change it again in 3 days');
    expect(daysUntil(NOW + DAY, NOW)).toBe(1);
    expect(daysUntil(NOW + DAY + 1, NOW)).toBe(2);
  });

  it('the cap answer: none left, the next one after Retry-After', () => {
    expect(cappedRotationsOf({ left: 1, max: 3, nextAt: NOW }, 3600, NOW)).toEqual({
      left: 0,
      max: 3,
      nextAt: NOW + 3_600_000,
    });
    expect(cappedRotationsOf(null, undefined, NOW)).toEqual({ left: 0, max: 3, nextAt: NOW + 1000 });
  });

  it('every language words the line, the nested days included (19 locales)', async () => {
    const langs: string[] = [...LANGUAGES];
    expect(langs).toHaveLength(19);
    await i18n.loadLanguages(langs);
    for (const lang of langs) {
      const t = i18n.getFixedT(lang, 'rooms') as unknown as RoomsT;
      for (const left of [0, 1, 2, 3]) {
        const line = rotationsOf(t, rot(left, left === 3 ? null : NOW + 5 * DAY), NOW).line;
        expect({ lang, left, broken: /settings\.code|\$t\(|\{\{/.test(line) }).toEqual({
          lang,
          left,
          broken: false,
        });
      }
    }
  });
});

describe('M16 "חסומים · N"', () => {
  it('every row in force, kicks included', () => {
    const row = (id: string, kind: 'ban' | 'kick'): RoomBan => ({
      playerId: id,
      name: id,
      avatarId: 'av00',
      kind,
      until: kind === 'kick' ? NOW + DAY : null,
      createdAt: NOW,
    });
    expect(bansInForce([])).toBe(0);
    expect(bansInForce([row('a', 'ban'), row('b', 'kick')])).toBe(2);
  });
});
