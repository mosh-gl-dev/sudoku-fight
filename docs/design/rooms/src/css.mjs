// Page + phone CSS. Token values are copied from docs/design/tokens.json (direction C, dark only).
export const css = `
@font-face{font-family:"SF Num FB";src:local("Bahnschrift");font-weight:300 700;font-stretch:75% 100%;size-adjust:92%}
:root{
  /* color.* */
  --bg:#0f1218;--surface:#171b24;--surface2:#1f2430;--border:#2a3140;--borderLit:#343c4e;
  --text:#eef1f6;--muted:#9aa3b5;--faint:#828ba1;--iconFaint:#677086;
  --accent:#ffcf3f;--accentHover:#ffe08a;--accentPressed:#f5c21f;--accentShadow:#b88f00;--onAccent:#241a00;--accentSubtle:rgba(255,207,63,.1);
  --danger:#ff4d5e;--dangerShadow:#b8102f;--dangerSubtle:rgba(255,77,94,.08);--dangerBorder:rgba(255,77,94,.55);
  --success:#40e29f;--scrim:rgba(7,9,12,.72);
  /* color.players[n].ring / tint / digit */
  --p1:#36c9f0;--p2:#ff9440;--p3:#a2e28e;--p4:#a57af0;
  --t1:#d6f4fc;--t2:#ffe8d4;--t3:#b2eea0;--t4:#e0d1fa;
  --d1:#0b6a85;--d2:#9a4a0c;--d3:#256412;--d4:#6234b2;
  /* color.league.* */
  --bronze:#d08a52;--silver:#c9d3e6;--gold:#ffcf3f;--diamond:#7fe7ff;--legend:#ff5fd2;
  /* font.* : Rubik (UI) and Teko (numbers) when installed, system fonts otherwise. No web fonts. */
  --ui:Rubik,"Segoe UI","Arial Hebrew","Noto Sans Hebrew",Arial,system-ui,sans-serif;
  --num:Teko,"SF Num FB","Bahnschrift","DIN Condensed","Arial Narrow","Segoe UI",sans-serif;
  --page:#07090c;
}
*{box-sizing:border-box}
html{background:var(--page)}
body{margin:0;padding:28px 28px 80px;background:var(--page);color:var(--text);font:400 14px/20px var(--ui)}
bdi{unicode-bidi:isolate}
h1,h2,h3,h4,p{margin:0}

/* ---------- page chrome ---------- */
.top{max-width:1640px;margin:0 auto 28px}
.top h1{font:700 28px/34px var(--ui)}
.top .lead{margin-top:6px;color:var(--muted);max-width:980px}
.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:16px}
.bar .blbl{color:var(--muted);font:500 13px/1 var(--ui);margin-inline-end:4px}
.bar button{height:34px;padding:0 14px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--muted);font:500 13px/1 var(--ui);cursor:pointer}
.bar button[aria-pressed="true"]{border-color:var(--accent);color:var(--accent);background:var(--accentSubtle)}
.bar .sp{flex:none;width:16px}
.legend{display:flex;flex-wrap:wrap;gap:14px 22px;margin-top:14px;color:var(--muted);font:400 13px/18px var(--ui)}
.legend span{display:inline-flex;align-items:center;gap:6px}
section.sec{max-width:1640px;margin:0 auto 44px}
section.sec>h2{font:700 22px/28px var(--ui);padding-top:18px;border-top:1px solid var(--border)}
section.sec>.intro{margin:6px 0 18px;color:var(--muted);max-width:1100px}
.grid{display:flex;flex-wrap:wrap;gap:28px 24px;align-items:flex-start}
.board{margin:0;width:376px;flex:none}
.board figcaption{display:flex;flex-wrap:wrap;align-items:center;gap:5px 8px;margin-bottom:8px}
.board figcaption b{font:700 15px/22px var(--ui);color:var(--text)}
.board figcaption .bd{flex-basis:100%;display:flex;gap:6px;align-items:center;min-height:20px}
.board figcaption .he{flex-basis:100%;min-height:32px;color:var(--muted);font:400 13px/16px var(--ui)}
.ph{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;border:1px solid var(--border);font:500 11px/1 var(--ui);color:var(--muted)}
.vb{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;padding:0 6px;border-radius:6px;background:var(--text);color:var(--bg);font:700 13px/1 var(--ui)}
.rec{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;background:var(--accent);color:var(--onAccent);font:700 11px/1 var(--ui)}
.okb{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;background:var(--success);color:#04261a;font:700 11px/1 var(--ui)}
.nob{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;border:1px solid var(--muted);color:var(--muted);font:700 11px/1 var(--ui)}
.altb,.cond{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;border:1px dashed var(--accent);color:var(--accent);font:500 11px/1 var(--ui)}
.board.rej .bezel,.board.rej .extra{opacity:.5}
.supb{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;border:1px solid var(--p1);color:var(--p1);font:700 11px/1 var(--ui)}
.board.sup .bezel,.board.sup .extra{opacity:.42}
.tblfig{flex-basis:100%;width:100%;margin:0}
.tblfig .callout{display:flex;flex-wrap:wrap;gap:8px 20px;align-items:center;padding:14px 16px;margin-bottom:12px;border:1px solid var(--p1);border-radius:16px;background:rgba(54,201,240,.06);font:400 14px/20px var(--ui)}
.tblfig .callout b{font:700 16px/22px var(--ui)}
.tblfig .callout a{color:var(--p1);font-weight:500}
.tblfig iframe{display:block;width:100%;border:1px dashed var(--border);border-radius:22px;background:var(--page)}
.pend{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;border:1px dashed var(--danger);color:var(--danger);font:500 11px/1 var(--ui)}
.bezel{padding:7px;border-radius:30px;border:1px solid var(--border);background:#0a0c11}
.phone{position:relative;width:360px;height:800px;overflow:hidden;border-radius:23px;background:var(--bg);color:var(--text);font:400 14px/18px var(--ui);text-align:start}
.notes{margin:10px 2px 0;padding:0 18px 0 0;color:var(--muted);font:400 12.5px/18px var(--ui)}
.notes li{margin-bottom:3px}
.notes b{color:var(--text);font-weight:500}
.extra{margin-top:10px;padding:10px;border:1px dashed var(--border);border-radius:14px;display:flex;flex-direction:column;gap:8px}
.extra>h4{font:500 12px/1 var(--ui);color:var(--muted)}
.ab{width:806px;max-width:100%;display:flex;flex-wrap:wrap;gap:20px 24px;padding:14px 14px 16px;border:1px dashed #5d6780;border-radius:22px;align-items:flex-start;position:relative}
.ab>.ab-h{flex-basis:100%;display:flex;flex-wrap:wrap;gap:8px;align-items:baseline}
.ab>.ab-h b{font:700 15px/20px var(--ui)}
.ab>.ab-h span{color:var(--muted);font:400 13px/18px var(--ui)}
.fig{width:376px;flex:none;margin:0}
.fig.wide{width:776px}
.fig .panel{background:var(--bg);border:1px solid var(--border);border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:12px}
body.nonotes .notes,body.nonotes .hit::after{display:none}
[hidden]{display:none !important}

/* ---------- primitives ---------- */
.ic{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none;display:block}
.gl{flex:none;display:block}
.num{font-family:var(--num);font-weight:600;font-stretch:75%;font-variant-numeric:tabular-nums;line-height:.9;direction:ltr;unicode-bidi:isolate;display:inline-block;white-space:nowrap}
.p1{--c:var(--p1)}.p2{--c:var(--p2)}.p3{--c:var(--p3)}.p4{--c:var(--p4)}
.flag{flex:none;display:inline-flex;align-items:center;justify-content:center;height:13px;padding:0 3px;border-radius:3px;border:1px solid var(--border);background:var(--surface2);font:700 8px/1 var(--ui);letter-spacing:.04em;color:var(--muted);direction:ltr}
.sb{position:absolute;top:0;left:0;right:0;height:32px;padding:10px 22px 0;display:flex;justify-content:space-between;direction:ltr;font:500 12px/1 var(--ui);color:var(--iconFaint);pointer-events:none}
.sb i{display:inline-block;width:18px;height:9px;border:1px solid var(--iconFaint);border-radius:3px}

/* avatar: frame is a border, not a plate (components.md §2) */
.av{position:relative;flex:none;display:block;width:34px;height:34px;padding:1px;border:2px solid var(--c,var(--border));border-radius:10px}
.av>i{display:flex;width:100%;height:100%;border-radius:7px;background:var(--surface2);align-items:center;justify-content:center;font:700 14px/1 var(--ui);font-style:normal;color:var(--c,var(--muted))}
.av.s36{width:36px;height:36px}
.av.s40{width:40px;height:40px;border-radius:12px}.av.s40>i{border-radius:9px;font-size:16px}
.av.s44{width:44px;height:44px;border-radius:12px;padding:2px}.av.s44>i{border-radius:8px;font-size:18px}
.av.s72{width:72px;height:72px;border-radius:20px;padding:2px}.av.s72>i{border-radius:16px;font-size:30px}
.av.s22{width:22px;height:22px;border-radius:7px;border-width:1.5px}.av.s22>i{border-radius:4px;font-size:10px}
/* voice mark: a shape, never colour alone (spec 12.2) */
.vm{position:absolute;bottom:-7px;inset-inline-end:-7px;width:19px;height:19px;border-radius:999px;background:var(--bg);border:1px solid var(--borderLit);display:flex;align-items:center;justify-content:center;color:var(--text)}
.vm.open{background:var(--c,var(--p1));border-color:var(--bg);color:var(--bg)}
.vm.cut{color:var(--danger);border-color:var(--dangerBorder)}
/* speaking ring: seat colour, pulses; static under reduced motion */
.av.spk::after{content:"";position:absolute;inset:-6px;border-radius:15px;border:2px solid var(--c,var(--muted));animation:sf-speak 1.1s ease-in-out infinite}
.av.s44.spk::after{border-radius:17px}
@keyframes sf-speak{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(1.06)}}
@keyframes sf-wait{0%,100%{opacity:1}50%{opacity:.35}}
@keyframes sf-wave{0%,100%{transform:scaleY(.55)}50%{transform:scaleY(1)}}
.waves{display:inline-flex;color:var(--c,var(--muted))}
.waves .ic{animation:sf-wave .9s ease-in-out infinite;transform-origin:50% 50%}
@media (prefers-reduced-motion: reduce){*{animation:none !important;transition:none !important}}
body.rm *{animation:none !important;transition:none !important}

/* buttons (components.md §1, D125 tactile, D130 pair rule) */
.btn{position:relative;flex:none;display:flex;align-items:center;justify-content:center;height:52px;padding:0 16px;border-radius:12px;font:500 16px/1 var(--ui);white-space:nowrap;color:var(--text)}
.btn>span{display:flex;align-items:center;justify-content:center;gap:8px}
.btn.gold{background:linear-gradient(180deg,var(--accentHover),var(--accent) 45%,var(--accentPressed));color:var(--onAccent);font-weight:700;font-size:20px;transform:skewX(-8deg);box-shadow:0 4px 0 var(--accentShadow),inset 0 1.5px 0 rgba(255,255,255,.55),inset 0 -2px 0 rgba(0,0,0,.1);margin-bottom:4px}
.btn.gold>span,.btn.skew>span{transform:skewX(8deg)}
.btn.slate{background:linear-gradient(180deg,var(--surface2),var(--surface));border:1px solid var(--border);border-top-color:var(--borderLit);box-shadow:0 3px 0 var(--border),inset 0 1px 0 rgba(255,255,255,.06);margin-bottom:3px}
.btn.skew{transform:skewX(-8deg)}
.btn.ghost{height:44px;background:transparent;color:var(--muted);font-size:15px}
.btn.dangerb{font-size:15px;padding:0 8px;background:linear-gradient(var(--dangerSubtle),var(--dangerSubtle)),var(--surface);border:1px solid var(--dangerBorder);color:var(--danger);font-weight:700;box-shadow:0 2px 0 rgba(184,16,47,.5);margin-bottom:2px}
.btn.off{background:var(--surface2);border:1px solid var(--border);color:var(--faint);box-shadow:none;margin-bottom:0}
.btn.gold.off{background:var(--surface2);color:var(--faint)}
.btn.h60{height:60px}.btn.h48{height:48px}.btn.h48.gold{font-size:18px}.btn.h40{height:40px}.btn.h40.gold{font-size:16px}.btn.h40.slate{font-size:14px}
.btn.fill{flex:1 1 0;min-width:0}
.ib{flex:none;width:44px;height:44px;display:flex;align-items:center;justify-content:center;border-radius:12px;background:linear-gradient(180deg,var(--surface2),var(--surface));border:1px solid var(--border);border-top-color:var(--borderLit);box-shadow:0 2px 0 var(--border);color:var(--muted)}
.ib.plain{background:transparent;border:0;box-shadow:none}
.link{color:var(--accent);font-weight:500;padding:13px 8px;margin:-13px -8px}

/* header, body */
.hdr{position:absolute;top:44px;left:16px;right:16px;height:56px;display:flex;align-items:center;gap:12px}
.hdr-t{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.hdr-t h3{font:700 22px/27px var(--ui);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hdr-t.big h3{font:700 28px/34px var(--ui)}
.hdr-t>span{display:flex;align-items:center;gap:6px;font:400 13px/16px var(--ui);color:var(--muted);white-space:nowrap}
.body{position:absolute;top:108px;left:16px;right:16px;display:flex;flex-direction:column;gap:12px}
.vis{display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 7px;border-radius:999px;border:1px solid var(--border);background:var(--surface2);font:500 12px/1 var(--ui);color:var(--text)}
.vis.pub{border-color:rgba(64,226,159,.55);color:var(--success)}
.lbl{display:block;min-height:16px;font:500 13px/16px var(--ui);color:var(--muted)}
.lbl>span{float:inline-end;font-weight:400}
.cap{font:400 13px/16px var(--ui);color:var(--muted)}
.cap.c{text-align:center}
.card{background:var(--surface);border:1px solid var(--border);border-radius:14px}
.tcard{background:var(--surface);border:1px solid var(--border);border-top-color:var(--borderLit);border-radius:14px;box-shadow:0 2px 0 var(--border)}
.col{display:flex;flex-direction:column}
.rowx{display:flex;align-items:center}
.g4{gap:4px}.g6{gap:6px}.g8{gap:8px}.g10{gap:10px}.g12{gap:12px}.g16{gap:16px}
.f1{flex:1 1 0;min-width:0}

/* chips */
.chips{display:flex;gap:8px}
.chip{flex:1 1 0;min-width:0;height:44px;display:flex;align-items:center;justify-content:center;gap:6px;border-radius:12px;background:var(--surface);border:1px solid var(--border);color:var(--muted);font:500 16px/1 var(--ui);white-space:nowrap}
.chip.on{border:2px solid var(--accent);color:var(--accent)}
.chip.sm{flex:none;height:40px;padding:0 14px;font-size:14px;border-radius:10px}
.chip.xs{flex:none;height:36px;padding:0 10px;font-size:12.5px;border-radius:9px}
.chip.dis{opacity:.55}
.tag{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px;border-radius:6px;border:1px solid var(--border);background:var(--surface2);font:500 12px/1 var(--ui);color:var(--muted);white-space:nowrap}
.tag.gold{border-color:rgba(255,207,63,.5);color:var(--accent);background:var(--accentSubtle)}
.tag.ok{border-color:rgba(64,226,159,.5);color:var(--success);background:rgba(64,226,159,.08)}
.tg{flex:none;position:relative;width:46px;height:28px;border-radius:999px;background:var(--surface2);border:1px solid var(--border)}
.tg::after{content:"";position:absolute;top:3px;inset-inline-start:3px;width:20px;height:20px;border-radius:50%;background:var(--muted)}
.tg.on{background:var(--accentSubtle);border-color:var(--accent)}
.tg.on::after{content:"✓";inset-inline-start:21px;background:var(--accent);color:var(--onAccent);font:700 12px/20px var(--ui);text-align:center}
.tg.dis{opacity:.45}

/* room: code card, seat rows */
.code{padding:12px 16px 14px;display:flex;flex-direction:column;align-items:center;gap:8px}
.code .num{font-size:60px;letter-spacing:.05em;padding-top:6px}
.codec{height:64px;padding:0 6px 0 14px;display:flex;align-items:center;gap:8px}
.codec .num{font-size:30px;letter-spacing:.05em;padding-top:4px}
.seat{min-height:56px;padding:4px 12px;padding-inline-end:4px;display:flex;align-items:center;gap:8px;background:var(--surface);border:1px solid var(--border);border-radius:12px}
.seat.me{border-color:var(--p1)}
.seat.pad{padding-inline-end:12px}
.seat-m{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:3px}
.seat-n{display:flex;align-items:center;gap:6px;max-width:100%}
.nm{font:700 16px/19px var(--ui);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mepill{display:inline-flex;align-items:center;height:18px;padding:0 8px;border-radius:999px;background:var(--p1);color:var(--bg);font:600 11px/1 var(--ui)}
.seat-s{display:flex;align-items:center;gap:6px;font:400 11px/1 var(--ui);color:var(--muted);white-space:nowrap}
.seat-s .num{font-size:18px;color:var(--muted);padding-top:2px}
.own{display:inline-flex;align-items:center;gap:2px;font:500 11px/1 var(--ui);color:var(--accent)}
.seat.away>.gl,.seat.away>.av,.seat.away>.seat-m{opacity:.55}
.seat.empty{background:var(--bg);border-style:dashed;padding-inline-end:12px}
.seat.empty .av{border:1px dashed var(--muted);display:flex;align-items:center;justify-content:center}
.seat.empty .av b{width:6px;height:6px;border-radius:999px;background:var(--muted);animation:sf-wait 1.2s ease-in-out infinite}
.rdy{flex:none;display:inline-flex;align-items:center;gap:3px;height:24px;padding:0 8px;border-radius:999px;border:1px solid rgba(64,226,159,.55);background:rgba(64,226,159,.08);color:var(--success);font:500 12px/1 var(--ui)}
.rdy.no{border-color:var(--border);background:transparent;color:var(--faint)}
.mb{flex:none;width:40px;height:44px;display:flex;align-items:center;justify-content:center;color:var(--muted)}
.strip{min-height:40px;padding:6px 12px;display:flex;align-items:center;gap:10px;border-radius:12px;background:var(--surface2);border:1px solid var(--border);font:500 14px/18px var(--ui)}
.strip.warn{border-color:var(--accent)}
.strip.talk{border-color:var(--muted)}
.strip .x{margin-inline-start:auto;color:var(--muted);flex:none;display:flex;padding:14px;margin-block:-14px;margin-inline-end:-14px}
.cir{flex:none;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(154,163,181,.16);color:var(--muted)}
.cir.w{background:rgba(255,207,63,.16);color:var(--accent)}.cir.d{background:rgba(255,77,94,.16);color:var(--danger)}.cir.s{background:rgba(64,226,159,.16);color:var(--success)}
.cir.l{width:40px;height:40px}
.cir.xl{width:72px;height:72px}

/* voice row */
.voice{min-height:56px;padding:6px 12px;padding-inline-end:6px;display:flex;align-items:center;gap:10px;background:var(--surface);border:1px solid var(--border);border-radius:14px}
.voice .vt{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.voice .vt b{font:500 14.5px/18px var(--ui)}
.voice .vt span{font:400 12.5px/15px var(--ui);color:var(--muted)}
.voice.on{border-color:rgba(54,201,240,.55);background:linear-gradient(rgba(54,201,240,.08),rgba(54,201,240,.08)),var(--surface)}
.micb{flex:none;width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:linear-gradient(180deg,var(--surface2),var(--surface));border:1px solid var(--border);border-top-color:var(--borderLit);box-shadow:0 2px 0 var(--border);color:var(--text)}
.micb.open{background:var(--p1);border-color:var(--p1);box-shadow:0 2px 0 #0b6a85;color:var(--bg)}
.micb.cut{color:var(--danger);border-color:var(--dangerBorder);box-shadow:none;background:var(--surface2)}
.micb.dis{color:var(--faint);box-shadow:none;background:var(--surface2)}
.live{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 8px;border-radius:999px;background:var(--p1);color:var(--bg);font:700 11px/1 var(--ui)}

/* settings rows, sheets, dialogs, toast */
.srow{min-height:54px;padding:8px 0;display:flex;align-items:center;gap:12px;border-bottom:1px solid var(--border)}
.srow:last-child{border-bottom:0}
.srow .st{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.srow .st b{font:500 16px/19px var(--ui)}
.srow .st span{font:400 12.5px/16px var(--ui);color:var(--muted)}
.srow .val{flex:none;display:flex;align-items:center;gap:6px;font:400 14px/1 var(--ui);color:var(--muted)}
.srow.dngr .st b,.srow.dngr>.ic{color:var(--danger)}
.srow>.ic{color:var(--muted)}
.srow.dis{opacity:.5}
.grp{font:500 12px/1 var(--ui);color:var(--faint);padding:12px 0 4px}
.seg{display:flex;padding:3px;gap:3px;border-radius:12px;background:var(--bg);border:1px solid var(--border)}
.seg>span{flex:1 1 0;min-width:0;height:44px;display:flex;align-items:center;justify-content:center;gap:6px;border-radius:9px;font:500 14px/1 var(--ui);color:var(--muted);white-space:nowrap}
.seg>span.on{background:var(--surface2);border:1px solid var(--accent);color:var(--accent)}
.seg>span.lk{opacity:.5}
.seg.s>span{font-size:12.5px}
.scrim{position:absolute;inset:0;background:var(--scrim)}
.sheet{position:absolute;left:0;right:0;bottom:0;padding:10px 16px 28px;background:var(--surface);border-top:1px solid var(--border);border-radius:24px 24px 0 0;display:flex;flex-direction:column}
.handle{width:40px;height:4px;border-radius:2px;background:var(--border);margin:0 auto 8px}
.sh-h{min-height:48px;display:flex;align-items:center;gap:10px}
.sh-h h3{flex:1;min-width:0;font:700 22px/26px var(--ui)}
.dlg{position:absolute;left:24px;right:24px;top:50%;transform:translateY(-50%);padding:20px;background:var(--surface);border:1px solid var(--border);border-radius:20px;display:flex;flex-direction:column;gap:10px}
.dlg.st{position:static;transform:none}
.dlg h3{font:700 18px/23px var(--ui)}
.dlg p{font:400 14px/20px var(--ui);color:var(--muted)}
.dlg .acts{display:flex;gap:12px;margin-top:8px}
.dlg .hd{display:flex;align-items:center;gap:12px}
.toast{position:absolute;top:36px;left:16px;right:16px;min-height:40px;padding:6px 12px;display:flex;align-items:center;gap:10px;background:var(--surface2);border:1px solid var(--border);border-radius:12px;font:500 14px/18px var(--ui);z-index:5}
.toast.st{position:static}
.toast.warn{border-color:var(--accent)}.toast.ok{border-color:var(--success)}.toast.err{border-color:var(--danger)}.toast.conn{border-color:var(--muted)}
.state{display:flex;flex-direction:column;align-items:center;text-align:center;gap:10px}
.state h3{font:700 22px/27px var(--ui)}
.state p{font:400 14px/20px var(--ui);color:var(--muted);max-width:280px}
.mini{padding:10px 12px;display:flex;align-items:center;gap:10px;background:var(--surface);border:1px solid var(--border);border-radius:12px}
.mini .mt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.mini .mt b{font:500 14px/18px var(--ui)}
.mini .mt span{font:400 12.5px/16px var(--ui);color:var(--muted)}
.mini .k{flex:none;font:500 10.5px/1 var(--ui);color:var(--faint);direction:ltr}

/* inputs */
.inp{height:44px;padding:0 12px;display:flex;align-items:center;gap:8px;border-radius:12px;background:var(--surface2);border:1px solid var(--border);color:var(--muted);font:400 15px/1 var(--ui)}
.inp.foc{border-color:var(--accent);color:var(--text)}
.cbox{display:flex;justify-content:center;gap:4px;direction:ltr}
.cbox>span{width:34px;height:52px;display:flex;align-items:center;justify-content:center;border-radius:10px;background:var(--surface2);border:1px solid var(--border)}
.cbox>span.f{border:2px solid var(--accent)}
.cbox>span.gap{width:10px;background:none;border:0}
.cbox .num{font-size:34px;padding-top:4px}
/* the room code: six boxes of 44 x 52 (CodeInput today), three and three, and the in-app code keypad (5 x 5, LTR) */
.cbox.c6{gap:8px}
.cbox.c6>span{width:44px;height:52px;border-radius:12px}
.cbox.c6>span.gap{width:4px}
.cbox.c6>span.e{border-color:var(--danger)}
.ckp{position:absolute;left:16px;right:16px;bottom:24px;display:grid;grid-template-columns:repeat(5,1fr);gap:6px;direction:ltr}
.ckp>span{height:48px;display:flex;align-items:center;justify-content:center;border-radius:10px;background:var(--surface2);border:1px solid var(--borderLit);box-shadow:0 2px 0 var(--border);color:var(--text)}
.ckp>span.bk{background:var(--surface);color:var(--muted)}
.ckp .num{font-size:30px;line-height:.8;padding-top:5px}
.ckp-top{position:absolute;left:16px;right:16px;display:flex;align-items:center;gap:12px}
.ckp-top .btn{margin-bottom:0}
.kbd{position:absolute;left:0;right:0;bottom:0;height:250px;background:#0a0c11;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:center;color:var(--iconFaint);font:400 13px/1 var(--ui)}
.step{display:flex;align-items:center;gap:4px}
.step>span{width:44px;height:44px;display:flex;align-items:center;justify-content:center;border-radius:10px;background:var(--surface2);border:1px solid var(--border);color:var(--text)}
.step .num{font-size:28px;min-width:46px;text-align:center;color:var(--accent);padding-top:3px}
.prog{height:6px;border-radius:3px;background:var(--border);overflow:hidden;display:flex}
.prog>i{display:block;height:100%;border-radius:3px;background:var(--muted)}

/* bottom nav (components.md §16) */
.nav{position:absolute;left:0;right:0;bottom:0;height:84px;padding:0 8px 20px;display:flex;background:var(--bg);border-top:1px solid var(--border)}
.nav.st{position:relative;width:360px;border:1px solid var(--border);border-radius:0 0 16px 16px}
.nav>span{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:var(--muted);font:500 13px/15px var(--ui);white-space:nowrap}
.nav>span>i{display:flex;align-items:center;justify-content:center;width:56px;height:32px;border-radius:16px}
.nav>span.on{color:var(--accent);font-weight:700}
.nav>span.on>i{background:var(--accentSubtle)}
.nav .dot{position:absolute}

/* home */
.home{position:absolute;top:44px;left:24px;right:24px;display:flex;flex-direction:column}
.wm{display:flex;flex-direction:column;align-items:flex-start;gap:4px}
.wm .num{font-size:26px;letter-spacing:.08em;line-height:.8;padding-top:3px}
.rowbtn{height:64px;padding:0 16px;display:flex;align-items:center;gap:14px}
.rowbtn .rt{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.rowbtn .rt b{font:500 16px/18px var(--ui);white-space:nowrap}
.rowbtn .rt span{font:400 13px/16px var(--ui);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rowbtn>.ic{color:var(--muted)}
.rowbtn>.ch{color:var(--iconFaint)}
.dotok{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--success);flex:none}

/* rooms list */
.rc{padding:10px 12px;display:flex;flex-direction:column;gap:8px}
.rc.dim>.r1{opacity:.5}
.rc.dim{border-style:dashed}
.rc .r1{display:flex;align-items:center;gap:10px}
.rc .r1 .t{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.rc .r1 .t b{font:700 16px/19px var(--ui);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rc .r1 .t span{display:flex;align-items:center;gap:6px;font:400 12.5px/15px var(--ui);color:var(--muted);white-space:nowrap}
.rc .r2{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font:400 12.5px/16px var(--ui);color:var(--muted)}
.seats{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px;border-radius:8px;background:var(--bg);border:1px solid var(--border)}
.seats .num{font-size:17px;color:var(--text);padding-top:2px;margin-inline-start:2px}
.lg{display:inline-flex;align-items:center;gap:3px;font:500 12px/1 var(--ui)}
.rt2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.tile{padding:10px 8px 10px;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center}
.tile b{font:700 14px/17px var(--ui);max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tile .m{font:400 12px/15px var(--ui);color:var(--muted);white-space:nowrap}
.pill{align-self:center;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:999px;background:var(--surface2);border:1px solid var(--accent);color:var(--accent);font:500 13px/1 var(--ui)}
.sk{border-radius:8px;background:linear-gradient(90deg,var(--surface2),var(--border),var(--surface2));background-size:200% 100%;animation:sf-sk 1.4s linear infinite}
@keyframes sf-sk{0%{background-position:200% 0}100%{background-position:-200% 0}}
.rc .r2 span{white-space:nowrap}
.pin{display:inline-flex;align-items:center;justify-content:center;flex:none;width:14px;height:14px;margin-inline-start:-5px;align-self:flex-start;border-radius:50%;background:var(--legend);color:var(--bg);font:700 10px/1 var(--ui);font-style:normal}

/* "חדרים שהייתי בהם" (spec 8.8): a title row of 28 and rows of 60, the avatar is 40 */
.vh{height:28px;display:flex;align-items:center;justify-content:space-between;font:500 13px/16px var(--ui);color:var(--muted)}
.vlist{background:var(--surface);border:1px solid var(--border);border-radius:14px;overflow:hidden}
.vr{position:relative;height:60px;padding-inline:10px 2px;display:flex;align-items:center;gap:10px;background:var(--surface);border-bottom:1px solid var(--border)}
.vlist>.vr:last-child,.vlist>.vsw:last-child>.vr{border-bottom:0}
.vr .vt{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.vr .vt b{font:700 15.5px/19px var(--ui);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vs{display:flex;align-items:center;gap:5px;font:500 12.5px/15px var(--ui);color:var(--muted);white-space:nowrap}
.vs .num{font-size:16px;color:var(--text);padding-top:2px}
.vs.open{color:var(--success)}
.vdot{flex:none;display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--success)}
.vdot.o{background:none;border:1.5px solid var(--muted)}
.vr.dim>.av,.vr.dim .vt b{opacity:.5}
.vr .mb{width:40px}
.vsw{position:relative;overflow:hidden;border-bottom:1px solid var(--border)}
.vsw>.vr{transform:translateX(84px);border-bottom:0}
.vdel{position:absolute;left:0;top:0;bottom:0;width:84px;display:flex;align-items:center;justify-content:center;gap:4px;background:linear-gradient(var(--dangerSubtle),var(--dangerSubtle)),var(--surface2);color:var(--danger);font:700 14px/1 var(--ui);border-inline-start:1px solid var(--dangerBorder)}
.ckp.st{position:static}

/* game HUD (components.md §3, §7), board, keypad: board and keypad are always LTR */
.duel{position:absolute;top:48px;left:16px;right:16px;height:160px;display:flex;justify-content:space-between}
.pc{width:159px;height:160px;display:flex;flex-direction:column}
.pc .id{height:44px;display:flex;align-items:center;gap:10px}
.pc .idn{min-width:0;display:flex;flex-direction:column;gap:3px;align-items:flex-start}
.pc .idn>span{display:flex;align-items:center;gap:4px;max-width:100%}
.pc .idn .nm{font-size:16px}
.pc .idn .num{font-size:16px;color:var(--accent)}
.pc .sc{height:56px;margin-top:10px;display:flex;align-items:baseline;gap:8px;color:var(--c)}
.pc .sc .num{line-height:.8}
.pc .stt{height:44px;margin-top:6px;display:flex;align-items:center;justify-content:space-between;gap:4px;font:400 14px/18px var(--ui);color:var(--muted)}
.pc .stt b{color:var(--text);font-weight:400}
.pc .acts{display:flex;gap:4px}
.pc.opp .id,.pc.opp .sc,.pc.opp .stt{flex-direction:row-reverse}
.pc.opp .idn{align-items:flex-end}
.intf{height:44px;padding:0 10px;display:flex;align-items:center;gap:6px;border-radius:12px;background:linear-gradient(rgba(54,201,240,.08),rgba(54,201,240,.08)),var(--bg);border:1px solid rgba(54,201,240,.55);color:var(--text);font:600 14px/1 var(--ui)}
.intf .ic{color:var(--p1)}
.intf.c{height:32px;padding:0 4px;border-radius:8px;font-size:11px;gap:3px;justify-content:center}
.vsb{position:absolute;top:58px;left:162px;width:36px;height:24px;display:flex;align-items:center;justify-content:center;background:var(--surface2);border:1px solid var(--border);border-radius:6px;transform:skewX(-8deg);z-index:2}
.vsb .num{transform:skewX(8deg);font-size:18px;color:var(--muted);letter-spacing:.04em;padding-top:2px}
.lead{position:absolute;top:224px;left:16px;right:16px;height:4px;display:flex;gap:2px;direction:ltr}
.lead i{display:block;height:4px;border-radius:2px}
.lockrow{position:absolute;top:248px;left:16px;right:16px;height:24px;display:flex;align-items:center;justify-content:space-between;gap:8px;font:400 13px/1 var(--ui);color:var(--muted)}
.lockrow .num{font-size:18px;color:var(--text);padding-top:2px}
.lockrow>span{display:flex;align-items:center;gap:6px}
.vpill{position:relative;height:24px;padding:0 9px;display:flex;align-items:center;gap:5px;border-radius:12px;background:linear-gradient(rgba(54,201,240,.08),rgba(54,201,240,.08)),var(--bg);border:1px solid rgba(54,201,240,.55);color:var(--text);font:500 12px/1 var(--ui)}
.vpill.open{background:var(--p1);border-color:var(--p1);color:var(--bg);font-weight:700}
.vpill.idle{background:var(--bg);border-color:var(--border);color:var(--muted)}
.hit::after{content:"";position:absolute;inset:-10px -3px;border:1px dashed rgba(255,95,210,.7);border-radius:14px;pointer-events:none}
.grp4{position:absolute;top:48px;left:16px;right:16px;height:160px;display:flex;gap:6px}
.cc{position:relative;flex:71 1 0;min-width:0;height:160px;padding-top:7px;display:flex;flex-direction:column;align-items:center;background:var(--surface);border:1px solid var(--border);border-radius:12px}
.cc.me{flex:97 1 0}
.cc .rk{position:absolute;top:-10px;inset-inline-start:-6px;height:22px;min-width:30px;padding:0 6px;display:flex;align-items:center;justify-content:center;border-radius:6px;background:var(--surface2);border:1px solid var(--border)}
.cc .rk.f{background:var(--accent);border-color:var(--accent)}
.cc .rk .num{font-size:18px;padding-top:2px}
.cc .rk.f .num{color:var(--onAccent)}
.cc .nr{margin-top:5px;display:flex;align-items:center;gap:4px;max-width:100%;padding:0 5px;font:500 11px/13px var(--ui)}
.cc .nr .nm{font:500 11px/13px var(--ui)}
.cc>.num{margin-top:2px}
.cc .act{margin-top:3px;height:16px;display:flex;align-items:center;gap:4px;font:500 11px/1 var(--ui);color:var(--muted)}
.cc .stp{position:absolute;left:5px;right:5px;bottom:4px;height:32px;display:flex;gap:4px}
.cc .stp>span{flex:1 1 0;min-width:0;display:flex;align-items:center;justify-content:center;border:1px solid var(--border);border-radius:8px;color:var(--muted)}
.cc .stp>span.v{border-color:rgba(54,201,240,.55);color:var(--text);background:rgba(54,201,240,.08)}
.cc .stp>span.v.open{background:var(--p1);border-color:var(--p1);color:var(--bg)}
.cib{flex:none;width:44px;height:44px;display:flex;align-items:center;justify-content:center;border-radius:12px;background:linear-gradient(180deg,var(--surface2),var(--surface));border:1px solid var(--border);border-top-color:var(--borderLit);box-shadow:0 2px 0 var(--border);color:var(--muted)}
.cib.v{border-color:rgba(54,201,240,.55);color:var(--text);background:linear-gradient(rgba(54,201,240,.08),rgba(54,201,240,.08)),var(--bg);box-shadow:0 2px 0 rgba(54,201,240,.35)}
.cib.v.open{background:var(--p1);border-color:var(--p1);color:var(--bg);box-shadow:0 2px 0 #0b6a85}
.sdk{position:absolute;top:288px;left:16px;width:328px;height:328px;padding:3px;background:#0f1218;border-radius:12px;display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(3,1fr);gap:3px;direction:ltr;outline:1px solid var(--border)}
.sdk>div{display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(3,1fr);gap:1px;background:#c8cdd6;border-radius:4px;overflow:hidden}
.sdk span{position:relative;display:flex;align-items:center;justify-content:center;background:#f7f8fa;color:#0f1218;font:600 21px/1 var(--ui)}
.sdk .alt span{background:#eceff4}
.sdk span.o1{background:var(--t1);color:var(--d1)}.sdk span.o2{background:var(--t2);color:var(--d2)}.sdk span.o3{background:var(--t3);color:var(--d3)}.sdk span.o4{background:var(--t4);color:var(--d4)}
.sdk span svg{position:absolute;top:2px;left:2px}
.sdk span.lk{box-shadow:inset 0 0 0 3px var(--p1),inset 0 0 0 4px var(--d1);background:var(--t1)}
.keys{position:absolute;top:636px;left:16px;width:328px;display:flex;gap:4px;direction:ltr}
.keys>span{flex:1 1 0;height:60px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;border-radius:10px;background:var(--surface2);border:1px solid rgba(54,201,240,.5);box-shadow:0 3px 0 rgba(54,201,240,.35);color:var(--text)}
.keys .num{font-size:34px;line-height:.8;padding-top:5px}
.keys small{font:500 9px/1 var(--ui);color:var(--muted)}
.rel{position:absolute;top:714px;left:16px;right:16px;height:44px;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--muted);font:500 15px/1 var(--ui)}
.pop{position:absolute;padding:6px;background:var(--surface);border:1px solid var(--border);border-radius:14px;display:flex;flex-direction:column;z-index:6;width:250px}
.pop>span{height:44px;padding:0 10px;display:flex;align-items:center;gap:10px;border-radius:10px;font:500 15px/1 var(--ui)}
.pop>span.new{background:var(--surface2)}
.pop>span.dg{color:var(--danger)}
`;
