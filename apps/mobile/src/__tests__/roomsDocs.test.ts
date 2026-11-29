import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  isRoomCode,
  ROOM_CODE_ALPHABET,
  ROOM_EVENT_NAMES,
  ROOM_EVENTS_GENERATION,
  ROOM_RULES,
  TELEMETRY_EVENT_GENERATION,
  TELEMETRY_EVENT_NAMES,
} from '@sudoku-fight/protocol';

import { APP_UPDATE } from '../config/appUpdate';
import { ROOMS_UI } from '../config/rooms';

/**
 * The docs agree with the permanent rooms of phase A1 and with "update required" (stage 16), as built on 2026-11-27
 * from docs/05-ROOMS-SPEC.md v0.4 (19.5 D1–D4; D5 is `npm run verify`). Moshe answered "מקבל את כל ההמלצות" on
 * 2026-11-26 ([R1]–[R63]); [R64]–[R77] were decided under the authority he gave. Sessions read these docs before
 * every stage (CLAUDE.md), and Moshe follows the device checks on his phones: a number quoted with another value
 * than the code's, a contradiction of the original without its quote, or a device check that points at the 1.0.4
 * room would get the wrong thing built or checked. This reads them as a reviewer would, against the code. Stage 20
 * (29.11.2026, the public rooms; rooms spec 19.7 D9) adds D169–D198 and its device checks.
 */

const ROOT = join(__dirname, '..', '..', '..', '..');
const DOCS = join(ROOT, 'docs');
const read = (...path: string[]): string => readFileSync(join(DOCS, ...path), 'utf8');

/** The text from the line that starts with `start` to the next line that starts with `end` (or the end). */
function section(text: string, start: string, end: string): string {
  const from = text.indexOf(`\n${start}`);
  if (from < 0) throw new Error(`no section "${start}"`);
  const to = text.indexOf(`\n${end}`, from + start.length + 1);
  return text.slice(from, to < 0 ? undefined : to);
}

/** The rows of the markdown tables in `text`, as trimmed cells without the outer pipes; no separator rows. */
function tableRows(text: string): string[][] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('|') && !/^\|[-|\s]+\|$/.test(line))
    .map((line) =>
      line
        .slice(1, -1)
        .split('|')
        .map((cell) => cell.trim()),
    );
}

const LRI = '⁦';
const PDI = '⁩';
/** A room code shown 3 and 3 ("K7M 4QX") inside Hebrew text: LTR-isolated, or it turns around. */
const SHOWN_CODE = /(?<![A-Za-z0-9])[2-9C-X]{3} [2-9C-X]{3}(?![A-Za-z0-9])/g;

function codesIsolated(text: string): { code: string; isolated: boolean }[] {
  return [...text.matchAll(SHOWN_CODE)]
    .filter((m) => isRoomCode(m[0].replace(' ', '')))
    .map((m) => {
      const at = m.index ?? 0;
      return { code: m[0], isolated: text[at - 1] === LRI && text[at + 7] === PDI };
    });
}

const ROOMS_DECISIONS = Array.from({ length: 18 }, (_, i) => `D${133 + i}`);

describe('[D1] 01-SPEC.md: §5.4 is "חדרים", and the decisions of stage 16 and phase A1 are D133–D153', () => {
  const spec = read('01-SPEC.md');
  const original = read('00-original-spec-v1.md');
  const header = spec.slice(0, spec.indexOf('## תוכן עניינים'));
  const rows = tableRows(section(spec, '## 24.', '## 25.')).filter((cells) => /^D\d+$/.test(cells[0] ?? ''));
  const row = (id: string): string[] => rows.find((cells) => cells[0] === id) ?? [];
  const rooms = section(spec, '### 5.4 ', '## 6.');

  it.each(ROOMS_DECISIONS)('§24 %s: five columns, what is built, and a decided status', (id) => {
    expect({ id, cols: row(id).length }).toEqual({ id, cols: 5 });
    expect({ id, built: (row(id)[2] ?? '').length > 40 }).toEqual({ id, built: true });
    // Decided: by Moshe's answer, or by the authority he gave; never a ☐ (rooms spec 24).
    expect({ id, decided: /^(✓|הוחלט)/.test(row(id)[4] ?? '') }).toEqual({ id, decided: true });
  });

  it.each([
    ['D146', '§4', 'הוא צריך להרגיש כמו Home של משחק ולא כמו Dashboard.', '20.3'],
    ['D134', '§25', 'להתאמן לבד', '20.9'],
  ])(
    '%s departs from the original (%s): the header lists it, §24 says so, and the original still has it',
    (id, sectionOfOriginal, quote, roomsSection) => {
      expect(header).toContain(`**${id}:**`);
      expect(row(id)[4]).toContain(`שונה מהמקור, ${sectionOfOriginal}`);
      expect(header).toContain(`אפיון החדרים, סעיף ${roomsSection}`);
      expect(original).toContain(quote);
    },
  );

  it('D134: the alternative that keeps §25 is built as a setting, off, as §24 and §16.4 say', () => {
    expect(APP_UPDATE.allowPracticeWhenBlocked).toBe(false);
    expect(row('D134')[2]).toContain('`APP_UPDATE.allowPracticeWhenBlocked = false`');
    expect(section(spec, '### 16.4 ', '## 17.')).toContain('`APP_UPDATE.allowPracticeWhenBlocked`');
  });

  it('§5.4 has its eleven parts, 1.0.4 is the last of them, and a room is private unless its owner opens it and the switch is on', () => {
    expect(rooms.split('\n')[1]).toMatch(/^### 5\.4 חדרים \[D135–D153, D154–D168, D169–D198\]/);
    for (let part = 1; part <= 11; part++)
      expect({ part, found: rooms.includes(`\n#### 5.4.${part} `) }).toEqual({ part, found: true });
    expect(section(rooms, '#### 5.4.11 ', '## 6.')).toContain('[D80–D89]');
    // Stage 20 (D169, D171): "always private until phase B" is now the switch rule.
    expect(rooms).not.toContain('**החדר תמיד פרטי**');
    expect(rooms).toContain('**החדר פרטי, עד שבעליו פותח אותו לציבור, ורק כשהמתג `rooms.public` דולק:**');
  });

  it('every ROOM_RULES and ROOMS_UI value the spec quotes is the code’s, and so is the alphabet', () => {
    const rules = [...spec.matchAll(/`ROOM_RULES\.(\w+) = (\d+)`/g)];
    expect(rules.length).toBeGreaterThanOrEqual(8);
    for (const [, key, value] of rules)
      expect({ key, value }).toEqual({ key, value: String(ROOM_RULES[key as keyof typeof ROOM_RULES]) });
    const ui = [...spec.matchAll(/`ROOMS_UI\.(\w+) = '?(\w+)'?`/g)];
    expect(ui.length).toBeGreaterThanOrEqual(4);
    for (const [, key, value] of ui)
      expect({ key, value }).toEqual({ key, value: String(ROOMS_UI[key as keyof typeof ROOMS_UI]) });
    expect(rooms).toContain(`\`${ROOM_CODE_ALPHABET}\``);
    // The holds it names in words.
    expect(ROOM_RULES.ownerAwayHoldMs.private).toBe(6 * 3_600_000);
    expect(ROOM_RULES.guestAwayHoldMs.private).toBe(30 * 60_000);
    expect(section(rooms, '#### 5.4.1 ', '#### 5.4.2 ')).toMatch(/עד 6 שעות[^\n]*30 דקות/);
  });

  it('room codes in its Hebrew are LTR-isolated', () => {
    const shown = codesIsolated(spec);
    expect(shown.length).toBeGreaterThan(0);
    for (const c of shown) expect(c).toEqual({ code: c.code, isolated: true });
  });

  it('§22 lists every event of generation 4 the app may send, with no code and no id', () => {
    const events = section(spec, '## 22.', '## 23.');
    const fourth = TELEMETRY_EVENT_NAMES.filter((name) => TELEMETRY_EVENT_GENERATION[name] === 4);
    expect(fourth).toEqual(['app_update_required', ...ROOM_EVENT_NAMES]);
    expect(ROOM_EVENTS_GENERATION).toBe(4);
    for (const name of fourth)
      expect({ name, listed: new RegExp(`\`${name}[{\`]`).test(events) }).toEqual({ name, listed: true });
    expect(events).not.toMatch(/`rooms?_[a-z_]+\{[^}]*(code|Id|id|name)\b/);
    expect(events).toContain(`${TELEMETRY_EVENT_NAMES.length} אירועים`);
  });

  it('§4.1 has the screens of A1 and stage 16; §12 has "חזרה לחדר"', () => {
    const screens = tableRows(section(spec, '### 4.1 ', '### 4.2 ')).map((cells) => cells[0]);
    for (const n of ['43', '44', '45', '46'])
      expect({ n, listed: screens.includes(n) }).toEqual({ n, listed: true });
    expect(section(spec, '## 12.', '## 13.')).toContain('**"חזרה לחדר"** הוא הכפתור הזהוב');
  });
});

describe('[D1] 05-ROOMS-SPEC.md and 02-WORK-PLAN.md say what is built', () => {
  const rooms = read('05-ROOMS-SPEC.md');
  const plan = read('02-WORK-PLAN.md');

  it('the rooms spec: built, not committed, and §30 lists what was decided while building and what is left', () => {
    expect(rooms.slice(0, rooms.indexOf('## תוכן עניינים'))).toContain(
      'בנויים וירוקים בעץ העבודה, ועוד לא ב־commit',
    );
    const built = section(rooms, '## 30. ', '</div>');
    for (const words of [
      'ROOMS_BACK_SECRET',
      '`roomGame` כשלא כולם הגיעו',
      'app/friends/room.tsx',
      'room_game_back',
    ])
      expect({ words, there: built.includes(words) }).toEqual({ words, there: true });
    expect(section(rooms, '### 20.9 ', '---')).toContain('`APP_UPDATE.allowPracticeWhenBlocked`');
  });

  it('the work plan: stages 16 and 17 are built and green, in commit 758ff4c (28.11.2026)', () => {
    const inCommit = 'וב־commit ‏`758ff4c` (28.11.2026).**';
    const s16 = section(plan, '## שלב 16 ', '## שלב 17 ');
    const s17 = section(plan, '## שלב 17 ', '## שלב 18 ');
    expect(s16).toContain(`**סטטוס: בנוי, ירוק (27.11.2026), נבדק בטלפון אחד, ${inCommit}`);
    expect(s17).toContain(`**סטטוס: בנוי, ירוק (27.11.2026), ${inCommit}`);
    // What was said before the commit stays, struck through.
    for (const stage of [s16, s17]) expect(stage).not.toMatch(/(^|[^~])\*\*סטטוס: בנוי, ירוק, לא committed/m);
    expect(s17).toContain('~~**מחכה ל:** אישור של משה ל־commit, ולבדיקות בשני טלפונים.~~');
  });
});

describe('[D2] ROOMS-DEVICE-CHECKS.md replaces FRIENDS-DEVICE-CHECKS.md', () => {
  const doc = read('ROOMS-DEVICE-CHECKS.md');

  it('has T1–T10 of rooms spec 19.5 and the checks of stage 16, each with boxes to tick', () => {
    for (let n = 1; n <= 10; n++) {
      const check = section(doc, `## בדיקה T${n}:`, '## ');
      // Ticked or not: a check that passed on the phones keeps its boxes, ticked.
      expect({ n, boxes: /- \[[ x]\]/.test(check) }).toEqual({ n, boxes: true });
    }
    expect(section(doc, '## שלב 16:', '## ')).toMatch(/- \[[ x]\]/);
    expect(doc).toContain('**בקצרה: קודם השרת, ורק אחר כך האפליקציה.**');
    expect(doc).toContain('npm run fake-client -- --room <הקוד>');
    expect(doc).not.toContain('--friends');
  });

  it('room codes in its Hebrew are LTR-isolated', () => {
    const shown = codesIsolated(doc);
    expect(shown.length).toBeGreaterThan(0);
    for (const c of shown) expect(c).toEqual({ code: c.code, isolated: true });
  });

  it('the QA checklist, the release checklist, the work plan and the decisions point at it', () => {
    for (const other of [
      'QA-CHECKLIST.md',
      'RELEASE-CHECKLIST.md',
      '02-WORK-PLAN.md',
      'DECISIONS-PENDING.md',
    ])
      expect({ other, links: read(other).includes('ROOMS-DEVICE-CHECKS.md') }).toEqual({
        other,
        links: true,
      });
    expect(read('RELEASE-CHECKLIST.md')).toContain('**אין build ל־Play בלי שלב 16, ובלי גרסה 1.2.0 ומעלה:**');
  });
});

describe('[D6] stage 18 (rooms A2) and "אין שחקנים ישנים" in the docs (28.11.2026)', () => {
  const spec = read('01-SPEC.md');
  const rooms = read('05-ROOMS-SPEC.md');
  const plan = read('02-WORK-PLAN.md');
  const checks = read('ROOMS-DEVICE-CHECKS.md');
  const rows = tableRows(section(spec, '## 24.', '## 25.')).filter((cells) => /^D\d+$/.test(cells[0] ?? ''));
  const row = (id: string): string[] => rows.find((cells) => cells[0] === id) ?? [];
  const STAGE_18 = Array.from({ length: 15 }, (_, i) => `D${154 + i}`);

  it.each(STAGE_18)(
    '01-SPEC §24 %s: five columns, what is built, decided 28.11.2026 and open to change',
    (id) => {
      expect({ id, cols: row(id).length }).toEqual({ id, cols: 5 });
      expect({ id, built: (row(id)[2] ?? '').length > 40 }).toEqual({ id, built: true });
      expect({ id, decided: /^הוחלט 28\.11\.2026.*ניתן לשינוי$/.test(row(id)[4] ?? '') }).toEqual({
        id,
        decided: true,
      });
    },
  );

  it('01-SPEC: version 1.8; 5.4.9 is "no compatibility" (D167); D137 replaced; the keep-awake exception in §22', () => {
    expect(spec).toContain('1.8 (28.11.2026, ‏D154–D168');
    const rules = section(spec, '#### 5.4.9 ', '#### 5.4.10 ');
    expect(rules.split('\n')[1]).toBe('#### 5.4.9 אין תאימות לגרסאות קודמות [D167]');
    expect(rules).toContain('אין שחקנים ישנים. בלי להתחשב בעבר');
    expect(row('D137')[4]).toContain('הוחלף ב־D167');
    expect(section(spec, '## 22.', '## 23.')).toContain('`ROOMS_UI.keepAwakeIdleMs`');
    expect(ROOMS_UI.keepAwakeIdleMs).toBe(20 * 60_000);
    expect(ROOM_RULES.codeRotations).toEqual({ max: 3, windowMs: 30 * 24 * 3_600_000 });
    // No live rule speaks of an old code any more: only the history (5.4.10, and the rows of D80–D89 and D137).
    expect(section(spec, '### 5.4 ', '#### 5.4.9 ')).not.toMatch(/oldCode|קוד מגרסה קודמת|דף 410/);
    // The architecture (§17) and the protocol (§18) describe the rooms as built: the 1.0.4 room only in a line
    // marked "היסטוריה".
    const current = section(spec, '## 17. ', '## 19. ')
      .split('\n')
      .filter((line) => !line.includes('**היסטוריה:**'))
      .join('\n');
    for (const gone of [
      'FRIENDS_LOBBY_COMMAND_TYPES',
      'lobbyRefused',
      'net/friends.ts',
      'screens/friends/',
      'api/roomsApi.ts',
      'protocol/src/friends.ts',
      'FriendsRoom',
      'friends/lobby.ts',
      'friends/service.ts',
    ])
      expect({ gone, named: current.includes(gone) }).toEqual({ gone, named: false });
  });

  it('05-ROOMS-SPEC: §19.6 lists S33–S43, M16–M23 and D6–D8; §31 says what A2 built; R39 replaced', () => {
    const tests = section(rooms, '### 19.6 ', '---');
    for (const id of ['S33', 'S39', 'S43', 'M16', 'M19', 'M23', 'D6', 'D7', 'D8', 'T11', 'T14'])
      expect({ id, listed: tests.includes(`**${id}`) || tests.includes(`${id}**`) }).toEqual({
        id,
        listed: true,
      });
    const built = section(rooms, '## 31. ', '</div>');
    for (const words of [
      'D154–D168',
      'RoomCountdown.tsx',
      'APP_LINK_FILES',
      'roomGameMaker',
      'friends_invite_share',
    ])
      expect({ words, there: built.includes(words) }).toEqual({ words, there: true });
    const r39 = tableRows(section(rooms, '## 24.', '## 25.')).find((cells) => cells[0] === 'R39') ?? [];
    expect(r39[r39.length - 1]).toContain('הוחלף ב־28.11.2026');
    // No live rule or test of the rooms spec speaks of an old code (D167): only what is struck through (~~…~~)
    // and the history blocks (3.5's history paragraph, 19.5, §21 and §28–§31) still name it.
    const live = (text: string) => text.replace(/~~[^~\n]*~~/g, '');
    for (const [start, end] of [
      ['## 3. ', '### 3.5 '],
      ['## 8. ', '## 9. '],
      ['## 16. ', '## 17. '],
      ['## 17. ', '## 18. '],
      ['### 19.1 ', '### 19.5 '],
    ] as const) {
      const text = live(section(rooms, start, end));
      expect({ start, oldCode: text.includes('oldCode') }).toEqual({ start, oldCode: false });
      expect({ start, old: /קוד ישן וקישור ישן|קישור ישן מזוהה|אפליקציה ישנה \(1\.0\.4/.test(text) }).toEqual(
        {
          start,
          old: false,
        },
      );
    }
  });

  it('the work plan: stage 18 is built, green and checked on two phones, committed (5a1b3c5); T11–T14 with boxes and results', () => {
    expect(section(plan, '## שלב 18 ', '## שלב 19 ')).toContain(
      '**סטטוס: בנוי, ירוק, נבדק בשני טלפונים, ב־commit ‏`5a1b3c5` (29.11.2026).**',
    );
    const results = section(checks, '## תוצאות שלב 18:', '## ');
    for (const id of ['T11', 'T12', 'T13', 'T14'])
      expect({ id, row: results.includes(`| ${id} |`) }).toEqual({ id, row: true });
    const stage = section(checks, '## שלב 18:', '## אם משהו נכשל');
    for (let n = 11; n <= 14; n++) {
      const check = section(stage, `## בדיקה T${n}:`, '## ');
      expect({ n, boxes: /- \[[ x]\]/.test(check) }).toEqual({ n, boxes: true });
    }
    expect(checks).not.toContain('זה קוד מגרסה קודמת. בקש מבעל החדר קישור חדש.", בלי');
  });
});

describe('[D9] stage 20 (rooms phase B: the public rooms) in the docs (29.11.2026)', () => {
  const spec = read('01-SPEC.md');
  const rooms = read('05-ROOMS-SPEC.md');
  const plan = read('02-WORK-PLAN.md');
  const checks = read('ROOMS-DEVICE-CHECKS.md');
  const rows = tableRows(section(spec, '## 24.', '## 25.')).filter((cells) => /^D\d+$/.test(cells[0] ?? ''));
  const row = (id: string): string[] => rows.find((cells) => cells[0] === id) ?? [];
  const STAGE_20 = Array.from({ length: 30 }, (_, i) => `D${169 + i}`);
  const roomsRow = (id: string): string[] =>
    tableRows(section(rooms, '## 24.', '## 25.')).find(
      (cells) => cells[0] === id || cells[0] === `★ ${id}`,
    ) ?? [];

  it.each(STAGE_20)('01-SPEC §24 %s: five columns, what is built, and its status', (id) => {
    expect({ id, cols: row(id).length }).toEqual({ id, cols: 5 });
    expect({ id, built: (row(id)[2] ?? '').length > 40 }).toEqual({ id, built: true });
    const status = row(id)[4] ?? '';
    // D169 is Moshe's own change of R49 (28.11.2026); the rest were decided while building, open to change.
    const decided =
      id === 'D169' ? /^✓ משה 28\.11\.2026/.test(status) : /^הוחלט 29\.11\.2026.*ניתן לשינוי$/.test(status);
    expect({ id, decided }).toEqual({ id, decided: true });
  });

  it('01-SPEC: 5.4.10 is the public rooms, behind the switch; the five tabs in 4.2; screens 47 and 48', () => {
    const part = section(spec, '#### 5.4.10 ', '#### 5.4.11 ');
    expect(part.split('\n')[1]).toBe('#### 5.4.10 חדרים ציבוריים, שער הדירוג והלשונית "חדרים" [D169–D198]');
    for (const words of [
      '`rooms.public`',
      'כבוי כברירת מחדל',
      'staging',
      'רק כשמשה אומר',
      'הקוד מוצג רק למוזמנים',
    ])
      expect({ words, there: part.includes(words) }).toEqual({ words, there: true });
    expect(section(spec, '### 4.2 ', '### 4.3 ')).toContain('בית · חדרים · מובילים · היסטוריה · הישגים');
    const screens = tableRows(section(spec, '### 4.1 ', '### 4.2 ')).map((cells) => cells[0]);
    for (const n of ['47', '48']) expect({ n, listed: screens.includes(n) }).toEqual({ n, listed: true });
    // The numbers it quotes in words are the code's.
    expect(ROOM_RULES.publicLevel).toBe(3);
    expect(ROOM_RULES.listJoinLevel).toBe(2);
    expect(ROOM_RULES.publicIdleMs).toBe(30 * 60_000);
    expect(ROOM_RULES.idleAnswerMs).toBe(60_000);
    expect(ROOM_RULES.gate).toEqual({ step: 50, min: 800, max: 2400 });
    expect(ROOM_RULES.listJoinsPerHour).toBe(12);
    expect(ROOMS_UI.listRefreshMs).toBe(10_000);
    expect(ROOMS_UI.visitedClosedLineHeight).toBe(48);
    expect(ROOMS_UI.publicNoticeMs).toBe(15_000);
    expect(ROOMS_UI.tabDot).toBe(false);
    expect(row('D194')[2]).toContain('`ROOMS_MAX_CONNECTIONS = 800`');
  });

  it('05-ROOMS-SPEC: R49 is "built now, off by default, on in staging"; 20.4 is met; R19, R22 and R57 wait for nothing', () => {
    const r49 = roomsRow('R49');
    expect(r49[2]).toContain('**נבנים עכשיו, לפני העלייה לחנות.');
    expect(r49[2]).toContain('דולק ב־staging לבדיקות; ב־production כבוי עד שמשה אומר.');
    expect(r49[4]).toContain('שונה על ידי משה ב־28.11.2026');
    for (const id of ['R19', 'R22', 'R57'])
      expect({ id, waiting: (roomsRow(id)[4] ?? '').includes('תנאי שנשאר') }).toEqual({ id, waiting: false });
    const coldStart = section(rooms, '### 10.6 ', '---');
    expect(coldStart).toContain('בונים עכשיו');
    expect(coldStart).not.toContain('לבנות אותה אחרי העלייה לחנות');
    expect(section(rooms, '### 20.4 ', '### 20.5 ')).toContain(
      '**התנאי התקיים (29.11.2026; 01-SPEC D170):**',
    );
    expect(section(rooms, '### 23.2 ', '### 23.3 ')).toContain('**שלב ב (20) נבנה עכשיו, לפני העלייה');
  });

  it('05-ROOMS-SPEC: 16.7 has the load test and its decision; 19.7 lists the tests; §32 says what was built', () => {
    const load = section(rooms, '### 16.7 ', '### 16.8 ');
    for (const words of ['`ROOMS_MAX_CONNECTIONS = 800` ב־staging בלבד', 'i7-1165G7', '| 3 | עברה |'])
      expect({ words, there: load.includes(words) }).toEqual({ words, there: true });
    const tests = section(rooms, '### 19.7 ', '---');
    const ids = [
      ...['P11', 'P12', 'P13', 'P14', 'P15'],
      ...Array.from({ length: 20 }, (_, i) => `S${44 + i}`),
      ...Array.from({ length: 12 }, (_, i) => `M${24 + i}`),
      ...['C1', 'C2', 'D9', 'D10', 'D11'],
      ...Array.from({ length: 8 }, (_, i) => `T${15 + i}`),
    ];
    for (const id of ids) expect({ id, listed: tests.includes(`**${id}**`) }).toEqual({ id, listed: true });
    const built = section(rooms, '## 32. ', '</div>');
    for (const words of [
      'D169–D198',
      '`rooms.public`',
      'server_samples',
      'RoomGateScreen',
      'T15–T22',
      '"אין שחקנים ישנים"',
    ])
      expect({ words, there: built.includes(words) }).toEqual({ words, there: true });
  });

  it('the work plan: stage 20 is built, green and checked on two phones, committed (3947d1e), built now with the switch off', () => {
    const stage = section(plan, '## שלב 20 ', '## שלב 21 ');
    expect(stage).toContain('**סטטוס: בנוי, ירוק, נבדק בשני טלפונים, ב־commit ‏`3947d1e` (29.11.2026).**');
    expect(stage).not.toContain('לא committed');
    // The two low notes of the two-phone check, fixed in code after that commit (D202, D203).
    expect(stage).toContain('D202');
    expect(stage).toContain('D203');
    expect(stage).toContain('**נבנה עכשיו, לפני העלייה לחנות, עם המתג `rooms.public` כבוי כברירת');
    expect(section(plan, '## שלבים 16–23 ', '## שלב 16 ')).toContain(
      '> 5. **שלב 20, עכשיו, לפני העלייה לחנות**',
    );
  });

  it('the status lines: stage 18 is in commit 5a1b3c5, stage 20 in 3947d1e, the next free D is D204, §0 says stage B is built now', () => {
    expect(rooms).not.toMatch(/שמחכה ב־index/);
    expect(plan).not.toMatch(/שמחכה ב־index/);
    const top = rooms.slice(0, rooms.indexOf('## תוכן עניינים'));
    expect(top).toContain('הפנוי הבא: D204');
    // Stage 20 (phase B) is in commit 3947d1e (29.11.2026): the top line, 23.3, §32 and the work plan's status.
    const inCommit = 'ב־commit ‏`3947d1e` (29.11.2026)';
    expect(top).toContain(`נבדק בשני טלפונים, ו${inCommit},** מעל שלב א2`);
    expect(section(rooms, '### 23.3 ', '### 23.4 ')).toContain(`נבדק בשני טלפונים, ו${inCommit},**`);
    expect(section(rooms, '## 32. ', '</div>')).toContain(
      `**הסטטוס:** בנוי, ירוק, נבדק בשני טלפונים, ו${inCommit}`,
    );
    expect(section(plan, '## שלבים 16–23 ', '## שלב 16 ')).toContain(
      `**שלב 20 (ב, החדרים הציבוריים, בלי קול) בנוי, ירוק, נבדק בשני טלפונים, ו${inCommit},**`,
    );
    for (const doc of [rooms, plan])
      expect(doc).not.toMatch(/שלב ב[^\n]{0,40}בנוי וירוק בעץ העבודה, ועוד לא ב־commit/);
    expect(plan).not.toMatch(/שלב 20[^\n]{0,60}בנוי וירוק בעץ העבודה, ועוד לא ב־commit/);
    const summary = section(rooms, '## 0. ', '## 1. ');
    expect(summary).toContain('**שלב ב נבנה עכשיו, לפני העלייה לחנות** (משה, 28.11.2026; [R49])');
    expect(summary).toContain('**התקיים 29.11.2026 (D170):**');
  });

  it('ROOMS-DEVICE-CHECKS: "שלב 20" with T15–T22, each with boxes to tick', () => {
    const stage = section(checks, '## שלב 20:', '## אם משהו נכשל');
    for (let n = 15; n <= 22; n++) {
      const check = section(stage, `## בדיקה T${n}:`, '## ');
      expect({ n, boxes: /- \[[ x]\]/.test(check) }).toEqual({ n, boxes: true });
    }
  });

  it('ROOMS-DEVICE-CHECKS: the results of 29.11.2026 (T15–T22), and how the switch is on in staging and turned off', () => {
    const results = section(checks, '## תוצאות שלב 20:', '## הכנה');
    expect(results).toContain('29.11.2026');
    for (let n = 15; n <= 22; n++)
      expect({ n, row: results.includes(`| T${n} |`) }).toEqual({ n, row: true });
    // The switch: from fly.toml's default, nothing written; how to turn it off.
    expect(results).toContain('`ROOMS_PUBLIC_DEFAULT = "on"`');
    expect(results).toContain('**כדי לכבות:**');
    expect(results).toContain('`server_settings`');
    // The test block written to staging's database is lifted.
    expect(results).toContain('`lifted_at = now()`');
  });

  it('ROOMS-DEVICE-CHECKS: the two low notes of stage 20 are fixed (D202, D203) and checked on two phones', () => {
    const open = section(checks, '**פתוח (נמוך, הערות):**', '## הכנה');
    for (const id of ['D202', 'D203']) expect(open).toContain(`**תוקן ונבדק ב־29.11.2026 (01-SPEC ${id}):**`);
    expect(open).not.toContain('עוד לא נבדק בטלפון');
    expect(open).not.toMatch(/\*\*בטלפון:\*\* ☐/);
    expect(open.match(/\*\*בטלפון:\*\* ☑ עבר/g)).toHaveLength(2);
    // The re-check itself: its APK, staging, a row per check, and the end state.
    const recheck = section(checks, '### בדיקה חוזרת: D202 ו־D203', '## ');
    expect(recheck).toContain('29.11.2026');
    expect(recheck).toContain('`sudoku-fight-1.2.0-3947d1e-dirty-staging.apk`');
    expect(recheck).toContain('SHA-1 ‏5E:8F:16:06');
    expect(recheck).toContain('`VisitedRoom.limits`');
    for (const row of ['| D202 | עבר |', '| D203 | עבר |', '| חזרה | עבר |']) expect(recheck).toContain(row);
    expect(recheck).toContain('"דרוש מהיר ⁦1250+⁩"');
    expect(recheck).toContain('`logcat -b crash`');
    expect(recheck).toContain('פרטי, בלי שער ("ללא הגבלה")');
  });

  it('05-ROOMS-SPEC §32: the phone check of D202/D203 is done', () => {
    expect(rooms).toContain(
      '**נבדק ועבר ב־29.11.2026, בשני טלפונים** (`docs/ROOMS-DEVICE-CHECKS.md`, "בדיקה חוזרת: D202 ו־D203")',
    );
    expect(rooms).not.toContain('- **בטלפון, D202 ו־D203:** שתי');
  });

  it('[R64] and the visited API say what D202 changed: dimmed open rooms, the room limits on a gated row', () => {
    const line = (start: string) => rooms.split('\n').find((l) => l.startsWith(start)) ?? '';
    const r64 = line('| R64 |');
    expect(r64).toContain('**דויק ב־29.11.2026 (01-SPEC D202):**');
    expect(r64).toContain('השורה האחת רק כשכולם סגורים');
    expect(line('| `GET /v1/rooms/visited` |')).toContain("`limits` (the room's `gateSummary`");
    expect(section(rooms, '## 32. ', '</div>')).toContain('`VisitedRoom.limits`');
  });
});

describe('[D4] the QA catalog: the friends tasks are rooms tasks now', () => {
  interface Task {
    id: string;
    steps: string[];
    expected: string[];
  }
  interface Catalog {
    categories: { id: string; subcategories: { id: string; tasks: Task[] }[] }[];
  }
  const catalog = JSON.parse(
    readFileSync(join(ROOT, 'apps', 'server', 'data', 'qa-catalog.json'), 'utf8'),
  ) as Catalog;
  const subcategories = catalog.categories.flatMap((c) => c.subcategories);
  const text = JSON.stringify(catalog);

  it('has rooms-own, rooms-visited, rooms-bans and the stage-16 group, and no friends-* left', () => {
    const ids = subcategories.map((s) => s.id);
    for (const id of ['rooms-own', 'rooms-visited', 'rooms-bans', 'rooms-settings', 'app-update'])
      expect({ id, there: ids.includes(id) }).toEqual({ id, there: true });
    expect(ids.filter((id) => id.startsWith('friends'))).toEqual([]);
    expect(catalog.categories.map((c) => c.id)).not.toContain('friends');
    // The fake client joins a permanent room by its new code (`--room`); no 1.0.4 flag, "צור חדר" or 6-digit code.
    expect(text).not.toContain('--friends');
    expect(text).not.toMatch(/צור חדר"? \(בתחתית/);
    for (const s of subcategories.filter((s) => s.id.startsWith('rooms-')))
      for (const task of s.tasks)
        for (const line of [...task.steps, ...task.expected])
          expect({ id: task.id, oldCode: /[0-9]{3} [0-9]{3}/.test(line) }).toEqual({
            id: task.id,
            oldCode: false,
          });
  });

  it('a closed row’s Toast is the app’s ("החדר הזה לא פתוח כרגע."), in the catalog as in T6', () => {
    const he = JSON.parse(
      readFileSync(join(ROOT, 'apps', 'mobile', 'src', 'i18n', 'locales', 'he', 'rooms.json'), 'utf8'),
    ) as { visited: { closedToast: string } };
    const toast = he.visited.closedToast;
    expect(toast).toBe('החדר הזה לא פתוח כרגע.');
    const task = subcategories.flatMap((s) => s.tasks).find((x) => x.id === 'rooms-visited-closed');
    expect(task?.expected).toContain(`הקשה: "${toast}"`);
    expect(section(read('ROOMS-DEVICE-CHECKS.md'), '## בדיקה T6:', '## ')).toContain(`הקשה: "${toast}"`);
    // The old words only as history ("עד 28.11.2026"), never as what to expect.
    expect(text).not.toContain('החדר נפתח כשבעל החדר בפנים');
  });

  it('room codes in its tasks are LTR-isolated', () => {
    for (const s of subcategories)
      for (const task of s.tasks)
        for (const line of [...task.steps, ...task.expected])
          for (const c of codesIsolated(line))
            expect({ id: task.id, ...c }).toEqual({ id: task.id, ...c, isolated: true });
  });
});
