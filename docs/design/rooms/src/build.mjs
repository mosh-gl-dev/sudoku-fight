// Builds docs/design/rooms/rooms-mockups.html: one static, self-contained file (no web fonts, no frameworks).
// Run with tsx, from the repo root: npx tsx docs/design/rooms/src/build.mjs docs/design/rooms/rooms-mockups.html
// (frames5.mjs draws the real avatars of packages/avatars, which are TypeScript).
import { writeFileSync } from 'node:fs';
import { css } from './css.mjs';
import { ic, gl, L, ST } from './lib.mjs';
import { sec0, sec1, sec2 } from './frames1.mjs';
import { sec3 } from './frames2.mjs';
import { sec5, sec6, sec7 } from './frames3.mjs';
import { sec8 } from './frames4.mjs';
import { sec4, css5, fitJs } from './frames5.mjs';

const out = process.argv[2];
/** Isolate what would flip inside Hebrew: sizes (360×800), ranges (3–4, 20.1–20.2) and § references. */
const iso = (h) => h.replace(/(§\d+(?:\.\d+)?|\d+(?:\.\d+)?[×–]\d+(?:\.\d+)?)/g, '<bdi dir="ltr">$1</bdi>');
// The page order. render.sh names each PNG by section id, so adding a section does not renumber the older files.
const sections = [sec0, sec1, sec8, sec2, sec3, sec4, sec5, sec6, sec7];
const js = `
(function(){
  var b=document.body,q=new URLSearchParams(location.search);
  function each(s,f){Array.prototype.forEach.call(document.querySelectorAll(s),f)}
  function phase(p){
    each('.board',function(e){e.hidden=p!=='all'&&e.dataset.phase.split(' ').indexOf(p)<0});
    each('.ab',function(e){e.hidden=!e.querySelector('.board:not([hidden])')});
    each('section.sec',function(e){e.hidden=!e.querySelector('.board:not([hidden])')});
    each('[data-ph]',function(e){e.setAttribute('aria-pressed',e.dataset.ph===p)});
  }
  each('[data-ph]',function(e){e.addEventListener('click',function(){phase(e.dataset.ph)})});
  each('[data-tg]',function(e){e.addEventListener('click',function(){var on=b.classList.toggle(e.dataset.tg);e.setAttribute('aria-pressed',on)})});
  if(q.get('phase'))phase(q.get('phase'));
  if(q.has('rm'))b.classList.add('rm');
  if(q.get('only')){each('section.sec',function(e){e.hidden=e.id!=='s-'+q.get('only')});document.querySelector('.top').hidden=true;b.style.padding='20px';b.style.width='1680px'}
  if(q.get('y'))b.style.marginTop='-'+q.get('y')+'px';
  if(q.has('measure')){
    var r={sections:{},over:[],marks:{}};
    each('section.sec',function(e){r.sections[e.id.slice(2)]=Math.ceil(e.getBoundingClientRect().height)});
    each('.phone',function(p){
      var pr=p.getBoundingClientRect(),worst=0,who='';
      Array.prototype.forEach.call(p.querySelectorAll('*'),function(el){
        if(el.closest('svg')&&el.tagName!=='svg')return;
        if(el.closest('.vsw'))return; // a swiped row is clipped by its own wrapper
        var c=el.getBoundingClientRect();if(!c.width&&!c.height)return;
        var d=Math.max(c.bottom-pr.bottom,pr.left-c.left,c.right-pr.right);
        if(d>worst){worst=d;who=(el.className&&el.className.baseVal!==undefined?'svg':el.className)+'|'+(el.textContent||'').trim().slice(0,24)}
      });
      var name=p.closest('.board').querySelector('figcaption b').textContent;
      if(worst>1)r.over.push([name,Math.round(worst),who]);
      var ms=p.querySelectorAll('[data-m]');if(ms.length){var o=r.marks[name]={};Array.prototype.forEach.call(ms,function(el){var c=el.getBoundingClientRect();o[el.dataset.m]=[Math.round(c.top-pr.top),Math.round(c.bottom-pr.top)]})}
    });
    var pre=document.createElement('pre');pre.id='measure';pre.textContent=JSON.stringify(r);b.appendChild(pre);
  }
})();`;

const html = `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rooms · לוחות עיצוב · סודוקו פייט</title>
<!--
  Rooms: the design boards for docs/05-ROOMS-SPEC.md (version 0.4, 26.11.2026). The recommendations were approved on 26.11.2026; R64 to R77 were decided the same evening.
  The room screen itself is "the game table": lounge/room-lounge-final.html. The section "החדר" shows its first frames in an iframe; apart from that this is
  one self-contained file: no web fonts (Rubik and Teko are used when installed, system fonts otherwise), no images, no frameworks.
  Every colour, radius and size is a value from docs/design/tokens.json (direction C, "לילה רגוע"; the app is dark only).
  Phone frames are 360 x 800. Hebrew UI, RTL; the Sudoku board and the keypad are always LTR; every number, range and code inside
  Hebrew sits in an LTR isolate; the room code and its keypad are LTR too (<bdi dir="ltr">, the app's ltr()). Every animation stops under prefers-reduced-motion.
  Where a board and the spec differ, the spec wins. README.md beside this file lists the screens and the open design questions.
-->
<style>${css}${css5}
.rmdemo .av.spk::after{animation:none !important}
</style>
</head>
<body>
<header class="top">
  <h1>חדרים · לוחות עיצוב</h1>
  <p class="lead">העיצוב לאפיון <bdi dir="ltr">docs/05-ROOMS-SPEC.md</bdi> (גרסה ${L('0.4')}): חדר קבוע, "חדרים שהייתי בהם", חדרים ציבוריים עם שער דירוג, הלשונית "חדרים" וצ'אט קולי. <b>כל ההמלצות אושרו ב־${L('26.11.2026')} ("מקבל את כל ההמלצות"), ו־[R64] עד [R77] הוחלטו באותו ערב. מסך החדר שאושר הוא "שולחן המשחק"</b> (<a href="lounge/room-lounge-final.html" style="color:var(--p1)"><bdi dir="ltr">lounge/room-lounge-final.html</bdi></a>); המסגרות הישנות של החדר מסומנות "הוחלף בשולחן המשחק". קוד החדר: ${L(6)} תווים, אותיות וספרות (${L('K7M 4QX')}). מסגרות של ${L('360×800')}, בעיצוב C ("לילה רגוע", כהה בלבד: לאפליקציה אין ערכת נושא בהירה). איפה שהיו שתי גרסאות, A ו־B, מסומן מה אושר; הגרסה שנדחתה נשארת מעומעמת, לתיעוד.</p>
  <div class="bar" role="group" aria-label="סינון לפי שלב">
    <span class="blbl">שלב בנייה:</span>
    <button type="button" data-ph="all" aria-pressed="true">הכל</button>
    <button type="button" data-ph="p0" aria-pressed="false">0</button>
    <button type="button" data-ph="a1" aria-pressed="false">א1</button>
    <button type="button" data-ph="a2" aria-pressed="false">א2</button>
    <button type="button" data-ph="b" aria-pressed="false">ב</button>
    <button type="button" data-ph="c1" aria-pressed="false">ג1</button>
    <button type="button" data-ph="c1b" aria-pressed="false">ג1ב</button>
    <span class="sp"></span>
    <button type="button" data-tg="rm" aria-pressed="false">הפחתת תנועה</button>
    <button type="button" data-tg="nonotes" aria-pressed="false">הסתר הערות</button>
  </div>
  <div class="legend">
    <span><span class="vb">A</span><span class="vb">B</span> שתי גרסאות לשאלה שהוכרעה</span>
    <span>${ST.ok} הגרסה שנבנית</span>
    <span>${ST.no} נשארת לתיעוד, מעומעמת</span>
    <span>${ST.alt} קיימת כהגדרה בקוד</span>
    <span>${ST.sup} מסך החדר הישן (רשימת שחקנים), מעומעם, לתיעוד</span>
    <span>${gl(0, 12)}${gl(1, 12)}${gl(2, 12)}${gl(3, 12)} מושבים: צורה וצבע. "אני" תמיד ●</span>
    <span><span class="flag">IL</span> דגל (באפליקציה: אימוג'י)</span>
    <span><i style="display:inline-block;width:24px;height:14px;border:1px dashed rgba(255,95,210,.7);border-radius:6px;vertical-align:-2px"></i> אזור מגע של ${L(44)}: פקד שמצויר נמוך יותר (כפתור ${L(40)}, צ'יפ ${L(36)}, קישור) מקבל <bdi dir="ltr">hitSlop</bdi> עד ${L(44)}</span>
    <span>${ic('door', 16)}${ic('globe', 16)}${ic('mic', 16)}${ic('micOff', 16)}${ic('ear', 16)}${ic('speaker', 16)}${ic('users', 16)}${ic('filter', 16)}${ic('waves', 16)} תשעת האייקונים החדשים, ${ic('bksp', 16)} מחיקה במקלדת הקוד, ו־${ic('doorc', 16)} דלת סגורה לחדר נעול</span>
  </div>
</header>
${sections
  .map(
    (s) => `<section class="sec" id="s-${s.id}">
  <h2>${s.h}</h2>
  <p class="intro">${iso(s.intro)}</p>
  <div class="grid">
${iso(s.boards.join('\n'))}
  </div>
</section>`,
  )
  .join('\n')}
<script>${fitJs}${js}</script>
</body>
</html>
`;
writeFileSync(out, html, 'utf8');
console.log('written', out, (html.length / 1024).toFixed(0) + ' KB', 'boards:', (html.match(/class="bezel"/g) || []).length);
