// Shared helpers for the Rooms mockups generator.
export const I = {
  // existing icons (apps/mobile/src/components/Icon.tsx; 24 viewBox, stroke 2)
  settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  home: '<path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
  leaderboard: '<path d="M3 21h18"/><path d="M9 21V9h6v12"/><path d="M3 21v-7h6M15 21v-4h6v4"/>',
  history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8 21h8M9.5 17h5"/>',
  back: '<path d="M9 5l7 7-7 7"/>',
  fwd: '<path d="M15 5l-7 7 7 7"/>',
  down: '<path d="M5 9l7 7 7-7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  surrender: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  reactions: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1 1.3 2.2 2 3.5 2s2.5-.7 3.5-2"/><path d="M9 9.5h.01M15 9.5h.01"/>',
  interfere: '<path d="M13 3L5 13.5h6l-1 7.5 8-10.5h-6l1-7.5z"/><path d="M19.5 4.5l1.5-1.5M20.5 8.5h2M3.5 19.5L2 21"/>',
  wifiOff: '<path d="M3 3l18 18"/><path d="M5 12.5a10 10 0 0 1 4-2.6M19 12.5a10 10 0 0 0-5.5-3M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>',
  block: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  flagr: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  play: '<path d="M7 4l13 8-13 8V4z" fill="currentColor"/>',
  swords: '<path d="M4 4l10 10M4 4v4M4 4h4M20 4L10 14M20 4v4M20 4h-4M6 16l-2 4M18 16l2 4M8 14l-3 3M16 14l3 3"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  logout: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M14 8l4 4-4 4M18 12H9"/>',
  bksp: '<path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7z"/><path d="M12.5 9.5l5 5M17.5 9.5l-5 5"/>',
  // remove a room from "חדרים שהייתי בהם" (0.4)
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
  // NEW icons this feature needs (spec 17.3): same style, 24 viewBox, stroke 2
  door: '<path d="M3 21h18"/><path d="M5 21V3h14v18"/><path d="M5 3l8 2.5V21"/><path d="M10 12.5h.01"/>',
  // a closed door: the locked room (spec 17.3, 0.4). A different shape from the lock of "private".
  doorc: '<path d="M3 21h18"/><path d="M6 21V3h12v18"/><path d="M14.5 12.5h.01"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.8 2.6 4 5.6 4 9s-1.2 6.4-4 9c-2.8-2.6-4-5.6-4-9s1.2-6.4 4-9z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21M9 21h6"/>',
  micOff: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21M9 21h6"/><path d="M4 3l16 18"/>',
  ear: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4.5" height="6.5" rx="1.5"/><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.5"/>',
  speaker: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  speakerOff: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5.2a3.5 3.5 0 0 1 0 6.6M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  waves: '<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/>',
};
export const SEATS = [
  { c: '#36c9f0', d: 'M12 4a8 8 0 1 1 0 16a8 8 0 1 1 0-16z', n: '●' },
  { c: '#ff9440', d: 'M12 4l8 15H4z', n: '▲' },
  { c: '#a2e28e', d: 'M5 5h14v14H5z', n: '■' },
  { c: '#a57af0', d: 'M12 3l9 9-9 9-9-9z', n: '◆' },
];
export const MINUS = '−';
/** A number, a range or a code inside Hebrew: always an LTR isolate (the app's ltr(): LRI…PDI). */
export const L = (s) => `<bdi dir="ltr">${s}</bdi>`;
/** The same, in the numbers face (Teko in the app). */
export const N = (s, size, color) =>
  `<bdi dir="ltr" class="num" style="${size ? `font-size:${size}px;` : ''}${color ? `color:${color};` : ''}">${s}</bdi>`;
export const ic = (n, s = 20, style = '') =>
  `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"${style ? ` style="${style}"` : ''}>${I[n]}</svg>`;
export const gl = (seat, s = 12, color) =>
  `<svg class="gl" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><path d="${SEATS[seat].d}" fill="${color || SEATS[seat].c}"/></svg>`;
/** An empty seat: the seat's shape, outlined. */
export const glo = (seat, s = 12) =>
  `<svg class="gl" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><path d="${SEATS[seat].d}" fill="none" stroke="#677086" stroke-width="2.4" stroke-linejoin="round"/></svg>`;
export const flag = (cc = 'IL') => `<span class="flag">${cc}</span>`;
const VM = { listen: ['ear', ''], open: ['mic', ' open'], cut: ['micOff', ' cut'] };
export const av = (letter, { cls = '', vm, spk } = {}) =>
  `<span class="av ${cls}${spk ? ' spk' : ''}"><i>${letter}</i>${vm ? `<span class="vm${VM[vm][1]}">${ic(VM[vm][0], 11)}</span>` : ''}</span>`;
export const btn = (cls, label, icon, style) =>
  `<span class="btn ${cls}"${style ? ` style="${style}"` : ''}><span>${icon || ''}${label}</span></span>`;
export const sb = `<div class="sb"><span>9:41</span><i></i></div>`;
export const hdr = ({ title, sub = '', end = '', big = false, back = 'back' }) =>
  `<header class="hdr">${back ? `<span class="ib">${ic(back, 22)}</span>` : ''}<div class="hdr-t${big ? ' big' : ''}"><h3>${title}</h3>${sub ? `<span>${sub}</span>` : ''}</div>${end}</header>`;
export const visP = `<span class="vis">${ic('lock', 12)}פרטי</span>`;
export const visG = `<span class="vis pub">${ic('globe', 12)}ציבורי</span>`;
const league = { bronze: 'ארד', silver: 'כסף', gold: 'זהב', diamond: 'יהלום', legend: 'אגדה' };
export const lg = (tier) =>
  `<span class="lg" style="color:var(--${tier})"><svg width="11" height="12" viewBox="0 0 16 18" aria-hidden="true"><path d="M8 1l7 4v8l-7 4-7-4V5z" fill="currentColor"/></svg>${league[tier]}</span>`;

const TABS = {
  home: ['home', { he: 'בית', en: 'Home', ru: 'Главная' }],
  rooms: ['door', { he: 'חדרים', en: 'Rooms', ru: 'Комнаты' }],
  leaderboard: ['leaderboard', { he: 'טבלת מובילים', en: 'Leaderboard', ru: 'Лидеры', heShort: 'מובילים' }],
  history: ['history', { he: 'היסטוריה', en: 'History', ru: 'История' }],
  achievements: ['trophy', { he: 'הישגים', en: 'Achievements', ru: 'Достижения' }],
};
/** Bottom nav. `fit` = font-size per tab id, the app's NAV_LABEL_FIT shrink (down to 70%). */
export function nav(active, { tabs = ['home', 'rooms', 'leaderboard', 'history', 'achievements'], lang = 'he', short = false, fit = {}, st = false, dot = '' } = {}) {
  const dir = lang === 'he' ? 'rtl' : 'ltr';
  return `<nav class="nav${st ? ' st' : ''}" dir="${dir}">${tabs
    .map((t) => {
      const [icon, labels] = TABS[t];
      const label = short && lang === 'he' && labels.heShort ? labels.heShort : labels[lang];
      return `<span class="${t === active ? 'on' : ''}"><i style="position:relative">${t === dot ? '<b style="position:absolute;top:2px;right:12px;width:10px;height:10px;border-radius:50%;background:var(--accent);border:2px solid var(--bg)"></b>' : ''}${ic(icon, 24)}</i><span${fit[t] ? ` style="font-size:${fit[t]}px"` : ''}>${label}</span></span>`;
    })
    .join('')}</nav>`;
}
/** Five Hebrew tabs at 360 dp, as approved (R19): the short label "מובילים", every label at 13, no shrink. */
export const NAV5 = { short: true };
/** The rejected variant, kept only for the nav figure: the full "טבלת מובילים" shrunk to about 86% (11.2 px). */
export const NAV5_LONG = { fit: { leaderboard: 11.2 } };

/** A player row in the room (RoomSeatRow, components.md §20.4), plus the new marks. */
export function seat(o) {
  const c = `p${o.s + 1}`;
  return `<div class="seat ${c}${o.me ? ' me' : ''}${o.away ? ' away' : ''}${o.end ? '' : ' pad'}">
    ${gl(o.s, 12)}${av(o.letter, { cls: c, vm: o.vm, spk: o.spk })}
    <span class="seat-m">
      <span class="seat-n"><bdi dir="ltr" class="nm">${o.name}</bdi>${o.me ? '<span class="mepill">אני</span>' : ''}${o.spk ? `<span class="waves ${c}">${ic('waves', 14)}</span>` : ''}</span>
      <span class="seat-s">${flag(o.cc)}${N(o.rating)}${o.owner ? `<span class="own">${ic('crown', 12)}בעל החדר</span>` : ''}${o.note ? `<span>${o.note}</span>` : ''}</span>
    </span>
    ${o.ready === true ? `<span class="rdy">${ic('check', 13)}מוכן</span>` : o.ready === false ? `<span class="rdy no">לא מוכן</span>` : ''}
    ${o.end || ''}
  </div>`;
}
export const emptySeat = (s) =>
  `<div class="seat empty">${gl(s, 12, '#9aa3b5')}<span class="av"><b></b></span><span style="font:500 16px/18px var(--ui);color:var(--muted)">ממתין לשחקן…</span></div>`;
export const more = `<span class="mb">${ic('more', 20)}</span>`;

const PH = { p0: 'שלב 0', a1: 'שלב א1', a2: 'שלב א2', b: 'שלב ב', c1: 'שלב ג1', c1b: 'שלב ג1ב' };
/** A board may belong to several build phases ('a1 a2'): the tag lists them and the page filter shows it under each. */
const phTag = (phase) => `<span class="ph">שלב ${phase.split(' ').map((p) => PH[p].replace('שלב ', '')).join(' · ')}</span>`;
/** One board: an English canvas title, a phase, the phone, small extra states and notes. */
/** The decision of 26.11.2026 on an A/B variant: approved, rejected, or kept as a setting that is not the default. */
export const ST = {
  ok: '<span class="okb">✓ אושר</span>',
  no: '<span class="nob">נדחה</span>',
  alt: '<span class="altb">לא ברירת המחדל · נשאר כהגדרה</span>',
  sup: '<span class="supb">הוחלף בשולחן המשחק</span>',
};
/** sup: the frame was replaced by "the game table" (docs/design/rooms/lounge); it stays on the page, dimmed, as a record. */
export function board({ title, he, phase, body, notes = [], extra = '', v, st, cond, sup = false }) {
  return `<figure class="board${st === 'no' ? ' rej' : ''}${sup ? ' sup' : ''}" data-phase="${phase}">
  <figcaption>${v ? `<span class="vb">${v}</span>` : ''}<b dir="ltr">${title}</b><span class="bd">${phTag(phase)}${st ? ST[st] : ''}${sup ? ST.sup : ''}${cond ? `<span class="cond">${cond}</span>` : ''}</span><span class="he">${he}</span></figcaption>
  <div class="bezel"><div class="phone" dir="rtl">${sb}${body}</div></div>
  ${extra ? `<div class="extra" dir="rtl">${extra}</div>` : ''}
  ${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${n}</li>`).join('')}</ul>` : ''}
</figure>`;
}
export function figure({ title, he, phase, body, notes = [], wide = false }) {
  return `<figure class="fig${wide ? ' wide' : ''} board" data-phase="${phase}"${wide ? ' style="width:776px"' : ''}>
  <figcaption><b dir="ltr">${title}</b><span class="bd">${phTag(phase)}</span><span class="he">${he}</span></figcaption>
  <div class="panel" dir="rtl">${body}</div>
  ${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${n}</li>`).join('')}</ul>` : ''}
</figure>`;
}
// ---------- "חדרים שהייתי בהם" (spec 8.8, R64–R66): one row per room, 60dp ----------
/** The four states of a row: a word and a mark each, never colour alone. */
const VST = {
  open: ['<i class="vdot"></i>', 'פתוח'],
  game: [ic('swords', 13), 'במשחק'],
  full: [ic('users', 13), 'מלא'],
  closed: ['<i class="vdot o"></i>', 'סגור'],
};
/** o: { name, letter, st: open|game|full|closed, n }. opt.pin: numbered marks for the anatomy figure; opt.swiped: the row slid aside. */
export function vrow(o, opt = {}) {
  const can = o.st === 'open' || o.st === 'game';
  const p = (n) => (opt.pin ? `<i class="pin" style="margin:0 -2px">${n}</i>` : '');
  const [mark, word] = VST[o.st];
  const row = `<div class="vr${can ? '' : ' dim'}"${opt.m ? ` data-m="${opt.m}"` : ''}>${av(o.letter, { cls: 's40' })}${p(1)}
    <span class="vt"><b>החדר של ${L(o.name)}</b><span class="vs ${o.st}">${mark}${word}${p(2)}${o.n ? `<span>· ${N(`${o.n}/4`)}</span>${p(3)}` : ''}</span></span>
    ${can ? `${btn('slate h40', 'כנס', '', 'margin-bottom:0;padding:0 14px')}${p(4)}` : ''}<span class="mb">${ic('more', 20)}</span>${p(5)}</div>`;
  return opt.swiped ? `<div class="vsw">${row}<span class="vdel">${ic('trash', 18)}הסר</span></div>` : row;
}
/** The block: a title row with "הצג הכל (N)" and up to three rows. The same block on the join screen (A1) and on the Rooms tab (B). */
export const vblock = (rows, total, m = '') =>
  `<div class="vh"${m ? ` data-m="${m}-title"` : ''}><span>חדרים שהייתי בהם</span>${total > rows.length ? `<span class="link" style="font-size:13px">הצג הכל (${L(total)})</span>` : ''}</div>
  <div class="vlist"${m ? ` data-m="${m}-list"` : ''}>${rows.join('')}</div>`;

export const ab = (q, why, boards) => `<div class="ab"><div class="ab-h"><b>A / B · הוחלט · ${q}</b><span>${why}</span></div>${boards.join('\n')}</div>`;
export const mini = (icon, cls, t, s, k = '') =>
  `<div class="mini"><span class="cir ${cls}">${ic(icon, 14)}</span><span class="mt"><b>${t}</b>${s ? `<span>${s}</span>` : ''}</span>${k ? `<span class="k">${k}</span>` : ''}</div>`;
export const srow = ({ icon, t, s = '', end = '', cls = '' }) =>
  `<div class="srow ${cls}">${icon ? ic(icon, 22) : ''}<span class="st"><b>${t}</b>${s ? `<span>${s}</span>` : ''}</span>${end}</div>`;
export const chev = ic('fwd', 18, 'color:var(--iconFaint)');
export const dlg = ({ icon, cls = '', t, p, acts = '', st = false, extra = '' }) =>
  `<div class="dlg${st ? ' st' : ''}"><div class="hd">${icon ? `<span class="cir l ${cls}">${ic(icon, 18)}</span>` : ''}<h3>${t}</h3></div>${p ? `<p>${p}</p>` : ''}${extra}${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
