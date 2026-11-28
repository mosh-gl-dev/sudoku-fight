// Generator for docs/design/rooms/lounge/room-lounge-final.html (the final room design: "the game table").
// The approved room screen (spec 05-ROOMS-SPEC 17.5, R70-R75). Frames 1-7 and the first small-states panel are the board that was
// approved on 26.11.2026; frames 8-19 and the second panel were added for spec 0.4 (the states 17.5 described in words, the
// owner's room settings of phase A1 with the "חסומים" list, and a short screen).
// URL flags: ?rm (no motion) · ?only=8,9,s2 (only these frames; s1/s2 are the small-states panels) · ?measure (sizes as JSON).
// Run from the repo root:  npx tsx docs/design/rooms/lounge/src/gen-final.mjs
// It reads the real avatars from packages/avatars and writes one self-contained HTML file.
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../../..');
const imp = (p) => import(pathToFileURL(resolve(ROOT, p)).href);
const { renderAvatar } = await imp('packages/avatars/src/render.ts');
const { avatarById } = await imp('packages/avatars/src/catalog/index.ts');
const { motionCss } = await imp('packages/avatars/src/motion.ts');

// ---------- primitives ----------
const L = (s) => `<bdi dir="ltr">${s}</bdi>`;
const ICONS = {
  exit: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  micoff: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 3l16 18"/>',
  head: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  flag: '<path d="M5 21V4M5 4h12l-2.5 4 2.5 4H5"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  userx: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 8l5 5M22 8l-5 5"/>',
  voloff: '<path d="M11 5L6 9H3v6h3l5 4zM16 9l5 6M21 9l-5 6"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  // added for the 0.4 states: a closed door (locked room; a different shape from the "private" lock), back, alert
  doorc: '<path d="M3 21h18"/><path d="M6 21V3h12v18"/><path d="M14.5 12.5h.01"/>',
  back: '<path d="M9 5l7 7-7 7"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>',
};
const ic = (n, s = 20) => `<svg class="ic" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true">${ICONS[n]}</svg>`;
const more = (s = 18) =>
  `<svg class="more" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>`;
const crown = (s = 14) =>
  `<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true" fill="currentColor"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/></svg>`;
const playIc = `<svg class="flip" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg>`;
// color.players[n].shapePath (docs/design/tokens.json)
const SHAPES = ['M12 4a8 8 0 1 1 0 16a8 8 0 1 1 0-16z', 'M12 4l8 15H4z', 'M5 5h14v14H5z', 'M12 3l9 9-9 9-9-9z'];
const gl = (seat, s = 11) =>
  `<svg class="gl" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true"><path d="${SHAPES[seat]}" fill="var(--p${seat + 1})"/></svg>`;

const PEOPLE = {
  moshe: { name: 'MosheG', avatar: 'noam', rating: 1342 },
  dana: { name: 'Dana', avatar: 'dana', rating: 1190 },
  avi: { name: 'Avi', avatar: 'fox', rating: 1305 },
  noa: { name: 'Noa_B', avatar: 'coffee-cup', rating: 1248 },
  // not in the room: the owner's "חסומים" list and "היו כאן במפגש הזה"
  troll: { name: 'Troll_77', avatar: 'ghost', rating: 1102 },
  rage: { name: 'xX_Rage', avatar: 'punk', rating: 1415 },
  kofi: { name: 'Kofi_A', avatar: 'cactus', rating: 1140 },
  zoe: { name: 'Zoe.Q', avatar: 'owl', rating: 1365 },
  lior: { name: 'Lior.K', avatar: 'panda', rating: 1310 },
};
let uid = 0;
const avatar = (who, expression, size = 64) => {
  const def = avatarById(PEOPLE[who].avatar);
  if (!def) throw new Error('no avatar ' + who);
  return renderAvatar(def, { expression, size, idPrefix: `f${uid++}`, label: false }).replace('class="sfa', 'class="sfa-m-blink sfa');
};

// ---------- a seat at the table ----------
// Seat order is fixed: 0 = me (near side, right), 1 = across from me (far right), 2 = far left, 3 = beside me (near left).
// seat: { who, me, owner, ready, sitout, voice: 'listen'|'mic'|'muted', speaking, ingame, results, away, fromList, picked, still }
//     | { empty: true, pub, locked, inert }   (locked: a closed door, not a button; inert: a bare chair, not a button)
const lit = (s) => !s.empty && !s.ingame && !s.away && !s.results && (s.ready || (s.owner && !s.sitout));
function seat(s, i) {
  const side = i === 0 || i === 3 ? 'near' : 'far';
  if (s.empty && (s.locked || s.inert))
    return `<div class="seat s${i} ${side} empty off" aria-label="${s.locked ? 'מקום פנוי, החדר נעול' : 'מקום פנוי'}">
      <span class="lb"></span>
      <span class="avw"><span class="back"></span><span class="hole">${s.locked ? ic('doorc', 20) : ''}</span></span></div>`;
  if (s.empty)
    return `<button type="button" class="seat s${i} ${side} empty" aria-label="מקום פנוי, הזמן שחקן">
      <span class="lb"><span class="r1"><span class="inv">${s.pub ? 'פתוח לכולם' : 'הזמן'}</span></span></span>
      <span class="avw"><span class="back"></span><span class="hole"><i class="call"></i>${ic('plus', 22)}</span></span></button>`;
  const p = PEOPLE[s.who];
  const expr = s.expr ?? (s.away ? 'sleepy' : s.speaking ? 'laugh' : lit(s) ? 'smile' : 'neutral');
  const vb =
    s.voice === 'mic' ? `<span class="vb" title="מיקרופון פתוח">${ic('mic', 13)}</span>` :
    s.voice === 'listen' ? `<span class="vb" title="מאזין">${ic('head', 13)}</span>` :
    s.voice === 'muted' ? `<span class="vb mu" title="הושתק על ידי בעל החדר">${ic('micoff', 13)}</span>` : '';
  const status = s.away ? `<span class="st">לא בחדר כרגע</span>`
    : s.results ? `<span class="st">בתוצאות</span>`
    : s.ingame ? `<span class="st">במשחק</span>`
    : s.owner ? `<span class="st">${s.sitout ? 'לא משחק הפעם' : 'בעל החדר'}</span>`
    : s.ready ? `<span class="st ok">${ic('check', 12)}מוכן</span>`
    : `<span class="st">לא מוכן</span>`;
  const cls = ['seat', `s${i}`, side, `p${i + 1}`, s.me && 'me', s.speaking && 'spk', s.ingame && 'ing', s.away && 'away', s.picked && 'picked'].filter(Boolean).join(' ');
  const tag = s.me || s.still ? 'div' : 'button type="button"';
  return `<${tag} class="${cls}" aria-label="${p.name}">
    <span class="lb"><span class="r1">${gl(i)}<span class="nm">${L(p.name)}</span>${s.me ? '<span class="metag">אני</span>' : ''}${s.fromList ? `<span class="via" title="נכנס מהרשימה">${ic('globe', 12)}</span>` : ''}${s.me || s.still ? '' : more(16)}</span>
    <span class="r2"><span class="num">${L(p.rating)}</span><i class="dot"></i>${status}</span></span>
    <span class="avw"><span class="back"></span><span class="av">${avatar(s.who, expr)}</span>
      ${s.owner ? `<span class="crown" title="בעל החדר">${crown(14)}</span>` : ''}${vb}${s.speaking ? '<span class="wv"><i></i><i></i><i></i></span>' : ''}</span></${s.me || s.still ? 'div' : 'button'}>`;
}
const lamp = (s, i) => (s.empty || s.ingame ? '' : `<span class="lamp l${i}${lit(s) ? ' on' : ''}">${ic('check', 14)}</span>`);

// ---------- screen parts ----------
const sb = `<div class="sb"><span>9:41</span><i></i></div>`;
const hdr = (owner, sub, isOwner, o = {}) => `<div class="hdr">
  <button class="leave" type="button">${ic('exit', 18)}יציאה</button>
  <div class="tt"><h3>החדר של ${L(owner)}</h3><div class="sub">${sub}</div></div>
  ${isOwner ? `<button class="ib end${o.off ? ' dis' : ''}" type="button" aria-label="הגדרות החדר"${o.off ? ' disabled' : ''}>${ic('gear', 22)}</button>` : '<span class="ib end"></span>'}</div>`;
/** The header of a pushed screen (room settings): back at the start, a centred title, nothing at the end. */
const hdrBack = (title, sub) => `<div class="hdr">
  <button class="ib bk" type="button" aria-label="חזרה לחדר">${ic('back', 22)}</button>
  <div class="tt"><h3>${title}</h3><div class="sub">${sub}</div></div><span class="ib"></span></div>`;
const plate = (o = {}) => `<div class="plate${o.locked ? ' lkd' : ''}">
  <${o.owner ? 'button type="button" data-slop="8"' : 'span'} class="vis${o.pub ? ' pub' : ''}${o.locked ? ' lk' : ''}">${ic(o.locked ? 'doorc' : o.pub ? 'globe' : 'lock', 14)}${o.locked ? 'נעול' : o.pub ? 'ציבורי' : 'פרטי'}</${o.owner ? 'button' : 'span'}>
  ${o.nocode
    ? `<span class="nocode">הקוד מוצג רק למוזמנים</span>`
    : `<span class="cl">קוד</span><bdi dir="ltr" class="code">K7M-4QX</bdi><span class="gap"></span>
  <button class="ib${o.locked ? ' dis' : ''}" type="button" aria-label="העתק קוד"${o.locked ? ' disabled' : ''}>${ic('copy', 20)}</button>
  <button class="ib${o.locked ? ' dis' : ' lit'}" type="button" aria-label="שתף קישור"${o.locked ? ' disabled' : ''}>${ic('share', 20)}</button>`}</div>`;
/**
 * The status strip. It takes the room plate's row (same place, same 48dp) for as long as it shows, so nothing moves.
 * kind: conn (lost connection / server update) · warn (room closes at the end of the game) · err (could not start) · pub (your room is public).
 */
const spin = '<span class="spin"><i></i><i></i><i></i></span>';
const strip = (kind, text, o = {}) => `<div class="plate strip ${kind}" role="status">
  ${kind === 'conn' ? spin : `<span class="sic">${ic(kind === 'warn' ? 'exit' : kind === 'err' ? 'alert' : 'globe', 16)}</span>`}
  <span class="stt">${text}</span>${o.action ? `<button type="button" class="sact">${o.action}</button>` : ''}${o.close ? `<button class="ib sm" type="button" aria-label="סגור">${ic('x', 18)}</button>` : ''}</div>`;
const gameCard = (o = {}) =>
  o.count
    ? `<div class="cd"><small>${o.label}</small><b class="num">${L(o.count)}</b></div>`
    : o.entering
      ? `<div class="gc"><span class="tx ent"><small>נכנסים לחדר…</small></span></div>`
    : o.running
    ? `<div class="gc run"><span class="tx"><small>משחק רץ · ${L(o.players ?? 3)} שחקנים</small><b class="num clock">${L(o.running.replace(':', '<i>:</i>'))}</b></span></div>`
    : o.owner
      ? `<button type="button" class="gc btn"><span class="ti">${ic('grid', 20)}</span><span class="tx"><small>המשחק הבא</small><b>${o.type ?? 'מהיר'}</b></span><span class="tc">${ic('down', 18)}</span></button>`
      : `<div class="gc"><span class="ti">${ic('grid', 20)}</span><span class="tx"><small>המשחק הבא</small><b>${o.type ?? 'מהיר'}</b><small class="who2">בעל החדר בוחר</small></span></div>`;
const scene = (seats, card, cls = '') => {
  const here = seats.filter((s) => !s.empty);
  const all = /\bcount\b/.test(cls) || (here.length >= 2 && here.every(lit));
  return `<div class="scene ${cls}"><span class="pool"></span>
    <div class="table${all ? ' lit' : ''}">${seats.map(lamp).join('')}${card}</div>
    ${seats.map(seat).join('')}</div>`;
};
const wave = `<span class="wv2"><i></i><i></i><i></i><i></i></span>`;
const VOICE = {
  off: `<button class="voice vjoin" type="button">${ic('head', 20)}<b>הצטרף לשיחה</b><small>המיקרופון נשאר סגור</small></button>`,
  hint: `<div class="voice vhint">${wave}<span class="vt"><b>${L('Dana')} ו־${L('Avi')} מדברים</b><small>לא בשיחה כרגע</small></span>
    <button class="vbtn" type="button">${ic('head', 18)}הצטרף</button><button class="ib sm" type="button" aria-label="סגור את הרמז">${ic('x', 18)}</button></div>`,
  listen: `<div class="voice von"><button class="micb" type="button" aria-label="פתח מיקרופון">${ic('micoff', 22)}</button>
    <span class="vt"><b>מאזין</b><small>המיקרופון סגור · הקש כדי לדבר</small></span><button class="vleave" type="button">צא מהשיחה</button></div>`,
  open: `<div class="voice von open"><button class="micb on" type="button" aria-label="סגור מיקרופון">${ic('mic', 22)}</button>
    <span class="vt"><b>המיקרופון פתוח</b><small>${L(4)} בשיחה · הקש כדי להשתיק</small></span><button class="vleave" type="button">צא מהשיחה</button></div>`,
  muted: `<div class="voice von"><span class="micb mu">${ic('micoff', 22)}</span>
    <span class="vt"><b>בעל החדר השתיק אותך</b><small>אפשר להמשיך להאזין</small></span><button class="vleave" type="button">צא מהשיחה</button></div>`,
  pub: `<div class="voice vpub">${ic('micoff', 16)}אין שיחה קולית בחדר ציבורי</div>`,
  none: `<div class="voice vnone"></div>`,
};
const foot = (help, btn) => `<div class="foot"><p class="help">${help}</p>${btn}</div>`;
const gold = (label, icon = '') => `<button class="cta" type="button">${icon}<span>${label}</span></button>`;
const readyOn = (label) => `<button class="cta on" type="button">${ic('check', 20)}<span>${label}</span><small>הקש לביטול</small></button>`;
const disabled = (label) => `<button class="cta off" type="button" disabled>${label}</button>`;
/** A footer with no button at all (the room closes at the end of the game): the helper line keeps the button's place. */
const footNone = (help) => `<div class="foot none"><p class="help">${help}</p></div>`;
const dialogBox = (title, body, btns, cls = '') => `<div class="dialog ${cls}"><b>${title}</b>${body ? `<p>${body}</p>` : ''}<div class="dbtns">${btns}</div></div>`;
const db = (label, cls = '') => `<button type="button" class="db ${cls}">${label}</button>`;
const modal = (title, body, btns) => `<div class="scrim"></div>${dialogBox(title, body, btns, 'float')}`;

const phone = (body, over = '', cls = '') => `<div class="bezel"><div class="phone${cls ? ' ' + cls : ''}" dir="rtl">${sb}${body}${over}</div></div>`;
const frame = (n, title, he, ph, notes = []) =>
  `<figure class="board"><figcaption><span class="vbn">${n}</span><b>${title}</b><span class="he">${he}</span></figcaption>${ph}
   ${notes.length ? `<ul class="notes">${notes.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}</figure>`;

// ---------- the seven frames ----------
const F = [];

F.push(frame('1', 'בעל החדר לבד', 'החדר נפתח עכשיו. אני יושב, ושלושה כיסאות ריקים מחכים.',
  phone(
    hdr('MosheG', `${L(1)} מתוך ${L(4)} בחדר`, true) + plate({ owner: true }) +
    scene([{ who: 'moshe', me: true, owner: true }, { empty: true }, { empty: true }, { empty: true }], gameCard({ owner: true })) +
    VOICE.none +
    foot(`צריך לפחות ${L(2)} שחקנים מוכנים כדי להתחיל`, gold('הזמן חברים', ic('share', 20))),
  ),
  ['כשאני לבד, הכפתור הזהוב הוא <b>"הזמן חברים"</b>. "התחל משחק" תופס את מקומו כשיש עם מי.', 'כיסא ריק הוא כפתור הזמנה. שורת הקול לא מוצגת כשאין עם מי לדבר.']));

F.push(frame('2', 'בעל החדר ושני אורחים', 'Dana מוכנה, Avi עוד לא. הקול אצלי כבוי, והם מדברים.',
  phone(
    hdr('MosheG', `${L(3)} מתוך ${L(4)} בחדר`, true) + plate({ owner: true }) +
    scene([
      { who: 'moshe', me: true, owner: true },
      { who: 'dana', ready: true, voice: 'mic', speaking: true },
      { who: 'avi', voice: 'mic', speaking: true },
      { empty: true },
    ], gameCard({ owner: true })) +
    VOICE.hint +
    foot('מי שלא מוכן מחכה בחדר', gold(`התחל משחק · ${L(2)} שחקנים`, playIc)),
  ),
  ['<b>נורית דולקת על השולחן = משחק במשחק הבא.</b> שתי נוריות דולקות, והכפתור סופר 2.', 'הרמז "מדברים" יושב בשורת הקול עצמה, ואפשר לסגור אותו. הטבעת סביב מי שמדבר נראית גם למי שלא בשיחה.']));

F.push(frame('3', 'חדר מלא, כולם מוכנים', 'רגע לפני ההתחלה. המיקרופון שלי פתוח, ו־Dana מדברת.',
  phone(
    hdr('MosheG', `${L(4)} מתוך ${L(4)} בחדר · מלא`, true) + plate({ owner: true }) +
    scene([
      { who: 'moshe', me: true, owner: true, voice: 'mic' },
      { who: 'dana', ready: true, voice: 'mic', speaking: true },
      { who: 'avi', ready: true, voice: 'listen' },
      { who: 'noa', ready: true, voice: 'mic' },
    ], gameCard({ owner: true })) +
    VOICE.open +
    foot('כולם מוכנים', gold(`התחל משחק · ${L(4)} שחקנים`, playIc)),
  ),
  ['כשכל הנוריות דולקות, שפת השולחן נדלקת בירוק.', 'סימן הקול על האווטאר הוא צורה: אוזנייה (מאזין), מיקרופון (פתוח), מיקרופון מחוק (הושתק).']));

F.push(frame('4', 'אורח', 'אני Dana: תמיד בצבע P1 ובצורה ●, ותמיד בצד שלי של השולחן.',
  phone(
    hdr('MosheG', `${L(3)} מתוך ${L(4)} בחדר`, false) + plate({}) +
    scene([
      { who: 'dana', me: true, voice: 'listen' },
      { who: 'moshe', owner: true, voice: 'mic', speaking: true },
      { who: 'avi', ready: true, voice: 'mic' },
      { empty: true },
    ], gameCard({})) +
    VOICE.listen +
    foot('מחכים לבעל החדר', gold('אני מוכן', ic('check', 20))),
  ),
  ['אין הגדרות, והכרטיס שעל השולחן לא נלחץ: "בעל החדר בוחר".', 'אחרי ההקשה הנורית שלי נדלקת, והכפתור הופך ל<b>"מוכן · הקש לביטול"</b> (בלוח המצבים הקטנים).']));

F.push(frame('5', 'אורח מחכה בזמן משחק', 'נכנסתי באמצע משחק. השלושה משחקים, ואני מחכה ליד השולחן.',
  phone(
    hdr('MosheG', `${L(4)} מתוך ${L(4)} בחדר · מלא`, false) + plate({}) +
    scene([
      { who: 'noa', me: true, expr: 'sleepy' },
      { who: 'moshe', owner: true, ingame: true, expr: 'confused' },
      { who: 'dana', ingame: true, expr: 'neutral' },
      { who: 'avi', ingame: true, expr: 'surprised' },
    ], gameCard({ running: '04:12' }), 'running') +
    VOICE.none +
    foot('המשחק הבא מתחיל אחרי שהמשחק הזה נגמר', gold('מוכן למשחק הבא', ic('check', 20))),
  ),
  ['על השולחן רק שעון ומספר השחקנים. בלי לוח ובלי ניקוד חי (9.5).', 'אין שורת קול: עד שלב ג1ב, מי שמשחק לא בשיחה, ואין כאן ממתין נוסף.']));

const sheetRow = (icon, t, s, cls = '') =>
  `<button class="srow ${cls}" type="button"><span class="si">${ic(icon, 20)}</span><span class="stx"><b>${t}</b><small>${s}</small></span></button>`;
const sheetHead = (who, seatNo, status) => `<div class="who p${seatNo + 1}"><span class="av sm">${avatar(who, 'smile', 44)}</span><span class="stx"><b>${gl(seatNo, 12)}${L(PEOPLE[who].name)}</b>
  <small><span class="num">${L(PEOPLE[who].rating)}</span><i class="dot"></i>${status}</small></span>
  <button class="ib" type="button" aria-label="סגור">${ic('x', 20)}</button></div>`;
const ownerRows = `
  ${sheetRow('voloff', 'השתק אצלי', 'רק אני לא אשמע, עד סוף הביקור')}
  <div class="sep"><span>בעל החדר</span></div>
  ${sheetRow('micoff', 'השתק לכולם', 'סוגר את המיקרופון בחדר, עד שתבטל')}
  ${sheetRow('userx', 'הוצא מהחדר', `בלי חזרה למשך ${L(24)} שעות`)}
  ${sheetRow('ban', 'חסום מהחדר', 'קבוע. מבטלים בהגדרות החדר', 'dg')}
  <div class="sep"><span>בטיחות</span></div>
  ${sheetRow('ban', 'חסום בכל המשחק', 'לא תיפגשו יותר, בשום חדר', 'dg')}
  ${sheetRow('flag', 'דווח', 'נשלח לצוות, בלי שהשחקן יודע')}`;
const guestRows = `
  ${sheetRow('voloff', 'השתק אצלי', 'רק אני לא אשמע, עד סוף הביקור')}
  <div class="sep"><span>בטיחות</span></div>
  ${sheetRow('ban', 'חסום בכל המשחק', 'לא תיפגשו יותר, בשום חדר', 'dg')}
  ${sheetRow('flag', 'דווח', 'נשלח לצוות, בלי שהשחקן יודע')}`;
const okStatus = `<span class="st ok">${ic('check', 12)}מוכן</span>`;
const playerSheet = `<div class="scrim"></div><div class="sheet"><span class="hd"></span>${sheetHead('dana', 1, okStatus)}${ownerRows}</div>`;

F.push(frame('6', 'הקשה על שחקן', 'כל הפעולות על שחקן בחלון אחד, כולל חסימה מהחדר.',
  phone(
    hdr('MosheG', `${L(4)} מתוך ${L(4)} בחדר · מלא`, true) + plate({ owner: true }) +
    scene([
      { who: 'moshe', me: true, owner: true, voice: 'mic' },
      { who: 'dana', ready: true, voice: 'mic', picked: true },
      { who: 'avi', ready: true, voice: 'listen' },
      { who: 'noa', ready: true, voice: 'mic' },
    ], gameCard({ owner: true })) +
    VOICE.open + foot('כולם מוכנים', gold(`התחל משחק · ${L(4)} שחקנים`, playIc)),
    playerSheet,
  ),
  ['שלוש קבוצות, לפי [R63]: אצלי, בעל החדר, בטיחות. <b>אין זהב בחלון.</b>', 'הוצאה וחסימה נפתחות עם שאלת אישור. אורח רואה רק: השתק אצלי, חסום בכל המשחק, דווח.']));

F.push(frame('7', 'חדר ציבורי', 'אותו חדר, פתוח לרשימת החדרים.',
  phone(
    hdr('MosheG', `מהיר ${L('1100–1400')} · ${L(2)} מתוך ${L(4)}`, true) + plate({ owner: true, pub: true }) +
    scene([
      { who: 'moshe', me: true, owner: true },
      { who: 'avi', ready: true, fromList: true },
      { empty: true, pub: true },
      { empty: true, pub: true },
    ], gameCard({ owner: true })) +
    VOICE.pub +
    foot('מי שלא מוכן מחכה בחדר', gold(`התחל משחק · ${L(2)} שחקנים`, playIc)),
  ),
  ['הסימן "ציבורי" ירוק עם גלובוס ומילה (צורה, לא רק צבע), ושער הדירוג בשורת הכותרת.', 'גלובוס קטן ליד Avi: נכנס מהרשימה [R62]. רק בעל החדר רואה אותו.', 'בלי קול בחדר ציבורי [R50]: שורה שקטה במקום הפקדים.']));

// ---------- frames 8–15: the states the first board did not draw (spec 17.5, version 0.4) ----------
const G = [];
const still = (s) => ({ ...s, still: true });

G.push(frame('8', 'ספירה', `בעל החדר התחיל משחק: ${L('3, 2, 1, GO')}. ${L('Noa')} לא מוכנה, ונשארת בחדר.`,
  phone(
    hdr('MosheG', `${L(4)} מתוך ${L(4)} בחדר · מלא`, true, { off: true }) + plate({ owner: true }) +
    scene([
      { who: 'moshe', me: true, owner: true },
      still({ who: 'dana', ready: true }),
      still({ who: 'avi', ready: true }),
      still({ who: 'noa' }),
    ], gameCard({ count: 3, label: `מהיר · ${L(3)} שחקנים` }), 'count') +
    VOICE.none +
    foot('המשחק מתחיל', disabled('מתחילים…')),
  ),
  ['הספרה במרכז השולחן, <b>במקום כרטיס המשחק</b>. הנוריות של מי שמשחק דולקות, ושפת השולחן דולקת.', 'שלוש הנקודות, ההגדרות, הכיסאות הריקים והכרטיס לא נלחצים. "יציאה" נשארת.', 'מי שלא משחק רואה את אותה ספירה, ואחריה "משחק רץ" (מסגרת 5). בהפחתת תנועה הספרה מתחלפת בלי הגדלה.']));

G.push(frame('9', 'מתחבר מחדש', 'החיבור שלי נפל. המקום שלי נשמר, והשולחן מחכה.',
  phone(
    hdr('MosheG', `${L(3)} מתוך ${L(4)} בחדר`, false) + strip('conn', 'החיבור אבד. מתחבר מחדש…') +
    scene([
      { who: 'dana', me: true, ready: true },
      still({ who: 'moshe', owner: true }),
      still({ who: 'avi', ready: true }),
      { empty: true, inert: true },
    ], gameCard({}), 'dim') +
    VOICE.none +
    foot('המקום שלך נשמר', disabled('מוכן')),
  ),
  ['<b>הפס תופס את מקומו של שלט החדר</b> (אותה שורה, אותם 48dp), ולכן שום דבר לא זז. בזמן ניתוק ממילא אי אפשר לשתף.', 'השולחן כולו בשקיפות של 50%. הכפתור, שלוש הנקודות והכרטיס כבויים. "יציאה" פעילה.', 'שלוש נקודות פועמות; בהפחתת תנועה הן קבועות. אותו פס גם ל"השרת מתעדכן" (בלוח המצבים).']));

G.push(frame('10', 'החדר ייסגר בסוף המשחק', 'בעל החדר יצא באמצע משחק. אני מחכה ליד השולחן, ואין משחק הבא.',
  phone(
    hdr('MosheG', `${L(4)} מתוך ${L(4)} בחדר · מלא`, false) + strip('warn', 'בעל החדר יצא. החדר ייסגר בסוף המשחק.') +
    scene([
      { who: 'noa', me: true, expr: 'sleepy' },
      still({ who: 'moshe', owner: true, away: true }),
      still({ who: 'dana', ingame: true, expr: 'neutral' }),
      still({ who: 'avi', ingame: true, expr: 'surprised' }),
    ], gameCard({ running: '04:12', players: 2 }), 'running') +
    VOICE.none +
    footNone('אפשר לחכות לסוף המשחק, או לצאת'),
  ),
  ['<b>אין כפתור זהוב:</b> אין משחק הבא. שורת ההסבר נשארת במקום הכפתור, ו"יציאה" בכותרת.', 'המקום של בעל החדר נשאר, מעומעם, והכתר נשאר. אף אחד חדש לא נכנס, ולכן אין קוד ואין שיתוף.', 'אם בעל החדר חוזר לפני סוף המשחק: הפס נעלם, והשלט והכפתור חוזרים.']));

G.push(frame('11', 'בעל החדר לא בחדר כרגע', `אני ${L('Dana')}. בעל החדר עבר לאפליקציה אחרת, והמקום שלו שמור.`,
  phone(
    hdr('MosheG', `${L(3)} מתוך ${L(4)} בחדר`, false) + plate({}) +
    scene([
      { who: 'dana', me: true, ready: true },
      { who: 'moshe', owner: true, away: true },
      { who: 'avi' },
      { empty: true },
    ], gameCard({})) +
    VOICE.none +
    foot('בעל החדר לא בחדר כרגע', readyOn('מוכן')),
  ),
  ['המקום בשקיפות של 50%, עם "לא בחדר כרגע" ועם הבעה מנומנמת. <b>הכתר נשאר</b>, והנורית שלו כבויה.', 'הכפתור שלי עובד כרגיל, והסימון שלי נשמר. רק שורת ההסבר מתחלפת.', 'כך נראה גם אורח שאינו בחדר. בעל החדר יכול להקיש עליו, ולהוציא או לחסום אותו.']));

G.push(frame('12', 'חדר נעול', 'בעל החדר נעל: אף אחד חדש לא נכנס, גם לא עם הקוד.',
  phone(
    hdr('MosheG', `${L(3)} מתוך ${L(4)} בחדר`, true) + plate({ owner: true, locked: true }) +
    scene([
      { who: 'moshe', me: true, owner: true },
      { who: 'dana', ready: true },
      { who: 'avi', ready: true },
      { empty: true, locked: true },
    ], gameCard({ owner: true })) +
    VOICE.none +
    foot('כולם מוכנים', gold(`התחל משחק · ${L(3)} שחקנים`, playIc)),
  ),
  ['בשלט: <b>דלת סגורה ו"נעול"</b> במקום "פרטי" (צורה אחרת מהמנעול, ותמיד עם מילה). העתקה ושיתוף כבויים.', 'כיסא ריק: דלת סגורה קטנה, בלי "+" ובלי "הזמן". הוא אינו כפתור.', 'בעל החדר מקיש על התג ומגיע להגדרות החדר, ושם המתג (מסגרת 16). אורח רואה אותו מראה, בלי פעולה.']));

G.push(frame('13', 'הוציאו אותי מהחדר', 'מה רואה מי שבעל החדר הוציא. אותה הודעה גם לחסימה מהחדר.',
  phone(
    hdr('MosheG', `${L(3)} מתוך ${L(4)} בחדר`, false) + plate({}) +
    scene([
      { who: 'avi', me: true },
      still({ who: 'moshe', owner: true }),
      still({ who: 'dana', ready: true }),
      { empty: true, inert: true },
    ], gameCard({})) +
    VOICE.none +
    foot('מחכים לבעל החדר', disabled('אני מוכן')),
    modal('בעל החדר הוציא אותך מהחדר.', '', db('למסך הבית', 'gold')),
  ),
  ['חלון אחד מעל השולחן המעומעם, וכפתור אחד. אחריו יוצאים ממסך החדר.', '<b>[R69]</b> לא נאמר אם זה ל־24 שעות או קבוע. בניסיון הבא להיכנס: "החדר הזה לא פתוח כרגע.", כמו לחדר סגור.', 'החדר נעלם מ"חדרים שהייתי בהם" שלי, בלי הודעה.']));

G.push(frame('14', 'החדר נסגר', 'בעל החדר סגר את החדר בזמן שהייתי בו.',
  phone(
    hdr('MosheG', `${L(3)} מתוך ${L(4)} בחדר`, false) + plate({}) +
    scene([
      { who: 'dana', me: true, ready: true },
      still({ who: 'moshe', owner: true, away: true }),
      still({ who: 'avi', ready: true }),
      { empty: true, inert: true },
    ], gameCard({})) +
    VOICE.none +
    foot('מחכים לבעל החדר', disabled('מוכן')),
    modal('בעל החדר סגר את החדר.', 'אפשר לחזור אליו מ"חדרים שהייתי בהם", כשהוא ייפתח שוב.', db('לחדר שלי', 'gold') + db('למסך הבית')),
  ),
  ['אותו חלון לכל סגירה, והנוסח לפי הסיבה (בלוח המצבים). לאורח שני כפתורים: "לחדר שלי" ו"למסך הבית".', 'השורה על "חדרים שהייתי בהם" מוצגת רק למי שנכנס בקוד או בקישור (הוא חוזר בהקשה אחת).']));

G.push(frame('15', 'יציאה של בעל החדר', 'לחצתי "יציאה" כשיש אורחים בחדר.',
  phone(
    hdr('MosheG', `${L(3)} מתוך ${L(4)} בחדר`, true) + plate({ owner: true }) +
    scene([
      { who: 'moshe', me: true, owner: true },
      { who: 'dana', ready: true },
      { who: 'avi' },
      { empty: true },
    ], gameCard({ owner: true })) +
    VOICE.none +
    foot('מי שלא מוכן מחכה בחדר', gold(`התחל משחק · ${L(2)} שחקנים`, playIc)),
    modal('לסגור את החדר?', `${L(2)} שחקנים בפנים. הם יראו "בעל החדר סגר את החדר."`, db('הישאר', 'gold') + db('סגור את החדר', 'dgr')),
  ),
  ['<b>רק בעל החדר נשאל,</b> ורק כשיש אורחים: היציאה שלו סוגרת את החדר לכולם. לבד: החדר נסגר בלי שאלה.', '<b>אורח יוצא מיד, בלי שאלה</b> (כמו היום). מי שנכנס בקוד חוזר בהקשה אחת מ"חדרים שהייתי בהם".', 'כמו בכל שאלה לפני פעולה הרסנית באפליקציה (למשל חלון הכניעה): הבחירה הבטוחה, "הישאר", בזהב, ו"סגור את החדר" באדום.']));

// ---------- frames 16–18: the owner's room settings in phase A1 (spec 7.1, R68) ----------
const tog = (on) => `<span class="tog${on ? ' on' : ''}" role="switch" aria-checked="${on}"><i></i></span>`;
const person = (who, state, action) => `<div class="prow"><span class="av sm s40">${avatar(who, 'neutral', 34)}</span>
  <span class="stx"><b>${L(PEOPLE[who].name)}</b>${state ? `<small>${state}</small>` : ''}</span>${action}</div>`;
const stBan = `<span class="bst b">${ic('ban', 12)}חסום</span>`;
const stKick = `<span class="bst">${ic('clock', 12)}הוצא · עוד ${L(23)} שעות</span>`;
const rb = (label, cls = '') => `<button type="button" class="rb ${cls}">${label}</button>`;
const lockRow = (on) => `<button type="button" class="lockrow"><span class="si">${ic('doorc', 20)}</span><span class="stx"><b>נעל את החדר</b><small>אף אחד חדש לא נכנס, עד שתפתח או עד שהחדר נסגר</small></span>${tog(on)}</button>`;
const banNote = `<p class="note">מי שנכנס לחדר שלך בקוד חוזר אליו בהקשה אחת, כשהחדר פתוח. חסימה מהחדר מונעת את זה.</p>`;
const settings = ({ locked = false, bans, here, count = 0 }) => hdrBack('הגדרות החדר', `החדר של ${L('MosheG')}`) + `<div class="set">
  ${lockRow(locked)}
  <div class="sech"><b>חסומים</b><span>${L(count)} מתוך ${L(100)}</span></div>
  ${banNote}
  <div class="plist">${bans || `<p class="pempty">לא חסמת אף אחד מהחדר</p>`}</div>
  <div class="sech"><b>היו כאן במפגש הזה</b></div>
  <div class="plist">${here || `<p class="pempty">אף אחד לא יצא מהחדר מאז שנפתח</p>`}</div>
</div>`;
const bansFull = person('troll', stBan, rb('בטל')) + person('rage', stBan, rb('בטל')) + person('kofi', stKick, rb('בטל'));
const hereFull = person('zoe', '', rb('חסום מהחדר', 'dg')) + person('lior', '', rb('חסום מהחדר', 'dg'));

const H = [];
H.push(frame('16', 'הגדרות החדר', 'נפתח מהאייקון שבכותרת, או מהתג "פרטי". בשלב א1: נעילה וחסומים.',
  phone(settings({ bans: bansFull, here: hereFull, count: 2 })),
  ['<b>[R68]</b> הקשה אחת מהחדר. בראש: המתג "נעל את החדר". מתחתיו "חסומים", ושורה אחת שמסבירה למה הרשימה חשובה.', 'ברשימה גם מי שהוצא ל־24 שעות, כדי שאפשר יהיה לבטל הוצאה בטעות. בכל שורה: אווטאר, שם, מצב (אייקון ומילה) ו"בטל".', '"היו כאן במפגש הזה": מי שיצא לפני שהספקתי להקיש עליו (עד 10). התקרה, 100, סופרת רק חסימות.']));
H.push(frame('17', 'הגדרות החדר, ריק ונעול', 'אף אחד לא חסום, אף אחד לא יצא, והחדר נעול.',
  phone(settings({ locked: true })),
  ['שני המצבים הריקים, והמתג דולק: ירוק עם ✓, והידית בצד השני (לא רק צבע).', 'המתג מתאפס כשהחדר נסגר. אין כאן כפתור שמירה: כל שינוי נכנס לתוקף מיד.', 'בשלבים הבאים נוספות למסך הזה שורות: קוד וסגנון (א2), נראות ושער (ב), קול (ג1).']));
H.push(frame('18', 'ביטול חסימה', 'הקשתי "בטל" ליד שחקן חסום.',
  phone(settings({ bans: bansFull, here: hereFull, count: 2 }),
    modal(`לבטל את החסימה של ${L('Troll_77')}?`, 'אפשר יהיה להיכנס שוב לחדר שלך, עם הקוד או הקישור.', db('השאר חסום', 'gold') + db('בטל חסימה', 'strong'))),
  ['שאלה קצרה לפני הביטול: <b>אי אפשר לחסום שוב מי שלא נמצא בחדר</b>, ולכן ביטול בטעות לא ניתן לתיקון.', 'ביטול של הוצאה (24 שעות): אותה שאלה, "לבטל את ההוצאה של Kofi_A?".', 'הביטול לא מחזיר את החדר ל"חדרים שהייתי בהם" של השחקן: הוא נכנס שוב עם הקוד.']));

// ---------- frame 19: a short screen (the table is the flexible part) ----------
H.push(frame('19', 'מסך נמוך', `אותו חדר מלא ב־${L('360×736')}: השולחן מתקצר מ־${L(264)} ל־${L(200)}, והמקומות לא משתנים.`,
  phone(
    hdr('MosheG', `${L(4)} מתוך ${L(4)} בחדר · מלא`, true) + plate({ owner: true }) +
    scene([
      { who: 'moshe', me: true, owner: true },
      { who: 'dana', ready: true },
      { who: 'avi', ready: true },
      { who: 'noa', ready: true },
    ], gameCard({ owner: true })) +
    VOICE.none +
    foot('כולם מוכנים', gold(`התחל משחק · ${L(4)} שחקנים`, playIc)),
    '', 'short',
  ),
  ['שני המקומות הרחוקים צמודים לקצה העליון של אזור השולחן, והקרובים לתחתון. רק השולחן שביניהם מתקצר.', `בגובה ${L(200)} הנוריות וכרטיס המשחק עוד לא נוגעים (${L('8dp')} ביניהם). מתחת ל־${L(736)}: הדירוג יורד מהמקומות, ואז המסך נגלל.`]));

// ---------- small states ----------
const mini = (title, body) => `<div class="mini"><h4>${title}</h4>${body}</div>`;
const small = `<figure class="board wide"><figcaption><span class="vbn">+</span><b>מצבים קטנים</b><span class="he">מה שמתחלף באותו מקום, ומה שנפתח בהקשה אחת.</span></figcaption>
<div class="smalls">
<div class="col" dir="rtl">
  ${mini('הכפתור הראשי: תמיד אחד, תמיד באותו מקום', `
    ${gold(`התחל משחק · ${L(3)} שחקנים`, playIc)}
    ${disabled('התחל משחק')}<p class="cap">יש אורחים, ואף אחד עוד לא מוכן. אין זהב על המסך.</p>
    ${gold('אני מוכן', ic('check', 20))}
    ${readyOn('מוכן')}<p class="cap">אורח אחרי ההקשה: ירוק עם ✓, והנורית שלי דולקת.</p>`)}
  ${mini('שלט החדר: למי שנכנס מהרשימה אין קוד [R43]', plate({ pub: true, nocode: true }))}
</div>
<div class="col" dir="rtl">
  ${mini('שורת הקול: מצב אחד בכל רגע', `${VOICE.off}${VOICE.hint}${VOICE.listen}${VOICE.open}${VOICE.muted}${VOICE.pub}`)}
  ${mini('אישור לפני חסימה מהחדר', `<div class="dialog"><b>לחסום את ${L('Dana')} מהחדר?</b><p>לא תהיה ל־${L('Dana')} כניסה לחדר שלך, עד שתבטל את החסימה בהגדרות החדר.</p>
    <div class="dbtns"><button type="button" class="db gold">ביטול</button><button type="button" class="db dgr">חסום מהחדר</button></div></div>`)}
</div>
<div class="col" dir="rtl">
  ${mini('הקשה על הכרטיס שעל השולחן (בעל החדר)', `<div class="sheet static"><span class="hd"></span>
    <div class="who"><span class="ti lg">${ic('grid', 22)}</span><span class="stx"><b>המשחק הבא</b><small>כולם נגד כולם, על אותו לוח · בלי דירוג</small></span>
    <button class="ib" type="button" aria-label="סגור">${ic('x', 20)}</button></div>
    <div class="seg"><button class="on" type="button">${ic('check', 16)}מהיר</button><button type="button">רגיל</button><button type="button">קשה</button></div>
    <div class="trow"><span class="stx"><b>אני לא משחק הפעם</b><small>נשאר בחדר, ומתחיל את המשחק לאחרים</small></span><span class="tog"><i></i></span></div></div>`)}
  ${mini('הקשה על שחקן, אצל אורח', `<div class="sheet static"><span class="hd"></span>${sheetHead('avi', 2, okStatus)}${guestRows}</div>`)}
</div>
</div></figure>`;

// ---------- small states of the 0.4 frames ----------
const small2 = `<figure class="board wide"><figcaption><span class="vbn">+</span><b>מצבים קטנים של המסגרות החדשות</b><span class="he">הפס, הנוסחים של "נסגר", ושאר השאלות וההודעות של בעל החדר.</span></figcaption>
<div class="smalls">
<div class="col" dir="rtl">
  ${mini('הפס: אחד בכל רגע, במקום שלט החדר. הקדימות מלמעלה למטה', `
    ${strip('conn', 'החיבור אבד. מתחבר מחדש…')}
    ${strip('conn', 'השרת מתעדכן. מחזיר אותך לחדר…')}
    ${strip('warn', 'בעל החדר יצא. החדר ייסגר בסוף המשחק.')}
    ${strip('err', 'לא הצלחנו להתחיל את המשחק. נסה שוב.')}
    ${strip('pub', 'החדר שלך פתוח לציבור', { action: 'הפוך לפרטי', close: true })}`)}
  <p class="cap2">"לא הצלחנו להתחיל": 4 שניות, והנוריות נשארות כמו שהיו. "פתוח לציבור": שלב ב, בכל כניסה של בעל החדר לחדר ציבורי, ונסגר בהקשה.</p>
  ${mini('הכפתור הראשי במצבים החדשים', `
    ${disabled('מתחילים…')}<p class="cap">בזמן הספירה.</p>
    ${gold('פתח את החדר', ic('doorc', 20))}<p class="cap">בעל חדר נעול, לבד. מעליו: "החדר נעול. אף אחד חדש לא נכנס."</p>
    ${disabled('התחל משחק')}<p class="cap">בעל החדר, כשרץ משחק שהוא לא משחק בו: "המשחק הבא מתחיל אחרי שהמשחק הזה נגמר".</p>`)}
</div>
<div class="col" dir="rtl">
  ${mini('"נסגר": אותו חלון, והנוסח לפי הסיבה', `
    ${dialogBox('בעל החדר לא חזר. החדר נסגר.', '', db('לחדר שלי', 'gold') + db('למסך הבית'))}
    <ul class="vars"><li>"בעל החדר סגר את החדר."</li><li>"בעל החדר לא חזר. החדר נסגר."</li><li>"החדר נפתח במכשיר אחר."</li><li>"יצאת מהחדר." (חסימה בין שחקנים)</li><li>"החדר נסגר." (עדכון שרת, או מנהל)</li><li>"בעל החדר הוציא אותך מהחדר." רק "למסך הבית"</li></ul>`)}
  ${mini('אישור לפני הוצאה מהחדר', dialogBox(`להוציא את ${L('Dana')} מהחדר?`, `אי אפשר יהיה לחזור לחדר במשך ${L(24)} שעות.`, db('ביטול', 'gold') + db('הוצא מהחדר', 'dgr')))}
  ${mini('שחקן שנמצא במשחק', `<div class="tip">${ic('clock', 16)}<span>ייכנס לתוקף בסוף המשחק</span></div><p class="cap">מוצג לבעל החדר אחרי "הוצא" או "חסום" על מי שמשחק עכשיו.</p>`)}
</div>
<div class="col" dir="rtl">
  ${mini('הספירה: מה שמתחלף במרכז השולחן', `<div class="cdrow">${['3', '2', '1', 'GO'].map((d) => `<span class="num">${L(d)}</span>`).join('')}</div><p class="cap">בגופן של הלוח. מי שמשחק עובר ב־GO למסך המשחק; מי שמחכה רואה אחריה "משחק רץ".</p>`)}
  ${mini('תקרת החסומים מלאה', `<div class="tip err">${ic('alert', 16)}<span>הגעת ל־${L(100)} חסומים. בטל חסימה כדי לחסום שחקן נוסף.</span></div><p class="cap">"הוצא מהחדר" ממשיך לעבוד: הוצאות לא נספרות.</p>`)}
  ${mini('חסימה של מי שכבר יצא ("היו כאן במפגש הזה")', dialogBox(`לחסום את ${L('Zoe.Q')} מהחדר?`, `לא תהיה ל־${L('Zoe.Q')} כניסה לחדר שלך, עד שתבטל את החסימה בהגדרות החדר.`, db('ביטול', 'gold') + db('חסום מהחדר', 'dgr')))}
  ${mini('נכנסים (עד שמגיע מצב החדר, פחות משנייה)', `<div class="tip">${ic('grid', 16)}<span>נכנסים לחדר…</span></div><p class="cap">הכותרת והשולחן, ארבעה כיסאות ריקים בלי "+", בלי שלט ובלי כפתור. לא צויר כמסגרת.</p>`)}
</div>
</div></figure>`;

// ---------- legend ----------
const LEG = [
  ['עד 4 מושבים, צבע וצורה', 'ארבעה מקומות סביב השולחן. אני תמיד בצד הקרוב, מימין, בצבע P1 ובצורה ●, עם התג "אני". לכל אחד מסגרת ומשענת בצבע המושב, וצורה (● ▲ ■ ◆) ליד השם.', '—'],
  ['בעל החדר', 'כתר על האווטאר, "בעל החדר" מתחת לשם, ושם החדר בכותרת.', '—'],
  ['מקום פנוי, הזמנה', 'כיסא ריק מקווקו עם + והמילה "הזמן" (בחדר ציבורי: "פתוח לכולם").', 'הקשה על הכיסא פותחת שיתוף.'],
  ['מוכן / לא מוכן', 'נורית על השולחן מול כל שחקן: דולקת עם ✓ = משחק במשחק הבא. וגם במילים מתחת לשם: "✓ מוכן", "לא מוכן", "במשחק".', '—'],
  ['סוג המשחק', 'כרטיס במרכז השולחן: "המשחק הבא · מהיר". כולם רואים אותו.', 'בעל החדר מקיש על הכרטיס: מהיר / רגיל / קשה, ו"אני לא משחק הפעם".'],
  ['התחל משחק / אני מוכן', 'הכפתור הזהוב היחיד, בתחתית. אצל בעל החדר הוא סופר את המוכנים. אצל אורח הוא מתג "אני מוכן".', '—'],
  ['קוד וקישור', 'שלט החדר, שורה אחת: קוד K7M-4QX (שלוש ושלוש, משמאל לימין), העתקה, ושיתוף קישור.', '—'],
  ['פרטי / ציבורי', 'תג בשלט: מנעול ו"פרטי", או גלובוס ירוק ו"ציבורי". בציבורי גם שער הדירוג בשורת הכותרת.', 'בעל החדר מקיש על התג: הגדרות החדר.'],
  ['הגדרות החדר', 'אייקון בכותרת, רק אצל בעל החדר.', 'מסך ההגדרות (מסגרות 16–18). בשלב א1: "נעל את החדר", "חסומים" ו"היו כאן במפגש הזה". אחר כך: קוד, סגנון, נראות, שער וקול.'],
  ['חסומים', 'לא על השולחן: מי שנחסם כבר לא בחדר.', 'הגדרות החדר: הרשימה, עם "בטל" בכל שורה. גם מי שהוצא ל־24 שעות מופיע בה.'],
  ['נעול', 'דלת סגורה ו"נעול" בשלט, ודלת סגורה בכל כיסא ריק (מסגרת 12).', 'בעל החדר מקיש על התג: הגדרות החדר, ושם המתג.'],
  ['הודעת מצב (הפס)', 'שורה אחת שתופסת את מקום השלט: חיבור · "החדר ייסגר בסוף המשחק" · שגיאה · "פתוח לציבור".', '—'],
  ['שיחה קולית', 'שורה אחת מתחת לשולחן: "הצטרף לשיחה", הרמז "מדברים", "מאזין", או "המיקרופון פתוח". על האווטאר: סימן קול, וטבעת וגלים סביב מי שמדבר.', 'הקשה על השורה כשמחוברים: חלון הקול (רמקול, השתק את כולם). לא מצויר כאן.'],
  ['פעולות על שחקן', 'שלוש נקודות ליד השם. כל המושב הוא אזור ההקשה.', 'חלון אחד: השתק אצלי · השתק לכולם, הוצא, חסום מהחדר · חסום בכל המשחק, דווח.'],
  ['יציאה מהחדר', '"יציאה" בכותרת, בצד ההתחלה.', 'אורח יוצא מיד, בלי שאלה. בעל החדר עם אורחים: "לסגור את החדר?" (מסגרת 15). בעל החדר לבד: נסגר בלי שאלה.'],
  ['משחק רץ', 'השולחן מציג שעון ו"משחק רץ · 3 שחקנים". מי שמשחק מעומעם, עם "במשחק".', '—'],
];
const legend = `<section class="legend" dir="rtl"><h2>איפה כל דבר נמצא</h2>
<table><thead><tr><th>מה</th><th>רואים על המסך</th><th>במרחק הקשה אחת</th></tr></thead><tbody>
${LEG.map((r) => `<tr><th>${r[0]}</th><td>${r[1].replace('K7M-4QX', L('K7M-4QX'))}</td><td>${r[2]}</td></tr>`).join('')}
</tbody></table>
<div class="zones">
  <h2>המסך מלמעלה למטה</h2>
  <ol>
    <li><b>כותרת</b> (${L(52)}): יציאה · "החדר של…" וכמה בחדר · הגדרות.</li>
    <li><b>שלט החדר</b> (${L(48)}): פרטי / ציבורי / נעול · קוד · העתק · שתף. <b>הפס</b> (הודעת מצב) תופס את אותה שורה כשהוא מוצג.</li>
    <li><b>השולחן</b> (${L(460)}): שני מקומות מעבר לשולחן, שניים בצד שלי. במרכז: המשחק הבא, או השעון של המשחק שרץ.</li>
    <li><b>שורת הקול</b> (${L(52)}): מצב אחד בכל רגע. לא מוצגת כשאין עם מי לדבר.</li>
    <li><b>שורת הסבר</b> (${L(18)}) ו<b>הכפתור הזהוב</b> (${L(56)}): מה עושים עכשיו.</li>
  </ol>
  <h2>תנועה</h2>
  <p>האווטרים נושמים וממצמצים, ה־+ בכיסא הריק "קורא" בטבעת איטית, האור שמעל השולחן נושם, טבעת הדיבור פועמת, והנקודתיים בשעון מהבהבות. בהפחתת תנועה הכל עומד, וטבעת הדיבור קבועה.</p>
</div></section>`;

// ---------- css ----------
const css = `
@font-face{font-family:"SF Num FB";src:local("Bahnschrift");font-weight:300 700;font-stretch:75% 100%;size-adjust:92%}
:root{
  /* docs/design/tokens.json, direction C (dark only) */
  --bg:#0f1218;--surface:#171b24;--surface2:#1f2430;--border:#2a3140;--borderLit:#343c4e;
  --text:#eef1f6;--muted:#9aa3b5;--faint:#828ba1;--iconFaint:#677086;
  --accent:#ffcf3f;--accentHover:#ffe08a;--accentPressed:#f5c21f;--accentShadow:#b88f00;--onAccent:#241a00;--accentSubtle:rgba(255,207,63,.1);
  --danger:#ff4d5e;--dangerSubtle:rgba(255,77,94,.08);--dangerBorder:rgba(255,77,94,.55);--success:#40e29f;--scrim:rgba(7,9,12,.72);
  --p1:#36c9f0;--p2:#ff9440;--p3:#a2e28e;--p4:#a57af0;
  --ui:Rubik,"Segoe UI","Arial Hebrew","Noto Sans Hebrew",Arial,system-ui,sans-serif;
  --num:Teko,"SF Num FB","Bahnschrift","DIN Condensed","Arial Narrow","Segoe UI",sans-serif;
  --page:#07090c;--edge:#0b0d12;
}
*{box-sizing:border-box}
html{background:var(--page)}
body{margin:0;padding:28px 28px 60px;background:var(--page);color:var(--text);font:400 14px/20px var(--ui)}
bdi{unicode-bidi:isolate}
h1,h2,h3,h4,p,figure,ul,ol{margin:0}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:inherit}
.top{max-width:1600px;margin:0 auto 24px}
.top h1{font:700 26px/32px var(--ui)}
.top p{margin-top:6px;color:var(--muted);max-width:940px}
.grid{max-width:1600px;margin:0 auto;display:flex;flex-wrap:wrap;gap:36px 24px;align-items:flex-start}
.board{width:376px;flex:none}
.board.wide{width:1176px}
.board figcaption{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-bottom:8px;min-height:62px;align-content:flex-start}
.board figcaption b{font:700 15px/22px var(--ui)}
.board figcaption .he{flex-basis:100%;color:var(--muted);font:400 13px/17px var(--ui)}
.vbn{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;border-radius:6px;background:var(--text);color:var(--bg);font:700 13px/1 var(--ui)}
.notes{margin:10px 2px 0;padding:0 18px 0 0;color:var(--muted);font:400 12.5px/18px var(--ui)}
.notes b{color:var(--text);font-weight:500}
.bezel{padding:7px;border-radius:30px;border:1px solid var(--border);background:#0a0c11}

/* ---------- phone ---------- */
.phone{position:relative;width:360px;height:800px;overflow:hidden;border-radius:23px;background:var(--bg);color:var(--text);font:400 14px/18px var(--ui);display:flex;flex-direction:column}
.ic{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none;display:block}
.gl,.more{flex:none;display:block}
.flip{transform:scaleX(-1)}
.num{font-family:var(--num);font-weight:600;font-stretch:75%;font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate;white-space:nowrap}
.p1{--c:var(--p1)}.p2{--c:var(--p2)}.p3{--c:var(--p3)}.p4{--c:var(--p4)}
.sb{flex:none;height:32px;padding:10px 22px 0;display:flex;justify-content:space-between;direction:ltr;font:500 12px/1 var(--ui);color:var(--iconFaint)}
.sb i{width:18px;height:9px;border:1px solid var(--iconFaint);border-radius:3px}
.ib{flex:none;width:44px;height:44px;border-radius:12px;display:grid;place-items:center;color:var(--muted)}
.ib.lit{color:var(--text)}
.ib.sm{color:var(--faint)}

/* header: leave · title · settings */
.hdr{flex:none;height:52px;padding:0 10px;display:flex;align-items:center;gap:6px}
.leave{flex:none;width:78px;height:44px;padding:0 8px;display:flex;align-items:center;gap:6px;border-radius:12px;color:var(--muted);font:500 14px/1 var(--ui)}
.leave .ic{transform:scaleX(-1)}
.hdr .tt{flex:1;min-width:0;text-align:center}
.hdr h3{font:700 18px/22px var(--ui);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hdr .sub{font:400 12px/16px var(--ui);color:var(--muted);margin-top:1px;white-space:nowrap}
.hdr .ib.end{margin-inline-start:34px}

/* the room plate: visibility + code + copy + share, one row */
.plate{flex:none;margin:0 16px;height:48px;padding-inline:8px 2px;display:flex;align-items:center;gap:8px;border-radius:14px;background:var(--surface);border:1px solid var(--border)}
.vis{position:relative;display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 9px;border-radius:999px;border:1px solid var(--border);background:var(--surface2);color:var(--muted);font:500 12.5px/1 var(--ui)}
button.vis::after{content:"";position:absolute;inset:-8px -4px}
.vis.pub{color:var(--success);border-color:rgba(64,226,159,.45);background:rgba(64,226,159,.1)}
.plate .cl{color:var(--faint);font:400 12px/1 var(--ui);margin-inline-start:4px}
.code{font:600 25px/1 var(--num);font-stretch:75%;letter-spacing:.06em;color:var(--text);padding-top:3px}
.plate .gap{flex:1}
.nocode{color:var(--faint);font:400 13px/1 var(--ui);margin-inline-start:4px}

/* ---------- the table ---------- */
.scene{flex:none;position:relative;height:460px;margin:8px 12px 0}
.pool{position:absolute;left:-12px;right:-12px;top:40px;bottom:40px;pointer-events:none;
  background:radial-gradient(52% 46% at 50% 50%,rgba(238,241,246,.07),rgba(238,241,246,.025) 60%,transparent 78%)}
.table{position:absolute;left:16px;right:16px;top:98px;height:264px;border-radius:76px;z-index:1;
  background:linear-gradient(180deg,#252c3a 0%,#1c212c 60%,#181c26 100%);border:1.5px solid var(--borderLit);
  box-shadow:inset 0 1.5px 0 rgba(255,255,255,.08),inset 0 0 0 9px #1a1f2a,inset 0 0 0 10px rgba(255,255,255,.05),0 6px 0 var(--edge)}
.table.lit{border-color:rgba(64,226,159,.7);box-shadow:inset 0 1.5px 0 rgba(255,255,255,.08),inset 0 0 0 9px #1a1f2a,inset 0 0 0 10px rgba(64,226,159,.28),0 6px 0 var(--edge)}

/* ready lamps: one in front of every seat */
.lamp{position:absolute;width:44px;height:22px;border-radius:11px;display:grid;place-items:center;background:var(--edge);border:1.5px solid var(--borderLit);color:var(--iconFaint)}
.lamp.on{background:var(--success);border-color:var(--success);color:#0f1218}
.lamp .ic{stroke-width:3.2}
.l1,.l2{top:34px}.l0,.l3{bottom:34px}
.l0,.l1{right:46px}.l2,.l3{left:46px}

/* the game card in the middle of the table */
.gc{position:absolute;left:50%;top:50%;width:208px;height:72px;margin:-36px 0 0 -104px;padding:0 12px;display:flex;align-items:center;gap:10px;border-radius:16px}
.gc.btn{background:linear-gradient(180deg,#2b3242,var(--surface2));border:1px solid var(--borderLit);box-shadow:inset 0 1px 0 rgba(255,255,255,.08),0 4px 0 var(--edge)}
.ti{flex:none;width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:var(--bg);color:var(--text);border:1px solid var(--border)}
.ti.lg{width:48px;height:48px}
.tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.tx small{font:400 12px/14px var(--ui);color:var(--muted);white-space:nowrap}
.tx b{font:700 20px/22px var(--ui)}
.tx .who2{color:var(--faint);font-size:11.5px}
.gc:not(.btn):not(.run){width:176px;margin-left:-88px;padding:0}
.gc:not(.btn) .tx{gap:2px}
.tc{flex:none;width:28px;height:28px;display:grid;place-items:center;color:var(--muted)}
.gc.run{justify-content:center;text-align:center}
.gc.run .tx{align-items:center;gap:8px}
.gc.run small{font-size:13px}
.tx b.clock{font:600 52px/38px var(--num);font-stretch:75%;padding-top:7px;color:var(--text)}
.clock i{font-style:normal}

/* seats */
.seat{position:absolute;z-index:2;width:156px;height:120px;display:flex;flex-direction:column;align-items:center;gap:10px;border-radius:16px}
.seat.near{flex-direction:column-reverse}
.s0,.s1{right:6px}.s2,.s3{left:6px}
.s1,.s2{top:0}.s0,.s3{top:340px}
.lb{flex:none;width:100%;height:38px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px}
.r1{display:flex;align-items:center;gap:5px;max-width:100%}
.nm{font:700 15px/19px var(--ui);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.more{color:var(--faint);margin-inline-start:1px}
.metag{flex:none;height:17px;padding:0 6px;border-radius:999px;background:var(--p1);color:#0f1218;font:700 10.5px/17px var(--ui)}
.via{flex:none;color:var(--success)}
.r2{display:flex;align-items:center;gap:6px;color:var(--muted);font:400 12px/14px var(--ui);white-space:nowrap}
.r2 .num,.who .num{font-size:15px;line-height:14px;color:var(--muted);padding-top:2px}
.dot{flex:none;width:3px;height:3px;border-radius:50%;background:var(--iconFaint)}
.st{display:inline-flex;align-items:center;gap:3px;color:var(--faint);font:500 12px/14px var(--ui)}
.st.ok{color:var(--success)}.st.ok .ic{stroke-width:3}
.avw{flex:none;position:relative;width:72px;height:72px}
.back{position:absolute;left:-13px;right:-13px;height:50px;top:-8px;border-radius:26px 26px 12px 12px;
  background:linear-gradient(180deg,color-mix(in srgb,var(--c) 30%,var(--surface2)),color-mix(in srgb,var(--c) 12%,var(--surface)));
  border:1.5px solid color-mix(in srgb,var(--c) 55%,var(--border))}
.near .back{top:auto;bottom:-8px;border-radius:12px 12px 26px 26px;background:linear-gradient(0deg,color-mix(in srgb,var(--c) 30%,var(--surface2)),color-mix(in srgb,var(--c) 12%,var(--surface)))}
.av{position:relative;display:block;width:72px;height:72px;padding:2px;border-radius:20px;border:2px solid var(--c);background:var(--bg);animation:breathe 4.6s ease-in-out infinite}
.av svg{display:block;border-radius:16px}
.s1 .av{animation-delay:-1.3s}.s2 .av{animation-delay:-2.4s}.s3 .av{animation-delay:-3.5s}
.crown{position:absolute;top:-9px;right:-9px;width:24px;height:24px;border-radius:50%;z-index:3;display:grid;place-items:center;color:var(--accent);background:var(--bg);border:1.5px solid rgba(255,207,63,.6)}
.vb{position:absolute;bottom:-7px;left:-7px;width:24px;height:24px;border-radius:50%;z-index:3;display:grid;place-items:center;background:var(--bg);color:var(--c);border:1.5px solid var(--c)}
.vb.mu{color:var(--danger);border-color:var(--danger)}
.wv{position:absolute;bottom:-6px;right:-9px;width:28px;height:22px;border-radius:11px;z-index:3;display:flex;align-items:center;justify-content:center;gap:2.5px;background:var(--bg);border:1.5px solid var(--c)}
.wv i,.wv2 i{width:2.5px;border-radius:2px;background:var(--c);height:11px;animation:wave .9s ease-in-out infinite}
.wv i:nth-child(1){height:6px}.wv i:nth-child(3){height:8px;animation-delay:-.3s}.wv i:nth-child(2){animation-delay:-.6s}
.seat.spk .av{box-shadow:0 0 0 2px var(--bg),0 0 0 5px var(--c);animation:breathe 4.6s ease-in-out infinite,ring 1.4s ease-in-out infinite}
.seat.ing .av{filter:saturate(.3) brightness(.62);animation:none}
.seat.ing .back{opacity:.4}
.seat.ing .nm{color:var(--muted)}
.seat.picked{background:rgba(255,255,255,.05);box-shadow:0 0 0 6px rgba(255,255,255,.05)}

/* an empty chair invites */
.seat.empty{--c:var(--iconFaint)}
.empty .back{background:none;border-style:dashed;border-color:var(--borderLit)}
.hole{position:absolute;inset:6px;border-radius:50%;display:grid;place-items:center;color:var(--text);background:var(--bg);border:1.5px dashed var(--faint)}
.call{position:absolute;inset:-2px;border-radius:50%;border:1.5px solid var(--faint);opacity:0}
.inv{font:500 14px/19px var(--ui);color:var(--muted)}

/* ---------- voice row ---------- */
.voice{flex:none;margin:14px 16px 0;height:52px;border-radius:14px;display:flex;align-items:center;gap:10px}
.vnone{visibility:hidden}
.vjoin{width:calc(100% - 32px);padding:0 14px;background:var(--surface);border:1px solid var(--border);color:var(--text)}
.vjoin b{font:500 15px/1 var(--ui)}
.vjoin small{margin-inline-start:auto;color:var(--faint);font:400 12px/1 var(--ui)}
.vhint{padding-inline:12px 0;background:var(--surface);border:1px solid var(--borderLit)}
.von{padding-inline:4px 4px;background:var(--surface);border:1px solid var(--border)}
.von.open{border-color:rgba(54,201,240,.55)}
.vt{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.vt b{font:500 14.5px/16px var(--ui);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vt small{font:400 11.5px/13px var(--ui);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wv2{flex:none;display:flex;align-items:center;gap:3px;height:22px;--c:var(--text)}
.wv2 i{width:3px;height:16px}
.wv2 i:nth-child(1){height:8px}.wv2 i:nth-child(2){animation-delay:-.6s}.wv2 i:nth-child(3){height:11px;animation-delay:-.3s}.wv2 i:nth-child(4){height:7px;animation-delay:-.45s}
.vbtn{flex:none;height:44px;padding:0 12px;display:flex;align-items:center;gap:6px;border-radius:11px;background:var(--surface2);border:1px solid var(--borderLit);font:500 14px/1 var(--ui)}
.vhint .ib{margin-inline-start:-8px}
.micb{flex:none;width:44px;height:44px;border-radius:11px;display:grid;place-items:center;background:var(--surface2);border:1px solid var(--borderLit);color:var(--muted)}
.micb.on{background:var(--p1);border-color:var(--p1);color:#0f1218}
.micb.mu{color:var(--danger);border-color:var(--dangerBorder);background:var(--dangerSubtle)}
.vleave{flex:none;height:44px;padding:0 12px;border-radius:11px;color:var(--muted);font:500 13px/1 var(--ui)}
.vpub{justify-content:center;gap:8px;color:var(--faint);font:400 13px/1 var(--ui)}

/* ---------- footer: one gold action ---------- */
.foot{margin-top:auto;padding:0 16px 32px;display:flex;flex-direction:column;gap:8px}
.help{text-align:center;color:var(--muted);font:400 13px/18px var(--ui);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cta{width:100%;height:56px;border-radius:12px;display:flex;align-items:center;justify-content:center;gap:9px;font:700 17px/1 var(--ui);color:var(--onAccent);
  background:linear-gradient(180deg,#ffe08a,#ffcf3f 45%,#f5c21f);box-shadow:inset 0 1.5px 0 rgba(255,255,255,.55),0 4px 0 var(--accentShadow)}
.cta .ic{stroke-width:2.6}
.cta.on{color:var(--success);background:linear-gradient(180deg,var(--surface2),var(--surface));border:1.5px solid rgba(64,226,159,.6);box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 4px 0 var(--border)}
.cta.on small{font:400 13px/1 var(--ui);color:var(--muted);margin-inline-start:4px}
.cta.off{color:var(--faint);background:var(--surface2);border:1px solid var(--border);box-shadow:none;cursor:default}

/* ---------- sheets ---------- */
.scrim{position:absolute;inset:0;background:var(--scrim);z-index:10}
.sheet{position:absolute;left:0;right:0;bottom:0;z-index:11;padding:8px 12px 22px;border-radius:24px 24px 0 0;background:var(--surface);border:1px solid var(--border);border-bottom:0}
.sheet.static{position:static;border-bottom:1px solid var(--border);border-radius:24px}
.hd{display:block;width:40px;height:4px;border-radius:2px;background:var(--border);margin:0 auto 6px}
.who{display:flex;align-items:center;gap:12px;padding:4px 4px 10px;border-bottom:1px solid var(--border);margin-bottom:4px}
.av.sm{flex:none;width:52px;height:52px;border-radius:14px;animation:none}
.av.sm svg{border-radius:10px}
.stx{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.stx b{font:500 15.5px/18px var(--ui);display:flex;align-items:center;gap:6px}
.who .stx b{font-weight:700;font-size:17px}
.stx small{font:400 12.5px/15px var(--ui);color:var(--muted);display:flex;align-items:center;gap:6px}
.srow{width:100%;min-height:52px;padding:0 6px;display:flex;align-items:center;gap:12px;border-radius:12px}
.si{flex:none;width:36px;height:36px;border-radius:10px;display:grid;place-items:center;background:var(--surface2);color:var(--muted)}
.srow.dg b{color:var(--danger)}
.srow.dg .si{background:var(--dangerSubtle);color:var(--danger)}
.sep{display:flex;align-items:center;gap:8px;height:22px;margin:0 6px;color:var(--faint);font:500 11.5px/14px var(--ui)}
.sep::after{content:"";flex:1;height:1px;background:var(--border)}
.seg{display:flex;gap:8px;padding:8px 4px 4px}
.seg button{flex:1;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;gap:6px;background:var(--surface2);border:1px solid var(--border);color:var(--muted);font:500 15px/1 var(--ui)}
.seg button.on{border:1.5px solid var(--text);color:var(--text);font-weight:700}
.trow{display:flex;align-items:center;gap:12px;min-height:60px;padding:6px 6px 0;margin-top:8px;border-top:1px solid var(--border)}
.tog{flex:none;width:48px;height:28px;border-radius:14px;background:var(--surface2);border:1px solid var(--borderLit);position:relative}
.tog i{position:absolute;top:3px;right:3px;width:20px;height:20px;border-radius:50%;background:var(--faint)}

/* ---------- small states ---------- */
.smalls{display:flex;gap:24px;align-items:flex-start;padding:18px;border-radius:24px;border:1px dashed var(--border)}
.col{width:364px;flex:none;display:flex;flex-direction:column;gap:22px;font:400 14px/18px var(--ui)}
.mini h4{font:500 12.5px/16px var(--ui);color:var(--muted);margin-bottom:8px}
.mini .cta{margin-bottom:12px}
.mini .cap{margin:-4px 0 12px;color:var(--faint);font:400 12px/16px var(--ui)}
.mini .voice{margin:0 0 8px;width:100%}
.mini .plate{margin:0}
.dialog{padding:18px 16px 14px;border-radius:20px;background:var(--surface);border:1px solid var(--border)}
.dialog b{font:700 17px/22px var(--ui)}
.dialog p{margin-top:6px;color:var(--muted);font:400 14px/20px var(--ui)}
.dbtns{display:flex;gap:8px;margin-top:14px}
.db{flex:1;height:48px;border-radius:12px;text-align:center;background:var(--surface2);border:1px solid var(--border);font:500 15px/1 var(--ui)}
.db.dgr{color:var(--danger);border-color:var(--dangerBorder);background:var(--dangerSubtle);font-weight:700}

/* ---------- legend ---------- */
.legend{max-width:1600px;margin:44px auto 0;display:grid;grid-template-columns:minmax(0,1.9fr) minmax(0,1fr);gap:8px 40px;align-items:start}
.legend h2{font:700 18px/24px var(--ui);margin-bottom:10px;grid-column:1}
.legend table{grid-column:1;width:100%;border-collapse:collapse;font:400 13.5px/19px var(--ui)}
.legend th,.legend td{text-align:start;vertical-align:top;padding:8px 10px;border-bottom:1px solid var(--border)}
.legend thead th{color:var(--faint);font-weight:500;font-size:12.5px}
.legend tbody th{font-weight:700;white-space:nowrap;color:var(--text)}
.legend td{color:var(--muted)}
.zones{grid-column:2;grid-row:1 / span 2}
.zones h2{margin-top:0}
.zones h2:not(:first-child){margin-top:22px}
.zones ol{padding:0 20px 0 0;color:var(--muted);font:400 13.5px/22px var(--ui)}
.zones b{color:var(--text);font-weight:500}
.zones p{color:var(--muted);font:400 13.5px/20px var(--ui)}

/* ---------- 0.4: strip, countdown, away, locked, modal, room settings, short screen ---------- */
.top.sub{margin-top:52px;padding-top:20px;border-top:1px solid var(--border)}
.top h2{font:700 21px/27px var(--ui)}
.top .stat{color:var(--text)}
.top .stat b{color:var(--success);font-weight:700}
.ib.dis{opacity:.35;cursor:default}
.vis.lk{color:var(--text);border-color:var(--faint)}
.strip{gap:10px;padding-inline:10px 6px}
.strip .stt{flex:1;min-width:0;font:500 13.5px/17px var(--ui);color:var(--text)}
.strip.conn{border-color:var(--borderLit)}
.strip.warn{border-color:rgba(255,207,63,.55);background:linear-gradient(var(--accentSubtle),var(--accentSubtle)),var(--surface)}
.strip.err{border-color:var(--dangerBorder);background:linear-gradient(var(--dangerSubtle),var(--dangerSubtle)),var(--surface)}
.strip.pub{border-color:rgba(64,226,159,.45);padding-inline-end:0}
.sic{flex:none;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;background:var(--surface2);color:var(--muted)}
.warn .sic{color:var(--accent)}.err .sic{color:var(--danger)}.pub .sic{color:var(--success)}
.sact{flex:none;height:44px;padding:0 8px;color:var(--text);font:500 13.5px/1 var(--ui);text-decoration:underline;text-underline-offset:3px}
.strip .ib.sm{margin-inline-start:-8px}
.spin{flex:none;width:28px;height:28px;display:flex;align-items:center;justify-content:center;gap:3px}
.spin i{width:5px;height:5px;border-radius:50%;background:var(--muted)}
.cd{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;align-items:center;gap:8px}
.cd small{font:400 13px/16px var(--ui);color:var(--muted)}
.cd b.num{font:600 128px/92px var(--num);font-stretch:75%;padding-top:14px;color:var(--text)}
.tx.ent{align-items:center}
.seat.away .av,.seat.away .back,.seat.away .lb{opacity:.5}
.seat.away .av{animation:none}
.empty.off .hole{color:var(--faint);border-color:var(--iconFaint)}
.scene.dim{opacity:.5}
.foot.none .help{height:82px;display:flex;align-items:center;justify-content:center;white-space:normal}
.dialog.float{position:absolute;left:24px;right:24px;top:50%;transform:translateY(-50%);z-index:11}
.dialog b{display:block}
.db.gold{flex:1.15;color:var(--onAccent);font-weight:700;border:0;background:linear-gradient(180deg,#ffe08a,#ffcf3f 45%,#f5c21f);box-shadow:inset 0 1.5px 0 rgba(255,255,255,.55),0 3px 0 var(--accentShadow)}
.db.strong{font-weight:700;border-color:var(--faint)}
.hdr .ib.bk{color:var(--text)}
.set{flex:1;min-height:0;padding:8px 16px 24px;display:flex;flex-direction:column}
.lockrow{width:100%;min-height:68px;padding:10px 12px;display:flex;align-items:center;gap:12px;border-radius:14px;background:var(--surface);border:1px solid var(--border)}
.tog.on{background:rgba(64,226,159,.16);border-color:var(--success)}
.tog.on i{right:auto;left:3px;background:var(--success);display:grid;place-items:center}
.tog.on i::after{content:"✓";font:700 12px/1 var(--ui);color:#0f1218}
.sech{display:flex;align-items:baseline;justify-content:space-between;margin-top:18px;padding:0 2px 6px}
.sech b{font:700 15px/20px var(--ui)}
.sech span{font:400 12.5px/16px var(--ui);color:var(--faint)}
.note{color:var(--muted);font:400 12.5px/17px var(--ui);padding:0 2px 10px}
.plist{border-radius:14px;background:var(--surface);border:1px solid var(--border);padding-inline:12px 7px}
.prow{--c:var(--borderLit);min-height:60px;display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--border)}
.prow:last-child{border-bottom:0}
.av.s40{width:40px;height:40px;border-radius:12px;padding:1.5px;border-width:1.5px}
.av.s40 svg{border-radius:9px}
.bst{display:inline-flex;align-items:center;gap:4px}
.bst.b{color:var(--danger)}
.rb{flex:none;height:44px;min-width:60px;padding:0 13px;border-radius:11px;background:var(--surface2);border:1px solid var(--borderLit);font:500 14px/1 var(--ui);text-align:center}
.rb.dg{color:var(--danger);border-color:var(--dangerBorder);background:var(--dangerSubtle)}
.pempty{padding:18px 4px;color:var(--faint);font:400 13.5px/18px var(--ui);text-align:center}
.phone.short{height:736px}
.short .scene{height:396px}
.short .table{height:200px}
.short .s0,.short .s3{top:276px}
.mini .plate{margin:0 0 8px}
.mini .dialog{margin-bottom:10px}
.cap2{margin:-14px 0 0;color:var(--faint);font:400 12px/16px var(--ui)}
.vars{margin:0;padding:0 18px 0 0;color:var(--muted);font:400 12.5px/19px var(--ui)}
.tip{display:flex;align-items:center;gap:8px;min-height:44px;padding:8px 12px;margin-bottom:10px;border-radius:12px;background:var(--surface);border:1px solid var(--border);font:500 13.5px/18px var(--ui)}
.tip .ic{color:var(--muted)}
.tip.err{border-color:var(--dangerBorder)}.tip.err .ic{color:var(--danger)}
.cdrow{display:flex;justify-content:space-around;align-items:center;height:84px;margin-bottom:10px;border-radius:16px;background:linear-gradient(180deg,#252c3a,#181c26);border:1.5px solid rgba(64,226,159,.7);direction:ltr}
.cdrow .num{font:600 60px/44px var(--num);font-stretch:75%;padding-top:8px}

/* ---------- ambient motion: only when motion is allowed ---------- */
@keyframes dots{0%,100%{opacity:.3}40%{opacity:1}}
.spin i{animation:dots 1.2s ease-in-out infinite}
.spin i:nth-child(2){animation-delay:.2s}.spin i:nth-child(3){animation-delay:.4s}
@keyframes breathe{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}
@keyframes pool{0%,100%{opacity:.75}50%{opacity:1}}
@keyframes call{0%{transform:scale(1);opacity:.55}70%,100%{transform:scale(1.32);opacity:0}}
@keyframes wave{0%,100%{transform:scaleY(.45)}50%{transform:scaleY(1)}}
@keyframes ring{0%,100%{box-shadow:0 0 0 2px var(--bg),0 0 0 5px var(--c),0 0 0 6px color-mix(in srgb,var(--c) 32%,transparent)}50%{box-shadow:0 0 0 2px var(--bg),0 0 0 5px var(--c),0 0 0 10px color-mix(in srgb,var(--c) 10%,transparent)}}
@keyframes colon{0%,49%{opacity:1}50%,100%{opacity:.25}}
.pool{animation:pool 7s ease-in-out infinite}
.call{animation:call 3.2s ease-out infinite}
.s2 .call{animation-delay:-1.1s}.s3 .call{animation-delay:-2.2s}
.clock i{animation:colon 1s steps(1) infinite}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none !important;transition:none !important}}
html.rm *,html.rm *::before,html.rm *::after{animation:none !important}
`;

// The avatars' own idle blink (packages/avatars motionCss), only when motion is allowed.
const blink = (() => {
  const all = motionCss('.phone');
  const keep = all.split(/(?=@keyframes|\.phone )/).filter((b) => /blink/.test(b)).join('');
  return keep ? `@media (prefers-reduced-motion:no-preference){${keep}}` : '';
})();

const js = `
(function(){
  var q=location.search;
  if(/[?&]rm\\b/.test(q))document.documentElement.classList.add('rm');
  var only=(q.match(/[?&]only=([\\w,+]+)/)||[])[1];
  if(only){var want=only.split(',');document.querySelectorAll('.grid>.board').forEach(function(x){var n=x.querySelector('.vbn');var id=x.classList.contains('wide')?(x.querySelector('.cdrow')?'s2':'s1'):n.textContent;if(want.indexOf(id)<0)x.style.display='none'});
    document.querySelectorAll('.grid').forEach(function(g){if(!g.querySelector('.board:not([style*="none"])'))g.style.display='none'});
    document.querySelectorAll('.top').forEach(function(t){t.style.display='none'});if(!/[?&]leg\\b/.test(q))document.querySelector('.legend').style.display='none';document.body.style.padding='12px'}
  if(!/[?&]measure\\b/.test(q))return;
  var out={small:[],outside:[],clipped:[],ends:[]};
  document.querySelectorAll('.phone').forEach(function(ph,pi){
    var pr=ph.getBoundingClientRect(),sheet=ph.querySelector('.sheet');
    ph.querySelectorAll('button,[role=button]').forEach(function(el){
      var r=el.getBoundingClientRect(),slop=+(el.getAttribute('data-slop')||0);
      if(Math.min(r.width,r.height+2*slop)<44)out.small.push([pi+1,el.className,Math.round(r.width),Math.round(r.height)]);
    });
    ph.querySelectorAll('.hdr *,.plate,.plate *,.seat,.seat *,.voice,.voice *,.foot *,.gc,.gc *,.cd *,.lamp,.dialog,.dialog *,.set *').forEach(function(el){
      var r=el.getBoundingClientRect();if(!r.width)return;
      if(r.left<pr.left-0.5||r.right>pr.right+0.5||r.bottom>pr.bottom+0.5)out.outside.push([pi+1,el.className||el.tagName,Math.round(r.left-pr.left),Math.round(r.right-pr.left)]);
      if(el.scrollWidth>el.clientWidth+1&&getComputedStyle(el).overflow==='hidden')out.clipped.push([pi+1,el.className,el.textContent.trim().slice(0,30)]);
    });
    var R=function(sel){var e=ph.querySelector(sel);if(!e)return null;var r=e.getBoundingClientRect();return [Math.round(r.top-pr.top),Math.round(r.bottom-pr.top)]};
    var last=ph.querySelector('.set')?ph.querySelector('.set').lastElementChild.getBoundingClientRect():null;
    out.ends.push({frame:pi+1,h:Math.round(pr.height),plate:R('.plate'),scene:R('.scene'),table:R('.table'),voice:R('.voice'),help:R('.foot .help'),cta:R('.foot .cta'),sheet:R('.sheet'),dialog:R('.dialog.float'),setEnd:last?Math.round(last.bottom-pr.top):null});
  });
  var sz={};[['cta','.foot .cta'],['seat','.seat'],['gameCard','.gc.btn'],['leave','.leave'],['gear','.hdr .ib.end'],['copy','.plate .ib'],['vjoin','.vjoin'],['vbtn','.vbtn'],['micb','.micb'],['vleave','.vleave'],['srow','.srow'],['lamp','.lamp'],['table','.table'],['av','.seat .av']].forEach(function(p){
    var el=document.querySelector(p[1]);if(el){var r=el.getBoundingClientRect();sz[p[0]]=Math.round(r.width)+'x'+Math.round(r.height)}});
  out.sizes=sz;out.pageH=Math.ceil(document.documentElement.scrollHeight);
  var pre=document.createElement('pre');pre.id='measure';pre.textContent=JSON.stringify(out);document.body.appendChild(pre);
})();`;

const html = `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>סודוקו פייט · החדר: שולחן המשחק (העיצוב הסופי)</title>
<style>${css}${blink}</style>
</head>
<body>
<header class="top">
  <h1>החדר: שולחן המשחק</h1>
  <p class="stat"><b>זה העיצוב שאושר למסך החדר</b> [R70], ${L('26.11.2026')}. האפיון: <bdi dir="ltr">docs/05-ROOMS-SPEC.md</bdi>, גרסה ${L('0.4')}, סעיף ${L('17.5')}. איפה שהלוח והאפיון שונים, האפיון קובע. שלושת הקבצים האחרים בתיקייה (<bdi dir="ltr">concept-table</bdi>, <bdi dir="ltr">concept-stage</bdi>, <bdi dir="ltr">concept-lounge</bdi>) הם הכיוונים שנבדקו, ונשארים כתיעוד.</p>
  <p>החדר הוא מקום: שולחן אחד, וארבעה מקומות סביבו. מי שנכנס מתיישב, מקום פנוי הוא כיסא ריק שמזמין, ומי שמוכן מדליק נורית על השולחן. במרכז השולחן מונח המשחק הבא. מעל השולחן שלט אחד עם הקוד, ומתחתיו שורת הקול וכפתור זהוב אחד שאומר מה עושים עכשיו. כל השאר במרחק הקשה אחת: על שחקן, על הכרטיס שבמרכז השולחן, או על ההגדרות.</p>
</header>
<main class="grid">
${F.join('\n')}
${small}
</main>
<header class="top sub">
  <h2>המצבים שהלוח הראשון לא צייר</h2>
  <p>נוספו בגרסה ${L('0.4')} של האפיון (סעיף ${L('17.5')}): ספירה, ניתוק, "החדר ייסגר בסוף המשחק", בעל החדר לא בחדר כרגע, נעול, הוצאה וסגירה, ושאלת היציאה. כולם משתמשים באותם אזורים, ואף אחד מהם לא מזיז את השולחן.</p>
</header>
<main class="grid">
${G.join('\n')}
</main>
<header class="top sub">
  <h2>הגדרות החדר, ומסך נמוך</h2>
  <p>"חסומים" נמצאת בהגדרות החדר, במרחק הקשה אחת מהשולחן [R68]. המסגרת האחרונה בודקת את הכלל למסך נמוך.</p>
</header>
<main class="grid">
${H.join('\n')}
${small2}
</main>
${legend}
<script>${js}</script>
</body>
</html>
`;
const OUT = resolve(HERE, '../room-lounge-final.html');
writeFileSync(OUT, html);
console.log('wrote', OUT, 'bytes', html.length, 'blink css', blink.length);
