import { type RoomStateMessage, roomViewOf, type RoomView } from '@sudoku-fight/protocol';

import i18n from '../../../i18n';
import { LANGUAGES } from '../../../i18n/languages';
import { AVI_ID, DANA_ID, ME_ID, memberOf, roomStateOf } from '../../../net/testing/fakeRooms';
import { setUp } from '../../game/connection/testing/setup';
import type { RoomsT } from '../roomsModel';
import {
  announcementsOf,
  bannerOf,
  centerOf,
  closedDialogOf,
  codeFloorOf,
  goldButtonOf,
  headerOf,
  kickQuestionOf,
  lampLitOf,
  leaveQuestionOf,
  plateFitOf,
  plateOf,
  playerSheetOf,
  refusalText,
  rimLitOf,
  SEAT_SLOTS,
  seatLabelOf,
  seatsOf,
  seatStatusOf,
  type TableInput,
  titleFitOf,
  titleScaleOf,
} from '../tableModel';

/**
 * M3, M4, M5, M13 (rooms spec 19.5, 17.5, 7.1, 9.2, 9.3): the table's pure model, in Hebrew. Every row of the gold
 * button's table and of the states' table; the bar in the sign's row, one at a time by priority; the places'
 * order; the lamps and the rim; the code only for who was given it; the player's sheet for the owner and a
 * guest; the questions with the safe choice first.
 */

type RoomsJson = { table: { seat: { emptyLabel: string; emptyLockedLabel: string } } };

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;
const NOAM_ID = 'noam';

let t: RoomsT;
let restore: () => void;
beforeAll(async () => {
  const env = await setUp('he');
  restore = () => env.restore();
  t = i18n.getFixedT('he', 'rooms') as unknown as RoomsT;
});
afterAll(() => restore());

/** A view for `me`, owner of the room by default. */
const viewOf = (o: Partial<RoomStateMessage> = {}, receivedAt = 1_000_000): RoomView =>
  roomViewOf(roomStateOf({ ownerId: ME_ID, code: 'K7M4QX', ...o }), receivedAt);

const owner = (o: Partial<RoomStateMessage> = {}) => viewOf(o);
const guest = (o: Partial<RoomStateMessage> = {}) =>
  viewOf({
    ownerId: DANA_ID,
    members: [memberOf(DANA_ID, { role: 'owner', ready: true }), memberOf(ME_ID)],
    ...o,
  });
const input = (view: RoomView | null, o: Partial<TableInput> = {}): TableInput => ({
  view,
  connection: 'ok',
  serverNow: 1_000_000,
  ...o,
});
const gold = (view: RoomView | null, o: Partial<TableInput> = {}) => goldButtonOf(t, input(view, o));

const alone = () => owner({ members: [memberOf(ME_ID, { role: 'owner', ready: true })] });
const withGuests = (
  ...guests: { id: string; ready?: boolean; presence?: 'here' | 'away' | 'inGame' | 'inResults' }[]
) =>
  owner({
    members: [
      memberOf(ME_ID, { role: 'owner', ready: true }),
      ...guests.map((g) => memberOf(g.id, { ready: g.ready ?? false, presence: g.presence ?? 'here' })),
    ],
  });

describe('M3 the gold button and its line: every row of 17.5', () => {
  it('the owner alone: "הזמן חברים" (sharing), no line', () => {
    expect(gold(alone())).toEqual({
      button: { label: 'הזמן חברים', hint: null, look: 'gold', action: 'share', enabled: true },
      hint: null,
    });
  });

  it('the owner, fewer than two lamps lit: "התחל משחק" off and not gold, "צריך לפחות ⁦2⁩…"', () => {
    const out = gold(withGuests({ id: DANA_ID }));
    expect(out.button).toMatchObject({ label: 'התחל משחק', look: 'off', enabled: false, action: null });
    expect(out.hint).toBe('צריך לפחות 2 שחקנים מוכנים כדי להתחיל');
  });

  it('the owner, two lamps and more: "התחל משחק · ⁦3⁩ שחקנים"; "מי שלא מוכן מחכה בחדר", or "כולם מוכנים"', () => {
    const some = gold(withGuests({ id: DANA_ID, ready: true }, { id: AVI_ID, ready: true }, { id: NOAM_ID }));
    expect(some.button).toMatchObject({ label: 'התחל משחק · 3 שחקנים', look: 'gold', action: 'start' });
    expect(some.hint).toBe('מי שלא מוכן מחכה בחדר');
    const all = gold(withGuests({ id: DANA_ID, ready: true }));
    expect(all.button).toMatchObject({ label: 'התחל משחק · 2 שחקנים', look: 'gold' });
    expect(all.hint).toBe('כולם מוכנים');
  });

  it('the owner while a game runs that they are not in: "התחל משחק" off, "המשחק הבא מתחיל אחרי…"', () => {
    const v = withGuests({ id: DANA_ID, presence: 'inGame' }, { id: AVI_ID, presence: 'inGame' });
    const out = gold({ ...v, phase: 'playing', game: { startsAt: 900_000, players: [DANA_ID, AVI_ID] } });
    expect(out.button).toMatchObject({ label: 'התחל משחק', look: 'off', enabled: false });
    expect(out.hint).toBe('המשחק הבא מתחיל אחרי שהמשחק הזה נגמר');
  });

  it('the owner of a locked room, alone: "פתח את החדר" (unlocks), "החדר נעול. אף אחד חדש לא נכנס."', () => {
    const v = { ...alone(), locked: true };
    expect(gold(v)).toEqual({
      button: {
        label: 'פתח את החדר',
        hint: 'החדר נעול. אף אחד חדש לא נכנס.',
        look: 'gold',
        action: 'unlock',
        enabled: true,
      },
      hint: 'החדר נעול. אף אחד חדש לא נכנס.',
    });
  });

  it('a guest not ready: "אני מוכן", "מחכים לבעל החדר"', () => {
    const out = gold(guest());
    expect(out.button).toMatchObject({ label: 'אני מוכן', look: 'gold', action: 'ready' });
    expect(out.hint).toBe('מחכים לבעל החדר');
  });

  it('a guest ready: "מוכן · הקש לביטול", green, not gold', () => {
    const v = guest({
      members: [memberOf(DANA_ID, { role: 'owner', ready: true }), memberOf(ME_ID, { ready: true })],
    });
    const out = gold(v);
    expect(out.button).toMatchObject({ label: 'מוכן · הקש לביטול', look: 'readyOn', action: 'unready' });
    expect(out.hint).toBe('מחכים לבעל החדר');
  });

  it('a guest waiting while a game runs: "מוכן למשחק הבא", "המשחק הבא מתחיל אחרי…"', () => {
    const v = guest({
      phase: 'playing',
      game: { startsAt: 900_000, players: [DANA_ID, AVI_ID] },
      members: [
        memberOf(DANA_ID, { role: 'owner', presence: 'inGame' }),
        memberOf(ME_ID),
        memberOf(AVI_ID, { presence: 'inGame' }),
      ],
    });
    const out = gold(v);
    expect(out.button).toMatchObject({ label: 'מוכן למשחק הבא', look: 'gold', action: 'ready' });
    expect(out.hint).toBe('המשחק הבא מתחיל אחרי שהמשחק הזה נגמר');
  });

  it('a guest while the owner is "לא בחדר כרגע": the button as usual, "בעל החדר לא בחדר כרגע"', () => {
    const v = guest({
      members: [memberOf(DANA_ID, { role: 'owner', presence: 'away', ready: false }), memberOf(ME_ID)],
    });
    expect(gold(v).button).toMatchObject({ label: 'אני מוכן', enabled: true });
    expect(gold(v).hint).toBe('בעל החדר לא בחדר כרגע');
  });

  it('entering: no button and no line', () => {
    expect(gold(null)).toEqual({ button: null, hint: null });
  });
});

describe('M3 the states of 17.5', () => {
  it('entering: four empty chairs with no "+", "נכנסים לחדר…", no sign, no button', () => {
    expect(seatsOf(input(null)).map((s) => s.kind === 'empty' && s.mode)).toEqual([
      'entering',
      'entering',
      'entering',
      'entering',
    ]);
    expect(centerOf(input(null))).toEqual({ kind: 'entering' });
    expect(headerOf(t, null)).toEqual({
      title: null,
      name: null,
      subtitle: null,
      tagline: null,
      subtitleLabel: null,
      settings: false,
    });
  });

  it('the count: the digit in the card’s place, the players’ lamps and the rim lit, "מתחילים…" off', () => {
    const v = withGuests({ id: DANA_ID, ready: true }, { id: AVI_ID });
    const starting = {
      ...v,
      phase: 'starting' as const,
      game: { startsAt: 1_002_500, players: [ME_ID, DANA_ID] },
    };
    expect(centerOf(input(starting))).toEqual({ kind: 'countdown', step: 3 });
    expect(centerOf(input(starting, { serverNow: 1_001_600 }))).toEqual({ kind: 'countdown', step: 1 });
    expect(centerOf(input(starting, { serverNow: 1_002_500 }))).toEqual({ kind: 'countdown', step: 'go' });
    const lit = seatsOf(input(starting)).map((s) => s.kind === 'member' && s.lampLit);
    expect(lit).toEqual([true, true, false, false]);
    expect(rimLitOf(starting)).toBe(true);
    expect(gold(starting)).toEqual({
      button: { label: 'מתחילים…', hint: 'המשחק מתחיל', look: 'off', action: null, enabled: false },
      hint: 'המשחק מתחיל',
    });
    // Nothing is pressed during the count: no place, and the empty chairs are still.
    expect(seatsOf(input(starting)).some((s) => s.kind === 'member' && s.tappable)).toBe(false);
    expect(seatsOf(input(starting))[3]).toEqual({ kind: 'empty', slot: 'nearEnd', mode: 'still' });
  });

  it('a running game, for who waits: "משחק רץ · ⁦3⁩ שחקנים" and the clock; the players dimmed, "במשחק"', () => {
    const v = guest({
      phase: 'playing',
      game: { startsAt: 700_000, players: [DANA_ID, AVI_ID, NOAM_ID] },
      members: [
        memberOf(DANA_ID, { role: 'owner', presence: 'inGame' }),
        memberOf(ME_ID),
        memberOf(AVI_ID, { presence: 'inGame' }),
        memberOf(NOAM_ID, { presence: 'inGame' }),
      ],
    });
    expect(centerOf(input(v, { serverNow: 952_000 }))).toEqual({
      kind: 'running',
      players: 3,
      elapsedMs: 252_000,
    });
    const dana = seatsOf(input(v)).find((s) => s.kind === 'member' && s.member.id === DANA_ID);
    expect(dana).toMatchObject({ status: 'inGame', dim: true, lampLit: false, crown: true });
  });

  it('"לא בחדר כרגע" and "בתוצאות" by a player: the word, the lamp off; away is dimmed and sleepy, its dots still work', () => {
    const v = withGuests(
      { id: DANA_ID, presence: 'away', ready: true },
      { id: AVI_ID, presence: 'inResults' },
    );
    const [, dana, avi] = seatsOf(input(v));
    expect(dana).toMatchObject({
      status: 'away',
      lampLit: false,
      dim: true,
      expression: 'sleepy',
      tappable: true,
    });
    expect(avi).toMatchObject({ status: 'inResults', lampLit: false, dim: false });
  });

  it('the owner "לא בחדר כרגע" (a guest’s table): the owner’s place like anyone away, the crown kept', () => {
    const v = guest({ members: [memberOf(DANA_ID, { role: 'owner', presence: 'away' }), memberOf(ME_ID)] });
    const dana = seatsOf(input(v))[1];
    expect(dana).toMatchObject({ status: 'away', crown: true, dim: true });
  });

  it('reconnecting: the bar in the sign’s row, the button keeps its word but is off, "המקום שלך נשמר"', () => {
    const v = guest();
    expect(bannerOf(t, input(v, { connection: 'lost' }))).toEqual({
      kind: 'lost',
      text: 'החיבור אבד. מתחבר מחדש…',
      tone: 'info',
      working: true,
    });
    const out = gold(v, { connection: 'lost' });
    expect(out.button).toMatchObject({ label: 'אני מוכן', enabled: false, action: null });
    expect(out.hint).toBe('המקום שלך נשמר');
    expect(seatsOf(input(v, { connection: 'lost' })).some((s) => s.kind === 'member' && s.tappable)).toBe(
      false,
    );
    expect(centerOf(input(owner(), { connection: 'lost' }))).toMatchObject({ kind: 'next', tappable: false });
  });

  it('"השרת מתעדכן": the same bar, its own words', () => {
    expect(bannerOf(t, input(guest(), { connection: 'serverUpdating' }))?.text).toBe(
      'השרת מתעדכן. מחזיר אותך לחדר…',
    );
  });

  it('"החדר ייסגר בסוף המשחק": the bar, the running clock, no gold button, "אפשר לחכות…", the chairs still', () => {
    const v = guest({
      closing: true,
      phase: 'playing',
      game: { startsAt: 900_000, players: [AVI_ID, NOAM_ID] },
      members: [
        memberOf(DANA_ID, { role: 'owner', presence: 'away' }),
        memberOf(ME_ID),
        memberOf(AVI_ID, { presence: 'inGame' }),
      ],
    });
    expect(bannerOf(t, input(v))).toMatchObject({
      kind: 'closing',
      text: 'בעל החדר יצא. החדר ייסגר בסוף המשחק.',
    });
    expect(centerOf(input(v))).toMatchObject({ kind: 'running' });
    expect(gold(v)).toEqual({ button: null, hint: 'אפשר לחכות לסוף המשחק, או לצאת' });
    expect(seatsOf(input(v))[3]).toMatchObject({ kind: 'empty', mode: 'still' });
  });

  it('"לא הצלחנו להתחיל": the bar in the error colour; the lamps as they were', () => {
    const v = withGuests({ id: DANA_ID, ready: true });
    expect(bannerOf(t, input(v, { gameFailed: true }))).toEqual({
      kind: 'gameFailed',
      text: 'לא הצלחנו להתחיל את המשחק. נסה שוב.',
      tone: 'error',
      working: false,
    });
    expect(seatsOf(input(v)).map((s) => s.kind === 'member' && s.lampLit)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it('one bar at a time, by priority: the connection, then closing, then the error', () => {
    const v = guest({ closing: true });
    expect(bannerOf(t, input(v, { connection: 'lost', gameFailed: true }))?.kind).toBe('lost');
    expect(bannerOf(t, input(v, { gameFailed: true }))?.kind).toBe('closing');
    expect(bannerOf(t, input(guest(), { gameFailed: true }))?.kind).toBe('gameFailed');
    expect(bannerOf(t, input(guest()))).toBeNull();
  });

  it('locked: the shut-door tag "נעול", copy and share off, every empty chair a small shut door and no button', () => {
    const v = { ...withGuests({ id: DANA_ID }), locked: true };
    expect(plateOf(v)).toMatchObject({ badge: 'locked', badgeIcon: 'doorClosed', canShare: false });
    expect(
      seatsOf(input(v))
        .filter((s) => s.kind === 'empty')
        .map((s) => s.kind === 'empty' && s.mode),
    ).toEqual(['locked', 'locked']);
  });
});

describe('M3 the places, the lamps and the rim', () => {
  it('me first on the near side at the start edge (P1, ●), then across, across at the end, beside me: members order', () => {
    const v = guest({
      members: [
        memberOf(DANA_ID, { role: 'owner', ready: true }),
        memberOf(AVI_ID),
        memberOf(ME_ID),
        memberOf(NOAM_ID),
      ],
    });
    const seats = seatsOf(input(v));
    expect(seats.map((s) => s.slot)).toEqual(SEAT_SLOTS);
    expect(SEAT_SLOTS).toEqual(['nearStart', 'farStart', 'farEnd', 'nearEnd']);
    expect(seats.map((s) => s.kind === 'member' && s.member.id)).toEqual([ME_ID, DANA_ID, AVI_ID, NOAM_ID]);
    expect(seats.map((s) => s.kind === 'member' && s.colorIndex)).toEqual([0, 1, 2, 3]);
    expect(seats[0]).toMatchObject({ isMe: true, tappable: false });
    expect(seats.slice(1).every((s) => s.kind === 'member' && s.tappable)).toBe(true);
  });

  it('the status word, one at a time; the owner says "בעל החדר", not "מוכן"', () => {
    expect(seatStatusOf(memberOf('a', { role: 'owner', ready: true }))).toBe('owner');
    expect(seatStatusOf(memberOf('a', { ready: true }))).toBe('ready');
    expect(seatStatusOf(memberOf('a'))).toBe('notReady');
    expect(seatStatusOf(memberOf('a', { presence: 'away', ready: true }))).toBe('away');
  });

  it('the lamp follows `ready` (the owner lit by default, sitting out: off; away never)', () => {
    const v = withGuests({ id: DANA_ID, ready: true }, { id: AVI_ID });
    expect(v.members.map((m) => lampLitOf(v, m))).toEqual([true, true, false]);
    const sitting = owner({
      sitOut: true,
      members: [memberOf(ME_ID, { role: 'owner', ready: false }), memberOf(DANA_ID, { ready: true })],
    });
    expect(lampLitOf(sitting, sitting.members[0]!)).toBe(false);
  });

  it('the rim lights green only when every lamp of who is at the table is lit, and there are two', () => {
    expect(rimLitOf(alone())).toBe(false);
    expect(rimLitOf(withGuests({ id: DANA_ID, ready: true }))).toBe(true);
    expect(rimLitOf(withGuests({ id: DANA_ID, ready: true }, { id: AVI_ID }))).toBe(false);
    // Who is away does not hold the rim back.
    expect(rimLitOf(withGuests({ id: DANA_ID, ready: true }, { id: AVI_ID, presence: 'away' }))).toBe(true);
    expect(rimLitOf(null)).toBe(false);
  });

  it('an empty chair: "+" and "הזמן" (sharing) for who holds the code; still for who came from the list', () => {
    expect(seatsOf(input(alone()))[1]).toEqual({ kind: 'empty', slot: 'farStart', mode: 'invite' });
    const fromList = guest({ code: undefined });
    expect(seatsOf(input(fromList))[2]).toEqual({ kind: 'empty', slot: 'farEnd', mode: 'still' });
  });

  it('in from the list: a globe by the name, in the owner’s copy only [R74]', () => {
    const v = owner({
      members: [memberOf(ME_ID, { role: 'owner', ready: true }), memberOf(DANA_ID, { via: 'list' })],
    });
    expect(seatsOf(input(v))[1]).toMatchObject({ fromList: true });
    expect(seatLabelOf(t, seatsOf(input(v))[1]!)).toBe(`⁨Dana⁩, דירוג ${iso('1200')}, לא מוכן, נכנס מהרשימה`);
  });

  it('a place as one sentence: "Dana, דירוג 1240, מוכן למשחק הבא"; mine says "אני"; a chair "מקום פנוי"', () => {
    const v = withGuests({ id: DANA_ID, ready: true });
    const [me, dana, empty] = seatsOf(input(v));
    expect(seatLabelOf(t, dana!)).toBe(`⁨Dana⁩, דירוג ${iso('1200')}, מוכן למשחק הבא`);
    expect(seatLabelOf(t, me!)).toBe(`⁨Me⁩ (אני), דירוג ${iso('1200')}, בעל החדר, מוכן למשחק הבא`);
    expect(seatLabelOf(t, empty!)).toBe('מקום פנוי');
  });

  it('T7 (28.11.2026): a locked room’s free seat is read "מקום פנוי, החדר נעול", in every language', () => {
    const locked = seatsOf(input(owner({ locked: true, members: [memberOf(ME_ID, { role: 'owner' })] })));
    const chair = locked[1]!;
    expect(chair).toMatchObject({ kind: 'empty', mode: 'locked' });
    expect(seatLabelOf(t, chair)).toBe('מקום פנוי, החדר נעול');
    // An open room's chair stays "מקום פנוי".
    expect(seatLabelOf(t, seatsOf(input(alone()))[1]!)).toBe('מקום פנוי');
    for (const lng of LANGUAGES) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- each language's own file
      const seat = (require(`../../../i18n/locales/${lng}/rooms.json`) as RoomsJson).table.seat;
      expect({
        lng,
        own: seat.emptyLockedLabel.length > 0 && seat.emptyLockedLabel !== seat.emptyLabel,
      }).toEqual({ lng, own: true });
    }
  });

  it('T9: the owner’s place says the role and the lamp both; "אני לא משחק הפעם" makes it "לא מוכן"', () => {
    const sitOut = owner({
      members: [memberOf(ME_ID, { role: 'owner', ready: false }), memberOf(DANA_ID, { ready: true })],
    });
    const [me, dana] = seatsOf(input(sitOut));
    expect(me).toMatchObject({ status: 'owner', lampLit: false });
    expect(seatLabelOf(t, me!)).toBe(`⁨Me⁩ (אני), דירוג ${iso('1200')}, בעל החדר, לא מוכן`);
    // A guest's copy: the owner's place, not mine.
    const asGuest = guest({
      members: [memberOf(DANA_ID, { role: 'owner', ready: false }), memberOf(ME_ID, { ready: true })],
    });
    const ownerSeat = seatsOf(input(asGuest)).find((s) => s.kind === 'member' && s.member.id === DANA_ID);
    expect(seatLabelOf(t, ownerSeat!)).toBe(`⁨Dana⁩, דירוג ${iso('1200')}, בעל החדר, לא מוכן`);
    expect(seatLabelOf(t, dana!)).toBe(`⁨Dana⁩, דירוג ${iso('1200')}, מוכן למשחק הבא`);
  });
});

describe('M4 the code on the sign; M13 left to right in Hebrew', () => {
  it('the owner and who came in by code see "⁦K7M 4QX⁩", isolated; copy and share on', () => {
    expect(plateOf(owner())).toEqual({
      badge: 'private',
      badgeIcon: 'lock',
      code: iso('K7M 4QX'),
      rawCode: 'K7M4QX',
      canShare: true,
      badgeOpensSettings: true,
      codeRotated: false,
    });
    expect(plateOf(guest())).toMatchObject({ code: iso('K7M 4QX'), badgeOpensSettings: false });
  });

  it('no code in the state: none on the sign ("הקוד מוצג רק למוזמנים"), nothing to copy or share', () => {
    expect(plateOf(guest({ code: undefined }))).toMatchObject({ code: null, rawCode: null, canShare: false });
  });

  it('a code that starts with a digit stays left to right too', () => {
    expect(plateOf(owner({ code: '7KM4QX' })).code).toBe(iso('7KM 4QX'));
  });

  it('T10: the code keeps 0.7 of its width; the label goes first, then the tag’s word, never back', () => {
    const room = (box: number) => ({ box, label: 35, code: 50, minScale: 0.7 });
    expect(codeFloorOf(50, 0.7)).toBe(35);
    expect(codeFloorOf(51, 0.7)).toBe(36);
    // 70 − 35 = 35: exactly the floor, everything stays.
    expect(plateFitOf('full', room(70))).toBe('full');
    // Too narrow with the label, wide enough without it.
    expect(plateFitOf('full', room(69))).toBe('noLabel');
    expect(plateFitOf('full', room(35))).toBe('noLabel');
    // Too narrow even without it: straight to the icon alone.
    expect(plateFitOf('full', room(34))).toBe('iconOnly');
    expect(plateFitOf('noLabel', room(34))).toBe('iconOnly');
    // Never back: a wider box after a step keeps the step.
    expect(plateFitOf('noLabel', room(200))).toBe('noLabel');
    expect(plateFitOf('iconOnly', room(200))).toBe('iconOnly');
    expect(plateFitOf('iconOnly', room(10))).toBe('iconOnly');
  });

  it('T10 (28.11.2026): the title shrinks just enough to fit, never below 0.65 (Android has no floor), else is cut', () => {
    // Fits: full size; unknown widths (the first frame): full size.
    expect(titleScaleOf({ box: 300, title: 200 }, 0.65)).toBe(1);
    expect(titleScaleOf({ box: 0, title: 200 }, 0.65)).toBe(1);
    expect(titleScaleOf({ box: 300, title: 0 }, 0.65)).toBe(1);
    // A little too wide: shrunk just enough, rounded down so it fits (200 / 240 = 0.833…).
    expect(titleScaleOf({ box: 200, title: 240 }, 0.65)).toBe(0.83);
    expect(240 * titleScaleOf({ box: 200, title: 240 }, 0.65)).toBeLessThanOrEqual(200);
    // Russian "Комната игрока …" at display size 600: never below the floor (the rest is cut in the middle).
    expect(titleScaleOf({ box: 150, title: 400 }, 0.65)).toBe(0.65);
  });

  it('29.11.2026: past its floor the title gives way to the owner’s name alone, never "Комнат…а Dana"', () => {
    const fit = (box: number, full: number, name: number) => titleFitOf({ box, full, name }, 0.65);
    // Unknown widths (the first frame): the whole title at full size, as before.
    expect(fit(0, 400, 60)).toEqual({ form: 'full', scale: 1 });
    expect(fit(150, 0, 60)).toEqual({ form: 'full', scale: 1 });
    // Fits, or fits shrunk no further than its floor: the whole title.
    expect(fit(420, 400, 60)).toEqual({ form: 'full', scale: 1 });
    expect(fit(300, 400, 60)).toEqual({ form: 'full', scale: 0.75 });
    expect(fit(260, 400, 60)).toEqual({ form: 'full', scale: 0.65 });
    // Past the floor (Russian at display size 600: 400 × 0.65 = 260 > 150): the name alone, at full size.
    expect(fit(150, 400, 60)).toEqual({ form: 'name', scale: 1 });
    // A long name shrinks the same way, and only past the floor is it cut (in the middle, by the screen).
    expect(fit(150, 400, 180)).toEqual({ form: 'name', scale: 0.83 });
    expect(fit(100, 400, 180)).toEqual({ form: 'name', scale: 0.65 });
    // The name's width not known yet: the whole title at its floor, as before.
    expect(fit(150, 400, 0)).toEqual({ form: 'full', scale: 0.65 });
    // The same widths give the same answer (both widths are of unseen copies: no back and forth).
    expect(fit(150, 400, 60)).toEqual(fit(150, 400, 60));
  });

  it('"⁦3⁩ מתוך ⁦4⁩ בחדר" in the header, each number isolated; "החדר של Dana"', () => {
    const v = guest({
      members: [memberOf(DANA_ID, { role: 'owner', ready: true }), memberOf(ME_ID), memberOf(AVI_ID)],
    });
    expect(headerOf(t, v)).toEqual({
      title: 'החדר של ⁨Dana⁩',
      name: '⁨Dana⁩',
      subtitle: `${iso('3')} מתוך ${iso('4')} בחדר`,
      tagline: null,
      subtitleLabel: `${iso('3')} מתוך ${iso('4')} בחדר`,
      settings: false,
    });
    expect(headerOf(t, owner()).settings).toBe(true);
  });
});

describe('M5 the player sheet', () => {
  it('the owner on a guest: "הוצא מהחדר", "חסום מהחדר", "חסום בכל המשחק", "דווח", each with its line; the two blocks red', () => {
    const v = withGuests({ id: DANA_ID });
    const sheet = playerSheetOf(t, v, v.members[1]!);
    expect(sheet.rows.map((r) => [r.action, r.group, r.label, r.hint, r.danger])).toEqual([
      ['kick', 'owner', 'הוצא מהחדר', 'בלי חזרה למשך 24 שעות', false],
      ['ban', 'owner', 'חסום מהחדר', 'קבוע. מבטלים בהגדרות החדר', true],
      ['block', 'safety', 'חסום בכל המשחק', 'לא תיפגשו יותר, בשום חדר', true],
      ['report', 'safety', 'דווח', 'נשלח לצוות, בלי שהשחקן יודע', false],
    ]);
    expect(sheet.afterGame).toBeNull();
  });

  it('a guest on a player: "חסום בכל המשחק" and "דווח" only', () => {
    const v = guest();
    const sheet = playerSheetOf(t, v, v.members[0]!);
    expect(sheet.rows.map((r) => r.action)).toEqual(['block', 'report']);
    expect(sheet.via).toBeNull();
  });

  it('a player in the game, or already leaving: "ייכנס לתוקף בסוף המשחק" (the owner’s copy)', () => {
    const v = withGuests({ id: DANA_ID, presence: 'inGame' });
    expect(playerSheetOf(t, v, v.members[1]!).afterGame).toBe('ייכנס לתוקף בסוף המשחק');
    const leaving = owner({
      members: [memberOf(ME_ID, { role: 'owner', ready: true }), memberOf(DANA_ID, { leaving: true })],
    });
    expect(playerSheetOf(t, leaving, leaving.members[1]!).afterGame).toBe('ייכנס לתוקף בסוף המשחק');
  });

  it('how they came in, for the owner: "נכנס בקישור" / "נכנס מהרשימה" [R62]', () => {
    const v = owner({
      members: [memberOf(ME_ID, { role: 'owner', ready: true }), memberOf(DANA_ID, { via: 'code' })],
    });
    expect(playerSheetOf(t, v, v.members[1]!).via).toBe('נכנס בקישור');
  });

  it('the two questions name the player and say what happens; the safe "ביטול" is the other button', () => {
    expect(kickQuestionOf(t, 'kick', 'Dana')).toEqual({
      title: 'להוציא את ⁨Dana⁩ מהחדר?',
      body: 'אי אפשר יהיה לחזור לחדר במשך 24 שעות.',
      confirm: 'הוצא מהחדר',
      cancel: 'ביטול',
    });
    expect(kickQuestionOf(t, 'ban', 'Dana')).toEqual({
      title: 'לחסום את ⁨Dana⁩ מהחדר?',
      body: 'לא תהיה ל־⁨Dana⁩ כניסה לחדר שלך, עד שתבטל את החסימה בהגדרות החדר.',
      confirm: 'חסום מהחדר',
      cancel: 'ביטול',
    });
  });

  it('the ban list full: "הגעת ל־100 חסומים…" (a kick still works); a guest’s refused owner command says nothing', () => {
    expect(refusalText(t, 'banListFull')).toBe('הגעת ל־100 חסומים. בטל חסימה כדי לחסום שחקן נוסף.');
    expect(refusalText(t, 'notOwner')).toBeNull();
    expect(refusalText(t, 'tooManyRequests')).toBe('יותר מדי פעולות. נסה שוב בעוד רגע.');
  });
});

describe('M3 leaving, and being out (5.3, 17.5 "נסגר, או הוצאתי")', () => {
  it('a guest, and the owner alone, leave with no question; the owner with guests is asked', () => {
    expect(leaveQuestionOf(t, guest())).toBeNull();
    expect(leaveQuestionOf(t, alone())).toBeNull();
    expect(leaveQuestionOf(t, withGuests({ id: DANA_ID }, { id: AVI_ID }))).toEqual({
      title: 'לסגור את החדר? 2 שחקנים בפנים.',
      body: '',
      confirm: 'סגור את החדר',
      cancel: 'הישאר',
    });
    expect(leaveQuestionOf(t, withGuests({ id: DANA_ID }))?.title).toBe('לסגור את החדר? שחקן אחד בפנים.');
  });

  it('kicked: "בעל החדר הוציא אותך מהחדר.", only "למסך הבית" (gold)', () => {
    expect(closedDialogOf(t, 'kicked', { wasOwner: false, hadCode: true })).toEqual({
      title: 'בעל החדר הוציא אותך מהחדר.',
      line: null,
      primary: 'home',
      secondary: null,
    });
  });

  it('closed by its owner: "לחדר שלי" (gold) and "למסך הבית"; who came by code gets the line on the way back', () => {
    expect(closedDialogOf(t, 'ownerLeft', { wasOwner: false, hadCode: true })).toEqual({
      title: 'בעל החדר סגר את החדר.',
      line: "אפשר לחזור אליו מ'חדרים שהייתי בהם', כשהוא ייפתח שוב.",
      primary: 'myRoom',
      secondary: 'home',
    });
    expect(closedDialogOf(t, 'ownerAway', { wasOwner: false, hadCode: false })).toMatchObject({
      title: 'בעל החדר לא חזר. החדר נסגר.',
      line: null,
    });
    expect(closedDialogOf(t, 'otherDevice', { wasOwner: false, hadCode: true }).title).toBe(
      'החדר נפתח במכשיר אחר.',
    );
    expect(closedDialogOf(t, 'removed', { wasOwner: false, hadCode: true }).title).toBe('יצאת מהחדר.');
    expect(closedDialogOf(t, 'closed', { wasOwner: false, hadCode: true }).title).toBe('החדר נסגר.');
  });
});

describe('M13 English: the same table, in English', () => {
  it('reads in English', () => {
    const en = i18n.getFixedT('en', 'rooms') as unknown as RoomsT;
    expect(goldButtonOf(en, input(guest())).button?.label).toBe("I'm ready");
    expect(headerOf(en, guest()).title).toBe("⁨Dana⁩'s room");
  });
});

describe('M16 A2 at the table: the tagline, "הקוד הוחלף", what a screen reader hears', () => {
  it('the header: the tagline before the count ("בשביל הכיף · ⁦2⁩ מתוך ⁦4⁩ בחדר"), the numbers isolated', () => {
    const h = headerOf(t, guest({ tagline: 'forFun' }));
    expect(h.tagline).toBe('בשביל הכיף');
    expect(h.subtitle).toBe(`${iso('2')} מתוך ${iso('4')} בחדר`);
    expect(h.subtitleLabel).toBe(`בשביל הכיף · ${iso('2')} מתוך ${iso('4')} בחדר`);
    expect(headerOf(t, guest()).tagline).toBeNull();
  });

  it('in Arabic the numbers are isolated too, the tagline in its words', async () => {
    await i18n.loadLanguages(['ar']);
    const ar = i18n.getFixedT('ar', 'rooms') as unknown as RoomsT;
    const h = headerOf(ar, guest({ tagline: 'quiet' }));
    expect(h.tagline).toBe('بلا دردشة');
    expect(h.subtitle).toContain(iso('2'));
    expect(h.subtitle).toContain(iso('4'));
  });

  it('a guest in by a code that was changed: "הקוד הוחלף", no code, no copy or share; the chairs are not invites', () => {
    const v = guest({ code: undefined, codeRotated: true });
    expect(plateOf(v)).toMatchObject({ code: null, rawCode: null, canShare: false, codeRotated: true });
    const empty = seatsOf(input(v)).filter((s) => s.kind === 'empty');
    expect(empty.length).toBeGreaterThan(0);
    for (const seat of empty) expect(seat).toMatchObject({ mode: 'still' });
    // A list guest: neither a code nor "הוחלף".
    expect(plateOf(guest({ code: undefined })).codeRotated).toBe(false);
  });

  it('"Dana: מוכן" and "Dana: לא מוכן"; the lock; nothing for my own lamp, a newcomer or the end of a game', () => {
    const base = withGuests({ id: DANA_ID }, { id: AVI_ID, ready: true });
    const danaReady = withGuests({ id: DANA_ID, ready: true }, { id: AVI_ID, ready: true });
    expect(announcementsOf(t, base, danaReady)).toEqual(['⁨Dana⁩: מוכן']);
    expect(announcementsOf(t, danaReady, base)).toEqual(['⁨Dana⁩: לא מוכן']);
    // The lock to a guest; never to the owner, who changed it on the settings (its switch says it).
    const asGuest = { ...base, isOwner: false };
    expect(announcementsOf(t, asGuest, { ...asGuest, locked: true })).toEqual(['החדר ננעל']);
    expect(announcementsOf(t, { ...asGuest, locked: true }, asGuest)).toEqual(['החדר נפתח']);
    expect(announcementsOf(t, base, { ...base, locked: true })).toEqual([]);
    expect(announcementsOf(t, { ...base, locked: true }, base)).toEqual([]);
    // Unrelated changes: none.
    expect(announcementsOf(t, base, base)).toEqual([]);
    expect(announcementsOf(t, base, { ...base, gameType: 'fast' })).toEqual([]);
    expect(announcementsOf(t, null, base)).toEqual([]);
    expect(announcementsOf(t, base, null)).toEqual([]);
    // My own lamp: my button says it.
    const meOff = {
      ...base,
      members: base.members.map((m) => (m.id === ME_ID ? { ...m, ready: false } : m)),
    };
    expect(announcementsOf(t, base, meOff)).toEqual([]);
    // Someone new, the lamp on: their seat says it.
    const third = withGuests({ id: DANA_ID }, { id: AVI_ID, ready: true }, { id: NOAM_ID, ready: true });
    expect(announcementsOf(t, base, third)).toEqual([]);
    // The end of a game clears the lamps at once: not a change anyone made.
    expect(announcementsOf(t, { ...danaReady, phase: 'playing' }, base)).toEqual([]);
  });
});
