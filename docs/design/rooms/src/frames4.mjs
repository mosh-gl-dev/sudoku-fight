// "חדרים שהייתי בהם" (spec 8.8, R64–R66; version 0.4): the join screen with the list, the row, removing a room, and the pointer to the Rooms tab.
import { L, N, ic, av, btn, hdr, board, figure, mini, vrow, vblock } from './lib.mjs';
import { boxes, codeKeypad, lead, under } from './frames1.mjs';
import { VISITED, tabVisited } from './frames2.mjs';

const top3 = VISITED.slice(0, 3);
const paste = `<div class="rowx g12" data-m="paste">${btn('slate h40', 'הדבק', ic('copy', 16), 'margin-bottom:0')}<span class="cap f1">קוד, קישור או הודעה שלמה</span></div>`;
/** The message slot above the boxes: two lines high, so an error never moves the list. */
const slot = (inner) => `<div data-m="slot" style="height:36px;display:flex;align-items:center;justify-content:center">${inner}</div>`;
const slotLead = slot(lead(`מקלידים את ${L(6)} התווים שקיבלת`));
/**
 * The join screen when there are visited rooms. Everything stays on one screen: message slot, six boxes, paste,
 * the block (a title of 28 and up to three rows of 60) and the code keypad. Nothing scrolls; the rest is behind "הצג הכל".
 */
const joinBody = ({ chars = '', focus = 0, msg = slotLead, rows = top3.map((r, i) => vrow(r, { m: `row${i + 1}` })), total = VISITED.length, over = '' } = {}) =>
  `${hdr({ title: 'הצטרף עם קוד' })}
  <div class="body" style="top:104px;gap:0">
    ${msg}
    <div data-m="boxes" style="margin-top:6px">${boxes(chars, focus)}</div>
    <div style="margin-top:8px">${paste}</div>
    <div class="col" data-m="block" style="margin-top:10px">${vblock(rows, total, 'v')}</div>
  </div>${codeKeypad}${over}`;

const joinVisited = board({
  title: 'Join · With visited rooms', he: 'שש תיבות, "הדבק", "חדרים שהייתי בהם" (עד שלוש שורות), ומקלדת הקוד · הכל במסך אחד', phase: 'a1',
  body: joinBody(),
  extra: `<h4>הקשה על שורה שאי אפשר להיכנס אליה: הודעה קצרה (Toast)</h4>
    <div class="toast st"><span class="cir">${ic('door', 14)}</span>החדר נפתח כשבעל החדר בפנים.</div>
    <div class="toast st"><span class="cir">${ic('users', 14)}</span>החדר מלא כרגע.</div>
    <h4>החדר נסגר או התמלא בין הרענון להקשה</h4>
    <div class="toast st warn"><span class="cir w">${ic('alert', 14)}</span>החדר הזה לא פתוח כרגע.</div>
    <span class="cap">הרשימה מתרעננת מיד אחרי ההודעה, והשורה עוברת למצב הנכון.</span>`,
  notes: [
    '<b>[R64]</b> הרשימה נמצאת מתחת לתיבות ול"הדבק", ומעל מקלדת הקוד. מגיעים למסך כמו היום, מ"הצטרף עם קוד" שב"משחק חדש".',
    `<b>נמדד, נכנס:</b> הבלוק (כותרת ${L(28)} ושלוש שורות של ${L(60)}) נגמר ב־${L(466)}, והמקלדת מתחילה ב־${L(512)}: ${L('46dp')} רווח ב־${L('360×800')}, ו־${L('26dp')} ב־${L('360×780')}. המקלדת נשארת פתוחה תמיד, ואין מצב נוסף ללמוד.`,
    '<b>שלוש שורות, ולא רשימה שנגללת בתוך המסך:</b> הסדר שם קודם את החדרים שאפשר להיכנס אליהם, ולכן שלוש הראשונות הן אלה שצריך. השאר מאחורי "הצג הכל (7)", כמו בלשונית "חדרים". במסך נמוך יותר מוצגות כמה שורות שנכנסות (שתיים ב־720, אחת ב־640).',
    'השורה שמעל התיבות היא מקום ההודעות: שתי שורות גובה, כך שהודעת שגיאה לא מזיזה את הרשימה. "בקוד יש אותיות וספרות" ירד מהמסך הזה: הוא נשאר רק כשאין רשימה.',
    'כל השורה היא אזור ההקשה. "כנס" מסמן במבט אחד לאן אפשר להיכנס, ולא רק העמעום. בלי להקליד קוד <b>[R65]</b>.',
  ],
});

const typing = board({
  title: 'Join · Typing with the list', he: 'מקלידים קוד חדש · הרשימה נשארת במקומה · הודעת סירוב', phase: 'a1',
  body: joinBody({ chars: 'K7M4QX', focus: -1, msg: slot(under('alert', 'var(--accent)', 'החדר הזה לא פתוח כרגע.', 'נסה שוב כשבעל החדר בפנים.')) }),
  notes: [
    'אותו מסך בזמן הקלדה: שום דבר לא זז. ההודעה תופסת את השורה שמעל התיבות (אייקון ומילים, לא רק צבע).',
    'קוד שהוקלד ונפתח נרשם ב"חדרים שהייתי בהם", ובפעם הבאה הוא שורה ברשימה.',
    'קוד ישן (שש ספרות): התיבות באדום, ובאותה שורה "זה קוד מגרסה קודמת." (הלוח "Join · Old code").',
  ],
});

const sheetAll = `<div class="scrim"></div><div class="sheet" data-m="sheet" style="padding-bottom:20px"><div class="handle"></div>
  <div class="sh-h"><h3 style="font-size:19px;line-height:24px">חדרים שהייתי בהם · ${L(7)}</h3><span class="ib plain">${ic('close', 22)}</span></div>
  <div class="vlist" style="margin-top:4px">${VISITED.map((r) => vrow(r)).join('')}</div>
  <span class="cap c" style="margin-top:10px">עד ${L(20)} חדרים. חדר חדש דוחק את הישן ביותר.</span></div>`;
const showAll = board({
  title: 'Visited · Show all', he: '"הצג הכל (7)": כל הרשימה, בחלון תחתון', phase: 'a1 b',
  body: joinBody({ over: sheetAll }),
  notes: [
    'אותו חלון נפתח מ"הצטרף עם קוד" ומהלשונית "חדרים". הרשימה נגללת בתוך החלון; עד שבע שורות נראות בלי גלילה.',
    '<b>הסדר [R66]:</b> "פתוח", "במשחק", אחריהם "מלא", ובסוף "סגור". בתוך כל קבוצה: לפי הכניסה האחרונה שלי.',
    'אין כאן חיפוש ואין סינון: לכל היותר 20 שורות.',
  ],
});

const anatomy = figure({
  title: 'Visited · Row anatomy', he: 'מה יש בשורה, וארבעת המצבים (סעיף 8.8, [R66])', phase: 'a1 b', wide: true,
  body: `<div style="display:grid;grid-template-columns:344px 1fr;gap:12px 24px;align-items:start">
    <div class="col g8">
      <div class="vlist">${vrow(VISITED[0], { pin: true })}</div>
      <div class="vlist">${vrow(VISITED[0])}${vrow(VISITED[1])}${vrow(VISITED[2])}${vrow(VISITED[3])}</div>
      <span class="cap">מלמעלה: פתוח · במשחק · מלא · סגור. השורה ${L('60dp')}, האווטאר ${L('40dp')}, "כנס" ${L(40)} (אזור המגע הוא כל השורה), שלוש הנקודות ${L('40×44')}.</span>
    </div>
    <ol style="margin:0;padding:0 20px 0 0;color:var(--muted);font:400 13px/20px var(--ui)">
      <li><b style="color:var(--text)">בעל החדר:</b> אווטאר, ו"החדר של Dana". לא מי בפנים, ולא שמות של אורחים.</li>
      <li><b style="color:var(--text)">המצב, מילה וסימן:</b> ● מלא וירוק "פתוח" · חרבות "במשחק" · אנשים "מלא" · ○ ריק "סגור". אף פעם לא רק צבע.</li>
      <li><b style="color:var(--text)">כמה בפנים:</b> ${L('2/4')}, תמיד משמאל לימין. בחדר סגור אין מספר.</li>
      <li><b style="color:var(--text)">"כנס":</b> רק כשאפשר להיכנס עכשיו ("פתוח" או "במשחק"). כפתור משני: הזהב שמור לפעולה הראשית של המסך.</li>
      <li><b style="color:var(--text)">שלוש נקודות:</b> "הסר מהרשימה".</li>
    </ol>
    <div class="col g8" style="grid-column:1 / -1">
      <span class="cap"><b style="color:var(--text);font-weight:500">מה קורה בהקשה:</b> "פתוח": נכנסים. "במשחק": נכנסים ומחכים ליד השולחן. "מלא": "החדר מלא כרגע." "סגור": "החדר נפתח כשבעל החדר בפנים." (בלי מין, [R60]).</span>
      <span class="cap"><b style="color:var(--text);font-weight:500">"סגור" הוא גם:</b> חדר נעול, חדר ש"נסגר בסוף המשחק", ובעל חדר מושעה. הרשימה לא מגלה יותר ממה שהקוד מגלה.</span>
      <span class="cap"><b style="color:var(--text);font-weight:500">קורא המסך:</b> "החדר של Dana, פתוח, 2 מתוך 4, כפתור: כניסה". שורה מעומעמת: "החדר של Avi, סגור".</span>
    </div>
  </div>`,
  notes: [
    'חדר שחסם אותי, או שהוציא אותי, נעלם מהרשימה בלי הודעה [R69]. חסימה בכל המשחק, לכל כיוון, מסתירה את השורה כל עוד היא קיימת.',
    'אין התראה כשחדר נפתח [R37]: הרשימה מתרעננת בכניסה למסך, במשיכה למטה, וכל 10 שניות כשהמסך מוצג.',
  ],
});

const removeSheet = `<div class="scrim"></div><div class="sheet" data-m="sheet"><div class="handle"></div>
  <div class="sh-h">${av('A', { cls: 's44' })}<div class="col f1 g4"><h3 style="font-size:18px;line-height:22px">החדר של ${L('Avi')}</h3><span class="vs closed"><i class="vdot o"></i>סגור</span></div><span class="ib plain">${ic('close', 22)}</span></div>
  <div class="srow" style="margin-top:6px">${ic('trash', 22)}<span class="st"><b>הסר מהרשימה</b><span>אחר כך חוזרים רק עם הקוד או הקישור</span></span></div>
</div>`;
const removeDots = board({
  title: 'Visited · Remove (three dots)', he: 'הדרך הגלויה: שלוש הנקודות, ואז "הסר מהרשימה"', phase: 'a1 b',
  body: joinBody({ rows: [vrow(VISITED[0]), vrow(VISITED[3]), vrow(VISITED[4])], over: removeSheet }),
  notes: [
    '<b>[R64]</b> שלוש הנקודות בכל שורה פותחות חלון קצר עם פעולה אחת. החלון הוא גם האישור: אין שאלה נוספת.',
    'אחרי ההסרה: "החדר הוסר מהרשימה" (Toast), והשורה הבאה עולה למקומה.',
    'ההסרה היא רק אצלי. בעל החדר לא יודע, ואני חוזר לחדר כמו כל מוזמן: עם הקוד או הקישור.',
  ],
});
const removeSwipe = board({
  title: 'Visited · Remove (swipe)', he: 'הקיצור: החלקה של השורה הצידה חושפת "הסר"', phase: 'a1 b',
  body: joinBody({ rows: [vrow(VISITED[0]), vrow(VISITED[3], { swiped: true }), vrow(VISITED[4])] }),
  notes: [
    'החלקה הצידה חושפת את "הסר", ורק הקשה עליו מסירה: שני צעדים, כך שאין הסרה בטעות. הקשה במקום אחר סוגרת.',
    '<b>ההחלקה היא קיצור, ולא הדרך היחידה:</b> שלוש הנקודות עושות אותו דבר, וקורא המסך מציע את "הסר מהרשימה" כפעולה של השורה.',
    'בהפחתת תנועה השורה לא מחליקה: "הסר" מופיע בלי תנועה.',
  ],
});

const sk = (w) => `<div class="vr"><i class="sk" style="width:40px;height:40px;border-radius:12px"></i><span class="vt"><i class="sk" style="width:${w}px;height:15px"></i><i class="sk" style="width:74px;height:12px"></i></span></div>`;
const states = board({
  title: 'Visited · Empty, loading, error', he: 'כשאין חדרים שהייתי בהם: המסך של היום · וטעינה ושגיאה של הבלוק', phase: 'a1',
  body: `${hdr({ title: 'הצטרף עם קוד' })}
  <div class="body" style="gap:16px;top:124px">
    ${lead(`מקלידים את ${L(6)} התווים שקיבלת`)}
    ${boxes('', 0)}
    <span class="cap c">בקוד יש אותיות וספרות · אחרי התו השישי נכנסים לבד</span>
  </div><div class="ckp-top" style="bottom:300px">${btn('slate h40', 'הדבק', ic('copy', 16))}<span class="cap f1">קוד, קישור או הודעה שלמה</span></div>${codeKeypad}`,
  extra: `<h4>טוען (בכניסה למסך, עד שהרשימה מגיעה)</h4>
    <div class="col">${vblock([sk(120), sk(96)], 0)}</div>
    <h4>שגיאה</h4>
    <div class="col"><div class="vh"><span>חדרים שהייתי בהם</span></div><div class="vlist"><div class="vr" style="padding-inline-end:8px">${ic('alert', 20, 'color:var(--muted)')}<span class="vt"><b style="font-weight:500;font-size:14px">לא הצלחנו לטעון.</b></span>${btn('slate h40', 'נסה שוב', ic('refresh', 16), 'margin-bottom:0')}</div></div></div>
    <h4>חדר אחד בלבד</h4>
    <div class="col">${vblock([vrow(VISITED[3])], 1)}</div>`,
  notes: [
    '<b>ריק: לא מוצג כלום, גם לא הכותרת</b> [R64]. המסך נראה בדיוק כמו היום, עם שורת ההסבר על הקוד. מי שלא היה באף חדר לא רואה מקום ריק.',
    'אין כאן הזמנה "עוד לא היית באף חדר": היא לא עוזרת למי שבא להקליד קוד.',
    'טעינה: שתי שורות שלד באותו גובה, כדי שהמסך לא יקפוץ. הקלדת קוד עובדת גם בזמן הטעינה ואחרי שגיאה.',
    'בלי חיבור: המסך כולו מוחלף, כמו היום (D127).',
  ],
});

export const sec8 = {
  id: 'visited', h: 'חדרים שהייתי בהם',
  intro: 'חדש בגרסה 0.4 ([R64] עד [R66]): חדר שנכנסתי אליו פעם מופיע ברשימה, עם המצב שלו, וחוזרים אליו בהקשה אחת כשהוא פתוח. בשלב א1 הרשימה נמצאת במסך "הצטרף עם קוד". בשלב ב היא גם בראש הלשונית "חדרים" (הלוח האחרון כאן, והוא מופיע גם בחלק של הלשונית).',
  boards: [joinVisited, typing, showAll, anatomy, removeDots, removeSwipe, states, tabVisited],
};
