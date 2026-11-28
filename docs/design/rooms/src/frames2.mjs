import { L, N, ic, gl, glo, flag, av, btn, hdr, visP, visG, lg, nav, NAV5, NAV5_LONG, board, figure, ab, mini, srow, chev, dlg, MINUS, ST, vrow, vblock } from './lib.mjs';
import { room, codeCompact, typeOwner, CODE } from './frames1.mjs';

const backdrop = room({ parts: [codeCompact, typeOwner] });

// ---------- room settings ----------
function settings(mode) {
  const pub = mode === 'public';
  const locked = mode === 'locked';
  return `${backdrop}<div class="scrim"></div><div class="sheet">
    <div class="handle"></div>
    <div class="sh-h"><h3>הגדרות החדר</h3><span class="ib plain">${ic('close', 22)}</span></div>
    <span class="cap">החדר של ${L('MosheG')} · השם נקבע לפי שם השחקן שלך</span>
    <div class="grp">מי יכול להיכנס</div>
    <div class="seg"><span class="${pub ? '' : 'on'}">${ic('lock', 16)}פרטי</span><span class="${pub ? 'on' : locked ? 'lk' : ''}">${ic(locked ? 'lock' : 'globe', 16)}ציבורי</span></div>
    ${
      locked
        ? `<div class="card col g8" style="margin-top:10px;padding:12px;background:var(--surface2)"><span class="rowx g8"><span class="cir w">${ic('lock', 14)}</span><b style="font:500 15px/18px var(--ui)">"ציבורי" נפתח ברמה ${L(3)}</b></span><div class="prog"><i style="width:70%;background:var(--accent)"></i></div><span class="rowx" style="justify-content:space-between"><span class="cap">${L('420 / 600 XP')} · עוד ${L(180)}</span><span class="link" style="font-size:13px">איך צוברים XP?</span></span></div>`
        : `<span class="cap" style="margin-top:8px">${pub ? 'מופיע בלשונית "חדרים". מי שעומד בשער נכנס בלי הזמנה.' : 'רק מי שיש לו את הקוד או את הקישור.'}</span>`
    }
    <div class="col" style="margin-top:6px">
      ${srow({ icon: 'filter', t: 'שער הדירוג', s: 'חל על מי שמצטרף מהרשימה', end: `<span class="val">${pub ? `מהיר ${L('1100–1400')}` : 'ללא הגבלה'}${chev}</span>`, cls: locked ? 'dis' : '' })}
      ${srow({ icon: 'doorc', t: 'נעל את החדר', s: 'אף אחד חדש לא נכנס, עד שתפתח או עד שהחדר נסגר', end: '<span class="tg"></span>' })}
      ${srow({ icon: 'reactions', t: 'סגנון החדר', end: `<span class="val">בשביל הכיף${chev}</span>` })}
      ${srow({ icon: 'globe', t: 'שפת החדר', end: `<span class="val">עברית · ${L('HE')}${chev}</span>` })}
      ${srow({ icon: 'mic', t: 'קול בחדר', s: pub ? 'כבוי כשהחדר ציבורי' : '', end: `<span class="tg${pub ? ' dis' : ' on'}"></span>` })}
      ${srow({ icon: 'refresh', t: `קוד החדר · ${L(CODE)}`, s: `נשארו ${L(3)} החלפות ב־${L(30)} הימים הקרובים`, end: `<span class="link" style="flex:none;font-size:14px">החלף קוד</span>` })}
      ${srow({ icon: 'block', t: 'חסומים', s: 'וגם מי שהוצא ל־24 שעות', end: `<span class="val">${L(3)}${chev}</span>` })}
    </div></div>`;
}
const setPublic = board({
  title: 'Room settings · Public', he: 'הגדרות החדר, כשכל השלבים בנויים · נבחר "ציבורי"', phase: 'a2 b c1',
  body: settings('public'),
  notes: [
    'חלון תחתון (Sheet, §13). <b>שלושת המצבים:</b> סגור (בעל החדר בחוץ; אין כפתור, זה פשוט קורה), פתוח · פרטי, פתוח · ציבורי. אפשר לשנות הגדרות גם כשהחדר סגור.',
    'פרטי / ציבורי: מנעול / גלובוס, עם מילה. השער נפתח במסך משלו.',
    '<b>שלבים:</b> נעילה ו"חסומים": א1, ובשלב הזה הם כל המסך (הלוח "Room settings · Phase A1", ובלוח השולחן מסגרות 16 עד 18). קוד וסגנון: א2. נראות, שער ושפה: ב. "קול בחדר": ג1.',
    'כאן הגדרות החדר מצוירות כחלון תחתון, מעל מסך החדר הישן. בשלב א1 הן מסך משלו (<bdi dir="ltr">app/room/settings.tsx</bdi>). אם כשיתווספו השורות המסך יישאר מסך או יהפוך לחלון: שאלת עיצוב פתוחה.',
    'אין שדה לשם החדר <b>[R4]</b>: רק שורת ההסבר בראש.',
  ],
});
const setLocked = board({
  title: 'Room settings · Public locked', he: 'מתחת לסף: "ציבורי" נעול, עם התקדמות XP', phase: 'b',
  body: settings('locked'),
  extra: `<h4>חלופה ל־[R2], לא ההמלצה: כל החדר נפתח רק ברמה N</h4>
    <div class="rowx g12">${btn('off fill', 'כנס לחדר', ic('lock', 18), 'flex:1.25 1 0')}${btn('slate fill', 'הצטרף עם קוד')}</div>
    <span class="cap c">החדר שלך נפתח ברמה ${L(3)} · ${L('420 / 600 XP')}</span>`,
  notes: [
    '<b>[R2]</b> חדר פרטי לכולם מההרשמה. רק הפתיחה לציבור דורשת רמה 3 (600 XP) ומייל מאומת.',
    'המקטע "ציבורי" מעומעם עם מנעול, ומתחתיו כרטיס: "נפתח ברמה 3", פס התקדמות ו־"<bdi dir="ltr">420 / 600 XP</bdi>". לחיצה מסבירה איך צוברים XP.',
    'אם חסר רק אימות מייל: אותו כרטיס, עם "אמת עכשיו".',
    'למטה, בקטן: איך נראית התחתית של "משחק חדש" אם תבחר שכל החדר יהיה נעול עד רמה מסוימת ("אולי אחרי XP מסוים").',
  ],
});

// ---------- rating gate ----------
const stepper = (v, err) => `<div class="step" dir="ltr"${err ? ' style="color:var(--danger)"' : ''}><span>${ic('minus', 16)}</span>${N(v, 28, err ? 'var(--danger)' : '')}<span>${ic('plus', 16)}</span></div>`;
const gateRow = (name, mine, summary) =>
  `<section class="card rowx g8" style="height:56px;padding:0 12px"><b style="font:700 16px/19px var(--ui)">${name}</b><span class="cap">שלך ${L(mine)}</span><span class="tag" style="margin-inline-start:auto">${summary}</span>${ic('down', 18, 'color:var(--iconFaint)')}</section>`;
const gateOpen = (err) => `<section class="card col g10" style="padding:12px${err ? ';border-color:var(--danger)' : ''}">
  <div class="rowx g8"><b style="font:700 16px/19px var(--ui)">מהיר</b><span class="cap">שלך ${L(1342)}</span><span class="tag gold" style="margin-inline-start:auto">${L(err ? '1500–1400' : '1100–1400')}</span></div>
  <div class="seg s"><span>ללא הגבלה</span><span>מינימום</span><span>מקסימום</span><span class="on">טווח</span></div>
  <div class="rowx" dir="ltr" style="justify-content:space-between"><span class="col g4" style="align-items:center"><span class="cap">מינימום</span>${stepper(err ? 1500 : 1100, err)}</span><span class="num" style="font-size:22px;color:var(--iconFaint)">–</span><span class="col g4" style="align-items:center"><span class="cap">מקסימום</span>${stepper(1400)}</span></div>
  ${err ? `<span class="cap" style="color:var(--danger)">המינימום גדול מהמקסימום.</span>` : `<div class="rowx g6" style="flex-wrap:wrap"><span class="chip xs">${lg('silver')} ומעלה</span><span class="chip xs">${lg('gold')} ומעלה</span><span class="chip xs">${lg('diamond')} ומעלה</span><span class="chip xs">קרוב אליי ${L('±150')}</span></div>`}
</section>`;
const gateNote = `<div class="strip" style="align-items:flex-start"><span class="cir">${ic('globe', 14)}</span><span style="font:400 13px/18px var(--ui);color:var(--muted)">השער חל על מי שמצטרף מהרשימה. מי שיש לו קוד או קישור נכנס תמיד.</span></div>`;
const settledRow = `<div class="rowx g12" style="min-height:52px;padding:0 4px"><span class="col f1 g4"><b style="font:500 15px/18px var(--ui)">רק שחקנים עם דירוג קבוע</b><span class="cap">בלי מי ששיחק פחות מ־${L(10)} משחקים מדורגים</span></span><span class="tg"></span></div>`;
const gateA = board({
  v: 'A', st: 'ok', title: 'Rating gate · Steppers', he: 'שורה לכל קטגוריה · ארבע אפשרויות · קפיצות של 50', phase: 'b',
  body: `${hdr({ title: 'שער הדירוג' })}<div class="body" style="gap:10px">
    ${gateNote}${gateOpen(false)}${gateRow('רגיל', 1287, `עד ${L(1400)}`)}${gateRow('קשה', 1198, 'ללא הגבלה')}${settledRow}
    <span class="cap">כך זה יופיע ברשימה: <b style="color:var(--text);font-weight:500">מהיר ${L('1100–1400')} · רגיל עד ${L(1400)}</b></span>
  </div><div style="position:absolute;left:16px;right:16px;bottom:28px">${btn('gold', 'שמור')}</div>`,
  extra: `<h4>שגיאת טווח</h4>${gateOpen(true)}`,
  notes: [
    '<b>[R10]</b> שלוש שורות (מהיר, רגיל, קשה). שורה פתוחה אחת בכל רגע: בורר של ארבע אפשרויות, ושני מונים בקפיצות של 50 (800 עד 2400).',
    'ברירת המחדל: "ללא הגבלה" בכולן. התנאי בין השורות הוא "וגם".',
    'קיצורים: ליגות (עם המשושה וצבע הליגה), ו"קרוב אליי" שממלא טווח פעם אחת.',
    '<b>מינימום משמאל, מקסימום מימין</b>, גם בעברית: כמו הטווח הכתוב ("1100–1400") וכמו הלוח. אושר <b>[R58]</b>.',
  ],
});
const pct = (v) => ((v - 800) / 1600) * 100;
const slider = (name, mine, lo, hi, summary) => {
  const a = pct(lo ?? 800), b = pct(hi ?? 2400);
  const ticks = [[1100, 'silver'], [1250, 'gold'], [1400, 'diamond'], [1600, 'legend']];
  return `<section class="card col g8" style="padding:12px 12px 10px">
    <div class="rowx g8"><b style="font:700 16px/19px var(--ui)">${name}</b><span class="cap">שלך ${L(mine)}</span><span class="tag${lo || hi ? ' gold' : ''}" style="margin-inline-start:auto">${summary}</span></div>
    <div dir="ltr" style="position:relative;height:44px;margin:0 10px">
      <i style="position:absolute;left:0;right:0;top:20px;height:4px;border-radius:2px;background:var(--border)"></i>
      <i style="position:absolute;left:${a}%;width:${b - a}%;top:20px;height:4px;border-radius:2px;background:var(--accent)"></i>
      ${ticks.map(([v, t]) => `<i style="position:absolute;left:${pct(v)}%;top:14px;width:2px;height:16px;margin-left:-1px;background:var(--${t})"></i>`).join('')}
      <span style="position:absolute;left:${pct(mine)}%;top:2px;margin-left:-5px">${gl(0, 10)}</span>
      <i style="position:absolute;left:${a}%;top:11px;width:22px;height:22px;margin-left:-11px;border-radius:50%;background:${lo ? 'var(--accent)' : 'var(--surface2)'};border:2px solid ${lo ? 'var(--onAccent)' : 'var(--muted)'}"></i>
      <i style="position:absolute;left:${b}%;top:11px;width:22px;height:22px;margin-left:-11px;border-radius:50%;background:${hi ? 'var(--accent)' : 'var(--surface2)'};border:2px solid ${hi ? 'var(--onAccent)' : 'var(--muted)'}"></i>
    </div>
    <div dir="ltr" style="position:relative;height:12px;margin:0 10px">${[800, 1100, 1250, 1400, 1600, 2400].map((v) => `<span class="num" style="position:absolute;left:${pct(v)}%;transform:translateX(-50%);font-size:13px;color:var(--faint)">${v}</span>`).join('')}</div>
  </section>`;
};
const gateB = board({
  v: 'B', st: 'no', title: 'Rating gate · Sliders', he: 'מחוון עם שתי ידיות לכל קטגוריה', phase: 'b',
  body: `${hdr({ title: 'שער הדירוג' })}<div class="body" style="gap:10px">
    ${gateNote}${slider('מהיר', 1342, 1100, 1400, L('1100–1400'))}${slider('רגיל', 1287, null, 1400, `עד ${L(1400)}`)}${slider('קשה', 1198, null, null, 'ללא הגבלה')}${settledRow}
  </div><div style="position:absolute;left:16px;right:16px;bottom:28px">${btn('gold', 'שמור')}</div>`,
  notes: [
    'כל שלוש הקטגוריות נראות בבת אחת, עם קווי הליגות ועם ● שמראה איפה אני. ידית בקצה = "ללא הגבלה".',
    '<b>למה לא:</b> 32 קפיצות על כ־280dp הן פחות מ־9dp לקפיצה, קשה לדייק באצבע; שתי ידיות קרובות נתפסות יחד; וקורא מסך צריך ממילא מונים.',
    'אפשר לשלב: המחוון כתצוגה בלבד מעל המונים של A.',
  ],
});
const gateAB = ab('פקדי המינימום והמקסימום', 'סעיף 8.2, [R10], [R58]. אושר A: בורר ושני מונים.', [gateA, gateB]);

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
const pill = `<span class="pill">${ic('up', 14)}${L(3)} חדרים חדשים</span>`;
const tabA = board({
  v: 'A', st: 'ok', cond: `תנאי שנשאר: ${L('20.4')}`, title: 'Rooms · Tab, lobby cards', he: 'הרשימה ככרטיסים ברוחב מלא', phase: 'b',
  body: tabShell(`${pill}${rc(R.lior)}${rc(R.zoe)}${rc(R.kofi)}${rc(R.aiko)}`),
  notes: [
    '<b>זה הלוח שסעיף 20.4 מתנה בו את הבנייה.</b> כרטיסים עם אווטאר, תג ליגה וצורות המושבים. אין עמודות ואין כותרות טבלה.',
    'בראש: "החדר שלי" (הכפתור הזהב היחיד במסך), חיפוש ו"הצטרף עם קוד", צ\'יפים לסוג המשחק, ושני מתגים כבויים.',
    '"הצטרף" הוא כפתור משני (צפחה): בעיצוב C הזהב שמור לפעולה אחת במסך.',
    'המיון קבוע <b>[R22]</b>: "שיחקתם יחד" ← ממתינים ← במשחק ← מלא ← לא עומד בשער (מעומעם, עם מנעול והסיבה).',
    'המושבים המלאים בלבן ולא בצבעי השחקנים: P1 שמור ל"אני", ואני עוד לא בחדר.',
  ],
});
const tile = (o) => `<article class="tcard tile${o.dim ? '" style="opacity:.5' : ''}">${av(o.name[0].toUpperCase(), { cls: 's44' })}<b>${L(o.name)}</b><span class="m rowx g6">${lg(o.tier)}${N(o.rating, 16, 'var(--accent)')}<span>· ${o.type}</span></span>${seatsPill(o.n)}<span class="m">${o.lock ? `${L('1400+')} · שלך ${L(1342)}` : o.gate || 'פתוח לכולם'}</span>${o.lock ? `<span class="rowx g6 m" style="height:36px">${ic('lock', 16)}שער</span>` : o.state === 'full' ? '<span class="m" style="height:36px;line-height:36px">מלא</span>' : btn('slate h40', o.state === 'game' ? 'הצטרף · במשחק' : 'הצטרף', '', 'align-self:stretch;margin-bottom:0;font-size:13px')}</article>`;
const tabB = board({
  v: 'B', st: 'no', title: 'Rooms · Tab, tiles', he: 'אריחים בשתי עמודות', phase: 'b',
  body: tabShell(`<div class="rt2">${tile(R.lior)}${tile(R.zoe)}${tile(R.kofi)}${tile(R.aiko)}</div>`),
  notes: [
    'נראה יותר כמו לובי של משחק, ושישה חדרים נכנסים במסך במקום ארבעה.',
    '<b>למה לא:</b> אין מקום לסגנון, לשפה, ל"שיחקתם יחד" ולסיבת השער במילים; השמות נקטעים ב־19 שפות; וכרטיס כזה נקרא פחות טוב כמשפט אחד לקורא מסך.',
  ],
});
const tabAB = ab('איך הרשימה נראית כמו לובי, ולא כמו טבלה', 'סעיף 10.4, [R57]. אושר A, בשלוש שורות. התנאי של 20.4 נשאר: הלוח נכנס לקנבס לפני הבנייה.', [tabA, tabB]);

const anatomy = figure({
  title: 'Rooms · Card anatomy', he: 'מה יש בכרטיס חדר (סעיף 10.3)', phase: 'b',
  body: `${rc({ ...R.zoe, tagline: 'בשביל הכיף', pins: true })}
    <ol style="margin:0;padding:0 20px 0 0;color:var(--muted);font:400 13px/20px var(--ui)">
      <li><b style="color:var(--text)">בעל החדר:</b> אווטאר 44, והכותרת "החדר של Zoe.Q". שמות האורחים לא מוצגים ברשימה.</li>
      <li>דגל, תג ליגה (משושה + שם), הדירוג שלו בסוג המשחק של החדר, וסוג המשחק.</li>
      <li>סגנון החדר, אם נבחר (מרשימה קבועה של 6).</li>
      <li><b style="color:var(--text)">כמה בפנים:</b> צורות המושבים, מלאות וריקות, ו־${L('1/4')}.</li>
      <li>מצב: "ממתינים" (שעון) · "במשחק" (חרבות) · "מלא". תמיד אייקון ומילה.</li>
      <li>השער בשורה אחת, רק קטגוריות עם הגבלה. בלי הגבלה: "פתוח לכולם".</li>
      <li>שפת החדר, כקוד קצר.</li>
      <li>"הצטרף". כשאי אפשר: מנעול והסיבה בצהוב, והכרטיס מעומעם.</li>
    </ol>
    <span class="cap">קול: לפי ההמלצה של [R50] הכרטיס לא מציג קול בכלל. קורא המסך: "החדר של Zoe.Q, מהיר, 1 מתוך 4, ממתינים, דרוש מהיר 1100 עד 1400, כפתור הצטרף".</span>
    ${rc(R.kofi)}${rc(R.nina)}${rc(R.aiko)}`,
  notes: ['הכרטיס בגובה 120dp. שלושת הכרטיסים התחתונים: "במשחק", "מלא" ו"לא עומד בשער".'],
});

const search = board({
  title: 'Rooms · Search', he: 'חיפוש לפי שם בעל החדר (משני תווים)', phase: 'b',
  body: tabShell(`${rc({ name: 'Nico_R', cc: 'IT', tier: 'silver', rating: 1205, type: 'מהיר', n: 2, state: 'wait', lang: 'IT' })}${rc(R.nina)}<span class="cap c">${L(2)} חדרים פעילים שמתחילים ב־"${L('Ni')}"</span>`, { val: 'Ni' }),
  extra: `<h4>קוד בשדה החיפוש: ההצעה מופיעה מעל תוצאות השמות</h4><div class="inp foc">${ic('search', 18)}<bdi dir="ltr">k7m4qx</bdi></div><div class="mini" style="border-color:var(--accent)"><span class="cir">${ic('door', 14)}</span><span class="mt"><b>הצטרף עם הקוד ${L(CODE)}</b></span>${ic('fwd', 16, 'color:var(--iconFaint)')}</div><span class="cap">ומתחתיה, כרגיל: חדרים פעילים שהשם של בעל החדר מתחיל ב־"${L('k7m4qx')}", אם יש.</span>
    <h4>אין תוצאות</h4>${mini('search', '', `לא מצאנו חדר פעיל של "${L('Mosh')}"`, 'חדרים פרטיים וסגורים לא מופיעים. יש לך קוד? הצטרף עם קוד.')}`,
  notes: [
    'החיפוש מחזיר רק חדרים פעילים, ולכן לא מגלה חדרים פרטיים או סגורים.',
    `מה שהוקלד עובר את אותו נרמול כמו במסך הקוד: ${L('k7m4qx')}, ${L('K7M 4QX')} ו־${L('k7m-4qx')} הם אותו קוד. שם שחקן יכול להיראות כמו קוד, ולכן ההצעה מופיעה <b>מעל</b> תוצאות השמות, ולא במקומן.`,
    'הצ\'יפים והמתגים נשארים במקומם בזמן החיפוש. חדר מלא מופיע, מעומעם.',
  ],
});
const gateSheet = board({
  title: 'Rooms · Not eligible', he: 'לחצתי על חדר שאני לא עומד בשער שלו', phase: 'b',
  body: tabShell(`${pill}${rc(R.lior)}${rc(R.zoe)}`, {
    over: `<div class="scrim"></div><div class="sheet"><div class="handle"></div>
      <div class="sh-h">${av('A', { cls: 's44' })}<h3 style="font-size:18px;line-height:22px">החדר של ${L('Aiko_M')}</h3><span class="ib plain">${ic('close', 22)}</span></div>
      <div class="col g8" style="margin-top:8px">
        <div class="mini" style="background:var(--surface2)"><span class="cir w">${ic('lock', 14)}</span><span class="mt"><b>מהיר: דרוש ${L('1400+')}</b><span>הדירוג שלך ${L(1342)} · חסרות ${L(58)} נקודות</span></span></div>
        <div class="mini" style="background:var(--surface2)"><span class="cir s">${ic('check', 14)}</span><span class="mt"><b>רגיל: עד ${L(1300)}</b><span>הדירוג שלך ${L(1287)}</span></span></div>
        <span class="cap" style="margin:4px 2px">השער חל רק על כניסה מהרשימה. אפשר להיכנס עם קוד מבעל החדר.</span>
      </div>
      <div class="rowx g12" style="margin-top:12px">${btn('gold h48 fill', 'הבנתי', '', 'flex:1.4 1 0')}${btn('slate skew h48 fill', 'הצטרף עם קוד')}</div></div>`,
  }),
  extra: `<h4>חסר תנאי כניסה מהרשימה (סעיף 4)</h4>
    ${mini('lock', 'w', `כדי להצטרף מהרשימה צריך רמה ${L(2)}.`, `${L('120 / 200 XP')} · כניסה עם קוד פתוחה תמיד`, 'levelTooLow')}
    ${mini('clock', '', 'החשבון חדש מדי. נסה שוב מחר.', '', 'accountTooNew')}
    <div class="mini"><span class="cir w">${ic('mail', 14)}</span><span class="mt"><b>כדי להיכנס לחדר ציבורי צריך לאמת את המייל.</b></span><span class="link" style="flex:none;font-size:13px">אמת עכשיו</span></div>
    ${mini('block', 'd', 'אי אפשר להצטרף לחדרים ציבוריים כרגע.', '', 'publicRoomsBlocked')}
    ${mini('globe', '', 'חדרים ציבוריים לא זמינים כרגע.', 'כשהמתג בשרת כבוי', 'notAvailable')}`,
  notes: [
    '<b>[R12]</b> החדר מוצג מעומעם, בסוף הרשימה. לחיצה פותחת את ההסבר: מה נדרש, מה יש לי, ואיך בכל זאת נכנסים.',
    'כל קטגוריה בשורה משלה, עם מנעול או ✓ (לא רק צבע). אין "בקש להצטרף".',
    'כשחסרות כמה קטגוריות, הכרטיס ברשימה מציג את הראשונה ו"ועוד 1".',
  ],
});
const emptyBody = (b) => tabShell(
  `<div class="state" style="margin-top:28px"><span class="cir xl">${ic('door', 34)}</span><h3>אין חדרים פתוחים כרגע.</h3><p>${b ? 'נחפש לך חדר ברמה שלך ברגע שייפתח אחד.' : 'חדר מופיע כאן כשבעל החדר בפנים והחדר פתוח לציבור.'}</p></div>
   <div class="col g12" style="margin-top:8px">${b ? btn('gold', 'מצא לי חדר', ic('search', 20)) : `${btn('gold', 'פתח את החדר שלך לציבור', ic('globe', 20), 'font-size:17px')}${btn('slate', 'שחק מדורג')}`}</div>`,
);
const emptyAB = ab('התחלה קרה: כשאין חדרים', 'סעיף 10.6, [R24]. בלי חדרים מדומים ובלי בוטים ברשימה.', [
  board({
    v: 'A', st: 'ok', title: 'Rooms · Empty', he: 'מצב ריק עם שתי פעולות', phase: 'b', body: emptyBody(false),
    notes: [
      'שתי פעולות, כדי שלא להשאיר את השחקן בלי מה לעשות. מתחת לסף, הראשונה היא "נפתח ברמה 3" (כבויה, עם מנעול).',
      'החיפוש והצ\'יפים נשארים: כך המסך לא "קופץ" כשנפתח חדר ראשון.',
    ],
  }),
  board({
    v: 'B', st: 'no', title: 'Rooms · Find me a room', he: 'כפתור אחד במקום רשימה', phase: 'b', body: emptyBody(true),
    notes: ['חלופה לזמן שיש מעט חדרים: כפתור אחד שמכניס לחדר המתאים ביותר. פחות ממה שביקשת (אין חיפוש), ולכן רק חלופה.'],
  }),
]);
const skCard = `<div class="tcard rc"><div class="r1"><i class="sk" style="width:44px;height:44px;border-radius:12px"></i><span class="t"><i class="sk" style="width:130px;height:16px"></i><i class="sk" style="width:180px;height:12px"></i></span><i class="sk" style="width:64px;height:40px;border-radius:12px"></i></div><div class="r2"><i class="sk" style="width:86px;height:24px"></i><i class="sk" style="width:120px;height:14px"></i></div></div>`;
const tabStates = board({
  title: 'Rooms · Loading, error, offline', he: 'שלושה מצבים על לוח אחד (§38)', phase: 'b',
  body: `${hdr({ title: 'חדרים', big: true, back: '' })}
  <div class="body" style="top:100px;gap:10px">
    <div class="lbl">טעינה: שלד</div>${skCard}${skCard}
    <div class="lbl" style="margin-top:6px">שגיאה</div>
    <div class="card state" style="padding:16px"><span class="cir l d">${ic('alert', 18)}</span><b style="font:500 15px/18px var(--ui)">לא הצלחנו לטעון את החדרים</b>${btn('slate h40', 'נסה שוב', ic('refresh', 16))}</div>
    <div class="lbl" style="margin-top:6px">בלי חיבור</div>
    <div class="card state" style="padding:16px"><span class="cir l">${ic('wifiOff', 18)}</span><b style="font:500 15px/18px var(--ui)">חדרים זמינים כשיש חיבור</b><span class="cap">"כנס לחדר" ו"הצטרף עם קוד" מוסתרים, כמו היום</span></div>
  </div>${nav('rooms', NAV5)}`,
  notes: [
    'בבנייה כל מצב ממלא את אזור הרשימה (<bdi dir="ltr">StateView</bdi> / <bdi dir="ltr">Skeleton</bdi>), ו"החדר שלי" נשאר בראש.',
    'רענון: משיכה למטה, ורענון שקט כל 10 שניות. כרטיסים מתעדכנים במקום, וחדרים חדשים מחכים מאחורי "3 חדרים חדשים".',
  ],
});

// ---------- bottom nav strips ----------
const navStrip = (label, html, note) => `<div class="col g6"><b style="font:500 13px/16px var(--ui)">${label}</b>${html}<span class="cap">${note}</span></div>`;
const navFig = figure({
  title: 'Bottom nav · Five tabs at 360', he: 'הניווט התחתון עם הלשונית "חדרים" (סעיף 10.1, [R19])', phase: 'b', wide: true,
  body: `<div style="display:grid;grid-template-columns:360px 360px;gap:18px 22px">
    ${navStrip(`A · עברית, התווית המלאה ${ST.no}`, nav('rooms', { ...NAV5_LONG, st: true }), '"טבלת מובילים" מתכווצת ל־86% (כ־11px)')}
    ${navStrip(`B · עברית, "מובילים" ${ST.ok}`, nav('rooms', { ...NAV5, st: true }), 'כל התוויות ב־13, בלי כיווץ. כך מצוירות כל המסגרות')}
    ${navStrip('English', nav('rooms', { lang: 'en', st: true, fit: { leaderboard: 11.5, achievements: 10.5 } }), 'Achievements מתכווץ ל־81%')}
    ${navStrip('Русский (שפה ארוכה)', nav('rooms', { lang: 'ru', st: true, fit: { achievements: 10.2 } }), 'Достижения מתכווץ ל־78%')}
    ${navStrip('המתג כבוי: ארבע לשוניות', nav('home', { tabs: ['home', 'leaderboard', 'history', 'achievements'], st: true }), 'כמו היום')}
    ${navStrip('נקודה על "חדרים" (כבוי כברירת מחדל)', nav('home', { ...NAV5, st: true, dot: 'rooms' }), 'כשמי ששיחקתי איתו בהזמנה פתח חדר ציבורי')}
  </div>`,
  notes: [
    'חמש לשוניות ב־360dp: 68.8dp לכל אחת (במקום 86). הסדר: בית · <b>חדרים</b> · מובילים · היסטוריה · הישגים. אייקון חדש: דלת פתוחה.',
    'הכדור של הלשונית הפעילה (56×32) נכנס גם בחמש. המנגנון הקיים מכווץ תווית עד 70%, אז שום שפה שנבדקה כאן לא נחתכת, אבל ב־10px הקריאות גבולית.',
    '<b>אושר B [R19]:</b> "מובילים", וכלל דומה בשפות שבהן תווית יורדת מתחת ל־85% (D124). הכותרת של המסך עצמו נשארת "טבלת מובילים".',
  ],
});

export const sec3 = {
  id: 'settings', h: 'הגדרות החדר ושער הדירוג',
  intro: 'פרטי או ציבורי, השער לכל קטגוריית דירוג, סגנון, קוד, נעילה וחסומים. והמצב הנעול מתחת לסף ה־XP. בשלב א1 יש במסך רק נעילה ו"חסומים".',
  boards: [banned, setPublic, setLocked, gateAB, ownerDialogs],
};
export const sec4 = {
  id: 'tab', h: 'הלשונית "חדרים"',
  intro: 'רשימת החדרים הפעילים, חיפוש וסינון, מצב ריק, ומה רואה מי שלא עומד בשער. בראש הלשונית: "חדרים שהייתי בהם" [R64]. לפי [R49] (אושר) הלשונית נבנית אחרי העלייה לחנות, אבל מעוצבת עכשיו.',
  boards: [tabVisited, tabAB, anatomy, search, gateSheet, emptyAB, tabStates, navFig],
};
