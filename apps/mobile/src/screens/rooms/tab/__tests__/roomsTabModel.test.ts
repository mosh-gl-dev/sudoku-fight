import type { VisitedRoom } from '@sudoku-fight/protocol';

import i18n from '../../../../i18n';
import { publicCardOf } from '../../../../net/testing/fakeRooms';
import { setUp } from '../../../game/connection/testing/setup';
import type { RoomsT } from '../../roomsModel';
import {
  appendPage,
  cardModelOf,
  filterActive,
  gateGapOf,
  joinRefusalOf,
  listKindOf,
  mergeRefresh,
  myRoomLineInput,
  myRoomLineOf,
  NO_FILTER,
  queryOf,
  refreshLimitOf,
  searchTermOf,
  tabVisitedOf,
} from '../roomsTabModel';

/**
 * M26 (rooms spec 10, 8.6, 8.8; stage 20, DEC-6–DEC-16): the Rooms tab's pure model. The header's line; the
 * visited block in the tab (enterable only, the 48 dp line); the search (a name, too short, a code: six digits are
 * not one); the query; the refresh in place with the new-rooms count; the list's state (filter-empty vs empty vs no
 * results); a card's words, ltr() on every number, and its one sentence; and every refusal of 8.6.
 */

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;
/** A name is isolated in its own direction (FSI…PDI: hitModel isolateName). */
const name = (s: string) => `⁨${s}${PDI}`;
let t: RoomsT;
let restore: () => void;

beforeAll(async () => {
  const env = await setUp('he');
  restore = () => env.restore();
  t = i18n.getFixedT('he', 'rooms') as unknown as RoomsT;
});
afterAll(() => restore());

const dana = { name: 'Dana', avatarId: 'av00' as const, country: null };
const row = (id: string, state: VisitedRoom['state']): VisitedRoom => ({
  roomId: id,
  owner: dana,
  state,
  members: state === 'closed' ? null : 2,
  maxMembers: 4,
  via: 'code',
  lastVisitAt: 1,
});

describe('M26 the header (DEC-6)', () => {
  it('closed, open, public; unknown yet', () => {
    expect(myRoomLineOf(t, null)).toBe('החדר שלך סגור');
    expect(myRoomLineOf(t, { open: false, members: 0, visibility: 'private' })).toBe('החדר שלך סגור');
    expect(myRoomLineOf(t, { open: true, members: 2, visibility: 'private' })).toBe(
      `החדר שלך פתוח · ${iso('2')} בפנים`,
    );
    expect(myRoomLineOf(t, { open: true, members: 3, visibility: 'public' })).toBe(
      `פתוח · ציבורי · ${iso('3')} בפנים`,
    );
    expect(myRoomLineOf(t, undefined)).toBe('הקש כדי להיכנס');
  });

  it('while I am in my room, its own count wins over GET mine', () => {
    expect(
      myRoomLineInput(
        { open: false, members: 0, visibility: 'private' },
        { members: 3, visibility: 'public' },
      ),
    ).toEqual({ open: true, members: 3, visibility: 'public' });
    expect(myRoomLineInput(null, null)).toBeNull();
  });
});

describe('M26 "חדרים שהייתי בהם" in the tab (DEC-14, R64)', () => {
  it('the rooms I can enter first, up to three; "הצג הכל" counts them all', () => {
    const rooms = [
      row('a', 'open'),
      row('b', 'full'),
      row('c', 'playing'),
      row('d', 'open'),
      row('e', 'open'),
      row('f', 'closed'),
    ];
    const v = tabVisitedOf(rooms, 3);
    expect(v.rows.map((r) => r.roomId)).toEqual(['a', 'c', 'd']);
    expect(v.closedLine).toBeNull();
    expect(v.total).toBe(6);
  });

  it('D202: an open room I cannot enter (gated for me, or full) is a dimmed row after them, never "closed"', () => {
    // The two-phone note: the only visited room is public and gated for me. It is a row, not "סגור כרגע".
    expect(tabVisitedOf([row('g', 'gated')], 3)).toEqual({
      rows: [row('g', 'gated')],
      closedLine: null,
      total: 1,
    });
    // In the server's order (gated and full share a place), after the ones I can enter; a closed room is no row.
    const v = tabVisitedOf(
      [row('f', 'full'), row('a', 'open'), row('g', 'gated'), row('x', 'closed'), row('p', 'playing')],
      3,
    );
    expect(v.rows.map((r) => r.roomId)).toEqual(['a', 'p', 'f']);
    expect(v.closedLine).toBeNull();
    expect(v.total).toBe(5);
  });

  it('all of them closed: the 48 dp line counts only closed rooms; no rows: nothing', () => {
    expect(tabVisitedOf([row('a', 'closed'), row('b', 'closed')], 3)).toEqual({
      rows: [],
      closedLine: 2,
      total: 2,
    });
    // A gated or full room next to closed ones: rows, and no line that would call them closed.
    expect(tabVisitedOf([row('a', 'closed'), row('b', 'full'), row('c', 'gated')], 3)).toEqual({
      rows: [row('b', 'full'), row('c', 'gated')],
      closedLine: null,
      total: 3,
    });
    expect(tabVisitedOf([], 3)).toEqual({ rows: [], closedLine: null, total: 0 });
  });
});

describe('M26 the search and the query (10.4, DEC-15)', () => {
  it('a name of two characters or more; one is too short; empty is none', () => {
    expect(searchTermOf('')).toEqual({ kind: 'none' });
    expect(searchTermOf('  ')).toEqual({ kind: 'none' });
    expect(searchTermOf('D')).toEqual({ kind: 'short' });
    expect(searchTermOf(' Da ')).toEqual({ kind: 'name', q: 'Da' });
  });

  it('a code (any case, a dash): the suggestion; six digits are not a code', () => {
    expect(searchTermOf('k7m4qx')).toEqual({ kind: 'code', code: 'K7M4QX', q: 'k7m4qx' });
    expect(searchTermOf('K7M-4QX')).toMatchObject({ kind: 'code', code: 'K7M4QX' });
    expect(searchTermOf('123456')).toEqual({ kind: 'name', q: '123456' });
  });

  it('the query: chips, toggles ("השפה שלי" is the exact app locale), the name, the page', () => {
    expect(queryOf(NO_FILTER, { kind: 'none' }, 'he')).toEqual({});
    expect(
      queryOf({ type: 'fast', joinable: true, myLanguage: true }, { kind: 'name', q: 'Da' }, 'pt-BR', {
        cursor: 'c1',
      }),
    ).toEqual({ type: 'fast', joinable: true, lang: 'pt-BR', q: 'Da', cursor: 'c1' });
    expect(queryOf(NO_FILTER, { kind: 'short' }, 'he')).toEqual({});
    expect(filterActive(NO_FILTER)).toBe(false);
    expect(filterActive({ ...NO_FILTER, joinable: true })).toBe(true);
  });
});

describe('M26 the refresh (10.5, DEC-16)', () => {
  const a = publicCardOf({ roomId: 'a' });
  const b = publicCardOf({ roomId: 'b' });
  const c = publicCardOf({ roomId: 'c' });

  it('known cards change in place, a vanished one goes, a new one is counted (never slipped in)', () => {
    const bFull = publicCardOf({ roomId: 'b', state: 'full', members: 4 });
    const merged = mergeRefresh(
      [a, b, c],
      [c, bFull, publicCardOf({ roomId: 'n1' }), publicCardOf({ roomId: 'n2' })],
      true,
    );
    expect(merged.cards.map((x) => x.roomId)).toEqual(['b', 'c']);
    expect(merged.cards[0]!.state).toBe('full');
    expect(merged.newCount).toBe(2);
  });

  const many = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => publicCardOf({ roomId: `${prefix}${i + 1}` }));

  it('a cut answer drops nothing: 20 shown, 2 new rooms on top push #19 and #20 past it; both stay, 2 new', () => {
    const shown = many('r', 20);
    const fresh = [publicCardOf({ roomId: 'n1' }), publicCardOf({ roomId: 'n2' }), ...shown.slice(0, 18)];
    const merged = mergeRefresh(shown, fresh, false);
    expect(merged.cards.map((x) => x.roomId)).toEqual(shown.map((x) => x.roomId));
    expect(merged.newCount).toBe(2);
  });

  it('past 60 cards the refresh reads 60: cards 61 and on stay (the next page follows them)', () => {
    const shown = many('r', 75);
    expect(refreshLimitOf(shown.length)).toBe(60);
    const fresh = shown.slice(0, 60).map((x, i) => (i === 0 ? { ...x, members: 3 } : x));
    const merged = mergeRefresh(shown, fresh, false);
    expect(merged.cards).toHaveLength(75);
    expect(merged.cards[0]!.members).toBe(3);
    expect(merged.cards.at(-1)!.roomId).toBe('r75');
    expect(merged.newCount).toBe(0);
  });

  it('a room that turned full and fell past a cut answer stays; the whole list (no next page) drops it', () => {
    const shown = [a, b, c];
    expect(mergeRefresh(shown, [a, c], false).cards.map((x) => x.roomId)).toEqual(['a', 'b', 'c']);
    expect(mergeRefresh(shown, [a, c], true).cards.map((x) => x.roomId)).toEqual(['a', 'c']);
  });

  it('a next page adds only rooms not shown; a refresh asks for the cards shown (20 to 60)', () => {
    expect(appendPage([a, b], [b, c]).map((x) => x.roomId)).toEqual(['a', 'b', 'c']);
    expect(refreshLimitOf(3)).toBe(20);
    expect(refreshLimitOf(41)).toBe(41);
    expect(refreshLimitOf(200)).toBe(60);
  });
});

describe('M26 the list’s state (10.6, DEC-8, DEC-12)', () => {
  const base = {
    offline: false,
    loading: false,
    error: false,
    cards: 0,
    filter: NO_FILTER,
    term: { kind: 'none' } as const,
  };
  it('offline first; cards; loading; error; then which empty', () => {
    expect(listKindOf({ ...base, offline: true, cards: 3 })).toBe('offline');
    expect(listKindOf({ ...base, cards: 3, loading: true })).toBe('cards');
    expect(listKindOf({ ...base, loading: true })).toBe('loading');
    expect(listKindOf({ ...base, error: true })).toBe('error');
    expect(listKindOf(base)).toBe('empty');
    expect(listKindOf({ ...base, filter: { ...NO_FILTER, type: 'hard' } })).toBe('filterEmpty');
    expect(listKindOf({ ...base, term: { kind: 'name', q: 'Zz' } })).toBe('searchEmpty');
  });
});

describe('M26 a card (10.3 [R57])', () => {
  it('open: the words, ltr() on the count and the rating, the gate "פתוח לכולם", "הצטרף"', () => {
    const m = cardModelOf(t, publicCardOf({ tagline: 'forFun' }));
    expect(m.title).toBe(`החדר של ${name('Dana')}`);
    expect(m.ownerLine).toBe(`זהב ${iso('1318')} · מהיר`);
    expect(m.stateWord).toBe('ממתינים');
    expect(m.mark).toEqual({ kind: 'dot', filled: true });
    expect(m.count).toBe(iso('2/4'));
    expect(m.gateLine).toBe('פתוח לכולם');
    expect(m.tagline).toBe('בשביל הכיף');
    expect(m.language).toBe('HE');
    expect(m.joinable).toBe(true);
    expect(m.dim).toBe(false);
    expect(m.label).toBe(`החדר של ${name('Dana')}, מהיר, ${iso('2')} מתוך ${iso('4')}, ממתינים, פתוח לכולם`);
  });

  it('the gate in a line: ranges, "1250+", "עד", left to right; settled only', () => {
    const m = cardModelOf(
      t,
      publicCardOf({
        gate: [
          { gameType: 'fast', min: 1100, max: 1400 },
          { gameType: 'normal', min: 1250, max: null },
          { gameType: 'hard', min: null, max: 1600 },
        ],
        settledOnly: true,
      }),
    );
    expect(m.gateLine).toBe(
      `מהיר ${iso('1100–1400')} · רגיל ${iso('1250+')} · קשה עד ${iso('1600')} · דירוג קבוע`,
    );
    expect(m.gateIcon).toBe('shield');
  });

  it('playing, full, gated (dimmed, the reason), played together, no language', () => {
    expect(cardModelOf(t, publicCardOf({ state: 'playing', phase: 'playing' })).stateWord).toBe('במשחק');
    const full = cardModelOf(t, publicCardOf({ state: 'full', members: 4 }));
    expect([full.stateWord, full.joinable, full.dim]).toEqual(['מלא', false, true]);
    const gated = cardModelOf(
      t,
      publicCardOf({
        state: 'gated',
        gate: [{ gameType: 'fast', min: 1100, max: 1400 }],
        refusal: { gameType: 'fast', min: 1100, max: 1400, rating: 1042, more: 1 },
        playedTogether: true,
        language: null,
      }),
    );
    expect(gated.reason).toBe(`דרוש מהיר ${iso('1100–1400')} ועוד ${iso('1')}`);
    expect(gated.joinable).toBe(false);
    expect(gated.together).toBe(true);
    expect(gated.language).toBeNull();
    expect(gated.label).toContain('שיחקתם יחד');
    expect(cardModelOf(t, publicCardOf({ language: 'zh-Hant' })).language).toBe('ZH');
  });
});

describe('M26 "הצטרף" refused: every code of 8.6 (DEC-11)', () => {
  it.each([
    ['notOpen', 'toast', 'doorClosed'],
    ['roomFull', 'toast', 'users'],
    ['cantJoin', 'toast', 'block'],
    ['kicked', 'toast', 'block'],
    ['suspended', 'toast', 'block'],
    ['roomsBusy', 'toast', 'alert'],
    ['tooManyRequests', 'toast', 'history'],
    ['levelTooLow', 'toast', 'lock'],
    ['accountTooNew', 'toast', 'history'],
    ['publicRoomsBlocked', 'toast', 'block'],
    ['notAvailable', 'toast', 'globe'],
    ['network', 'toast', 'wifiOff'],
    ['gateRefused', 'gate', null],
    ['emailNotVerified', 'email', null],
    ['inRoom', 'inRoom', null],
  ] as const)('%s → %s', (code, kind, icon) => {
    const out = joinRefusalOf(t, { code });
    expect(out.kind).toBe(kind);
    if (out.kind === 'toast') {
      expect(out.icon).toBe(icon);
      expect(out.message.length).toBeGreaterThan(0);
      expect(out.message).not.toBe(t('errors.other'));
    }
  });

  it('the words: the level the server asked for, the list off', () => {
    expect(joinRefusalOf(t, { code: 'levelTooLow', need: { level: 2 } })).toEqual({
      kind: 'toast',
      message: `כדי להצטרף מהרשימה צריך רמה ${iso('2')}.`,
      icon: 'lock',
    });
    expect(joinRefusalOf(t, { code: 'notAvailable' })).toMatchObject({
      message: 'חדרים ציבוריים לא זמינים כרגע.',
    });
  });

  it('the not-eligible sheet: what is needed and how far I am, both ways; provisional', () => {
    const below = gateGapOf(t, { gameType: 'fast', min: 1100, max: 1400, rating: 1042, more: 0 });
    expect(below).toEqual({
      need: `מהיר: דרוש ${iso('1100–1400')}`,
      mine: `שלך ${iso('1042')} · חסרות 58 נקודות`,
    });
    const above = gateGapOf(t, { gameType: 'normal', min: null, max: 1300, rating: 1301, more: 0 });
    expect(above.mine).toBe(`שלך ${iso('1301')} · נקודה אחת מעל`);
    const unsettled = gateGapOf(t, {
      gameType: 'hard',
      min: 1200,
      max: null,
      rating: 1250,
      more: 0,
      unsettled: true,
    });
    expect(unsettled.mine).toBe(`שלך ${iso('1250')} · עוד לא קבוע`);
  });
});
