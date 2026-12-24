/**
 * Battery notes: no backdrop-filter or filters over the video (they force compositing on every frame),
 * nothing animates while the controls are hidden, and progress moves with transforms, not layout.
 */
export const css = /* css */ `
:host { display:block; position:relative; aspect-ratio:16/9; min-width:0; overflow:hidden; container-type:size;
  background:var(--lp-backdrop); color:var(--lp-fg); border-radius:var(--lp-frame-radius,0px); -webkit-tap-highlight-color:transparent; }
:host([hidden]) { display:none }
:host(:fullscreen) { width:100vw; height:100vh; height:100dvh; aspect-ratio:auto; border-radius:0 }
* { box-sizing:border-box }
.root { position:absolute; inset:0; font:500 calc(14px*var(--lp-scale))/1.4 var(--lp-font); user-select:none; -webkit-user-select:none;
  outline:none; touch-action:manipulation; font-variant-numeric:tabular-nums }
.root.idle { cursor:none }
video, .poster { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; background:var(--lp-backdrop) }
.ambient video { background:none }
.glow { position:absolute; inset:-6%; width:112%; height:112%; filter:blur(38px) saturate(1.35) brightness(.72) }
.cover video, .cover .poster { object-fit:cover } .stretch video, .stretch .poster { object-fit:fill }
.shaped video, .own video { inset:auto; left:50%; top:50%; transform:translate(-50%,-50%) }
.shaped video { width:min(100cqw,calc(100cqh*var(--shape))); height:min(100cqh,calc(100cqw/var(--shape))); object-fit:fill }
.own video { width:min(100cqw,var(--own-w)); height:min(100cqh,var(--own-h)) }
.shape { position:absolute; inset:0; display:grid; place-items:center; font-size:7px; font-weight:800; letter-spacing:-.3px }
.sleep { gap:4px; padding:0 6px } .left { font-size:.85em; font-weight:700; color:var(--lp-accent) } .left:empty { display:none }
.private { color:var(--lp-accent); padding:0 6px; display:grid; place-items:center; font-size:.9em }
.mark { position:relative; width:26px; height:26px; display:grid; place-items:center; flex:none } .mark svg { width:24px; height:24px; opacity:1 }
.poster { background:none; transition:opacity .25s }
button { all:unset; box-sizing:border-box; cursor:pointer; color:inherit; display:inline-flex; align-items:center; justify-content:center }
button:focus-visible, [role=slider]:focus-visible { outline:2px solid var(--lp-accent); outline-offset:2px; border-radius:8px }
svg { width:1.7em; height:1.7em; fill:currentColor; display:block; flex:none }
[hidden] { display:none !important }

.music { position:absolute; inset:0; overflow:hidden; pointer-events:none; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1.6cqh; padding:52px 16px 100px; background:#15161a }
.mood { position:absolute; left:50%; top:50%; width:150cqmax; height:150cqmax; margin:-75cqmax; background-size:cover; background-position:center; animation:lp-turn 80s linear infinite paused }
.mood.still { background-blend-mode:screen } .mood.art { filter:blur(60px) saturate(1.2); width:125cqmax; height:125cqmax; margin:-62.5cqmax } .mood::after { content:""; position:absolute; inset:0; background:rgba(12,12,16,.42) }
.stage { position:relative; width:min(46cqh,78cqw); aspect-ratio:1; flex:none; transition:transform .5s cubic-bezier(.3,1.7,.5,1) } .resting .stage { transform:scale(.92) } .turn { position:absolute; inset:0 }
.disc.turn, .flower.turn { animation:lp-turn 18s linear infinite paused } .disc.turn { animation-duration:9s }
.sounding .mood, .sounding .turn { animation-play-state:running }
@keyframes lp-turn { to { transform:rotate(1turn) } }
.waves { position:absolute; inset:0; width:100%; height:100% }
.face { position:absolute; inset:8.334%; background:radial-gradient(var(--mood2),var(--mood)) } .square .face, .square .label { border-radius:13% }
.label { position:absolute; inset:0; overflow:hidden } .print { position:absolute; inset:0; background:var(--art) center/cover } .still .print { transform:scale(1.35); filter:brightness(1.1) saturate(1.15) }
.label { isolation:isolate } .still .label::before { content:""; position:absolute; inset:0; z-index:1; mix-blend-mode:screen; opacity:.55; background:linear-gradient(135deg,var(--mood2),var(--mood) 55%,var(--mood3)) } .label::after { z-index:2 }
.label::after { content:""; position:absolute; inset:0; border-radius:inherit; background:linear-gradient(145deg,rgba(255,255,255,.24),rgba(255,255,255,.04) 40%,transparent 58%); box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.3) } .bare .label::after { display:none }
.still .label::after { background:linear-gradient(145deg,rgba(255,255,255,.24),rgba(255,255,255,.04) 40%,transparent 58%),radial-gradient(circle,transparent 40%,rgba(0,0,0,.34)),linear-gradient(135deg,color-mix(in srgb,var(--mood2) 34%,transparent),transparent 50%,color-mix(in srgb,var(--mood3) 40%,transparent)) }
.face svg { display:none } .face.bare svg { display:block; position:absolute; inset:32%; width:36%; height:36%; opacity:.88 } .disc .face.bare svg { inset:23% 44%; width:12%; height:12% }
.disc .face { border-radius:50%; background:conic-gradient(from 0deg,transparent,rgba(255,255,255,.16),transparent 25%,transparent 50%,rgba(255,255,255,.16),transparent 75%),#111114 }
.disc .label { inset:17.5%; border-radius:50%; border:.3em solid #f1e9dc; background:var(--mood2) } .disc .face::after { content:""; position:absolute; inset:45.5%; border-radius:50%; background:#111114; box-shadow:0 0 0 2px #f1e9dc }
.disc .face::before { content:""; position:absolute; inset:0; border-radius:50%; background:repeating-radial-gradient(circle,transparent 0 5%,rgba(255,255,255,.09) 5.2%,transparent 5.6%); mask:radial-gradient(circle,transparent 46%,#000 46.2%) }
.looks { position:relative; display:flex; gap:2px; padding:4px; border-radius:24px; background:rgba(255,255,255,.12); pointer-events:auto } .look { width:46px; height:34px; border:0; border-radius:17px; padding:0; background:none; color:inherit; display:grid; place-items:center; cursor:pointer } .look svg { width:19px; height:19px; fill:currentColor } .look[aria-checked=true] { background:rgba(255,255,255,.26) } .look:focus-visible { outline:2px solid var(--lp-accent) }
.song { position:relative; text-align:center; max-width:86cqw } .songname { font-size:1.5em; font-weight:800; letter-spacing:-.02em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap } .songby { opacity:.75 }
.mix { display:none } .sound .mix:not([hidden]) { display:inline-flex }
/* Music needs a few buttons only. The rest is in its menu. */
.sound .placed > .btn:not(.settings), .sound.many .bar .step { display:none !important }
.settings svg + svg, .sound .settings svg { display:none } .sound .settings svg + svg { display:block }
.sound .center, .sound .titles > *, .sound .rail, .sound .fit, .sound .pip { display:none } .sound .chrome { background:none } .sound.touch .bar .step, .sound.touch .bar .play { display:inline-flex }
@container (max-height:330px) { .looks { display:none } .music { padding:14px 14px 84px } .stage { width:36cqh } .songname { font-size:1.15em } }

.chrome { position:absolute; inset:0; display:flex; flex-direction:column; justify-content:space-between; pointer-events:none;
  background:linear-gradient(to top,rgba(0,0,0,.78),rgba(0,0,0,.28) 22%,transparent 42%,transparent 72%,rgba(0,0,0,.55)); transition:opacity .2s }
.idle .chrome { opacity:0; visibility:hidden; transition:opacity .3s,visibility 0s .3s }
.chrome > * { pointer-events:none }
.top, .bar { padding:0 max(14px,env(safe-area-inset-left)) }
.top { display:flex; gap:12px; align-items:flex-start; padding-top:max(14px,env(safe-area-inset-top)) }
.titles { flex:1; min-width:0; padding:4px 6px; text-shadow:0 1px 3px rgba(0,0,0,.5) }
.title { font-size:1.2em; font-weight:650; letter-spacing:-.01em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.sub { opacity:.72; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.bar { padding-bottom:max(8px,env(safe-area-inset-bottom)) }
.row { display:flex; align-items:center; gap:2px }
.spacer { flex:1 }
.btn { pointer-events:auto; min-width:calc(42px*var(--lp-scale)); height:calc(42px*var(--lp-scale)); border-radius:calc(var(--lp-radius)*.8); position:relative; transition:background .12s }
.btn[disabled] { opacity:.35; pointer-events:none }
.btn[aria-pressed=true]::after { content:""; position:absolute; bottom:4px; width:16px; height:3px; border-radius:2px; background:var(--lp-accent) }
@media (hover:hover) { .btn:hover { background:rgba(255,255,255,.14) } }
.step i { display:none; position:absolute; left:0; right:0; top:50%; text-align:center; font:800 .72em/1 var(--lp-font); letter-spacing:-.02em; transform:translateY(calc(-50% + .12em)) }
.placed { flex-wrap:wrap; justify-content:flex-end; min-width:0 } .bar .row { flex-wrap:wrap }
.named .btn[data-short] { flex-direction:column; gap:2px; height:calc(46px*var(--lp-scale)); min-width:calc(48px*var(--lp-scale)); padding:0 4px }
.named .btn[data-short]::before { content:attr(data-short); order:2; font-size:.74em; line-height:1.2; font-weight:600 } .named .btn[data-short][aria-pressed=true]::before { color:var(--lp-accent) } .named .btn[data-short]::after { display:none }
.named .fit .shape { bottom:auto; height:calc(35px*var(--lp-scale)) } .named .sleep .left { position:absolute; top:0; right:2px; font-size:.7em }
.time { padding:0 8px; white-space:nowrap }
.time span { opacity:.65 }
.live { display:inline-flex; align-items:center; gap:7px; font-weight:650 }
.live::before { content:""; width:8px; height:8px; border-radius:50%; background:#ff4d4d }

.seek { pointer-events:auto; position:relative; height:26px; margin:0 8px; cursor:pointer; touch-action:none }
.track { position:absolute; left:0; right:0; top:11px; height:4px; border-radius:4px; background:rgba(255,255,255,.26); overflow:hidden; transition:transform .12s }
.track div { position:absolute; inset:0; transform-origin:left; transform:scaleX(0) }
.buffered { background:rgba(255,255,255,.32) } .played { background:var(--lp-accent) }
.seek:hover .track, .seek.drag .track { transform:scaleY(1.6) }
.knob { position:absolute; inset:0; pointer-events:none }
.knob::after { content:""; position:absolute; left:-7px; top:6px; width:14px; height:14px; border-radius:50%; background:var(--lp-accent); transition:transform .12s; transform:scale(0) }
.seek:hover .knob::after, .seek.drag .knob::after, .seek:focus-visible .knob::after { transform:none }
.pin { position:absolute; top:7px; width:4px; height:12px; margin-left:-2px; border-radius:2px; background:var(--lp-fg); box-shadow:0 0 0 .5px rgba(0,0,0,.5); pointer-events:none }
.part { position:absolute; top:5px; width:3px; height:16px; margin-left:-1.5px; border-radius:4px; background:var(--lp-fg); pointer-events:none }
.part.whole { margin:0; background:none; border:2px solid var(--lp-fg) }
.part-note { pointer-events:auto; display:flex; width:max-content; align-items:center; gap:8px; min-height:38px; margin:0 8px 4px; padding:0 3px 0 12px; border-radius:20px; background:rgba(0,0,0,.5); font-weight:600; font-variant-numeric:tabular-nums } .part-note[hidden], .part[hidden] { display:none }
.part-note > svg { width:18px; height:18px; color:var(--lp-accent) }
.part-note button { min-height:32px; padding:0 13px; border-radius:16px; background:var(--lp-accent); color:var(--lp-on-accent); font-weight:650 }
.part-note button:has(svg) { display:grid; place-items:center; width:34px; padding:0; background:none; color:inherit } .part-note button svg { width:18px; height:18px }
.sound .part-note { margin-inline:auto }
.tick { position:absolute; top:10px; width:3px; height:6px; margin-left:-1.5px; background:rgba(0,0,0,.75); pointer-events:none }
.tip { position:absolute; bottom:28px; left:0; pointer-events:none; text-align:center; opacity:0; width:max-content; max-width:240px }
.seek:hover .tip, .seek.drag .tip { opacity:1 }
.tip .thumb { border-radius:8px; margin:0 auto 6px; border:2px solid var(--lp-fg); background-repeat:no-repeat; box-sizing:content-box }
.peek { width:100%; height:100%; object-fit:cover; display:block; border-radius:6px; inset:auto; position:static; opacity:0; transition:opacity .15s } .peek.seen { opacity:1 }
.tip b { display:inline-block; background:var(--lp-surface); padding:3px 9px; border-radius:7px; font-weight:600; font-size:.9em }

.vol { display:flex; align-items:center; pointer-events:auto }
.vol input { appearance:none; -webkit-appearance:none; width:0; opacity:0; height:20px; margin:0; background:none; cursor:pointer; transition:width .15s,opacity .15s }
.vol:hover input, .vol input:focus-visible { width:76px; opacity:1; margin:0 8px 0 2px }
.vol input::-webkit-slider-runnable-track { height:4px; border-radius:4px; background:linear-gradient(to right,currentColor var(--v),rgba(255,255,255,.3) var(--v)) }
.vol input::-moz-range-track { height:4px; border-radius:4px; background:linear-gradient(to right,currentColor var(--v),rgba(255,255,255,.3) var(--v)) }
.vol input::-webkit-slider-thumb { -webkit-appearance:none; width:12px; height:12px; margin-top:-4px; border-radius:50%; background:currentColor }
.vol input::-moz-range-thumb { width:12px; height:12px; border:0; border-radius:50%; background:currentColor }

.center { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; gap:clamp(18px,9cqw,64px); pointer-events:none }
.center button { pointer-events:auto; border-radius:50% }
.big { width:calc(76px*var(--lp-scale)); height:calc(76px*var(--lp-scale)); background:var(--lp-accent); color:var(--lp-on-accent); transition:transform .12s }
.big svg { width:2.5em; height:2.5em }
.big:hover { transform:scale(1.05) } .big:active { transform:scale(.96) }
.center .step { width:calc(56px*var(--lp-scale)); height:calc(56px*var(--lp-scale)); position:relative }
.center .step svg { width:2.5em; height:2.5em } .center .step i { display:block }
.root:not(.touch) .center .step, .root:not(.touch).started:not(.ended) .big, .busy .big, .touch:not(.low) .bar .step, .low .center .step, .touch:not(.low) .bar .play, .touch .vol { display:none }
.touch .bar .step { min-width:calc(48px*var(--lp-scale)) } .touch .bar .step svg, .touch .bar .play svg { width:2em; height:2em } .touch .bar .step i { display:block; font-size:.62em }
.idle .center { opacity:0; visibility:hidden }

.shade { position:absolute; inset:0; background:#000; pointer-events:none }
.rail { position:absolute; top:50%; width:44px; height:clamp(120px,44cqh,200px); transform:translateY(-50%); padding:18px 0 12px; border-radius:22px; background:rgba(16,17,20,var(--lp-rail)); opacity:.88; filter:drop-shadow(0 0 2px rgba(0,0,0,.5)); display:flex; flex-direction:column; align-items:center; gap:10px; cursor:pointer; touch-action:none; transition:opacity .2s }
.rail.left { left:max(12px,env(safe-area-inset-left)) } .rail.right { right:max(12px,env(safe-area-inset-right)) }
.groove { flex:1; width:4px; border-radius:4px; background:rgba(255,255,255,.28); overflow:hidden; pointer-events:none }
.level { height:100%; background:currentColor; transform-origin:bottom } .rail span { pointer-events:none }
.rail:hover .groove, .rail:active .groove { width:6px } .rail:focus-visible { outline:2px solid var(--lp-accent) }
.idle .rail, .no-sliders .rail, .root:not(.started) .rail { opacity:0; visibility:hidden }
.swipe-left .rail.left, .swipe-right .rail.right { opacity:1; visibility:visible; transition:none }
.fills .surface { touch-action:none }
.touch.started .big { background:none; color:inherit } .touch.started .big svg { width:3.6em; height:3.6em }

.spin { position:absolute; left:50%; top:50%; width:46px; height:46px; margin:-23px; border-radius:50%; border:4px solid rgba(255,255,255,.25); border-top-color:var(--lp-accent); pointer-events:none; animation:spin .8s linear infinite }
@keyframes spin { to { transform:rotate(1turn) } }

.cues { position:absolute; left:6%; right:6%; bottom:var(--lp-cue-up); text-align:center; pointer-events:none; transition:transform .2s;
  font-size:calc(clamp(13px,4.6cqh,44px)*var(--lp-cue-scale)); line-height:1.35; font-weight:var(--lp-cue-weight); font-family:var(--lp-cue-font); text-shadow:var(--lp-cue-edge); color:var(--lp-cue-color) }
.cues span { background:var(--lp-cue-bg); padding:.1em .45em; border-radius:.22em; white-space:pre-line; -webkit-box-decoration-break:clone; box-decoration-break:clone }
.cues .second { font-size:.84em; color:var(--lp-cue-second) }
.root:not(.idle) .cues { transform:translateY(calc(-82px*var(--lp-scale))) }

.skip { position:absolute; right:22px; z-index:1; bottom:calc(96px*var(--lp-scale)); padding:10px 18px; border-radius:var(--lp-radius); background:var(--lp-fg); color:#111; font-weight:650 }
.skip:hover { background:var(--lp-accent); color:var(--lp-on-accent) }
.toast { position:absolute; top:50%; transform:translateY(-50%); padding:12px 18px; border-radius:999px; background:rgba(0,0,0,.6); font-weight:650; font-size:1.1em; opacity:0; pointer-events:none; transition:opacity .2s }
.toast.on { opacity:1; transition:none }
.toast.left { left:12% } .toast.right { right:12% } .toast.mid { left:50%; top:16%; transform:translate(-50%,0) }

.menu { position:absolute; right:14px; bottom:calc(86px*var(--lp-scale)); width:min(370px,calc(100% - 28px)); max-height:calc(100% - 86px*var(--lp-scale) - 14px); overflow:auto; overscroll-behavior:contain;
  background:var(--lp-surface); border:1px solid rgba(255,255,255,.09); border-radius:calc(var(--lp-radius)*1.6); padding:10px; box-shadow:0 18px 50px rgba(0,0,0,.55); scrollbar-width:thin; scrollbar-color:rgba(255,255,255,.3) transparent; animation:rise .18s ease-out }
@keyframes rise { from { opacity:0; transform:translateY(12px) } }
.head { display:flex; align-items:center; gap:8px; padding:8px 12px 10px; font-size:1.12em; font-weight:700; letter-spacing:-.01em; width:100% }
button.head { padding-left:6px; justify-content:flex-start; border-radius:var(--lp-radius) }
.item { display:flex; width:100%; justify-content:flex-start; align-items:center; gap:12px; min-height:46px; padding:7px 12px; border-radius:var(--lp-radius) }
.part { margin:14px 10px 6px; font-size:.88em; font-weight:600; opacity:.6 } .head + .part { margin-top:2px }
.card { border-radius:calc(var(--lp-radius)*1.2); overflow:hidden; background:rgba(255,255,255,.055) } .card > * + * { box-shadow:inset 0 1px rgba(255,255,255,.08) }
.card .item { border-radius:0; min-height:50px } .card :focus-visible { outline-offset:-2px }
.tiles { display:flex; gap:7px } .tile { flex:1; min-width:0; min-height:60px; flex-direction:column; gap:5px; padding:7px 4px; border-radius:calc(var(--lp-radius)*1.2); background:rgba(255,255,255,.09); text-align:center; font-size:.84em; line-height:1.2; font-weight:600 }
.tile:hover { background:rgba(255,255,255,.15) } .tile[aria-checked=true] { background:var(--lp-accent); color:var(--lp-on-accent) }
.line { display:flex; align-items:center; gap:12px; flex:1; min-width:0 } .stack { flex-direction:column; align-items:stretch; gap:8px; padding-bottom:12px }
.parts { display:flex; padding:3px; border-radius:calc(var(--lp-radius)*.9); background:rgba(255,255,255,.08) } .parts button { padding:5px 9px; border-radius:calc(var(--lp-radius)*.7); font-size:.9em; font-weight:600 }
.chips { display:flex; flex-wrap:wrap; gap:6px } .chips button { padding:7px 12px; border-radius:calc(var(--lp-radius)*.7); background:rgba(255,255,255,.09); font-size:.92em; font-weight:600 }
.parts [aria-checked=true], .chips [aria-checked=true] { background:var(--lp-accent); color:var(--lp-on-accent) }
.both { display:flex; align-items:center; gap:6px; padding-right:12px } .both .item { flex:1; min-width:0 } .round { width:32px; height:32px; flex:none; border-radius:50%; background:rgba(255,255,255,.1) } .both .round svg { width:1.15em; height:1.15em }
.sign { width:32px; height:32px; flex:none; display:grid; place-items:center; border-radius:calc(var(--lp-radius)*.75); background:rgba(255,255,255,.09) } .sign.act { background:color-mix(in srgb,var(--lp-accent) 18%,transparent); color:var(--lp-accent) }
.sample { margin:4px 6px 6px; padding:22px 10px 12px; border-radius:var(--lp-radius); text-align:center; background:linear-gradient(135deg,#3b5f8a,#c98a5b 55%,#f3d9a4); font-size:calc(1.15em*var(--lp-cue-scale)); line-height:1.35; font-weight:var(--lp-cue-weight); font-family:var(--lp-cue-font); text-shadow:var(--lp-cue-edge); color:var(--lp-cue-color) }
.sample span { background:var(--lp-cue-bg); padding:.1em .45em; border-radius:.22em; -webkit-box-decoration-break:clone; box-decoration-break:clone }
.colours { flex-wrap:wrap; gap:8px } .item.colours .grow { flex:1 0 100% } .dots { display:flex; flex-wrap:wrap; gap:6px; padding-bottom:4px }
.colour { width:30px; height:30px; border-radius:50%; background:var(--c); border:2px solid var(--lp-surface); box-shadow:0 0 0 1px rgba(255,255,255,.28) } .colour[aria-checked=true] { box-shadow:0 0 0 2.5px var(--lp-accent) }
button.item:hover, button.head:hover { background:rgba(255,255,255,.08) }
.item[role=menuitemradio][aria-checked=true] { background:color-mix(in srgb,var(--lp-accent) 17%,transparent); font-weight:650 }
.item svg { width:1.2em; height:1.2em } .item .grow { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap } div.item .grow { white-space:normal; line-height:1.3 }
.episode { min-height:62px; content-visibility:auto; contain-intrinsic-size:auto 62px } .episode .grow, .tall .grow { white-space:normal; line-height:1.3; overflow-wrap:anywhere } .episode small, .tall small { display:block; max-width:none; font-weight:500 }
.pic { position:relative; width:84px; height:48px; flex:none; display:grid; place-items:center; border-radius:calc(var(--lp-radius)*.7); overflow:hidden; background:rgba(255,255,255,.09) }
.pic svg { opacity:.5 } .pic img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover }
.note { margin:0; padding:8px 10px; font-size:.92em; opacity:.72; text-wrap:pretty }
.item.fact { cursor:default; user-select:text; align-items:flex-start; background:none } .fact .val { width:5.6em; flex:none; margin:0; text-align:start } .fact .grow { overflow-wrap:anywhere; white-space:normal }
.ask { display:flex; gap:6px; padding:4px 6px 8px } .ask input { all:unset; flex:1; min-width:0; box-sizing:border-box; padding:9px 12px; border-radius:calc(var(--lp-radius)*.7); background:rgba(255,255,255,.1); user-select:text; -webkit-user-select:text; cursor:text }
.ask input:focus { box-shadow:0 0 0 2px var(--lp-accent) } .ask button { padding:0 14px; border-radius:calc(var(--lp-radius)*.7); background:var(--lp-accent); color:var(--lp-on-accent); font-weight:650 }
.busy2 { display:block; width:14px; height:14px; border-radius:50%; border:2px solid rgba(255,255,255,.3); border-top-color:var(--lp-accent); animation:spin .8s linear infinite }
.item small, .item .val { font-size:.92em; opacity:.62; white-space:nowrap; max-width:55%; overflow:hidden; text-overflow:ellipsis }
.item .tick2 { width:1.2em; color:var(--lp-accent) }
.item .round { width:32px; height:32px; border-radius:50%; background:rgba(255,255,255,.1) } .stepv { width:54px; font-weight:600; text-align:center }
.switch { width:36px; height:21px; border-radius:21px; background:rgba(255,255,255,.25); position:relative; flex:none; transition:background .15s }
.switch::after { content:""; position:absolute; left:3px; top:3px; width:15px; height:15px; border-radius:50%; background:#fff; transition:transform .15s }
[aria-checked=true] .switch { background:var(--lp-accent) } [aria-checked=true] .switch::after { transform:translateX(15px) }

.error { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:16px; padding:24px; text-align:center; background:var(--lp-backdrop) }
.error p { margin:0; max-width:42ch; font-size:1.05em; text-wrap:balance }
.error button { padding:10px 20px; border-radius:var(--lp-radius); background:var(--lp-accent); color:var(--lp-on-accent); font-weight:650 }

@container (max-width:560px) {
  .menu { left:8px; right:8px; bottom:max(8px,env(safe-area-inset-bottom)); width:auto; max-height:calc(100% - 16px) }
  .top, .bar { padding-left:6px; padding-right:6px } .skip { right:12px }
  .btn { min-width:calc(38px*var(--lp-scale)) }
}
@container (max-width:460px) {
  .root:not(.touch) .bar .step { display:none }
  .touch .bar { position:relative } .touch .time { position:absolute; left:6px; top:-20px }
}
@container (max-height:250px) { .rail { display:none } }
@container (max-height:480px) { .skip { right:72px } }
@media (prefers-reduced-motion:reduce) { * { transition:none !important } .spin { animation-duration:2.4s } }
`;
