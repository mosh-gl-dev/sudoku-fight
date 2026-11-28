import { L, N, ic, gl, flag, av, btn, hdr, seat, more, board, figure, ab, mini, srow, chev, dlg, MINUS, SEATS } from './lib.mjs';
import { room, codeCompact, typeOwner, players, startBtn, ME, DANA, AVI, NOA } from './frames1.mjs';

// ---------- voice row in the room ----------
const vr = (cls, left, t, s, right = '') => `<section class="voice ${cls}">${left}<span class="vt"><b>${t}</b>${s ? `<span>${s}</span>` : ''}</span>${right}</section>`;
const joinBtn = btn('slate h40', 'הצטרף לשיחה', '', 'margin-bottom:0');
const leave = btn('slate h40', 'צא מהשיחה', '', 'margin-bottom:0;font-size:13px;padding:0 10px');
const openSheet = ic('fwd', 14, 'display:inline;vertical-align:-2px;color:var(--iconFaint)');
const ear = ic('ear', 22, 'color:var(--muted)');
export const voiceRow = {
  off: vr('', ear, "צ'אט קולי", 'אף אחד לא בשיחה', joinBtn),
  offTalk: vr('', ear, "צ'אט קולי", `${L(3)} בשיחה`, joinBtn),
  connecting: vr('', ear, 'מתחבר לשיחה…', '', `<span style="flex:none;width:22px;height:22px;border-radius:50%;border:3px solid var(--border);border-top-color:var(--text);margin-inline-end:10px"></span>`),
  listen: vr('on', `<span class="micb">${ic('mic', 22)}</span>`, `מאזין ${openSheet}`, 'המיקרופון סגור', leave),
  open: vr('on', `<span class="micb open">${ic('mic', 22)}</span>`, `המיקרופון פתוח ${openSheet}`, `<span class="rowx g4" style="color:var(--p1)">${ic('waves', 13)}שומעים אותך</span>`, leave),
  cut: vr('on', `<span class="micb cut">${ic('micOff', 22)}</span>`, 'בעל החדר השתיק אותך', 'אפשר להמשיך להאזין', leave),
  suspended: vr('on', `<span class="micb cut">${ic('micOff', 22)}</span>`, 'המיקרופון מושעה עד מחר', 'בעקבות דיווחים · אפשר להאזין', leave),
  reconnect: vr('', ic('wifiOff', 22, 'color:var(--accent)'), 'מתחבר מחדש לשיחה…', `עד ${L(20)} שניות`, ''),
  unavail: vr('', ic('micOff', 22, 'color:var(--faint)'), "הצ'אט הקולי לא זמין כרגע.", 'החדר והמשחק ממשיכים כרגיל', ''),
  age: vr('', ic('lock', 22, 'color:var(--faint)'), "הצ'אט הקולי זמין מגיל " + L(18), '', ''),
  pub: vr('', ic('globe', 22, 'color:var(--faint)'), 'הקול כבוי בחדר ציבורי', '', ''),
  denied: vr('on', `<span class="micb dis">${ic('micOff', 22)}</span>`, 'מאזין', 'אין גישה למיקרופון · הקש כדי לבקש שוב', leave),
  nomic: vr('on', `<span class="micb dis">${ic('micOff', 22)}</span>`, 'מאזין', 'המיקרופון חסום בהגדרות הטלפון', `<span class="link" style="flex:none;font-size:13px;margin-inline-end:8px">פתח הגדרות</span>`),
};
const none = '<i style="width:8px"></i>';
const vroom = ({ rows, pre = '', row, over = '' }) =>
  room({ parts: [codeCompact, typeOwner, players(4, rows, pre), row, startBtn(4)], over });
const talk = `<div class="strip talk"><span class="waves p2">${ic('waves', 18)}</span><span class="f1">${L('Dana')} ו־${L('Avi')} מדברים · <span class="link">הצטרף לשיחה</span></span><span class="x">${ic('close', 16)}</span></div>`;

const vOff = board({
  sup: true,
  title: 'Room · Voice off', he: 'הקול כבוי · אף אחד לא בשיחה', phase: 'c1',
  body: vroom({ rows: [seat({ ...ME, owner: true, end: none }), seat({ ...DANA, end: more }), seat({ ...AVI, end: more }), seat({ ...NOA, end: more })], row: voiceRow.off }),
  notes: [
    '<b>כל ביקור מתחיל כאן.</b> הקול אף פעם לא נדלק לבד: שורת קול אחת מתחת לשחקנים, עם "הצטרף לשיחה" (כפתור משני, לא זהב).',
    'בלי סימן ליד אווטאר = השחקן לא בשיחה.',
    'אם בעל החדר כיבה "קול בחדר", השורה לא מוצגת בכלל.',
  ],
});
const vHint = board({
  sup: true,
  title: 'Room · Others are talking', he: 'אני ב"כבוי", ואחרים מדברים: הרמז', phase: 'c1',
  body: vroom({
    pre: talk,
    rows: [seat({ ...ME, owner: true, end: none }), seat({ ...DANA, vm: 'open', spk: true, end: more }), seat({ ...AVI, vm: 'open', spk: true, end: more }), seat({ ...NOA, vm: 'listen', end: more })],
    row: voiceRow.offTalk,
  }),
  notes: [
    '<b>[R29]</b> "אם השאר מדברים והוא לא, תהיה הערה". <b>ב־0.4 הרמז עבר לתוך שורת הקול [R72]</b> (לוח השולחן, מסגרת 2), ולא מעל רשימת השחקנים כמו כאן. ה־X סוגר אותו לביקור הזה.',
    'טבעת פועמת בצבע המושב, וסימן גלים ליד השם, אצל מי שמדבר עכשיו. רואים אותם גם בלי להתחבר לשיחה (הדיווח עובר בשרת המשחק).',
    'Noa מאזינה: סימן אוזנייה, בלי טבעת.',
  ],
});
const vListen = board({
  sup: true,
  title: 'Room · Listening', he: 'הצטרפתי לשיחה · מאזין, המיקרופון סגור', phase: 'c1',
  body: vroom({
    rows: [seat({ ...ME, owner: true, vm: 'listen', end: none }), seat({ ...DANA, vm: 'open', spk: true, end: more }), seat({ ...AVI, vm: 'open', end: more }), seat({ ...NOA, vm: 'listen', end: more })],
    row: voiceRow.listen,
    over: `<div class="toast ok"><span class="cir s">${ic('ear', 14)}</span>הצטרפת לשיחה · המיקרופון סגור</div>`,
  }),
  notes: [
    '<b>[R27]</b> "הצטרף לשיחה" מעביר ל"מאזין". בלי הרשאת מיקרופון. המיקרופון נפתח רק בלחיצה נפרדת על הכפתור העגול.',
    'שורת הקול מקבלת מסגרת בצבע שלי (P1): אני מחובר. "צא מהשיחה" מחזיר ל"כבוי". הקשה על הכיתוב (החץ הקטן) פותחת את חלון הקול.',
  ],
});
const vOpen = board({
  sup: true,
  title: 'Room · Mic open', he: 'המיקרופון פתוח · אני מדבר · Avi הושתק לכולם', phase: 'c1',
  body: vroom({
    rows: [seat({ ...ME, owner: true, vm: 'open', spk: true, end: none }), seat({ ...DANA, vm: 'open', end: more }), seat({ ...AVI, vm: 'cut', note: 'הושתק', end: more }), seat({ ...NOA, vm: 'listen', end: more })],
    row: voiceRow.open,
  }),
  notes: [
    '<b>סימון קבוע וברור כשהמיקרופון פתוח</b> (Apple 2.5.14): הכפתור מתמלא בצבע שלי, "שומעים אותך" עם גלים, וסימן מיקרופון מלא על האווטאר שלי.',
    'הצבע הוא P1 ולא זהב: זו פעולה שלי, כמו כפתור "הפרעה". הזהב נשאר ל"התחל משחק".',
    'Avi: מיקרופון עם קו = הושתק על ידי בעל החדר <b>[R32]</b>, עם המילה "הושתק".',
  ],
});
const lab = (t) => `<div class="lbl" style="margin-top:4px">${t}</div>`;
const tst = (cls, icon, c, t) => `<div class="toast st ${cls}"><span class="cir ${c}">${ic(icon, 14)}</span>${t}</div>`;
const vStates = board({
  title: 'Room · Voice row states', he: 'כל המצבים של שורת הקול, וההודעות הקצרות', phase: 'c1',
  body: `${hdr({ title: 'מצבי הקול', back: '' })}<div class="body" style="top:96px;gap:6px">
    ${voiceRow.connecting}${voiceRow.cut}${voiceRow.suspended}${voiceRow.denied}${voiceRow.nomic}${voiceRow.reconnect}${voiceRow.unavail}${voiceRow.age}${voiceRow.pub}
  </div>`,
  extra: `<h4>הודעות קצרות (Toast)</h4>
    ${tst('warn', 'ear', 'w', 'השיחה נסגרת בזמן המשחק')}
    ${tst('ok', 'ear', 's', 'חזרת לשיחה · המיקרופון סגור')}
    ${tst('ok', 'ear', 's', 'השיחה חזרה · המיקרופון סגור')}
    ${tst('', 'ear', '', 'השיחה התנתקה')}
    ${tst('', 'ear', '', 'השיחה נסגרה כי לא דיברו בה')}`,
  notes: [
    'מלמעלה: מתחבר · מושתק על ידי בעל החדר · מושעה (מאזין בלבד) <b>[R35]</b> · הרשאה נדחתה · הרשאה חסומה בהגדרות הטלפון · מתחבר מחדש · לא זמין (מתג או תקרה) <b>[R36]</b> · מתחת לגיל <b>[R34]</b> · מפגש ציבורי <b>[R50]</b>.',
    '"השיחה נסגרת בזמן המשחק": כך זה עובד <b>בשלב ג1, עד שנבנה ג1ב</b> (קול במשחק אושר ב־26.11.2026, סעיף 20.2). ב־GO השחקנים מנותקים, ואחרי המשחק אף אחד לא מחובר מחדש לבד.',
    'אחרי רקע ("חזרת לשיחה") או שיחת טלפון ("השיחה חזרה") חוזרים תמיד כ"מאזין". "השיחה התנתקה": אחרי 20 שניות בלי חיבור לשרת הקול (סעיף 12.6).',
  ],
});
const prow = (p, s, on = true) => `<div class="srow" style="min-height:52px">${gl(p.s, 12)}${av(p.letter, { cls: `p${p.s + 1}`, vm: p.vm, spk: p.spk })}<span class="st"><b dir="ltr" style="text-align:right">${p.name}</b><span>${s}</span></span><span class="ib plain" style="color:${on ? 'var(--text)' : 'var(--danger)'}">${ic(on ? 'speaker' : 'speakerOff', 20)}</span></div>`;
const vSheet = board({
  title: 'Voice sheet', he: 'חלון הקול (הקשה על שורת הקול, או לחיצה ארוכה על הפקד במשחק)', phase: 'c1',
  body: `${room({ parts: [codeCompact] })}<div class="scrim"></div><div class="sheet"><div class="handle"></div>
    <div class="sh-h"><h3>צ'אט קולי</h3><span class="ib plain">${ic('close', 22)}</span></div>
    ${vr('on', `<span class="micb open">${ic('mic', 22)}</span>`, 'המיקרופון פתוח', `<span class="rowx g4" style="color:var(--p1)">${ic('waves', 13)}שומעים אותך · הקש כדי להשתיק</span>`)}
    <div class="grp">בשיחה · ${L(3)}</div>
    ${prow({ ...DANA, vm: 'open', spk: true }, 'מדברת עכשיו')}${prow({ ...AVI, vm: 'open' }, 'מושתק אצלך', false)}${prow({ ...NOA, vm: 'listen' }, 'מאזינה')}
    <div class="grp">שמע</div>
    ${srow({ icon: 'speaker', t: 'יציאת הקול', end: `<span class="val">הרמקול${chev}</span>` })}
    <div class="srow">${ic('waves', 22)}<span class="st"><b>עוצמת השיחה</b></span><span dir="ltr" style="position:relative;width:128px;height:20px"><i style="position:absolute;left:0;right:0;top:8px;height:4px;border-radius:2px;background:var(--border)"></i><i style="position:absolute;left:0;width:70%;top:8px;height:4px;border-radius:2px;background:var(--text)"></i><i style="position:absolute;left:70%;top:0;width:20px;height:20px;margin-left:-10px;border-radius:50%;background:var(--text)"></i></span></div>
    <div class="grp">בעל החדר</div>
    ${srow({ icon: 'micOff', t: 'השתק את כולם', s: 'כל אחד יכול לפתוח שוב' })}
    <div class="rowx g12" style="margin-top:12px">${btn('slate fill', 'צא מהשיחה', ic('logout', 18))}</div>
    <span class="cap c" style="margin-top:10px">אנחנו לא מקליטים את השיחה.</span></div>`,
  notes: [
    'כפתור המיקרופון שלי, מי בשיחה, והשתקה <b>אצלי בלבד</b> לכל שחקן (רמקול / רמקול עם X). נשארת עד סוף הביקור.',
    '"השתק את כולם" מוצג רק לבעל החדר <b>[R32]</b>. "עוצמת השיחה" הוא הדבר היחיד שנוסף לשמע <b>[R31]</b>.',
    'אורח רואה את אותו חלון, בלי הקבוצה "בעל החדר".',
  ],
});
const rule = (icon, t) => `<div class="rowx g10" style="align-items:flex-start"><span class="cir">${ic(icon, 14)}</span><span style="font:400 14px/20px var(--ui)">${t}</span></div>`;
const vRules = board({
  title: 'Voice · Rules and age', he: 'לפני ההצטרפות הראשונה: כללי השיחה, ושנת לידה', phase: 'c1',
  body: `${room({ parts: [codeCompact, typeOwner] })}<div class="scrim"></div>
    <div class="dlg" style="gap:12px"><h3 style="font-size:20px">כללי השיחה</h3>
      ${rule('reactions', 'מדברים בכבוד. קללות, הטרדה ואיומים יביאו לחסימה מהקול.')}
      ${rule('micOff', 'אנחנו לא מקליטים את השיחה. שחקנים אחרים שומעים אותך בזמן אמת.')}
      ${rule('flagr', 'אפשר להשתיק, לדווח ולחסום כל שחקן מהכרטיס שלו.')}
      <i style="height:1px;background:var(--border)"></i>
      <b style="font:500 16px/20px var(--ui)">באיזו שנה נולדת?</b>
      <div class="cbox"><span class="f"></span><span></span><span></span><span></span></div>
      <div class="acts">${btn('gold off h48 fill', 'מסכים', '', 'flex:1.4 1 0')}${btn('slate skew h48 fill', 'לא עכשיו')}</div>
    </div>`,
  notes: [
    'חלון אחד, פעם אחת לחשבון (סעיף 12.10). שלושה משפטים, שנת לידה, "מסכים".',
    '<b>מסך גיל ניטרלי [R34]:</b> ארבע תיבות ריקות, בלי גלגל שנים ובלי ערך ממולא מראש. "מסכים" כבוי עד שהוקלדה שנה.',
    '<b>לא נבנה לפני שעורך דין אישר</b> את מסלול "מתחת ל־13" <b>[R48]</b>.',
  ],
});
const vPerm = board({
  title: 'Voice · Microphone permission', he: 'בלחיצה הראשונה על המיקרופון, לפני החלון של הטלפון', phase: 'c1',
  body: `${vroom({ rows: [seat({ ...ME, owner: true, vm: 'listen', end: none }), seat({ ...DANA, vm: 'open', end: more }), seat({ ...AVI, end: more }), seat({ ...NOA, end: more })], row: voiceRow.listen })}<div class="scrim"></div>
    ${dlg({ icon: 'mic', t: 'גישה למיקרופון', p: 'כדי שישמעו אותך צריך גישה למיקרופון. המיקרופון פועל רק כשאתה פותח אותו, ורק כשהאפליקציה פתוחה. אנחנו לא מקליטים.', acts: `${btn('gold h48 fill', 'המשך', '', 'flex:1.4 1 0')}${btn('slate skew h48 fill', 'לא עכשיו')}` })}`,
  notes: [
    'מבקשים הרשאה <b>רק</b> כשרוצים לדבר: לא בכניסה לחדר, ולא ב"הצטרף לשיחה" (סעיף 12.9).',
    '"המשך" פותח את חלון ההרשאה של הטלפון. סירוב: נשארים "מאזין".',
    'סירוב קבוע: שורת הקול מציגה "המיקרופון חסום בהגדרות הטלפון" ו"פתח הגדרות" (בלוח המצבים).',
  ],
});
const vSmall = board({
  title: 'Voice · Small dialogs', he: 'ארבעה חלונות קצרים, על לוח אחד', phase: 'c1',
  body: `<div style="position:absolute;top:44px;left:24px;right:24px;display:flex;flex-direction:column;gap:12px">
    ${dlg({ st: true, icon: 'lock', t: `הצ'אט הקולי זמין מגיל ${L(18)}`, p: 'אפשר להמשיך לשחק בחדר כרגיל, בלי קול.', acts: btn('gold h48 fill', 'הבנתי') })}
    ${dlg({ st: true, icon: 'alert', cls: 'w', t: `המשחק מיועד לגיל ${L(13)} ומעלה`, p: 'תשובת "מתחת ל־13". הנוסח וההמשך ממתינים לבדיקה משפטית.' })}
    ${dlg({ st: true, icon: 'micOff', cls: 'd', t: 'המיקרופון חסום בהגדרות הטלפון', p: 'כדי לדבר צריך לאפשר גישה למיקרופון בהגדרות.', acts: `${btn('gold h48 fill', 'פתח הגדרות', '', 'flex:1.4 1 0')}${btn('slate skew h48 fill', 'סגור')}` })}
    ${tst('warn', 'speaker', 'w', 'אם אתם באותו חדר, השתיקו מיקרופון אחד')}
  </div>`,
  notes: [
    'מתחת לגיל <b>[R34]</b>: אין קול בכלל, גם לא האזנה. במקום שורת הקול: "הצ\'אט הקולי זמין מגיל 18".',
    'החלון השני <b>[R48]</b> מצויר רק כדי שיהיה לו מקום: התוכן לא סגור.',
    'ההודעה האחרונה: מיקרופון פתוח בלי אוזניות, כשיש עוד שחקן באותו חדר פיזי (סעיף 12.7).',
  ],
});
const markCell = (p, vm, spk, t, s) => `<div class="col g8" style="align-items:center;width:112px;text-align:center"><span style="padding:10px">${av(p.letter, { cls: `p${p.s + 1} s44`, vm, spk })}</span><b style="font:500 13px/16px var(--ui)">${t}</b><span class="cap">${s}</span></div>`;
const marks = figure({
  title: 'Voice · Marks on an avatar', he: 'ארבעת הסימנים, ו"מדבר עכשיו" (סעיף 12.2)', phase: 'c1', wide: true,
  body: `<div class="rowx g12" style="flex-wrap:wrap;align-items:flex-start">
    ${markCell(DANA, undefined, false, 'בלי סימן', 'כבוי: לא בשיחה')}
    ${markCell(DANA, 'listen', false, 'אוזנייה', 'מאזין')}
    ${markCell(DANA, 'open', false, 'מיקרופון מלא', 'מיקרופון פתוח')}
    ${markCell(DANA, 'cut', false, 'מיקרופון עם קו', 'הושתק על ידי בעל החדר')}
    ${markCell(DANA, 'open', true, 'מדבר עכשיו', 'טבעת פועמת בצבע המושב')}
    <div class="col g8 rmdemo" style="align-items:center;width:112px;text-align:center"><span style="padding:10px"><span class="av p2 s44 spk" style="--x:1"><i>D</i><span class="vm open">${ic('mic', 11)}</span></span></span><b style="font:500 13px/16px var(--ui)">הפחתת תנועה</b><span class="cap">אותה טבעת, קבועה</span></div>
  </div>`,
  notes: [
    'הסימן הוא <b>צורה</b>, לא רק צבע: עיגול 19dp בפינת האווטאר, באותו מקום בחדר ובמשחק. בכרטיס הקומפקטי (אווטאר 34) אותו גודל.',
    'הטבעת: 2dp, במרחק 4dp מהמסגרת, פעימה של 1.1 שניות. בהפחתת תנועה היא נשארת, בלי פעימה (הכפתור "הפחתת תנועה" בראש הדף מדגים).',
    '"מי מדבר" לא מוכרז לקורא המסך, אבל נקרא כשמתמקדים בשחקן.',
  ],
});

// ---------- moderation: player sheet, kick / ban, report ----------
const pSheet = board({
  title: 'Room · Player actions (owner)', he: 'הקשה על שחקן, אצל בעל החדר · שתי שורות אדומות', phase: 'a1 c1',
  body: `${vroom({ rows: [seat({ ...ME, owner: true, vm: 'open', end: none }), seat({ ...DANA, vm: 'open', end: more })], row: '' })}<div class="scrim"></div><div class="sheet"><div class="handle"></div>
    <div class="sh-h">${gl(1, 12)}${av('D', { cls: 'p2 s44', vm: 'open' })}<div class="col f1 g4"><h3 style="font-size:18px;line-height:22px"><bdi dir="ltr">Dana</bdi></h3><span class="seat-s">${flag('IL')}${N(1190)}<span>נכנס בקישור</span></span></div><span class="ib plain">${ic('close', 22)}</span></div>
    <div class="grp">אצלי בלבד</div>
    ${srow({ icon: 'speakerOff', t: 'השתק אצלי', s: 'רק אני לא אשמע, עד סוף הביקור' })}
    <div class="grp">${ic('crown', 12, 'display:inline;vertical-align:-1px;color:var(--accent)')} בעל החדר</div>
    ${srow({ icon: 'micOff', t: 'השתק לכולם', s: 'סוגר את המיקרופון בחדר, עד שתבטל' })}
    ${srow({ icon: 'logout', t: 'הוצא מהחדר', s: `בלי חזרה למשך ${L(24)} שעות` })}
    ${srow({ icon: 'block', t: 'חסום מהחדר', s: 'קבוע. מבטלים בהגדרות החדר', cls: 'dngr' })}
    <div class="grp">בטיחות</div>
    ${srow({ icon: 'block', t: 'חסום בכל המשחק', s: 'לא תיפגשו יותר, בשום חדר', cls: 'dngr' })}
    ${srow({ icon: 'flagr', t: 'דווח', s: 'נשלח לצוות, בלי שהשחקן יודע' })}
  </div>`,
  extra: `<h4>שני האישורים (סעיף 7.1)</h4>
    ${dlg({ st: true, icon: 'logout', t: `להוציא את ${L('Dana')} מהחדר?`, p: `אי אפשר יהיה לחזור לחדר במשך ${L(24)} שעות.`, acts: `${btn('gold h48 fill', 'ביטול', '', 'flex:1.2 1 0')}${btn('dangerb skew h48 fill', 'הוצא מהחדר')}` })}
    ${dlg({ st: true, icon: 'block', cls: 'd', t: `לחסום את ${L('Dana')} מהחדר?`, p: `לא תהיה ל־${L('Dana')} כניסה לחדר שלך, עד שתבטל את החסימה בהגדרות החדר.`, acts: `${btn('gold h48 fill', 'ביטול', '', 'flex:1.2 1 0')}${btn('dangerb skew h48 fill', 'חסום מהחדר')}` })}
    <h4>שחקן שנמצא במשחק</h4>${mini('clock', '', 'ייכנס לתוקף בסוף המשחק', 'את הקול אפשר להשתיק מיד')}`,
  notes: [
    'חלון אחד לכל הפעולות על שחקן, בשלוש קבוצות: מה שחל רק אצלי, מה שרק בעל החדר עושה, ובטיחות. אורח רואה רק את הראשונה והשלישית.',
    '<b>[R67] [R73]</b> "הוצא מהחדר" (24 שעות) ו"חסום מהחדר" (קבוע) הן שתי שורות נפרדות, ולכל אחת שורת הסבר ואישור משלה. <b>שתי השורות האדומות, זו מתחת לזו:</b> "חסום מהחדר" ו"חסום בכל המשחק". המילה "הרחק" לא מופיעה יותר.',
    '<b>בשלב א1</b> (בלי קול): בעל החדר רואה "הוצא מהחדר", "חסום מהחדר", "חסום בכל המשחק" ו"דווח". אורח רואה "חסום בכל המשחק" ו"דווח". שורות ההשתקה מצטרפות בג1.',
    'הנוסח בלי מין <b>[R60]</b>: "בלי חזרה למשך 24 שעות", ולא "לא תוכל לחזור".',
    '<b>החלון מצויר כאן מעל מסך החדר הישן.</b> על השולחן: לוח השולחן, מסגרת 6, ושם גם החלון של אורח.',
  ],
});
const radio = (on, t, s, isNew) => `<div class="srow"><span style="flex:none;width:22px;height:22px;border-radius:50%;border:2px solid ${on ? 'var(--accent)' : 'var(--muted)'};display:flex;align-items:center;justify-content:center">${on ? '<i style="width:10px;height:10px;border-radius:50%;background:var(--accent)"></i>' : ''}</span><span class="st"><b>${t}</b><span>${s}</span></span>${isNew ? '<span class="tag gold">חדש</span>' : ''}</div>`;
const report = board({
  title: 'Report · Voice reason', he: 'דיווח: סיבה רביעית, "התנהגות פוגענית בקול"', phase: 'c1',
  body: `${vroom({ rows: [seat({ ...ME, owner: true, end: none }), seat({ ...DANA, end: more })], row: '' })}<div class="scrim"></div><div class="sheet"><div class="handle"></div>
    <div class="sh-h"><h3>דיווח על ${L('Dana')}</h3><span class="ib plain">${ic('close', 22)}</span></div>
    <span class="cap">מה הבעיה?</span>
    ${radio(false, 'שם פוגעני', 'השם גס, מעליב או לא מתאים')}
    ${radio(false, 'רמאות', 'נראה שנעזר בכלי חיצוני או ניצל תקלה')}
    ${radio(true, 'התנהגות פוגענית בקול', 'קללות, הטרדה או איומים בצ\'אט הקולי', true)}
    ${radio(false, 'אחר', 'משהו אחר שלא מתאים לזירה')}
    <span class="cap" style="margin-top:10px">השחקן לא יידע מי דיווח עליו. כל דיווח נבדק תוך ${L(48)} שעות. אנחנו לא מקליטים את השיחה.</span>
    <div style="margin-top:14px">${btn('gold', 'שלח דיווח')}</div>
  </div>`,
  notes: [
    '<b>[R35]</b> חלון הדיווח הקיים, עם שורה אחת חדשה. עדיין בלי טקסט חופשי.',
    'התשובה למדווח זהה תמיד ("תודה. הדיווח התקבל."), גם כשהדיווח לא נספר להשעיה האוטומטית.',
    'מדווחים מהתפריט של שחקן (בחדר ובמשחק), מחלון הקול וממסך התוצאות.',
  ],
});

// ---------- the game, with voice (phase C1b; 20.2 approved 26.11.2026, 20.1 not needed because of R55) ----------
const CUR = '864370209325009061970060043036002087198657402057083000680004105013508690542916370';
const OWN = '00gg1.g.g11g..g.0g0g..g..gg.0g..g.gggg100gg.1.g1.gg...g0...1g.g.0gg.ggg.0gggg0g1.';
const DIGIT = ['#0b6a85', '#9a4a0c', '#256412', '#6234b2'];
function sudoku(four) {
  let out = '';
  for (let b = 0; b < 9; b++) {
    let cells = '';
    for (let k = 0; k < 9; k++) {
      const i = (Math.floor(b / 3) * 3 + Math.floor(k / 3)) * 9 + (b % 3) * 3 + (k % 3);
      const d = CUR[i], o = OWN[i];
      let cls = '', g = '';
      if (d !== '0' && (o === '0' || o === '1')) {
        let s = o === '0' ? 0 : 1;
        if (four && s === 0 && i % 3 === 0) s = 2;
        if (four && s === 1 && i % 2 === 0) s = 3;
        cls = `o${s + 1}`;
        g = gl(s, 7, DIGIT[s]);
      }
      if (i === 52) cls = 'lk';
      cells += `<span class="${cls}">${d === '0' ? '' : d}${g}</span>`;
    }
    out += `<div class="${b % 2 ? 'alt' : ''}">${cells}</div>`;
  }
  return `<div class="sdk">${out}</div>`;
}
const keys = `<div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d, i) => `<span>${N(d)}<small>${[2, 4, 3, 5, 3, 2, 4, 3, 5][i]}</small></span>`).join('')}</div>`;
const VB = { off: 'ear', listen: 'mic', open: 'mic' };
const cib = (icon, cls = '') => `<span class="cib ${cls}">${ic(icon, 20)}</span>`;
const myVm = (me) => (me === 'off' ? undefined : me);
function game({ n = 2, ctrl = 'card', me = 'open', spk = [], marks = 'ring', hint = false, menu = false, conn = [1] }) {
  const ring = (s) => spk.includes(s) && (me !== 'off' || marks === 'ring');
  const vmOf = (s) => (conn.includes(s) ? 'open' : undefined);
  const voiceCard = ctrl === 'card' ? cib(VB[me], `v${me === 'open' ? ' open' : ''}`) : '';
  const pill =
    ctrl === 'row'
      ? hint
        ? `<span class="vpill hit">${ic('waves', 14)}<span>מדברים בחדר · <b style="color:var(--accent)">הצטרף</b></span>${ic('ear', 14)}</span>`
        : `<span class="vpill hit${me === 'open' ? ' open' : me === 'off' ? ' idle' : ''}">${ic(VB[me], 14)}${me === 'open' ? 'פתוח' : me === 'listen' ? 'מאזין' : 'קול'}</span>`
      : '';
  const lockrow = `<div class="lockrow"><span>${ic('lock', 14)}${N('H8')}<span>·</span>${N(10)}<span>ש׳</span></span>${pill}${hint && ctrl === 'row' ? '' : `<span>${gl(0, 9)}${N('I1')}${N('+3.5', 18, 'var(--p1)')}</span>`}</div>`;
  let hud;
  if (n === 2) {
    const mist = ctrl === 'card' ? `<span class="rowx g4">${ic('close', 16)}${N(1, 22, 'var(--muted)')}</span>` : `<span>${L(1)} טעות</span>`;
    hud = `<div class="duel">
      <div class="pc p1"><div class="id">${av('M', { cls: 'p1 s44', vm: myVm(me), spk: ring(0) && me === 'open' })}<div class="idn"><span>${gl(0, 7)}<bdi dir="ltr" class="nm">MosheG</bdi>${flag()}</span>${N(1342)}</div></div>
        <div class="sc">${N(55, 64)}${N('+3.5', 22)}</div>
        <div class="stt">${mist}<span class="acts">${voiceCard}${cib('surrender')}${cib('reactions')}</span></div></div>
      <div class="pc opp p2"><div class="id">${av('D', { cls: 'p2 s44', vm: vmOf(1), spk: ring(1) })}<div class="idn"><span>${flag()}<bdi dir="ltr" class="nm">Dana</bdi>${gl(1, 7)}</span>${N(1190)}</div></div>
        <div class="sc">${N('39.5', 64)}</div>
        <div class="stt"><span>בוחרת · <b dir="ltr">A8</b></span><span class="intf">${ic('interfere', 20)}הפרעה</span></div></div>
    </div><span class="vsb">${N('VS')}</span>
    <div class="lead"><i style="width:42%;background:var(--p2)"></i><i style="flex:1;background:var(--p1)"></i></div>`;
  } else {
    const cc = (p, rank, score, opt = {}) => `<div class="cc p${p.s + 1}${opt.me ? ' me' : ''}"><span class="rk${rank === 1 ? ' f' : ''}">${N('#' + rank)}</span>${av(p.letter, { cls: `p${p.s + 1}`, vm: opt.vm, spk: opt.spk })}<span class="nr">${gl(p.s, 7)}<bdi dir="ltr" class="nm">${p.name}</bdi></span>${N(p.rating, 15, 'var(--accent)')}${N(score, 28, `var(--p${p.s + 1})`)}<span class="act">${opt.act || ''}</span><div class="stp">${opt.strip}</div></div>`;
    const sm = (icon, cls = '') => `<span class="${cls}">${ic(icon, 17)}</span>`;
    const intf = `<span class="intf c">${ic('interfere', 14)}הפרעה</span>`;
    hud = `<div class="grp4">
      ${cc(ME, 2, '31.5', { me: true, vm: myVm(me), spk: ring(0) && me === 'open', act: `בוחר ${N('H8', 16, 'var(--text)')}`, strip: `${ctrl === 'card' ? sm(VB[me], `v${me === 'open' ? ' open' : ''}`) : ''}${sm('surrender')}${sm('reactions')}` })}
      ${cc(DANA, 1, '39', { vm: vmOf(1), spk: ring(1), act: `בוחרת ${N('D4', 16, 'var(--text)')}`, strip: intf })}
      ${cc(AVI, 3, '22', { vm: vmOf(2), spk: ring(2), act: 'חושב…', strip: intf })}
      ${cc(NOA, 4, '14.5', { vm: vmOf(3), spk: ring(3), act: 'חושבת…', strip: intf })}
    </div>`;
  }
  const hintT = hint && ctrl !== 'row' ? `<div class="toast"><span class="cir">${ic('waves', 14)}</span><span>מדברים בחדר · הקש על</span>${ic('ear', 18)}<span>כדי להצטרף</span></div>` : '';
  const pop = menu
    ? `<div class="pop" style="top:214px;left:16px"><span>${ic('reactions', 20)}השתק תגובות</span><span class="new">${ic('speakerOff', 20)}<span>השתק את הקול של ${L('Dana')}</span></span><span>${ic('flagr', 20)}דווח על שחקן</span><span class="dg">${ic('block', 20)}חסום שחקן</span></div>`
    : '';
  return `${hud}${lockrow}${sudoku(n === 4)}${keys}<div class="rel">${ic('close', 18)}ביטול בחירה ${N('H8', 17, 'var(--p1)')}</div>${hintT}${pop}`;
}
const g2AB = ab('איפה פקד הקול במשחק של 2', 'סעיף 12.5, [R55]. אושר B: הגלולה. הלוח, המקלדת והכרטיסים לא זזים באף גרסה.', [
  board({
    v: 'A', title: 'Game 2P · Voice on my card', he: 'כפתור שלישי בכרטיס שלי · המיקרופון פתוח · Dana מדברת', phase: 'c1b', st: 'no',
    body: game({ n: 2, ctrl: 'card', me: 'open', spk: [1], conn: [1] }),
    notes: [
      'ברירת המחדל של האפיון: כפתור 44 ליד כניעה ותגובות. כבוי: אוזנייה. מחובר: מיקרופון, לחיצה פותחת וסוגרת. לחיצה ארוכה: חלון הקול.',
      '<b>המחיר:</b> שלושה כפתורים תופסים 140 מתוך 159dp, ו"1 טעות" מתקצר לסימן ולמספר (הצורה שהכרטיס כבר יודע להציג בשפות ארוכות).',
      'זה שינוי ב"אצלי: לחצן כניעה, לחצן אייקון" של §10 (סעיף 20.1). <b>נדחה</b>, ולכן 20.1 לא נדרש.',
    ],
  }),
  board({
    v: 'B', st: 'ok', title: 'Game 2P · Voice pill under the cards', he: 'גלולה בשורת הנעילה · הכרטיס לא משתנה', phase: 'c1b',
    body: game({ n: 2, ctrl: 'row', me: 'open', spk: [1], conn: [1] }),
    notes: [
      'גלולה בגובה 24 בשורה שמתחת לכרטיסים (שורת הנעילה, 24dp), בין תג הנעילה שלי למהלך האחרון. אזור המגע 44 (הקו המקווקו), בלי לגעת בלוח.',
      '<b>אותו מקום ב־2, 3 ו־4 שחקנים</b>, והכרטיס שלי נשאר בדיוק כמו במקור: 20.1 לא נדרש, ו־20.2 אושר.',
      'מילה ולא רק אייקון: "קול" (כבוי) · "מאזין" · "פתוח" (מלא, בצבע שלי).',
    ],
  }),
]);
const g4AB = ab('איפה פקד הקול במשחק של 3–4', '[R55], אושר B. בכרטיסים של 78dp (71 ב־360) אין מקום לכפתור.', [
  board({
    v: 'A', title: 'Game 4P · Third button in my strip', he: 'כפתור שלישי ברצועה של הכרטיס שלי · אני מאזין', phase: 'c1b', st: 'no',
    body: game({ n: 4, ctrl: 'card', me: 'listen', spk: [1], conn: [1, 2] }),
    notes: [
      '<b>לא עומד ב־44dp:</b> הרצועה של הכרטיס שלי היא 87dp ב־360, ושלושה כפתורים יוצאים 26dp כל אחד. קל ללחוץ "כניעה" במקום להשתיק.',
      'אצל האחרים: רק הסימן והטבעת על האווטאר.',
    ],
  }),
  board({
    v: 'B', st: 'ok', title: 'Game 4P · Voice pill under the cards', he: 'אותה גלולה כמו במשחק של 2', phase: 'c1b',
    body: game({ n: 4, ctrl: 'row', me: 'listen', spk: [1], conn: [1, 2] }),
    notes: [
      'הכרטיסים לא משתנים בכלל. הגלולה באותו מקום ובאותו גודל כמו ב־2 שחקנים, עם אזור מגע של 44.',
      'Dana מדברת: טבעת סביב האווטאר 34. Avi מחובר ושותק: סימן מיקרופון בלבד. Noa לא בשיחה: בלי סימן.',
    ],
  }),
]);
const gOffAB = ab('מה רואה מי שב"כבוי" בזמן משחק', 'סעיף 12.4, [R29], [R56]. אושרה ברירת המחדל של הטבלה (A, טבעות); הלוחות המליצו על B, והוא נשאר כהגדרה עד שלב ג1ב. הרמז מופיע פעם אחת למשחק, ל־4 שניות: כאן הגלולה עצמה מתרחבת, ואחר כך חוזרת ל"קול".', [
  board({
    v: 'A', title: 'Game · Off, rings shown', he: 'הרמז החד־פעמי + טבעות "מדבר עכשיו" גם למי שלא הצטרף', phase: 'c1b', st: 'ok',
    body: game({ n: 4, ctrl: 'row', me: 'off', spk: [1, 2], conn: [1, 2], marks: 'ring', hint: true }),
    notes: [
      '<b>[R29] · אושר</b> כברירת המחדל של האפיון. הטבעות פועמות ליד הכרטיסים לאורך כל המשחק, גם אצל מי שבחר "כבוי".',
      'הרמז <b>[R56]</b>: "מדברים בחדר · הצטרף" בתוך הגלולה (המהלך האחרון מוסתר ל־4 השניות האלה). לא מכסה לוח, מקלדת או אווטרים.',
      'זו תנועה שנכפית בזמן ריכוז, לצד סימן התור / הפעילות ש־§10 דורש.',
    ],
  }),
  board({
    v: 'B', st: 'alt', title: 'Game · Off, static marks', he: 'הרמז החד־פעמי + סימן קבוע בלבד', phase: 'c1b',
    body: game({ n: 4, ctrl: 'row', me: 'off', spk: [1, 2], conn: [1, 2], marks: 'static', hint: true }),
    notes: [
      'מי שב"כבוי" רואה רק סימן מיקרופון קבוע ליד מי שמחובר, בלי טבעת ובלי פעימה. הטבעות מופיעות רק אחרי שהצטרף.',
      '"תהיה הערה על זה" מתקיים: ההודעה החד־פעמית והסימן. ושום דבר לא זז ליד הלוח בלי שבחרתי בזה.',
      'זו ההמלצה של העיצוב. היא לא ברירת המחדל שאושרה, ונשארת כהגדרה (<bdi dir="ltr">VOICE_UI.speakerMarkWhenOff</bdi>) עד להכרעה על מכשיר בשלב ג1ב.',
    ],
  }),
]);
const gMenu = board({
  title: 'Game 2P · Opponent menu', he: 'לחיצה ארוכה על הכרטיס של יריב: שורה חדשה', phase: 'c1b',
  body: game({ n: 2, ctrl: 'row', me: 'listen', spk: [], conn: [1], menu: true }),
  notes: [
    'התפריט הקיים של כרטיס היריב (D19), עם שורה אחת חדשה: "השתק את הקול של Dana". חל רק אצלי, עד סוף הביקור.',
    'בעל החדר רואה כאן גם "השתק לכולם". הוצאה וחסימה מהחדר: רק בחדר, לא באמצע משחק.',
  ],
});

export const sec5 = {
  id: 'voice', h: "צ'אט קולי בחדר",
  intro: 'הקול לא נדלק לבד. שלושה מצבים: כבוי, מאזין, מיקרופון פתוח. כפי שאושר: רק בחדר פרטי [R50], ומגיל 18 [R34]. הבנייה מותנית בספייק (סעיף 12.11) ובבדיקה משפטית [R48]. <b style="color:var(--text)">ארבע המסגרות הראשונות מצוירות על מסך החדר הישן, והוחלפו:</b> שורת הקול והרמז "מדברים" [R72] מצוירים בלוח השולחן (מסגרות 2 עד 4, ולוח המצבים הקטנים). שאר הלוחות כאן בתוקף.',
  boards: [vOff, vHint, vListen, vOpen, vStates, vSheet, marks, vRules, vPerm, vSmall],
};
export const sec6 = {
  id: 'mod', h: 'פעולות על שחקן: השתקה, הוצאה, חסימה מהחדר, חסימה בכל המשחק, דיווח',
  intro: 'חלון אחד לכל מה שאפשר לעשות לשחקן אחר, עם הבדל ברור בין מה שחל רק אצלי, מה שרק בעל החדר עושה, ומה שחל על כל המשחק (סעיף 13.5).',
  boards: [pSheet, report],
};
export const sec7 = {
  id: 'game', h: 'המשחק, עם קול',
  intro: 'שלב נפרד (ג1ב). קול בזמן משחק אושר ב־26.11.2026 (20.2), והפקד הוא הגלולה [R55], ולכן 20.1 לא נדרש. עד שהשלב נבנה, הקול נסגר ב־GO. הלוח תמיד משמאל לימין.',
  boards: [g2AB, g4AB, gOffAB, gMenu],
};
