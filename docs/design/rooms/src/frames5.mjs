// The Rooms tab and the settings and gate of a public room, redrawn on 29.11.2026 (stage 20; rooms spec 10, 8.2, 8.5, 8.8,
// [R19] [R24] [R57] [R58] [R61] [R64]) so the board matches the app as it is now: the game-table room
// (lounge/room-lounge-final.html), the bottom nav of BottomNav.tsx, the visited rows of VisitedRooms.tsx, the settings
// screen of RoomSettingsScreen.tsx (grouped cards, SwitchRow, NavRow), and the real avatars of packages/avatars.
// It reads the avatars through TypeScript, so the page is built with tsx (README: "בנייה").
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { L, N, ic, lg, flag, btn, hdr, board, figure, mini, SEATS } from './lib.mjs';
import { CODE } from './frames1.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const imp = (p) => import(pathToFileURL(resolve(ROOT, p)).href);
const { renderAvatar } = await imp('packages/avatars/src/render.ts');
const { avatarById } = await imp('packages/avatars/src/catalog/index.ts');

// ---------- icons as the app draws them (Icon.tsx), where lib.mjs has an older drawing ----------
const AI = {
  door: '<path d="M4 21h16M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17"/><path d="M6 3l7 2v16"/><circle cx="11" cy="13" r=".8"/>',
  doorClosed: '<path d="M4 21h16M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17"/><path d="M14 12h1"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M15.5 4.7a3.5 3.5 0 0 1 0 6.6M17.5 14.2A6.5 6.5 0 0 1 21.5 20"/>',
  swords: '<path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6M16 16l4 4M19 21l2-2"/><path d="M14.5 6.5L18 3h3v3l-3.5 3.5"/><path d="M5 14l4 4M7 17l-3 3M3 19l2 2"/>',
  dots: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  up: '<path d="M18 15l-6-6-6 6"/>',
};
const ai = (n, s = 20, style = '') =>
  `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"${style ? ` style="${style}"` : ''}>${AI[n]}</svg>`;

// ---------- avatars: the real ones, as AvatarArt draws them (crop "tile") ----------
let uid = 0;
const art = (id, size, expression = 'neutral') => {
  const def = avatarById(id);
  if (!def) throw new Error(`no avatar ${id}`);
  return renderAvatar(def, { expression, size, idPrefix: `t5x${uid++}`, label: false, crop: 'tile' });
};
/** Avatar "card" (components.md §2): a 44 frame in the neutral border, 2 inside, the picture 36 at radius 10. */
const avCard = (id, cls = '') => `<span class="a5c${cls ? ` ${cls}` : ''}">${art(id, 36)}</span>`;
/** Avatar "list": 36, no frame (VisitedRooms.tsx). */
const avList = (id, cls = '') => `<span class="a5l${cls ? ` ${cls}` : ''}">${art(id, 36)}</span>`;

// ---------- the cast ----------
const ME = { name: 'MosheG', avatar: 'noam', fast: 1342, normal: 1287, hard: 1198 };
/** The public list in its fixed order ([R22] 10.4): played together, waiting by rating, in a game, full, not eligible. */
const ROOMS = {
  lior: { name: 'Lior.K', avatar: 'panda', cc: 'IL', tier: 'gold', rating: 1310, type: 'מהיר', n: 2, st: 'wait', together: true, tagline: 'בשביל הכיף', lang: 'HE' },
  zoe: { name: 'Zoe.Q', avatar: 'owl', cc: 'GB', tier: 'gold', rating: 1365, type: 'מהיר', n: 1, st: 'wait', gate: `מהיר ${L('1100–1400')}`, tagline: 'משחקים ברצינות', lang: 'EN' },
  nico: { name: 'Nico_R', avatar: 'astronaut', cc: 'IT', tier: 'silver', rating: 1205, type: 'מהיר', n: 2, st: 'wait', lang: 'IT' },
  kofi: { name: 'Kofi_A', avatar: 'cactus', cc: 'GH', tier: 'silver', rating: 1140, type: 'רגיל', n: 3, st: 'game', tagline: 'כולם מוזמנים', lang: 'EN' },
  nina: { name: 'NinaVolt', avatar: 'lava-lamp', cc: 'DE', tier: 'diamond', rating: 1420, type: 'קשה', n: 4, st: 'full', lang: 'DE' },
  aiko: { name: 'Aiko_M', avatar: 'cat', cc: 'JP', tier: 'diamond', rating: 1480, type: 'מהיר', n: 2, st: 'wait', lock: `דרוש מהיר ${L('1400+')} · שלך ${L(1342)}`, lang: 'JA' },
};
/** "חדרים שהייתי בהם" in the tab: only the rooms one can enter now (8.8). Seven in all, so "הצג הכל (7)". */
const VISITED_OPEN = [
  { name: 'Dana', avatar: 'dana', st: 'open', n: 2 },
  { name: 'Avi', avatar: 'fox', st: 'game', n: 3 },
];

// ---------- parts ----------
/** The mini table of a room card: the room's table seen from above, a chair (seat shape) at each corner. Taken: filled
 *  in the text colour (P1 is "me", and I am not in this room); free: the shape outlined. Same order as the table:
 *  0 near right, 1 far right, 2 far left, 3 near left. */
function miniTable(n, lit = false) {
  const at = [[40, 27], [40, 5], [16, 5], [16, 27]];
  const chairs = at
    .map(([x, y], i) => {
      const taken = i < n;
      return `<path transform="translate(${x - 5} ${y - 5}) scale(.4167)" d="${SEATS[i].d}" ${taken ? 'fill="#eef1f6"' : 'fill="none" stroke="#677086" stroke-width="2.6" stroke-linejoin="round"'}/>`;
    })
    .join('');
  return `<svg class="mtab" width="56" height="32" viewBox="0 0 56 32" aria-hidden="true"><rect x="6" y="11" width="44" height="10" rx="5" fill="#252c3a" stroke="${lit ? 'rgba(64,226,159,.7)' : '#343c4e'}" stroke-width="1.2"/>${chairs}</svg>`;
}
const STATE = {
  wait: `<span class="s5 ok"><i class="d5"></i>ממתינים</span>`,
  game: `<span class="s5">${ai('swords', 13)}במשחק</span>`,
  full: `<span class="s5">${ai('users', 13)}מלא</span>`,
};
const joinPill = (label = 'הצטרף') => `<span class="p5">${label}</span>`;
const dotsBtn = `<span class="mb">${ai('dots', 20)}</span>`;

/** A room card ([R57]: three lines, 120): owner · seats and state · gate, style and language. */
function card(o, { pins = false } = {}) {
  const p = (n) => (pins ? `<i class="pin">${n}</i>` : '');
  const dim = o.st === 'full' || o.lock;
  const action = o.lock ? `<span class="lk5">${ic('lock', 18)}</span>` : o.st === 'full' ? '' : `${joinPill()}${p(8)}`;
  const gate = o.lock
    ? `<span class="g5 lock">${ic('lock', 13)}${o.lock}</span>`
    : `<span class="g5">${ic(o.gate ? 'filter' : 'check', 13)}${o.gate || 'פתוח לכולם'}</span>${p(6)}`;
  return `<article class="tcard c5${dim ? ' dim' : ''}" data-m="card">
    <div class="l1">${avCard(o.avatar)}${p(1)}
      <span class="t"><b>החדר של ${L(o.name)}</b><span class="m">${flag(o.cc)}${lg(o.tier)}${N(o.rating, 17, 'var(--accent)')}<span>· ${o.type}</span>${p(2)}</span></span>
      ${action}</div>
    <div class="l2">${miniTable(o.n)}${N(`${o.n}/4`)}${p(4)}${STATE[o.st]}${p(5)}${o.together ? `<span class="tag gold">שיחקתם יחד</span>` : ''}</div>
    <div class="l3">${gate}${o.tagline ? `<span class="tl">· ${o.tagline}</span>${p(3)}` : ''}<span class="lang">${L(o.lang)}</span>${p(7)}</div>
  </article>`;
}
/** A row of "חדרים שהייתי בהם" as VisitedRooms.tsx draws it: avatar 36, the title, the state's mark and word, "כנס", dots. */
const vrow5 = (o) =>
  `<div class="v5" data-m="vrow">${avList(o.avatar)}<span class="vt"><b>החדר של ${L(o.name)}</b><span class="vs5${o.st === 'open' ? ' ok' : ''}">${o.st === 'open' ? '<i class="d5"></i>פתוח' : `${ai('swords', 13)}במשחק`}<span class="n">· ${N(`${o.n}/4`)}</span></span></span>${joinPill('כנס')}${dotsBtn}</div>`;
const visitedBlock = (rows, total) =>
  `<div class="vb5" data-m="visited"><div class="vh5"><span>חדרים שהייתי בהם</span>${total > rows.length ? `<span class="all">הצג הכל (${L(total)})</span>` : ''}</div>${rows.map(vrow5).join('')}</div>`;
/** 8.8 in the tab: when no visited room can be entered now, one row of 48. */
const visitedClosed = (n) =>
  `<div class="vc5" data-m="visited"><i class="d5 o"></i><span class="f1">${L(n)} חדרים שהייתי בהם · סגורים כרגע</span><span class="all">הצג הכל</span></div>`;

/** The top of the tab: the title with my room's state under it, and the pair of Modes' "עם חברים" (D130). */
const top = (mine = 'closed') =>
  `<header class="hdr"><div class="hdr-t big"><h3>חדרים</h3><span>${ai('door', 14)}${mine === 'open' ? `החדר שלך פתוח · ${L(2)} בפנים` : 'החדר שלך סגור'}</span></div><span class="me5">${avCard(ME.avatar)}</span></header>`;
const pair = `<div class="rowx g12" data-m="pair">${btn('gold fill', 'כנס לחדר', '', 'flex:1.15 1 0;font-size:18px')}${btn('slate skew fill', 'הצטרף עם קוד')}</div>`;
const box = `<i class="cb5"></i>`;
const search = (val = '') =>
  `<div class="inp${val ? ' foc' : ''}" data-m="search">${ic('search', 18)}${val ? `<bdi dir="ltr" style="color:var(--text)">${val}</bdi><span style="margin-inline-start:auto;color:var(--muted)">${ic('close', 16)}</span>` : 'חיפוש לפי שם בעל החדר או קוד'}</div>`;
const chips = (sel = 0) =>
  `<div class="rowx g6" data-m="chips">${['הכל', 'מהיר', 'רגיל', 'קשה'].map((t, i) => `<span class="chip sm${i === sel ? ' on' : ''}">${t}</span>`).join('')}</div>
   <div class="rowx g6" data-m="toggles"><span class="chip xs">${box}רק שאפשר להיכנס</span><span class="chip xs">${box}השפה שלי</span></div>`;
const publicTitle = `<div class="lbl" style="margin-top:2px" data-m="public-title">חדרים ציבוריים</div>`;

// ---------- the bottom nav (BottomNav.tsx + the fifth tab of [R19]) ----------
const NAVL = {
  he: ['בית', 'חדרים', 'מובילים', 'היסטוריה', 'הישגים'],
  heFull: ['בית', 'חדרים', 'טבלת מובילים', 'היסטוריה', 'הישגים'],
  en: ['Home', 'Rooms', 'Leaderboard', 'History', 'Achievements'],
  ru: ['Главная', 'Комнаты', 'Лидеры', 'История', 'Достижения'],
  vi: ['Trang chủ', 'Phòng', 'Bảng xếp hạng', 'Lịch sử', 'Thành tích'],
};
const NAVI = ['home', 'door', 'leaderboard', 'history', 'trophy'];
function nav5(active = 1, { lang = 'he', four = false, st = false } = {}) {
  const labels = NAVL[lang];
  const idx = four ? [0, 2, 3, 4] : [0, 1, 2, 3, 4];
  return `<nav class="nav n5${st ? ' st' : ''}" dir="${lang.startsWith('he') ? 'rtl' : 'ltr'}">${idx
    .map((i) => `<span class="${i === active ? 'on' : ''}"><i>${i === 1 ? ai('door', 24) : ic(NAVI[i], 24)}</i><span class="lb5" data-fit>${labels[i]}</span></span>`)
    .join('')}</nav>`;
}

// ---------- the phone frames ----------
const tabMain = board({
  title: 'Rooms · Tab', he: 'הלשונית "חדרים": "חדרים שהייתי בהם" בראש, ומתחתיו הרשימה הציבורית', phase: 'b',
  cond: `<span>תנאי הבנייה, סעיף ${L('20.4')}</span>`,
  body: `${top()}<div class="body b5">${pair}${visitedBlock(VISITED_OPEN, 7)}${publicTitle}${search()}${chips()}${card(ROOMS.lior)}${card(ROOMS.zoe)}</div>${nav5(1)}`,
  notes: [
    '<b>מלמעלה למטה:</b> הכותרת, ותחתיה המצב של החדר שלי ("החדר שלך סגור", או "פתוח · 2 בפנים"). אחר כך זוג הכפתורים של "עם חברים" במסך "משחק חדש": "כנס לחדר" בזהב, היחיד במסך, ו"הצטרף עם קוד" בצפחה, מוטה איתו (D130).',
    '<b>"חדרים שהייתי בהם" [R64]</b> הוא אותו בלוק כמו ב"הצטרף עם קוד" (<bdi dir="ltr">VisitedRooms.tsx</bdi>): שורות של 60, אווטאר 36, סימן ומילה, ו"כנס". בלשונית הוא מציג רק חדרים שאפשר להיכנס אליהם עכשיו, עד שלושה. "הצג הכל (7)" פותח את כולם, גם את הסגורים.',
    'חדר שמופיע בבלוק לא מופיע שוב ברשימה הציבורית.',
    '<b>הרשימה הציבורית:</b> חיפוש, צ\'יפים לסוג המשחק, ושני מתגים כבויים ([R61]). כרטיסים של שלוש שורות, 120dp ([R57]). השולחן הקטן בכרטיס הוא שולחן החדר במבט מלמעלה: מושב תפוס מלא, ומושב פנוי בקו.',
    'הכל נגלל יחד, ו"משיכה לרענון" מרעננת גם את הבלוק וגם את הרשימה.',
  ],
});

const tabScrolled = board({
  title: 'Rooms · Tab, scrolled', he: 'הרשימה אחרי גלילה: ממתינים, במשחק, מלא, ולא עומד בשער', phase: 'b',
  body: `<div class="body b5" style="top:-64px">${card(ROOMS.zoe)}${card(ROOMS.nico)}${card(ROOMS.kofi)}${card(ROOMS.nina)}${card(ROOMS.aiko)}
    <span class="cap c" style="margin-top:4px">זה הכל. חדר מופיע כאן כשבעל החדר בפנים, והחדר פתוח לציבור.</span></div>
    <span class="pill p5n" data-m="new">${ai('up', 14)}${L(3)} חדרים חדשים</span>${nav5(1)}`,
  notes: [
    '<b>המיון קבוע [R22]:</b> "שיחקתם יחד", ממתינים (לפי קרבת הדירוג), במשחק, מלא, ובסוף מי שאני לא עומד בשער שלו.',
    '<b>מלא</b> ו<b>לא עומד בשער</b>: מעומעמים, בלי "הצטרף". בשער: מנעול והסיבה בצהוב ([R12]). הקשה פותחת את ההסבר (הלוח "Not eligible").',
    `<b>"${L(3)} חדרים חדשים"</b>: הרענון האוטומטי (כל 10 שניות) מעדכן כרטיסים במקומם, וחדר חדש מחכה מאחורי הגלולה, כדי שהרשימה לא תקפוץ מתחת לאצבע ([R23]). הקשה עליה עולה לראש ומראה אותם.`,
    '20 חדרים בכל טעינה, והבאים בגלילה.',
  ],
});

const tabSearch = board({
  title: 'Rooms · Search', he: 'חיפוש לפי שם בעל החדר, משני תווים', phase: 'b',
  body: `${top()}<div class="body b5">${pair}${publicTitle}${search('Ni')}${chips()}${card(ROOMS.nico)}${card(ROOMS.nina)}<span class="cap c">${L(2)} חדרים פעילים של שחקנים שהשם שלהם מתחיל ב־${L('Ni')}</span></div>${nav5(1)}`,
  notes: [
    '<b>בזמן חיפוש "חדרים שהייתי בהם" מתקפל</b>, ונשארות רק התוצאות. כשהשדה מתרוקן הוא חוזר. (החלטה של העיצוב, 29.11.2026.)',
    'החיפוש מחזיר רק חדרים פעילים, ולכן לא מגלה חדר פרטי או סגור. הצ\'יפים והמתגים חלים גם על התוצאות.',
    'קוד בשדה (למשל <bdi dir="ltr">k7m4qx</bdi>) מציע "הצטרף עם הקוד" מעל התוצאות. 6 ספרות לא מציעות כלום. בלוח "מצבים קטנים".',
  ],
});

const notEligibleSheet = `<div class="scrim"></div><div class="sheet s5" data-m="sheet"><div class="handle"></div>
  <div class="sh-h">${avCard('cat')}<span class="col f1 g4"><b class="sht">החדר של ${L('Aiko_M')}</b><span class="cap">אפשר להיכנס מהרשימה רק דרך השער</span></span><span class="ib plain">${ic('close', 22)}</span></div>
  <div class="col g8" style="margin-top:10px">
    <div class="mini" style="background:var(--surface2)"><span class="cir w">${ic('lock', 14)}</span><span class="mt"><b>מהיר: דרוש ${L('1400+')}</b><span>הדירוג שלך ${L(1342)} · חסרות ${L(58)} נקודות</span></span></div>
    <div class="mini" style="background:var(--surface2)"><span class="cir s">${ic('check', 14)}</span><span class="mt"><b>רגיל: עד ${L(1300)}</b><span>הדירוג שלך ${L(1287)}</span></span></div>
    <span class="cap" style="margin:2px 2px 0">השער חל רק על כניסה מהרשימה. עם קוד מבעל החדר נכנסים תמיד.</span>
  </div>
  <div class="rowx g12" style="margin-top:16px">${btn('gold h48 fill', 'הבנתי', '', 'flex:.8 1 0')}${btn('slate skew h48 fill', 'הצטרף עם קוד', '', 'flex:1.2 1 0')}</div></div>`;
const tabNotEligible = board({
  title: 'Rooms · Not eligible', he: 'הקשה על חדר שאני לא עומד בשער שלו', phase: 'b',
  body: `<div class="body b5" style="top:-64px">${card(ROOMS.zoe)}${card(ROOMS.nico)}${card(ROOMS.kofi)}${card(ROOMS.nina)}${card(ROOMS.aiko)}</div>${nav5(1)}${notEligibleSheet}`,
  notes: [
    '<b>[R12]</b> חלון תחתון (<bdi dir="ltr">ui/Sheet</bdi>): כל קטגוריה מוגבלת בשורה משלה, עם מנעול או ✓, כלומר צורה ולא רק צבע. מה נדרש, מה יש לי, וכמה חסר.',
    'אין "בקש להצטרף". הדרך האחרת היא קוד מבעל החדר, ולכן "הצטרף עם קוד" ליד "הבנתי".',
    `כשחסרות כמה קטגוריות, הכרטיס ברשימה מציג את הראשונה ו"ועוד ${L(1)}".`,
  ],
});

const tabEmpty = board({
  title: 'Rooms · Empty', he: 'אין חדרים פתוחים, ואף חדר שהייתי בו לא פתוח', phase: 'b',
  body: `${top()}<div class="body b5">${pair}${visitedClosed(5)}${publicTitle}${search()}${chips()}
    <div class="state" style="margin-top:14px" data-m="empty"><span class="cir xl">${ai('door', 34)}</span><h3>אין חדרים פתוחים כרגע.</h3><p>חדר מופיע כאן כשבעל החדר בפנים, והחדר פתוח לציבור.</p></div>
    <div class="col g8" style="margin-top:4px">${btn('slate', 'פתח את החדר שלך לציבור', ai('globe', 18))}${btn('ghost', 'שחק מדורג', ic('trophy', 18), 'color:var(--text)')}</div></div>${nav5(1)}`,
  extra: `<h4>מתחת לסף (רמה ${L(3)}): הפעולה הראשונה נעולה</h4>
    ${btn('off', 'נפתח ברמה 3', ic('lock', 18))}<span class="cap c">${L('420 / 600 XP')} · אם חסר רק מייל מאומת: "אמת את המייל כדי לפתוח לציבור"</span>
    <h4>הסינון ריקן את הרשימה</h4>${mini('filter', '', 'אין חדרים שמתאימים לסינון', `${L(4)} חדרים פתוחים בלי הסינון`, '')}<span class="link" style="align-self:flex-start;font-size:14px;margin:-6px 0 0">נקה סינון</span>`,
  notes: [
    '<b>[R24]</b> בלי חדרים מדומים ובלי בוטים. שתי פעולות, כדי שלא להשאיר את השחקן בלי מה לעשות.',
    '<b>שתיהן לא בזהב:</b> הזהב של המסך כבר שייך ל"כנס לחדר". "פתח את החדר שלך לציבור" נכנס לחדר ופותח את הגדרות החדר על "ציבורי".',
    '<b>"חדרים שהייתי בהם" כשאף אחד מהם לא פתוח:</b> שורה אחת של 48 (8.8), כדי שחדרים סגורים לא ידחקו את הרשימה.',
    'החיפוש והצ\'יפים נשארים במקומם, כדי שהמסך לא יקפוץ כשנפתח חדר ראשון.',
  ],
});

// ---------- room settings, stage 20 (RoomSettingsScreen.tsx + the rows of phase B) ----------
const sw = (on) => `<span class="sw5${on ? ' on' : ''}"><i></i></span>`;
const navRow = ({ icon, t, hint = '', val = '', div = true, dis = false }) =>
  `<div class="r5${div ? ' dv' : ''}${dis ? ' dis' : ''}">${icon}<span class="tx"><b>${t}</b>${hint ? `<span>${hint}</span>` : ''}</span>${val ? `<span class="val">${val}</span>` : ''}${ic('fwd', 20, 'color:var(--iconFaint)')}</div>`;
const segVis = (pub, locked = false) =>
  `<div class="seg"><span class="${pub ? '' : 'on'}">${ic('lock', 16)}פרטי</span><span class="${pub ? 'on' : locked ? 'lk' : ''}">${locked ? ic('lock', 16) : ai('globe', 16)}ציבורי</span></div>`;
const settingsBody = (pub = true) => `${hdr({ title: 'הגדרות החדר', sub: `החדר של ${L('MosheG')}` })}<div class="body b5s">
  <section class="card k5" data-m="who">
    <div class="kh">מי יכול להיכנס</div>${segVis(pub)}
    <span class="cap" style="margin:8px 2px 2px">${pub ? 'מופיע בלשונית "חדרים". מי שעומד בשער נכנס בלי קוד.' : 'רק מי שיש לו את הקוד או את הקישור.'}</span>
    ${navRow({ icon: ic('filter', 22), t: 'שער הדירוג', hint: 'חל על מי שמצטרף מהרשימה', val: `מהיר ${L('1100–1400')}`, dis: !pub })}
    ${navRow({ icon: ai('globe', 22), t: 'שפת החדר', val: `עברית · ${L('HE')}` })}
  </section>
  <section class="card k5"><div class="r5">${ai('doorClosed', 22)}<span class="tx"><b>נעל את החדר</b><span>אף אחד חדש לא נכנס, עד שתפתח או עד שהחדר נסגר</span></span>${sw(false)}</div></section>
  <section class="card k5">
    ${navRow({ icon: ic('reactions', 22), t: 'סגנון החדר', val: 'בשביל הכיף', div: false })}
    <div class="r5 dv">${ic('refresh', 22)}<span class="tx"><span class="rowx g8"><b>קוד החדר</b><bdi dir="ltr" class="num" style="font-size:22px;color:var(--text);padding-top:3px">${CODE}</bdi></span><span>נשארו ${L(3)} החלפות ב־${L(30)} הימים הקרובים</span></span><span class="link" style="font-size:14px;flex:none">החלף קוד</span></div>
    ${navRow({ icon: ic('block', 22), t: 'חסומים', hint: 'וגם מי שהוצא מהחדר לזמן קצוב', val: L(3) })}
  </section></div>`;
export const settings20 = board({
  title: 'Room settings · Stage 20', he: 'הגדרות החדר כמו שהן באפליקציה, עם השורות של החדר הציבורי', phase: 'b',
  body: settingsBody(true),
  extra: `<h4>מתחת לסף: "ציבורי" נעול ([R2])</h4>${segVis(false, true)}
    <div class="mini" style="background:var(--surface2)"><span class="cir w">${ic('lock', 14)}</span><span class="mt"><b>"ציבורי" נפתח ברמה ${L(3)}</b><span>${L('420 / 600 XP')} · עוד ${L(180)}</span></span><span class="link" style="flex:none;font-size:13px">איך צוברים?</span></div>
    <h4>חסר רק מייל מאומת ([R13])</h4>${mini('mail', 'w', 'כדי לפתוח לציבור צריך לאמת את המייל.', '', '')}<span class="link" style="align-self:flex-start;font-size:14px;margin:-6px 0 0">אמת עכשיו</span>
    <h4>פרטי: השער מעומעם, ונשמר</h4><div class="card k5" style="padding-top:4px">${navRow({ icon: ic('filter', 22), t: 'שער הדירוג', hint: 'חל רק כשהחדר ציבורי', val: `מהיר ${L('1100–1400')}`, div: false, dis: true })}</div>`,
  notes: [
    '<b>המסך הקיים</b> (<bdi dir="ltr">app/room/settings.tsx</bdi>, שלב 18): כרטיסים מקובצים, שורות של 64, מתג ושורות עם חץ. שלב 20 מוסיף כרטיס אחד בראש: "מי יכול להיכנס", עם "שער הדירוג" ו"שפת החדר" בתוכו.',
    'פרטי / ציבורי: מנעול / גלובוס, תמיד עם מילה. המעבר ל"ציבורי" נשמר מיד, כמו הנעילה.',
    '<b>שפת החדר [R25]</b>: נקבעת לבד משפת האפליקציה של בעל החדר, ואפשר לשנות כאן (חלון עם 19 השפות).',
    '"קול בחדר" (שלב ג1) עוד לא כאן.',
  ],
});

// ---------- the rating gate ([R10] [R58]): one row per game type, four options, two steppers ----------
const stepper = (v, err) =>
  `<div class="step" dir="ltr"${err ? ' style="color:var(--danger)"' : ''}><span>${ic('minus', 16)}</span>${N(v, 28, err ? 'var(--danger)' : '')}<span>${ic('plus', 16)}</span></div>`;
const gateOpen = (err = false) => `<section class="card k5 gk" data-m="gate-open"${err ? ' style="border-color:var(--danger)"' : ''}>
  <div class="rowx g8"><b style="font:700 16px/19px var(--ui)">מהיר</b><span class="cap">שלך ${L(1342)}</span><span class="tag gold" style="margin-inline-start:auto">${L(err ? '1500–1400' : '1100–1400')}</span>${ai('up', 18, 'color:var(--iconFaint)')}</div>
  <div class="seg s"><span>ללא הגבלה</span><span>מינימום</span><span>מקסימום</span><span class="on">טווח</span></div>
  <div class="rowx" dir="ltr" style="justify-content:space-between" data-m="steppers">
    <span class="col g4" style="align-items:center"><span class="cap">מינימום</span>${stepper(err ? 1500 : 1100, err)}</span>
    <span class="num" style="font-size:24px;color:var(--iconFaint);padding-top:18px">–</span>
    <span class="col g4" style="align-items:center"><span class="cap">מקסימום</span>${stepper(1400)}</span></div>
  ${err ? `<span class="cap" style="color:var(--danger)">המינימום גבוה מהמקסימום.</span>` : `<div class="rowx g6" style="flex-wrap:wrap"><span class="chip xs">${lg('silver')} ומעלה</span><span class="chip xs">${lg('gold')} ומעלה</span><span class="chip xs">${lg('diamond')} ומעלה</span><span class="chip xs">קרוב אליי ${L('±150')}</span></div>`}
</section>`;
const gateRow = (name, mine, summary, on) =>
  `<section class="card k5 rowx g8" style="min-height:56px"><b style="font:700 16px/19px var(--ui)">${name}</b><span class="cap">שלך ${L(mine)}</span><span class="tag${on ? ' gold' : ''}" style="margin-inline-start:auto">${summary}</span>${ic('down', 18, 'color:var(--iconFaint)')}</section>`;
export const gate20 = board({
  title: 'Rating gate', he: 'שער הדירוג: שורה לכל סוג משחק · מינימום משמאל ומקסימום מימין, גם בעברית', phase: 'b',
  body: `${hdr({ title: 'שער הדירוג', sub: `החדר של ${L('MosheG')}` })}<div class="body b5s" style="gap:10px">
    <div class="strip" style="align-items:flex-start;font-weight:400"><span class="cir">${ai('globe', 14)}</span><span style="font:400 13px/18px var(--ui);color:var(--muted)">השער חל על מי שמצטרף מהרשימה. מי שיש לו קוד או קישור נכנס תמיד.</span></div>
    ${gateOpen()}${gateRow('רגיל', 1287, `עד ${L(1400)}`, true)}${gateRow('קשה', 1198, 'ללא הגבלה', false)}
    <section class="card k5"><div class="r5" style="min-height:60px"><span class="tx"><b>רק שחקנים עם דירוג קבוע</b><span>בלי מי ששיחק פחות מ־${L(10)} משחקים מדורגים</span></span>${sw(false)}</div></section>
    <span class="cap">ברשימה: <b style="color:var(--text);font-weight:500">מהיר ${L('1100–1400')} · רגיל עד ${L(1400)}</b></span>
  </div><div style="position:absolute;left:16px;right:16px;bottom:28px" data-m="save">${btn('gold', 'שמור')}</div>`,
  extra: `<h4>שגיאת טווח: "שמור" כבוי עד שמתקנים</h4>${gateOpen(true)}`,
  notes: [
    '<b>[R10]</b> שלוש שורות (מהיר, רגיל, קשה), ורק אחת פתוחה בכל רגע. בה: ארבע אפשרויות, ושני מונים בקפיצות של 50, בין 800 ל־2400. ברירת המחדל: "ללא הגבלה" בכולן. בין השורות: "וגם".',
    '<b>[R58] מינימום משמאל ומקסימום מימין, גם בעברית</b>: כמו הטווח הכתוב (<bdi dir="ltr">1100–1400</bdi>) וכמו הלוח. השורה של המונים היא <bdi dir="ltr">LTR</bdi>, וכל מספר עטוף בבידוד.',
    'קיצורים: ליגות (המשושה וצבע הליגה, ועוד המילה), ו"קרוב אליי" שממלא טווח פעם אחת.',
    '<b>"שמור"</b> בתחתית, ולא שמירה מיידית כמו בשאר ההגדרות: מונה משתנה כמה פעמים עד שמגיעים למספר, והשער נשמר פעם אחת. יציאה עם שינוי שלא נשמר שואלת "לשמור?".',
  ],
});

// ---------- small states, and the card's anatomy ----------
const skCard = `<div class="tcard c5"><div class="l1"><i class="sk" style="width:44px;height:44px;border-radius:14px"></i><span class="t"><i class="sk" style="width:130px;height:16px"></i><i class="sk" style="width:170px;height:12px"></i></span><i class="sk" style="width:64px;height:40px;border-radius:20px"></i></div><div class="l2"><i class="sk" style="width:90px;height:24px"></i></div><div class="l3"><i class="sk" style="width:150px;height:14px"></i></div></div>`;
const stateView = (icon, tone, t, p, code, action) =>
  `<div class="sv5"><span class="cir l ${tone}" style="width:56px;height:56px">${icon}</span><b>${t}</b>${p ? `<span class="cap c">${p}</span>` : ''}${code ? `<span class="code5"><i></i>${code}</span>` : ''}${action || ''}</div>`;
const cell = (h, inner, w = '') => `<div class="col g8"${w ? ` style="${w}"` : ''}><h4 class="h5">${h}</h4>${inner}</div>`;
export const smallStates = figure({
  title: 'Rooms · Card and small states', he: 'מבנה הכרטיס, ומה שמתחלף באותו מקום', phase: 'b', wide: true,
  body: `<div class="gg5">
    ${cell('מבנה הכרטיס ([R57], סעיף 10.3)', `${card({ ...ROOMS.zoe }, { pins: true })}
      <ol class="ol5"><li>בעל החדר: אווטאר 44 והכותרת. שמות האורחים לא מוצגים.</li><li>דגל, ליגה, הדירוג שלו בסוג המשחק של החדר, והסוג.</li><li>סגנון החדר, אם נבחר.</li><li>השולחן הקטן ו־${L('1/4')}: צורות המושבים, מלאות ובקו.</li><li>מצב: סימן ומילה. ממתינים · במשחק · מלא.</li><li>השער בשורה אחת. בלי הגבלה: "פתוח לכולם".</li><li>שפת החדר כקוד קצר.</li><li>"הצטרף": גלולה כמו "כנס" בשורת "חדרים שהייתי בהם".</li></ol>`)}
    ${cell('ארבעת המצבים של כרטיס', `${card(ROOMS.lior)}${card(ROOMS.kofi)}${card(ROOMS.nina)}${card(ROOMS.aiko)}`)}
    ${cell('טעינה: שלד, בגובה הכרטיס', `${skCard}${skCard}`)}
    ${cell('שגיאה ובלי חיבור (<bdi dir="ltr">StateView</bdi>)', `${stateView(ic('alert', 24), 'd', 'לא הצלחנו לטעון את החדרים', '', '', btn('slate h40', 'נסה שוב', ic('refresh', 16)))}
      ${stateView(ic('wifiOff', 24), 'd', 'אין חיבור לשרת', 'חדרים זמינים כשיש חיבור.', 'network', '')}`)}
    ${cell('קוד בשדה החיפוש', `<div class="inp foc">${ic('search', 18)}<bdi dir="ltr" style="color:var(--text)">k7m4qx</bdi></div>
      <div class="mini" style="border-color:var(--accent)"><span class="cir w">${ai('door', 14)}</span><span class="mt"><b>הצטרף עם הקוד ${L(CODE)}</b><span>כניסה בקוד, בלי שער</span></span>${ic('fwd', 18, 'color:var(--iconFaint)')}</div>
      ${mini('search', '', `אין חדר פעיל של "${L('k7m4qx')}"`, 'חדרים פרטיים וסגורים לא מופיעים בחיפוש.')}`)}
    ${cell('סירוב בהקשה על "הצטרף" (8.6), כ־Toast', `<div class="toast st err">${ic('lock', 16)}<span class="f1">כדי להצטרף מהרשימה צריך רמה ${L(2)}.</span></div>
      <div class="toast st err">${ic('clock', 16)}<span class="f1">החשבון חדש מדי. נסה שוב מחר.</span></div>
      <div class="toast st warn">${ic('mail', 16)}<span class="f1">כדי להיכנס לחדר ציבורי צריך לאמת את המייל.</span><span class="link" style="font-size:13px">אמת עכשיו</span></div>
      <div class="toast st err">${ic('block', 16)}<span class="f1">אי אפשר להצטרף לחדרים ציבוריים כרגע.</span></div>
      <div class="toast st">${ai('users', 16)}<span class="f1">החדר מלא (${L(4)} מתוך ${L(4)}).</span></div>
      <div class="toast st">${ai('globe', 16)}<span class="f1">חדרים ציבוריים לא זמינים כרגע.</span></div>`)}
    ${cell('"חדרים שהייתי בהם" בלשונית', `${visitedBlock([VISITED_OPEN[0]], 1)}<span class="cap">חדר אחד שאפשר להיכנס אליו: שורה אחת, בלי "הצג הכל".</span>${visitedClosed(5)}<span class="cap">אף חדר לא פתוח: שורה אחת של 48. בלי חדרים בכלל: הבלוק לא מוצג, גם לא הכותרת.</span>`)}
  </div>`,
  notes: [
    'הכרטיס בגובה 120. קורא המסך קורא אותו כמשפט אחד: "החדר של Zoe.Q, מהיר, 1 מתוך 4, ממתינים, דרוש מהיר 1100 עד 1400, כפתור הצטרף".',
    '<b>[R50]</b> בלי קול בחדר ציבורי, ולכן בכרטיס אין סימן קול.',
    'כל מספר, טווח וקוד בתוך עברית עטוף בבידוד (<bdi dir="ltr">ltr()</bdi>). צורה ולא רק צבע: סימן ומילה לכל מצב, מנעול לשער.',
    'אין כאן אנימציה חוץ מהשלד, שעוצר בהפחתת תנועה, כמו <bdi dir="ltr">Skeleton</bdi> באפליקציה.',
  ],
});

const strip = (label, html) => `<div class="col g6 nf5"><b style="font:500 13px/16px var(--ui)">${label}</b>${html}<span class="cap" data-fitnote></span></div>`;
export const navFig = figure({
  title: 'Bottom nav · Five tabs at 360', he: 'הניווט התחתון עם "חדרים" במקום השני ([R19], סעיף 10.1)', phase: 'b', wide: true,
  body: `<div style="display:grid;grid-template-columns:360px 360px;gap:18px 22px">
    ${strip('עברית: "מובילים"', nav5(1, { st: true }))}
    ${strip('עברית: התווית המלאה, לא בשימוש', nav5(1, { lang: 'heFull', st: true }))}
    ${strip('English', nav5(1, { lang: 'en', st: true }))}
    ${strip('Русский (שפה ארוכה)', nav5(1, { lang: 'ru', st: true }))}
    ${strip('Tiếng Việt (שפה ארוכה)', nav5(1, { lang: 'vi', st: true }))}
    ${strip('המתג <bdi dir="ltr">rooms.public</bdi> כבוי: ארבע, כמו היום', nav5(0, { four: true, lang: 'heFull', st: true }))}
  </div>`,
  notes: [
    '<b>כמו <bdi dir="ltr">BottomNav.tsx</bdi>:</b> גובה 84 (64 ועוד אזור הבטוח), גלולה של 56×32 מאחורי האייקון הפעיל, ותווית מודגשת. חמש לשוניות ב־360: כ־69dp לכל אחת. הסדר: בית · <b>חדרים</b> · מובילים · היסטוריה · הישגים. האייקון: הדלת של <bdi dir="ltr">Icon.tsx</bdi>.',
    'תווית רחבה מדי מתכווצת עד 70% (<bdi dir="ltr">NAV_LABEL_FIT</bdi>). מתחת ל־85%: תווית קצרה בשפה הזו (D124), כמו "מובילים" בעברית. השורה מתחת לכל פס נמדדת בדף, בגופן שמותקן במחשב (Rubik אם יש), ולכן היא הערכה בלבד: הבדיקה <bdi dir="ltr">bottomNavFit</bdi> היא הקובעת.',
    'כשהמתג כבוי (ברירת המחדל בייצור), הלשונית לא מוצגת והניווט נשאר כמו היום, עם "טבלת מובילים" המלאה.',
  ],
});

// The auto-fit of the nav labels (NAV_LABEL_FIT: down to 70%), and a note under each strip: which labels shrank, by how much.
export const fitJs = `
(function(){
  Array.prototype.forEach.call(document.querySelectorAll('nav.n5'),function(nav){
    var notes=[];
    Array.prototype.forEach.call(nav.querySelectorAll('[data-fit]'),function(l){
      var base=13,s=base,box=l.parentNode.getBoundingClientRect().width-4;
      l.style.fontSize=s+'px';
      while(l.scrollWidth>box&&s>base*0.7){s-=0.1;l.style.fontSize=s+'px'}
      var pct=Math.round(s/base*100);
      if(pct<100)notes.push(l.textContent+' '+pct+'%'+(pct<85?' (קצר מדי: צריך תווית קצרה)':'')+(l.scrollWidth>box?' (נחתך)':''));
    });
    var n=nav.parentNode.querySelector('[data-fitnote]');
    if(n)n.textContent=notes.length?'מתכווץ: '+notes.join(' · '):'כל התוויות ב־13, בלי כיווץ';
  });
})();`;

export const css5 = `
/* ---------- stage 20 boards (frames5.mjs): the app as built on 29.11.2026 ---------- */
.a5c{flex:none;display:block;width:44px;height:44px;padding:2px;border:2px solid var(--border);border-radius:14px}
.a5c>svg,.a5l>svg{display:block;border-radius:10px}
.a5l{flex:none;display:block;width:36px;height:36px;border-radius:10px;overflow:hidden}
.me5 .a5c{border-color:var(--p1)}
.hdr-t>span .ic{color:var(--iconFaint)}
.b5{top:112px;gap:12px}
.b5s{top:108px;gap:12px}
.c5{height:120px;padding:10px 12px;display:flex;flex-direction:column;gap:8px;flex:none}
.c5 .l1{display:flex;align-items:center;gap:10px;height:44px}
.c5 .l1 .t{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.c5 .l1 .t b{font:700 16px/19px var(--ui);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.c5 .l1 .m{display:flex;align-items:center;gap:6px;font:400 12.5px/15px var(--ui);color:var(--muted);white-space:nowrap}
.c5 .l2{display:flex;align-items:center;gap:8px;height:24px}
.c5 .l2>.num{font-size:18px;color:var(--text);padding-top:2px}
.c5 .l3{display:flex;align-items:center;gap:6px;height:16px;font:400 12.5px/16px var(--ui);color:var(--muted);white-space:nowrap}
.c5 .l3 .lang{margin-inline-start:auto;height:18px;padding:0 6px;display:inline-flex;align-items:center;border-radius:5px;border:1px solid var(--border);font:600 11px/1 var(--ui);letter-spacing:.04em;color:var(--muted)}
.c5.dim{border-style:dashed}
.c5.dim .l1>.a5c,.c5.dim .l1 .t,.c5.dim .l2{opacity:.5}
.mtab{flex:none;display:block;margin:-4px 0}
.g5{display:inline-flex;align-items:center;gap:4px}
.g5.lock{color:var(--accent)}
.tl{overflow:hidden;text-overflow:ellipsis}
.s5{display:inline-flex;align-items:center;gap:4px;font:500 12.5px/15px var(--ui);color:var(--muted)}
.s5.ok{color:var(--success)}
.d5{flex:none;display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--success)}
.d5.o{background:none;border:2px solid var(--muted)}
.p5{position:relative;flex:none;height:40px;padding:0 16px;display:inline-flex;align-items:center;border-radius:999px;border:1px solid var(--border);background:var(--surface);font:500 14px/1 var(--ui);color:var(--text)}
.p5::after{content:"";position:absolute;inset:-2px 0}
.lk5{flex:none;width:44px;height:44px;display:flex;align-items:center;justify-content:center;color:var(--accent)}
.vb5{display:flex;flex-direction:column}
.vh5,.vc5{display:flex;align-items:center;justify-content:space-between;font:500 13px/16px var(--ui);color:var(--muted)}
.vh5{height:28px}
.vh5 .all,.vc5 .all{color:var(--accent);padding:14px 6px;margin:-14px -6px}
.vc5{height:48px;gap:10px;padding:0 12px;border-radius:14px;background:var(--surface);border:1px solid var(--border);color:var(--text);font-weight:400;font-size:14px}
.v5{height:60px;display:flex;align-items:center;gap:10px}
.v5 .vt{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.v5 .vt b{font:500 16px/18px var(--ui);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vs5{display:flex;align-items:center;gap:4px;font:400 13px/16px var(--ui);color:var(--muted);white-space:nowrap}
.vs5.ok{color:var(--success)}
.vs5 .n{color:var(--muted);display:inline-flex;gap:4px;align-items:center}
.vs5 .num{font-size:16px;color:var(--muted);padding-top:2px}
.v5 .mb{width:44px;margin-inline-start:-6px}
.cb5{flex:none;display:inline-block;width:14px;height:14px;border-radius:4px;border:1.5px solid currentColor}
.p5n{position:absolute;top:44px;left:50%;transform:translateX(-50%);z-index:3;box-shadow:0 4px 12px rgba(0,0,0,.5)}
.n5>span>.lb5{display:block;max-width:100%;overflow:hidden;white-space:nowrap}
.sheet.s5 .sht{font:700 18px/23px var(--ui)}
.k5{padding:4px 12px}
.k5.gk{padding:12px;display:flex;flex-direction:column;gap:10px}
.k5 .kh{font:500 13px/16px var(--ui);color:var(--muted);padding:10px 2px 8px}
.r5{min-height:64px;padding:10px 0;display:flex;align-items:center;gap:12px}
.r5.dv{border-top:1px solid var(--border)}
.r5>.ic{color:var(--muted)}
.r5 .tx{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:4px}
.r5 .tx b{font:500 16px/18px var(--ui)}
.r5 .tx>span:not(.rowx){font:400 13px/16px var(--ui);color:var(--muted)}
.r5 .val{flex:none;max-width:45%;font:500 13px/16px var(--ui);color:var(--muted);white-space:nowrap}
.r5.dis{opacity:.45}
.sw5{flex:none;width:44px;height:26px;padding:2px;border-radius:13px;border:1px solid var(--muted);background:var(--surface2);display:flex;justify-content:flex-start;align-items:center}
.sw5>i{width:20px;height:20px;border-radius:50%;background:var(--muted)}
.sw5.on{background:var(--accent);border-color:var(--accent);justify-content:flex-end}
.sw5.on>i{background:var(--onAccent)}
.gg5{display:grid;grid-template-columns:1fr 1fr;gap:18px 20px;align-items:start}
.gg5 .c5,.gg5 .vb5,.gg5 .vc5,.gg5 .sv5,.gg5 .toast,.gg5 .mini,.gg5 .inp{width:328px}
.h5{font:500 12.5px/16px var(--ui);color:var(--muted)}
.ol5{margin:0;padding:0 18px 0 0;color:var(--muted);font:400 12.5px/18px var(--ui)}
.sv5{padding:16px;display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;border:1px solid var(--border);border-radius:14px}
.sv5>b{font:700 16px/20px var(--ui)}
.code5{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:999px;border:1px solid var(--border);background:var(--surface);font:500 12px/1 var(--ui);color:var(--muted);direction:ltr}
.code5>i{width:6px;height:6px;border-radius:50%;background:var(--danger)}
`;

export const sec4 = {
  id: 'tab',
  h: 'הלשונית "חדרים" (רוענן ב־29.11.2026)',
  intro:
    'הלשונית כמו שהיא תיראה באפליקציה של היום: הכרטיסים והכפתורים של עיצוב C, השורות של "חדרים שהייתי בהם" כמו שנבנו, הניווט של BottomNav, האווטרים האמיתיים, והשולחן של מסך החדר כשולחן קטן בכל כרטיס. בראש הלשונית: "חדרים שהייתי בהם" [R64]. לפי ההחלטה של 28.11.2026 ([R49] עודכן) החדרים הציבוריים נבנים עכשיו, עם המתג rooms.public: כבוי כברירת מחדל, דולק ב־staging. בסוף: הגדרות החדר ושער הדירוג, מהחלק "הגדרות ושער".',
  boards: [tabMain, tabScrolled, tabSearch, tabNotEligible, tabEmpty, smallStates, navFig, settings20, gate20],
};
