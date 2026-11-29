import { L, N, ic, gl, glo, flag, av, btn, hdr, lg, nav, NAV5, board, mini, dlg, vrow, vblock } from './lib.mjs';
import { settings20, gate20 } from './frames5.mjs';

// The settings sheet of version 0.4, the rating gate (A/B) and the Rooms tab boards that were here were redrawn on 29.11.2026 in
// frames5.mjs, as the app looks now (stage 20). What stays here: the phase-A1 settings, the owner's dialogs, and the old tab
// frame that the part "חדרים שהייתי בהם" (sec8) still shows.

// ---------- banned list, owner dialogs ----------
const banRow = (n, l, s, a) => `<div class="seat pad" style="padding-inline-end:6px">${av(l)}<span class="seat-m"><bdi dir="ltr" class="nm">${n}</bdi>${s ? `<span class="seat-s" style="font-size:12.5px">${s}</span>` : ''}</span>${a}</div>`;
const stBanned = `<span class="rowx g4" style="color:var(--danger)">${ic('block', 12)}חסום</span>`;
const stKicked = `<span class="rowx g4">${ic('clock', 12)}הוצא · עוד ${L(23)} שעות</span>`;
const undo = btn('slate h40', 'בטל', '', 'margin-bottom:0');
const banIt = btn('dangerb h40', 'חסום מהחדר', '', 'margin-bottom:0;font-size:14px;padding:0 12px');
const banned = board({
  title: 'Room settings · Phase A1', he: 'הגדרות החדר בשלב א1: נעילה, "חסומים", ו"היו כאן במפגש הזה"', phase: 'a1',
  body: `${hdr({ title: 'הגדרות החדר', sub: `החדר של ${L('MosheG')}` })}<div class="body" style="gap:8px">
    <section class="card rowx g12" style="min-height:64px;padding:8px 12px">${ic('doorc', 22, 'color:var(--muted)')}<span class="col f1 g4"><b style="font:500 16px/19px var(--ui)">נעל את החדר</b><span class="cap">אף אחד חדש לא נכנס, עד שתפתח או עד שהחדר נסגר</span></span><span class="tg"></span></section>
    <div class="lbl" style="margin-top:8px">חסומים<span>${L(2)} מתוך ${L(100)}</span></div>
    <span class="cap">מי שנכנס לחדר שלך בקוד חוזר אליו בהקשה אחת, כשהחדר פתוח. חסימה מהחדר מונעת את זה.</span>
    ${banRow('Troll_77', 'T', stBanned, undo)}
    ${banRow('xX_Rage', 'X', stBanned, undo)}
    ${banRow('Kofi_A', 'K', stKicked, undo)}
    <div class="lbl" style="margin-top:8px">היו כאן במפגש הזה</div>
    ${banRow('Zoe.Q', 'Z', '', banIt)}
    ${banRow('Lior.K', 'L', '', banIt)}
  </div>`,
  extra: `<h4>מצבים</h4>${mini('check', 's', 'לא חסמת אף אחד מהחדר', 'חוסמים מהחלון של שחקן בחדר, או מ"היו כאן במפגש הזה"')}${mini('alert', 'w', `הגעת ל־${L(100)} חסומים.`, 'בטל חסימה כדי לחסום שחקן נוסף. "הוצא מהחדר" ממשיך לעבוד.')}
    <h4>"בטל": שאלה קצרה לפני הביטול</h4>
    ${dlg({ st: true, icon: 'block', t: `לבטל את החסימה של ${L('Troll_77')}?`, p: 'אפשר יהיה להיכנס שוב לחדר שלך, עם הקוד או הקישור.', acts: `${btn('gold h48 fill', 'השאר חסום', '', 'flex:1.4 1 0')}${btn('slate skew h48 fill', 'בטל חסימה')}` })}`,
  notes: [
    '<b>[R67] [R68]</b> שתי דרגות: "חסום מהחדר" (קבוע, עד 100) ו"הוצא מהחדר" (24 שעות, לא נספר בתקרה). שתיהן ברשימה אחת, ולכל שורה "בטל".',
    'שורה כמו שורת שחקן, בלי צורת מושב (הוא לא בחדר). המצב: אייקון ומילה, לא רק צבע.',
    '"היו כאן במפגש הזה": אורחים שיצאו מאז שהחדר נפתח (עד 10), כדי לחסום מי שהפריע ויצא.',
    'מי שנחסם רואה "החדר הזה לא פתוח כרגע", ולא יודע שנחסם <b>[R69]</b>. החדר נעלם אצלו מ"חדרים שהייתי בהם".',
    '<b>המראה שאושר למסך הזה הוא זה שבלוח השולחן</b> (<bdi dir="ltr">lounge/room-lounge-final.html</bdi>, מסגרות 16 עד 18). כאן הוא מצויר ברכיבים של שאר הלוחות.',
  ],
});
const A2 = (gold, other, danger) => `${btn('gold h48 fill', gold, '', danger ? '' : 'flex:1.4 1 0')}${btn(`${danger ? 'dangerb' : 'slate'} skew h48 fill`, other)}`;
const ownerDialogs = board({
  title: 'Room · Owner dialogs', he: 'שלושה חלונות של בעל החדר, על לוח אחד', phase: 'a1 b c1',
  extra: `<h4>אחרי "עדיין כאן?" בלי תשובה (סעיף 5.5)</h4><div class="toast st"><span class="cir">${ic('lock', 14)}</span>החדר חזר להיות פרטי כי לא הייתה בו פעילות.</div>`,
  body: `<div style="position:absolute;top:44px;left:24px;right:24px;display:flex;flex-direction:column;gap:14px">
    ${dlg({ st: true, icon: 'door', cls: 'd', t: 'לסגור את החדר?', p: `${L(2)} שחקנים בפנים. הם יראו "בעל החדר סגר את החדר."`, acts: A2('הישאר', 'סגור את החדר', true) })}
    ${dlg({ st: true, icon: 'clock', cls: 'w', t: 'עדיין כאן?', p: `החדר שלך פתוח לציבור, ולא הייתה בו פעילות ${L(30)} דקות. בלי תשובה תוך ${L(60)} שניות הוא יחזור להיות פרטי.`, acts: A2('אני כאן', 'הפוך לפרטי') })}
    ${dlg({ st: true, icon: 'globe', cls: 'w', t: 'פתיחה לציבור תסגור את השיחה הקולית. לפתוח?', p: 'בחדר ציבורי אין צ\'אט קולי. מי שמחובר לשיחה ינותק.', acts: A2('ביטול', 'פתח לציבור') })}
  </div>`,
  notes: [
    'חלון ממורכז (§14.2). הבחירה הבטוחה היא תמיד הכפתור הזהב והרחב, כמו בכניעה; השני מוטה איתו (D130).',
    '<b>[R5]</b> סגירה עם אורחים (א1). <b>[R41]</b> "עדיין כאן?" (ב). <b>[R44]</b> פתיחה לציבור בזמן שיחה (ג1).',
  ],
});

// ---------- the Rooms tab ----------
const seatsPill = (n) => `<span class="seats">${[0, 1, 2, 3].map((s) => (s < n ? gl(s, 11, '#eef1f6') : glo(s, 11))).join('')}${N(`${n}/4`)}</span>`;
const stateTag = (k) => (k === 'wait' ? `<span class="tag ok">${ic('clock', 12)}ממתינים</span>` : k === 'game' ? `<span class="tag">${ic('swords', 12)}במשחק</span>` : `<span class="tag">מלא</span>`);
function rc(o) {
  const p = (n, st = '') => (o.pins ? `<i class="pin"${st ? ` style="${st}"` : ''}>${n}</i>` : '');
  const action = o.lock
    ? `<span class="ib plain" style="color:var(--muted)">${ic('lock', 20)}</span>`
    : o.state === 'full'
      ? ''
      : `${btn('slate h40', 'הצטרף')}${p(8)}`;
  return `<article class="tcard rc${o.dim ? ' dim' : ''}">
    <div class="r1">${av(o.name[0].toUpperCase(), { cls: 's44' })}${p(1)}
      <span class="t"><b>החדר של ${L(o.name)}</b><span style="position:relative">${flag(o.cc)}${lg(o.tier)}${N(o.rating, 17, 'var(--accent)')}<span>· ${o.type}</span>${p(2, 'position:absolute;inset-inline-start:-13px;top:1px;margin:0')}</span></span>
      ${action}
    </div>
    <div class="r2">${seatsPill(o.n)}${p(4)}${stateTag(o.state)}${p(5)}${o.together ? `<span class="tag gold">שיחקתם יחד</span>` : ''}</div>
    <div class="r2" style="flex-wrap:nowrap">${
      o.lock
        ? `<span class="rowx g4" style="color:var(--accent)">${ic('lock', 13)}${o.lock}</span>`
        : `<span class="rowx g4">${ic(o.gate ? 'filter' : 'check', 13)}${o.gate || 'פתוח לכולם'}</span>${p(6)}`
    }${o.tagline ? `<span>· ${o.tagline}</span>${p(3)}` : ''}<span class="tag" style="margin-inline-start:auto">${L(o.lang || 'HE')}</span>${p(7)}</div>
  </article>`;
}
const R = {
  lior: { name: 'Lior.K', cc: 'IL', tier: 'gold', rating: 1310, type: 'מהיר', n: 2, state: 'wait', together: true },
  zoe: { name: 'Zoe.Q', cc: 'GB', tier: 'gold', rating: 1365, type: 'מהיר', n: 1, state: 'wait', gate: `מהיר ${L('1100–1400')}`, lang: 'EN', tagline: 'משחקים ברצינות' },
  kofi: { name: 'Kofi_A', cc: 'GH', tier: 'silver', rating: 1140, type: 'רגיל', n: 3, state: 'game', lang: 'EN' },
  nina: { name: 'NinaVolt', cc: 'DE', tier: 'diamond', rating: 1420, type: 'קשה', n: 4, state: 'full', dim: true, lang: 'DE' },
  aiko: { name: 'Aiko_M', cc: 'JP', tier: 'diamond', rating: 1480, type: 'מהיר', n: 2, state: 'wait', dim: true, lock: `דרוש מהיר ${L('1400+')} · שלך ${L(1342)}`, lang: 'JA' },
};
const myRoom = (open) => `<section class="tcard rowx g12" style="height:64px;padding:0 12px"><span class="cir l" style="border-radius:12px;background:var(--surface2);color:var(--text)">${ic('door', 22)}</span><span class="col f1 g4"><b style="font:700 16px/19px var(--ui)">החדר שלי</b><span class="cap rowx g6">${open ? `<i class="dotok"></i>פתוח · ציבורי · ${L(2)} בפנים` : 'סגור'}</span></span>${btn('gold h40', 'כנס לחדר')}</section>`;
const searchRow = (val) => `<div class="rowx g8"><div class="inp f1${val ? ' foc' : ''}">${ic('search', 18)}${val ? `<bdi dir="ltr">${val}</bdi>` : 'שם בעל החדר או קוד'}${val ? `<span style="margin-inline-start:auto">${ic('close', 16)}</span>` : ''}</div>${btn('slate h40', 'הצטרף עם קוד', '', 'margin-bottom:0')}</div>`;
const box = (on) => `<i style="display:inline-flex;width:14px;height:14px;border-radius:4px;border:1.5px solid currentColor;align-items:center;justify-content:center">${on ? ic('check', 10) : ''}</i>`;
const filters = (sel = 0) => `<div class="rowx g6">${['הכל', 'מהיר', 'רגיל', 'קשה'].map((t, i) => `<span class="chip sm${i === sel ? ' on' : ''}">${t}</span>`).join('')}</div>
  <div class="rowx g6"><span class="chip xs">${box(false)}רק שאפשר להיכנס</span><span class="chip xs">${box(false)}השפה שלי</span></div>`;
export const tabShell = (inner, { open = false, val = '', sel = 0, over = '', visited = '' } = {}) => `${hdr({ title: 'חדרים', big: true, back: '' })}
  <div class="body" style="top:100px;gap:10px">${myRoom(open)}${searchRow(val)}${visited}${filters(sel)}${inner}</div>${nav('rooms', NAV5)}${over}`;
/** The cast of "חדרים שהייתי בהם": seven rooms, in the order of spec 8.8 (enterable first, then full, then closed; by last visit inside each group). */
export const VISITED = [
  { name: 'Dana', letter: 'D', st: 'open', n: 2 },
  { name: 'Lior.K', letter: 'L', st: 'game', n: 3 },
  { name: 'NinaVolt', letter: 'N', st: 'full', n: 4 },
  { name: 'Avi', letter: 'A', st: 'closed' },
  { name: 'Kofi_A', letter: 'K', st: 'closed' },
  { name: 'Zoe.Q', letter: 'Z', st: 'closed' },
  { name: 'Noa_B', letter: 'N', st: 'closed' },
];
const visitedTab = `<div class="col" data-m="block">${vblock(VISITED.slice(0, 3).map((r) => vrow(r)), VISITED.length)}</div><div class="lbl" style="margin-top:4px" data-m="public-title">חדרים ציבוריים</div>`;
export const tabVisited = board({
  title: 'Rooms · Tab, visited rooms on top', he: '"חדרים שהייתי בהם" בראש הלשונית, מעל הרשימה הציבורית', phase: 'b',
  body: tabShell(`<div data-m="first-card">${rc(R.zoe)}</div>${rc(R.kofi)}`, { visited: visitedTab }),
  extra: `<h4>אותו בלוק, כשיש חדר אחד בלבד</h4><div class="col">${vblock([vrow(VISITED[0])], 1)}</div>
    <h4>כשאין חדרים שהייתי בהם</h4><span class="cap">הבלוק לא מוצג בכלל, גם לא הכותרת: הלשונית נראית כמו בלוח "Rooms · Tab, lobby cards".</span>
    <h4>הצעה של העיצוב, לא באפיון: כשאף חדר לא פתוח, שורה אחת</h4>
    <div class="vlist"><div class="vr" style="height:48px;padding-inline-end:10px"><i class="vdot o"></i><span class="vt"><b style="font-weight:500;font-size:14px">${L(4)} חדרים שהייתי בהם · סגורים כרגע</b></span><span class="link" style="font-size:13px">הצג הכל</span></div></div>
    <span class="cap">כך חדרים סגורים לא דוחקים את הרשימה הציבורית למטה, וחדר שנפתח מופיע מיד כשורה מלאה.</span>`,
  notes: [
    '<b>[R64]</b> זה מה שמשה ביקש: חדר שהצטרפתי אליו בעבר מופיע בראש רשימת החדרים. אותו בלוק ואותה שורה כמו במסך "הצטרף עם קוד".',
    'הסדר: "החדר שלי", חיפוש ו"הצטרף עם קוד", <b>"חדרים שהייתי בהם"</b> (עד שלוש שורות, ו"הצג הכל"), ואז הרשימה הציבורית עם הסינון שלה.',
    'חדר שמופיע בבלוק לא מוצג שוב ברשימה שמתחת. מי שנכנס בעבר רק מהרשימה נכנס שוב רק כשהחדר ציבורי והוא עומד בשער <b>[R65]</b>.',
    `<b>המחיר, מדוד:</b> עם שלוש שורות, הרשימה הציבורית מתחילה ב־${L(452)}, והכרטיס הראשון ב־${L(574)}: כרטיס ציבורי אחד נראה מעל הניווט, במקום שלושה. ההצעה של העיצוב למטה, וב־<bdi dir="ltr">README</bdi>.`,
  ],
});

export const sec3 = {
  id: 'settings', h: 'הגדרות החדר ושער הדירוג',
  intro: 'בשלב א1 יש במסך רק נעילה ו"חסומים"; שלב א2 הוסיף סגנון וקוד. שלב 20 (רוענן ב־29.11.2026, כמו המסך באפליקציה היום) מוסיף כרטיס "מי יכול להיכנס": פרטי או ציבורי, שער הדירוג לכל סוג משחק, ושפת החדר. והמצב הנעול מתחת לסף ה־XP.',
  boards: [banned, settings20, gate20, ownerDialogs],
};
