import { L, N, ic, gl, glo, flag, av, btn, hdr, visP, visG, lg, nav, NAV5, seat, emptySeat, more, board, ab, mini, dlg, MINUS } from './lib.mjs';

// ---------- the cast ("me" is always P1 and ●) ----------
export const ME = { s: 0, name: 'MosheG', letter: 'M', cc: 'IL', rating: 1342, me: true };
export const DANA = { s: 1, name: 'Dana', letter: 'D', cc: 'IL', rating: 1190 };
export const AVI = { s: 2, name: 'Avi', letter: 'A', cc: 'IL', rating: 1305 };
export const NOA = { s: 3, name: 'Noa_B', letter: 'N', cc: 'US', rating: 1248 };
/** The room code (spec 3.2, R3): six of 24 symbols, at least one letter and one digit, shown upper case, LTR, three and three. */
export const CODE_ALPHABET = '23456789CDFGHJKMNPQRTVWX';
export const CODE_LENGTH = 6;
export const CODE = 'K7M 4QX';

// ---------- room parts ----------
export const codeBig = `<section class="card code"><span class="cap">קוד החדר</span>${N(CODE)}
  <div class="rowx g12" style="align-self:stretch">${btn('slate h48 fill', 'שתף קישור', ic('share', 18))}${btn('slate h48 fill', 'העתק קוד')}</div>
  <span class="cap c">הקוד קבוע: שולחים אותו לחברים פעם אחת</span></section>`;
export const codeCompact = `<section class="card codec"><span class="col g4 f1"><span class="cap">קוד החדר</span>${N(CODE)}</span>${btn('slate h40', 'שתף קישור', ic('share', 16))}<span class="ib plain">${ic('copy', 20)}</span></section>`;
export const codeHidden = `<div class="strip"><span class="cir">${ic('lock', 14)}</span><span>הקוד מוצג רק למוזמנים</span></div>`;
export const typeOwner = `<section class="col g8"><div class="lbl">סוג משחק<span>רק בעל החדר משנה</span></div><div class="chips"><span class="chip on">מהיר</span><span class="chip">רגיל</span><span class="chip">קשה</span></div></section>`;
export const typeGuest = `<section class="col g8"><div class="lbl">סוג משחק<span>בעל החדר בוחר</span></div><div class="chips"><span class="chip on dis">מהיר</span><span class="chip dis">רגיל</span><span class="chip dis">קשה</span></div></section>`;
export const players = (n, rows, pre = '') => `<section class="col g8"><div class="lbl">שחקנים · ${L(n)} מתוך ${L(4)}</div>${pre}${rows.join('')}</section>`;
export const startBtn = (n, off = false) => btn(`gold${off ? ' off' : ''}`, `התחל משחק · ${L(n)} שחקנים`, ic('play', 16));
export const exitBtn = btn('ghost', 'יציאה מהחדר', ic('close', 16));
export function room({ title = 'החדר של MosheG', vis = 'p', sub, owner = true, parts, over = '', gap = 12, extraBadge = '' }) {
  return `${hdr({
    title,
    sub: `${vis === 'g' ? visG : visP}${extraBadge}<span>${sub || `מהיר · ${L(3)} מתוך ${L(4)}`}</span>`,
    end: owner ? `<span class="ib">${ic('settings', 22)}</span>` : '',
  })}<div class="body" style="gap:${gap}px">${parts.join('')}</div>${over}`;
}

// ---------- phase 0: update required ----------
const update = board({
  title: 'App · Update required',
  he: 'מסך "צריך לעדכן" (חדש)',
  phase: 'p0',
  body: `<div class="state" style="position:absolute;left:24px;right:24px;top:210px">
    <span class="cir xl w">${ic('up', 34)}</span>
    <h3 style="margin-top:8px">צריך לעדכן את האפליקציה</h3>
    <p>הגרסה שמותקנת אצלך ישנה מדי, ולא מתחברת יותר לשרת המשחק. העדכון קצר.</p>
    <span class="tag" style="margin-top:4px">הגרסה שלך ${L('1.2.0')} · נדרשת ${L('1.3.0')}</span>
  </div>
  <div style="position:absolute;left:24px;right:24px;bottom:56px;display:flex;flex-direction:column;gap:12px">${btn('gold h60', 'עדכן בחנות')}</div>`,
  notes: [
    '<b>[R46]</b> חייב להיות בגרסה הראשונה שמגיעה ל־Play. מסך מלא, בלי ניווט תחתון ובלי חזרה.',
    `המספרים לדוגמה: המסך קיים רק מהגרסה שמוסיפה את המנגנון. גרסאות ${L('1.0.4')} עד ${L('1.1.0')} לא יציגו אותו אף פעם (אפיון, סעיף ${L('3.5')}).`,
    'כפתור אחד (זהב, 60). לפי האפיון (סעיף 16.9) המסך מחליף את כל האפליקציה. הוא נסגר אחרי עדכון, וגם כשהשרת מוריד את הגרסה המינימלית <b>[R77]</b>.',
    '<b>[R77]</b> באמצע משחק מקוון המסך לא קופץ: הוא מוצג כשהמשחק נגמר. המראה שלו לא השתנה בגרסה 0.4.',
    '<b>[R54] · אושר:</b> אימון לבד ואימון בשלבים לא נשארים זמינים בגרסה ישנה. אין שורה משנית במסך.',
  ],
});

// ---------- Home ----------
function home(variant) {
  const again = `<div class="tcard rowbtn" style="margin-top:20px">${ic('refresh', 22)}<span class="rt"><b>עוד סיבוב</b><span>מדורג · ${L(2)} שחקנים · רגיל</span></span>${ic('fwd', 20, 'color:var(--iconFaint)')}</div>`;
  const mineA = `<div class="tcard rowbtn" style="margin-top:12px">${ic('door', 22)}<span class="rt"><b>החדר שלי</b><span>סגור · הקש כדי לפתוח</span></span>${ic('fwd', 20, 'color:var(--iconFaint)')}</div>`;
  const halves = `<div class="rowx g12" style="margin-top:20px">
    <div class="tcard rowbtn f1" style="padding:0 8px;gap:8px">${ic('refresh', 22)}<span class="rt"><b>עוד סיבוב</b><span style="font-size:12.5px">${L(2)} שחקנים · רגיל</span></span></div>
    <div class="tcard rowbtn f1" style="padding:0 8px;gap:8px">${ic('door', 22)}<span class="rt"><b>החדר שלי</b><span class="rowx g4" style="font-size:12.5px"><i class="dotok"></i>פתוח · ${L(2)} בפנים</span></span></div>
  </div>`;
  const recent = ['Lior.K', 'Zoe.Q', 'Kofi_A']
    .map(
      (n, i) => `<span class="rowx g8 f1" style="justify-content:center">${av(n[0], { cls: 's36' })}<span class="col g4">${N(['84.5–62', '77–70.5', '91–53.5'][i], 20)}<bdi dir="ltr" class="cap">${n}</bdi></span></span>`,
    )
    .join('<i style="width:1px;height:32px;background:var(--border)"></i>');
  return `<div class="home">
    <header class="rowx" style="height:44px;justify-content:space-between"><div class="wm"><span class="num" dir="ltr"><span style="color:var(--muted)">SUDOKU</span> FIGHT</span><span style="font:500 12px/1 var(--ui);color:var(--muted)">סודוקו פייט</span></div><span class="ib">${ic('settings', 22)}</span></header>
    <section class="tcard" style="margin-top:28px;padding:20px">
      <div class="rowx g16">${av('M', { cls: 'p1 s72' })}<div class="col f1" style="gap:7px"><span class="rowx g8"><bdi dir="ltr" style="font:700 22px/25px var(--ui)">MosheG</bdi>${flag('IL')}</span><span style="color:var(--muted)">ליגת זהב · רמה ${L(14)}</span><div class="prog" style="height:3px;margin-top:3px"><i style="width:79%"></i></div></div></div>
      <div class="rowx g10" style="margin-top:22px"><span style="font:500 13px/1 var(--ui);color:var(--muted)">דירוג</span><i class="f1" style="height:1px;background:var(--border)"></i></div>
      <div class="rowx" style="margin-top:18px">${[['מהיר', 1342], ['רגיל', 1287], ['קשה', 1198]]
        .map(([l, r]) => `<div class="col f1" style="align-items:center;gap:8px"><span style="font:500 13px/1 var(--ui);color:var(--muted)">${l}</span>${N(r, 44, 'var(--accent)')}</div>`)
        .join('<i style="width:1px;height:40px;background:var(--border)"></i>')}</div>
    </section>
    <div style="margin-top:32px">${btn('gold', '<span style="font:700 44px/1 var(--ui)">שחק</span>', '', 'height:96px')}</div>
    ${variant === 'A' ? again + mineA : halves}
    <div class="rowx" style="height:44px;margin-top:28px;justify-content:space-between"><b style="font:700 16px/1 var(--ui)">משחקים אחרונים</b><span style="font:500 14px/1 var(--ui);color:var(--muted)">הכל</span></div>
    <div class="rowx" style="height:56px;margin-top:4px">${recent}</div>
  </div>${nav('home', NAV5)}`;
}
const homeAB = ab('"החדר שלי" במסך הבית', 'סעיף 11.2, [R20]. אושר ב־26.11.2026, כולל הסתירה מול המקור (20.3): חצי שורה, ליד "עוד סיבוב". הניווט מצויר עם חמש לשוניות (שלב ב); בשלב א1 יש ארבע.', [
  board({
    v: 'A', title: 'Home · My room row', he: 'שורה נפרדת מתחת ל"עוד סיבוב" · החדר סגור', phase: 'a1', st: 'no',
    body: home('A'),
    notes: [
      'אותו <b>RowButton</b> כמו "עוד סיבוב" (64, כרטיס מישוש D125), עם אייקון הדלת החדש.',
      '<b>לא נכנס:</b> ב־360×800 השורה דוחפת את "משחקים אחרונים" אל מתחת לניווט (חסרים כ־45dp), וב־360×780 עוד יותר.',
      '<b>נדחה</b> בגלל הגובה. נשאר כאן רק כדי שיהיה ברור מה נבדק.',
    ],
  }),
  board({
    v: 'B', st: 'ok', title: 'Home · Two halves', he: '"עוד סיבוב" ו"החדר שלי" חולקים שורה · החדר פתוח', phase: 'a1',
    body: home('B'),
    notes: [
      'הנפילה שהאפיון עצמו מגדיר ל־360×780. <b>הגובה של הבית לא משתנה בכלל</b>, ו"שחק" נשאר הכפתור החזק היחיד.',
      'מצב החדר: נקודה ירוקה <b>וגם</b> המילה "פתוח" (לא רק צבע). סגור: בלי נקודה, "סגור".',
      'המחיר: שורת המשנה של "עוד סיבוב" מתקצרת ("2 שחקנים · רגיל", בלי "מדורג"). <b>הרוחב גבולי:</b> "פתוח · 2 בפנים" כמעט ממלא את החצי בעברית. צריך בדיקת רוחב ב־19 שפות, וכלל קיצור (למשל רק "פתוח · 2").',
    ],
  }),
]);

// ---------- New game (modes) ----------
function modes(over = '') {
  const row = (iconHtml, t, s, tag) =>
    `<div class="tcard rowx g12" style="height:64px;padding:0 12px"><span style="flex:none;width:40px;height:40px;border-radius:12px;background:var(--surface2);display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:2px;padding:9px">${iconHtml}</span><span class="col f1" style="gap:3px"><b style="font:700 16px/19px var(--ui)">${t}</b><span class="cap">${s}</span></span>${tag ? `<span class="tag">${tag}</span>` : ''}${ic('fwd', 18, 'color:var(--iconFaint)')}</div>`;
  const g = (n) => [0, 1, 2, 3].slice(0, n).map((s) => gl(s, 9)).join('');
  const sec = (icon, t, s) => `<div class="rowx g8" style="min-height:20px">${ic(icon, 18, 'color:var(--muted)')}<span style="font:500 13px/1 var(--ui);color:var(--muted)">${t}</span><i class="f1" style="height:1px;background:var(--border)"></i><span class="cap">${s}</span></div>`;
  return `${hdr({ title: 'משחק חדש', big: true })}
  <div class="body" style="gap:8px">
    ${sec('trophy', 'מדורג', 'יריבים אמיתיים, בזמן אמת')}
    ${row(g(2), `${L(2)} שחקנים`, 'אחד על אחד · אותו לוח', `דירוג ${L(1287)}`)}
    ${row(g(3), `${L(3)} שחקנים`, 'כולם נגד כולם', '')}
    ${row(g(4), `${L(4)} שחקנים`, 'כולם נגד כולם', '')}
    <i style="height:6px"></i>
    ${sec('clock', 'אימון', 'בלי לחץ, בלי דירוג')}
    ${row(ic('reactions', 22, 'color:var(--p2)'), 'אימון מול בוט', `${L(5)} רמות`, '')}
    ${row(gl(0, 14), 'אימון לבד · לוח מלא', 'בקצב שלך', '')}
    ${row(`<bdi dir="ltr" class="num" style="font-size:22px;color:var(--text)">14</bdi>`, 'אימון בשלבים', 'שלבים של חצי דקה', '')}
  </div>
  <div style="position:absolute;left:16px;right:16px;bottom:28px;display:flex;flex-direction:column;gap:10px">
    <div class="rowx g8" style="min-height:20px">${ic('users', 18, 'color:var(--muted)')}<span style="font:500 13px/1 var(--ui);color:var(--muted)">עם חברים</span><i class="f1" style="height:1px;background:var(--border)"></i><span class="cap">חדר קבוע · עד ${L(4)} · בלי דירוג</span></div>
    <div class="rowx g12">${btn('gold fill', 'כנס לחדר', ic('door', 20), 'flex:1.25 1 0')}${btn('slate skew fill', 'הצטרף עם קוד')}</div>
    <span class="cap c">החדר שלך · הקוד שלו לא מתחלף</span>
  </div>${over}`;
}
const modesB = board({
  title: 'Modes · Enter room', he: '"כנס לחדר" מחליף את "צור חדר" (מסך 7, "משחק חדש")', phase: 'a1',
  body: modes(),
  notes: [
    '<b>[R21]</b> אותה תחתית קבועה (D100), אותו זוג כפתורים מוטים (D130). רק הטקסט והאייקון משתנים. באנגלית: "My room".',
    'לחיצה פותחת את החדר מיד, בלי מסך ביניים. "הצטרף עם קוד" נשאר, והמסך שהוא פותח מציג גם את "חדרים שהייתי בהם" <b>[R64]</b>: כך חוזרים לחדר של חבר בלי להקליד שוב.',
    'הרמז מתחת מחליף את "פותח חדר המתנה עם קוד ששולחים לחברים".',
    'בלי חיבור: התחתית מוסתרת. חשבון מושעה: כבויה (כמו היום).',
  ],
});
const leaveDlg = board({
  title: 'Modes · Leave current room?', he: 'אני אורח אצל Dana ולחצתי "כנס לחדר"', phase: 'a1',
  body: modes(`<div class="scrim"></div>${dlg({
    icon: 'door', t: `לצאת מהחדר של ${L('Dana')} ולהיכנס לחדר שלך?`, p: `המקום שלך אצל ${L('Dana')} יתפנה.`,
    acts: `${btn('gold h48 fill', 'כן, לחדר שלי', '', 'flex:1.5 1 0')}${btn('slate skew h48 fill', 'הישאר')}`,
  })}`),
  notes: [
    '<b>[R18]</b> מקום אחד לכל חשבון. השרת עונה <bdi dir="ltr">inRoom</bdi>, והאפליקציה שואלת.',
    'אותו חלון, בנוסחים אחרים: "לעבור לחדר של Dana?" · "לצאת מהחדר ולחפש משחק מדורג?".',
    '<b>כשאני בעל חדר עם אורחים</b> נוסף "החדר שלך ייסגר.", והכפתור הזהב הוא "הישאר" (הבחירה הבטוחה בולטת, כמו בכניעה).',
  ],
});

// ---------- Join with a code ----------
/** Six boxes, three and three, always LTR (CodeInput today: 44 x 52, gap 8, 20 between the halves = 316 of 328). */
export const boxes = (chars, focus, err = false) => {
  const cells = [];
  for (let i = 0; i < CODE_LENGTH; i++) {
    if (i === CODE_LENGTH / 2) cells.push('<span class="gap"></span>');
    cells.push(`<span class="${i === focus ? 'f' : ''}${err ? ' e' : ''}">${chars[i] ? N(chars[i]) : ''}</span>`);
  }
  return `<div class="cbox c6">${cells.join('')}</div>`;
};
/** The in-app code keypad: exactly ROOM_CODE_ALPHABET in its order, 5 x 5, backspace in the 25th slot. Always LTR. */
export const codeKeypad = `<div class="ckp" data-m="keypad" aria-label="code keypad">${[...CODE_ALPHABET].map((c) => `<span>${N(c)}</span>`).join('')}<span class="bk">${ic('bksp', 24)}</span></div>`;
export const lead = (t) => `<span class="cap c" style="font-size:15px;line-height:20px;color:var(--text)">${t}</span>`;
export const pasteRow = (bottom) => `<div class="ckp-top" style="bottom:${bottom}px">${btn('slate h40', 'הדבק', ic('copy', 16))}<span class="cap f1">קוד, קישור או הודעה שלמה</span></div>`;
export const under = (icon, color, t, s = '') => `<div class="rowx g8" style="justify-content:center;align-items:flex-start;color:${color}">${ic(icon, 18, 'flex:none;margin-top:1px')}<span class="col g4" style="font:500 14px/18px var(--ui)"><span>${t}</span>${s ? `<span class="cap">${s}</span>` : ''}</span></div>`;
const joinMain = board({
  title: 'Join · Code keypad', he: 'שש תיבות, שלוש ושלוש · מקלדת הקוד של האפליקציה · כשאין חדרים שהייתי בהם', phase: 'a1',
  body: `${hdr({ title: 'הצטרף עם קוד' })}
  <div class="body" style="gap:16px;top:124px">
    ${lead(`מקלידים את ${L(6)} התווים שקיבלת`)}
    ${boxes('K7M4', 4)}
    <span class="cap c">בקוד יש אותיות וספרות · אחרי התו השישי נכנסים לבד</span>
  </div>${pasteRow(300)}${codeKeypad}`,
  extra: `<h4>הודעות, בקטן (סעיף 8.6)</h4>
    ${mini('alert', 'w', 'החדר הזה לא פתוח כרגע.', 'נסה שוב כשבעל החדר בפנים.', 'notOpen')}
    ${mini('users', '', `החדר מלא (${L(4)} מתוך ${L(4)}).`, '', 'roomFull')}
    ${mini('block', '', 'חסמת שחקן שנמצא בחדר הזה.', '', 'cantJoin')}
    ${mini('block', 'd', 'החשבון שלך מושעה, ולכן אי אפשר להיכנס לחדרים כרגע.', '', 'suspended')}
    ${mini('clock', '', 'יש עומס כרגע.', 'נסה שוב בעוד כמה דקות.', 'roomsBusy')}
    ${mini('block', 'd', 'יותר מדי ניסיונות.', 'נסה שוב בעוד שעה.', 'tooManyRequests')}`,
  notes: [
    `<b>[R3] · אושר.</b> קוד של ${L(6)} תווים מתוך ${L(24)} סימנים: הספרות ${L('2–9')} ו־${L(16)} אותיות (<bdi dir="ltr">${CODE_ALPHABET}</bdi>). בלי ${L('0, O, 1, I, L, S, B, Z')}, בלי תנועות ובלי ${L('Y')}. בכל קוד יש לפחות אות אחת וספרה אחת.`,
    `<b>המקלדת:</b> ${L(5)} עמודות על ${L(5)} שורות, לפי סדר הקבוע <bdi dir="ltr">ROOM_CODE_ALPHABET</bdi>, ומחיקה במשבצת ה־${L(25)}. <b>כל מקש ${L('60.8×48dp')}</b> (רוחב ${L(328)}, רווח ${L(6)}), והמקלדת בגובה ${L('264dp')}. מקלדת הטלפון לא נפתחת, ואי אפשר להקליד סימן שאינו בקוד.`,
    `התיבות כמו היום: ${L('44×52')}, רווח ${L(8)}, ו־${L(20)} בין השלשות (${L(316)} מתוך ${L('328dp')}). הן מציגות תמיד אותיות גדולות, גם כשהודבק קוד באותיות קטנות.`,
    `<b>נכנס:</b> התיבות נגמרות ב־${L(256)}, "הדבק" מתחיל ב־${L(460)}, והמקלדת ב־${L(512)}. גם ב־${L('360×780')} נשארים כ־${L('180dp')} פנויים באמצע: מקום להודעת שגיאה, או למקשים גבוהים יותר (שאלה פתוחה).`,
    'קוד שלא קיים, חדר סגור, נעול, הוצאה, חסימה מהחדר וחסימה בכל המשחק: <b>אותה הודעה</b>, כדי שלא לגלות דבר.',
    '<b>כך המסך נראה כשאין "חדרים שהייתי בהם"</b> [R64]. כשיש, הרשימה נכנסת בין "הדבק" למקלדת: בחלק "חדרים שהייתי בהם" של הדף.',
  ],
});
const joinOld = board({
  title: 'Join · Old code', he: `הודבק קוד ישן של ${L(6)} ספרות (מגרסה ${L('1.1.0')} ומטה)`, phase: 'a1',
  body: `${hdr({ title: 'הצטרף עם קוד' })}
  <div class="body" style="gap:16px;top:124px">
    ${lead(`מקלידים את ${L(6)} התווים שקיבלת`)}
    ${boxes('482915', -1, true)}
    ${under('alert', 'var(--danger)', 'זה קוד מגרסה קודמת.', 'בקש מבעל החדר קישור חדש.')}
  </div>${pasteRow(300)}${codeKeypad}`,
  extra: `<h4>אותו מצב, מקישור ישן (<bdi dir="ltr">/r/482915</bdi>)</h4>
    ${mini('alert', 'w', 'הקישור הזה כבר לא פעיל.', 'בקש קישור חדש.', 'oldCode')}
    <h4>הדבקה שאין בה קוד</h4>
    ${mini('copy', '', 'לא מצאנו קוד במה שהודבק.', `קוד נראה כך: ${L(CODE)}`, '')}`,
  notes: [
    'קוד ישן מזוהה לפי הצורה בלבד: שש ספרות. בקוד חדש יש תמיד אות, ולכן אין התנגשות למרות אותו אורך.',
    '<b>לא נשלח לשרת ולא נספר כניסיון.</b> התיבות מקבלות מסגרת אדומה, וההודעה במילים ועם אייקון (לא רק צבע). מחיקה או הדבקה חדשה מנקות את המצב.',
    'במקלדת שלנו אי אפשר להגיע לכאן בהקלדה: מגיעים רק בהדבקה או מקישור ישן.',
    'הנוסח של "לא מצאנו קוד" הוא הצעה של העיצוב, לא מהאפיון.',
  ],
});
const joinSystem = board({
  title: 'Join · System keyboard (fallback)', he: 'החלופה שנשארת כהגדרה: מקלדת הטלפון · תו שנדחה', phase: 'a1', st: 'alt',
  body: `${hdr({ title: 'הצטרף עם קוד' })}
  <div class="body" style="gap:16px;top:124px">
    ${lead(`מקלידים את ${L(6)} התווים שקיבלת`)}
    ${boxes('K7M', 3)}
    ${under('alert', 'var(--accent)', `בקוד אין ${L('0, O, 1, I')} ו־${L('L')}`)}
  </div>${pasteRow(262)}<div class="kbd">מקלדת הטלפון · אותיות גדולות, בלי תיקון אוטומטי</div>`,
  extra: `<h4>מה קורה לתו שמוקלד במקלדת הטלפון</h4>
    ${mini('check', 's', `${L('k → K')} · אות קטנה הופכת לגדולה`, '', '')}
    ${mini('refresh', '', L('S → 5 · B → 8 · Z → 2'), 'לכל אחת יש רק דומה אחד בקוד, ולכן ממפים', '')}
    ${mini('block', 'w', `${L('0 · O · 1 · I · L')} ותנועות: נדחים`, 'התיבה לא מקבלת את התו, והשורה שבלוח מוצגת', '')}`,
  notes: [
    '<bdi dir="ltr">ROOMS_UI.codeKeypad = "system"</bdi>: למקרה שהמקלדת שלנו תתגלה כבעיה (למשל עם מקלדת חיצונית). ברירת המחדל היא המקלדת של האפליקציה.',
    'תו שנדחה לא נכנס לתיבה ולא נשלח: שורת ההסבר מופיעה בצהוב עם אייקון, ונעלמת בתו התקין הבא.',
    'מקלדת בעברית, בערבית או ברוסית: המשתמש צריך להחליף שפה בעצמו. זו הסיבה שהחלופה אינה ברירת המחדל.',
  ],
});

// ---------- the room ----------
const kickX = more;
const ownerA1 = (code) =>
  room({
    parts: [
      code,
      typeOwner,
      players(3, [seat({ ...ME, owner: true }), seat({ ...DANA, end: kickX }), seat({ ...AVI, away: true, note: 'לא בחדר כרגע', end: kickX }), emptySeat(3)]),
      startBtn(2),
      exitBtn,
    ],
  });
const codeAB = ab('איך מוצג הקוד הקבוע בחדר', 'שאלת עיצוב מסעיף 17.4, נסגרה ב־26.11.2026: שורה אחת. בחדר קבוע רוב הכניסות מקישור, והמסך צריך מקום לשורת הקול.', [
  board({
    sup: true, v: 'A', st: 'no', title: 'Room · Owner, big code', he: 'בעל החדר · 3 מתוך 4 · הקוד ככותרת, כמו היום', phase: 'a1',
    body: ownerA1(codeBig),
    notes: [
      'מחליף את Friends-Room. הכותרת: "החדר של MosheG", ותג הנראות (מנעול + "פרטי") תמיד מוצג.',
      `הקוד בשתי שלשות (${L(CODE)}), באותיות גדולות, תמיד משמאל לימין.`,
      '<b>הבעיה:</b> כרטיס הקוד תופס 150dp. עם "מוכן" (א2) ושורת הקול (ג1) המסך כבר לא נכנס ב־800.',
      'בשלב א1 אין "מוכן": הכפתור סופר את המחוברים (D37), ו־Avi שברקע לא נספר.',
    ],
  }),
  board({
    sup: true, v: 'B', st: 'ok', title: 'Room · Owner, compact code', he: 'אותו מצב · הקוד בשורה אחת', phase: 'a1',
    body: ownerA1(codeCompact),
    notes: [
      'שורה אחת של 64: הקוד, "שתף קישור" והעתקה. חוסך 86dp, שמספיקים לשורת הקול ולמתג "אני לא משחק הפעם".',
      `השיתוף נשאר הפעולה הבולטת. קוד עם אותיות קשה יותר להקריא בקול (${L('M / N')}, ו־${L('C, D, G, P, T, V')}), ולכן הקישור הוא הדרך הראשית.`,
      '<b>[R63]</b> שלוש הנקודות בסוף שורת שחקן פותחות את חלון הפעולות (במקום ה־X של היום).',
    ],
  }),
]);
const ownerReady = board({
  sup: true, title: 'Room · Owner with Ready', he: 'בעל החדר · "מוכן" · סגנון חדר', phase: 'a2',
  body: room({
    sub: 'מהיר',
    extraBadge: '<span class="tag" style="height:20px">בשביל הכיף</span>',
    parts: [
      codeCompact,
      typeOwner,
      players(4, [
        seat({ ...ME, owner: true, end: '<i style="width:8px"></i>' }),
        seat({ ...DANA, ready: true, end: more }),
        seat({ ...AVI, ready: false, end: more }),
        seat({ ...NOA, ready: true, end: more }),
      ]),
      `<div class="rowx g12" style="min-height:44px;padding:0 4px"><span class="f1" style="font:500 15px/18px var(--ui)">אני לא משחק הפעם</span><span class="tg"></span></div>`,
      startBtn(3),
      `<span class="cap c">${L('Avi')} לא מוכן, ולא ישחק במשחק הזה</span>`,
    ],
  }),
  notes: [
    '<b>[R8]</b> "מוכן" הוא תג עם ✓ ומילה (לא רק צבע). "לא מוכן" אפור, בלי ✓.',
    'הכפתור סופר את המוכנים ואת בעל החדר: 3. מתחת ל־2: כבוי, עם "צריך לפחות 2 שחקנים מוכנים כדי להתחיל".',
    'זה מבטל את "להתחיל בלי Avi?" (D83). סגנון החדר <b>[R4]</b> מוצג כתג בכותרת.',
  ],
});
const ownerPublic = board({
  sup: true, title: 'Room · Owner, public', he: 'בעל החדר נכנס לחדר שהושאר ציבורי', phase: 'b',
  body: room({
    vis: 'g',
    sub: `מהיר · ${L(2)} מתוך ${L(4)}`,
    parts: [
      `<div class="strip warn" style="align-items:flex-start;padding:10px 12px"><span class="cir w">${ic('globe', 14)}</span><span class="col g6 f1"><b style="font:500 14px/18px var(--ui)">החדר שלך פתוח לציבור</b><span class="cap">מופיע בלשונית "חדרים" · שער: מהיר ${L('1100–1400')}</span><span class="rowx g16" style="margin-top:2px"><span class="link">הפוך לפרטי</span><span style="color:var(--muted);font-weight:500">הבנתי</span></span></span></div>`,
      codeCompact,
      typeOwner,
      players(2, [seat({ ...ME, owner: true, end: '<i style="width:8px"></i>' }), seat({ ...DANA, ready: true, note: 'מהרשימה', end: more }), emptySeat(2), emptySeat(3)]),
      startBtn(2),
    ],
  }),
  notes: [
    '<b>[R42]</b> הנראות נשמרת, ולכן בכל כניסה של בעל החדר מופיעה ההודעה, עם "הפוך לפרטי". תג "ציבורי" (גלובוס + מילה) נשאר בכותרת כל הזמן.',
    '<b>[R62]</b> בעל החדר רואה ליד אורח <b>"מהרשימה"</b>: כך הוא יודע מי מוזמן ומי זר (דרך הכניסה, סעיף 2).',
    'אותה הודעה, כחלון: "עדיין כאן?" אחרי 30 דקות סרק <b>[R41]</b> (בלוח הדיאלוגים).',
  ],
});
const guestInvited = board({
  sup: true, title: 'Room · Invited guest', he: 'אורח שנכנס בקוד או בקישור · רואה את הקוד', phase: 'a1 a2',
  body: room({
    title: `החדר של ${L('Dana')}`, owner: false,
    parts: [
      codeCompact,
      typeGuest,
      players(3, [seat({ ...ME, ready: false }), seat({ ...DANA, owner: true }), seat({ ...AVI, ready: true }), emptySeat(3)]),
      btn('slate h60', 'אני מוכן', ic('check', 20)),
      `<span class="cap c">מחכים ש־${L('Dana')} תתחיל</span>`,
      exitBtn,
    ],
  }),
  extra: `<h4>אחרי הלחיצה</h4><div class="chips"><span class="chip on" style="height:52px">${ic('check', 18)}מוכן · הקש לביטול</span></div>`,
  notes: [
    '"אני" תמיד ראשון, P1 ו־●. בעל החדר מסומן בכתר ובמילים "בעל החדר" (לא "מארח").',
    '<b>שלבים:</b> המסך עצמו הוא א1. הכפתור "אני מוכן" ותגי "מוכן" / "לא מוכן" מצטרפים בא2; בא1 הם לא מוצגים, ומי שמחובר נספר (D37).',
    'מוזמן רואה את הקוד ומשתף, כמו היום (D87). בחדר נעול כפתורי השיתוף כבויים.',
    'מצבי השורה מתחת לכפתור: "מחכים ש־Dana תתחיל" · "בעל החדר לא בחדר כרגע".',
  ],
});
const guestList = board({
  sup: true, title: 'Room · Entered from the list', he: 'נכנסתי מהלשונית "חדרים" · בלי קוד', phase: 'b',
  body: room({
    title: `החדר של ${L('Dana')}`, owner: false, vis: 'g',
    parts: [
      codeHidden,
      typeGuest,
      players(3, [seat({ ...ME, ready: true }), seat({ ...DANA, owner: true }), seat({ ...AVI, ready: true }), emptySeat(3)]),
      `<div class="chips"><span class="chip on" style="height:60px">${ic('check', 18)}מוכן · הקש לביטול</span></div>`,
      `<span class="cap c">מחכים ש־${L('Dana')} תתחיל</span>`,
      exitBtn,
    ],
  }),
  notes: [
    '<b>[R43]</b> השרת לא שולח את הקוד למי שנכנס מהרשימה. במקום הכרטיס: שורה אחת, "הקוד מוצג רק למוזמנים". אין שיתוף.',
    'כך "פרטי" נשאר "רק מוזמנים" גם אחרי שהחדר חוזר להיות פרטי.',
    'אין כאן שורת קול: במפגש ציבורי אין קול <b>[R50]</b>.',
  ],
});
const waiting = board({
  sup: true, title: 'Room · Game running (waiter)', he: 'נכנסתי באמצע משחק · בעל החדר יצא', phase: 'a1 a2',
  body: room({
    title: `החדר של ${L('Dana')}`, owner: false, sub: `מהיר · ${L(4)} מתוך ${L(4)}`,
    parts: [
      `<div class="strip warn"><span class="cir w">${ic('logout', 14)}</span><span>${L('Dana')} יצאה. החדר ייסגר בסוף המשחק.</span></div>`,
      `<section class="card col g8" style="padding:14px 16px;align-items:center"><span class="rowx g8" style="font:500 15px/18px var(--ui)">${ic('swords', 18, 'color:var(--muted)')}משחק רץ · ${L(3)} שחקנים</span>${N('04:12', 44, 'var(--text)')}<span class="cap c">בלי לוח ובלי ניקוד חי. תראה את התוצאה כשהמשחק ייגמר.</span></section>`,
      players(4, [
        seat({ ...ME, ready: true, note: 'מחכה' }),
        seat({ ...DANA, owner: true, away: true, note: 'יצאה' }),
        seat({ ...AVI, note: 'במשחק' }),
        seat({ ...NOA, note: 'במסך התוצאות' }),
      ]),
      `<div class="chips"><span class="chip on" style="height:52px">${ic('check', 18)}מוכן למשחק הבא</span></div>`,
      exitBtn,
    ],
  }),
  notes: [
    '<b>[R16]</b> נכנסים גם כשרץ משחק. אין צופים: שעון ומי משחק, בלי לוח.',
    'הפס הצהוב <b>[R5]</b>: "נסגר בסוף המשחק". אם בעל החדר חוזר לפני הסוף, הפס נעלם.',
    'ליד כל שחקן מצב במילים: "במשחק", "במסך התוצאות", "מחכה". ה"מוכן" של מי שמחכה נשמר.',
    '<b>שלבים:</b> הפס, השעון ומצבי השחקנים הם א1. התג "מוכן" והכפתור "מוכן למשחק הבא" מצטרפים בא2; בא1 יש כאן רק "יציאה מהחדר".',
  ],
});
const st = (icon, cls, t, s, a = '') =>
  `<div class="mini" style="padding:12px"><span class="cir l ${cls}">${ic(icon, 18)}</span><span class="mt"><b style="font-size:15px">${t}</b><span>${s}</span></span>${a ? `<span class="link" style="flex:none;font-size:13px">${a}</span>` : ''}</div>`;
const roomStates = board({
  sup: true, title: 'Room · States', he: 'מצבים של מסך מלא, בקטן על לוח אחד', phase: 'a1',
  body: `${hdr({ title: 'מצבי החדר', back: '' })}
  <div class="body" style="gap:8px;top:100px">
    ${st('door', '', 'פותח את החדר שלך…', 'שלד של המסך, בלי כפתורים')}
    ${st('wifiOff', 'w', 'החיבור אבד. מתחבר מחדש…', 'המקום שלך נשמר. הקול נמשך עד 60 שניות')}
    ${st('refresh', 'w', 'השרת מתעדכן. מחזיר אותך לחדר…', 'עד 90 שניות, ואז "החדר נסגר."')}
    ${st('alert', 'd', 'לא הצלחנו להתחיל את המשחק.', 'כולם נשארים בחדר, וסימוני "מוכן" נשמרים', 'נסה שוב')}
    ${st('close', '', `${L('Dana')} סגרה את החדר.`, 'גם: "בעל החדר לא חזר. החדר נסגר." · "החדר נסגר."', 'לחדר שלי')}
    ${st('logout', 'd', 'בעל החדר הוציא אותך מהחדר.', 'הניסיון הבא להיכנס: "החדר הזה לא פתוח כרגע."', 'למסך הבית')}
    ${st('door', '', 'החדר נפתח במכשיר אחר.', 'המכשיר החדש קיבל את המקום', 'למסך הבית')}
    ${st('block', '', 'יצאת מהחדר', 'אחרי חסימה: "חסמת את בעל החדר, ולכן יצאת מהחדר."', '')}
  </div>`,
  notes: [
    'בבנייה כל שורה כאן היא מסך מלא (<bdi dir="ltr">StateView</bdi>: אייקון, כותרת, שורה וכפתור), כמו המצבים של Friends-Room היום.',
    'הספירה 3, 2, 1, GO לא משתנה (<bdi dir="ltr">FriendsCountdown</bdi>), ולכן אין לה לוח חדש.',
    'אף הודעה לא מגלה למי שנחסם שנחסם.',
  ],
});

// ---------- results of a room game ----------
const resRow = (p, place, score, xp) =>
  `<div class="seat pad p${p.s + 1}${p.me ? ' me' : ''}"><span class="num" style="font-size:22px;color:${place === 1 ? 'var(--accent)' : 'var(--muted)'};min-width:22px;text-align:center">#${place}</span>${gl(p.s, 12)}${av(p.letter, { cls: `p${p.s + 1}` })}<span class="seat-m"><bdi dir="ltr" class="nm">${p.name}</bdi><span class="seat-s">${L('+' + xp + ' XP')}</span></span>${N(score, 28, `var(--p${p.s + 1})`)}</div>`;
const results = (buttons) => `<div class="state" style="position:absolute;top:64px;left:16px;right:16px;gap:6px"><span class="tag">עם חברים · בלי דירוג</span><h3 style="font:700 36px/42px var(--ui)">ניצחון!</h3><p>הלוח הושלם ב־${L('06:48')}</p></div>
  <div class="body" style="top:196px;gap:8px">${resRow(ME, 1, '84.5', 58)}${resRow(DANA, 2, '62', 31)}${resRow(AVI, 3, '41.5', 27)}
  <div class="rowx g8" style="justify-content:center;margin-top:4px">${btn('ghost', 'צפה ב־Replay', ic('history', 18))}</div></div>
  <div style="position:absolute;left:16px;right:16px;bottom:32px;display:flex;flex-direction:column;gap:12px">${buttons}</div>`;
const resultsAB = ab('הכפתורים בתוצאות של משחק חדר', 'סעיף 9.6, [R17]. אושר A. גרסה B סותרת את §23 של המקור (20.7), ונדחתה.', [
  board({
    v: 'A', st: 'ok', title: 'Results · Room game', he: '"חזרה לחדר" ראשי, "משחק חדש" משני', phase: 'a1',
    body: results(`${btn('gold h60', 'חזרה לחדר', ic('door', 22))}${btn('slate', 'משחק חדש')}`),
    extra: `<h4>מצבים אחרים של אותו אזור</h4>
      <div class="col g8"><span class="cap">החדר נסגר בינתיים:</span><div class="rowx g8">${btn('off fill', 'החדר נסגר')}${btn('slate fill', 'משחק חדש')}</div></div>
      <div class="col g8"><span class="cap">אורח שכבר יצא מהחדר:</span><div class="rowx g8">${btn('gold h48 fill', 'לחדר שלי')}${btn('slate skew h48 fill', 'למסך הבית')}</div></div>`,
    notes: [
      'מסך התוצאות הרגיל, בלי שינוי דירוג. כאן מצוירים רק התג והכפתורים (הפריסה המלאה: <bdi dir="ltr">Results-Victory / Results-4P</bdi>).',
      'התג: "עם חברים · בלי דירוג", ובמשחק ממפגש ציבורי "בחדר · בלי דירוג".',
      '"משחק חדש" נשאר, כי §23 דורש אותו. מי שלוחץ נשאר בחדר עד שבחר משהו שמוציא ממנו.',
    ],
  }),
  board({
    v: 'B', title: 'Results · Back to room only', he: 'רק "חזרה לחדר"', phase: 'a1', st: 'no',
    body: results(`${btn('gold h60', 'חזרה לחדר', ic('door', 22))}`),
    notes: ['מסך נקי יותר, אבל מסיר את "משחק חדש" ש־§23 דורש. <b>נדחה:</b> "משחק חדש" נשאר.'],
  }),
]);

export const sec0 = { id: 'p0', h: 'שלב 0 · "גרסה ישנה מדי"', intro: 'מסך אחד, חדש. נבנה לפני הכל, ובלי תלות בחדרים.', boards: [update] };
export const sec1 = {
  id: 'entry', h: 'נקודות הכניסה: הבית, "משחק חדש", קוד',
  intro: 'איך מגיעים לחדר. "מסך סוגי המשחקים" שבבקשה הוא המסך "משחק חדש" (שם נמצא היום "צור חדר").',
  boards: [homeAB, modesB, leaveDlg, joinMain, joinOld, joinSystem],
};
// ---------- the approved room screen: "the game table" (docs/design/rooms/lounge), shown live from its own file ----------
const TABLE = 'lounge/room-lounge-final.html';
const tableFig = `<figure class="tblfig board" data-phase="a1 b c1">
  <div class="callout">
    <b>מסך החדר שאושר: "שולחן המשחק" [R70]</b>
    <span>הלוח המלא (${L(19)} מסגרות, שני לוחות של מצבים קטנים ומקרא): <a href="${TABLE}"><bdi dir="ltr">${TABLE}</bdi></a> · צילום: <a href="lounge/room-lounge-final.png"><bdi dir="ltr">lounge/room-lounge-final.png</bdi></a></span>
    <span style="color:var(--muted)">כאן, מאותו קובץ: שבע המסגרות הראשונות. שם גם: ספירה, ניתוק, "החדר ייסגר בסוף המשחק", בעל החדר לא בחדר כרגע, נעול, הוצאה וסגירה, שאלת היציאה, והגדרות החדר עם "חסומים".</span>
  </div>
  <iframe src="${TABLE}?only=1,2,3,4,5,6,7&amp;rm" title="שולחן המשחק: מסגרות 1 עד 7" height="2030" scrolling="no" loading="eager"></iframe>
</figure>`;
const supNote = `<figure class="board" data-phase="a1 a2 b" style="width:100%;flex-basis:100%;margin-top:8px"><figcaption><b dir="ltr">Room · The earlier list layout</b><span class="bd">${'<span class="supb">הוחלף בשולחן המשחק</span>'}</span><span class="he" style="min-height:0">שמונה המסגרות שמתחת צוירו לגרסה ${L('0.3')}, כשמסך החדר היה רשימת שחקנים. הן מעומעמות ונשארות כתיעוד: מה שנבנה הוא השולחן. לוח התוצאות שבסוף החלק בתוקף.</span></figcaption></figure>`;

export const sec2 = {
  id: 'room', h: 'החדר',
  intro: 'המסך שמחליף את Friends-Room. <b style="color:var(--text)">מסך החדר שאושר הוא "שולחן המשחק"</b> (אפיון, סעיף 17.5, [R70] עד [R75]): הוא מוצג כאן מתוך הקובץ שלו. המסגרות הישנות של החדר (רשימת שחקנים) מסומנות "הוחלף בשולחן המשחק". ואחריהן התוצאות, שלא השתנו.',
  boards: [tableFig, supNote, codeAB, ownerReady, ownerPublic, guestInvited, guestList, waiting, roomStates, resultsAB],
};
