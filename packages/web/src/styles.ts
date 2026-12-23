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
.cover video, .cover .poster { object-fit:cover }
.poster { background:none; transition:opacity .25s }
button { all:unset; box-sizing:border-box; cursor:pointer; color:inherit; display:inline-flex; align-items:center; justify-content:center }
button:focus-visible, [role=slider]:focus-visible { outline:2px solid var(--lp-accent); outline-offset:2px; border-radius:8px }
svg { width:1.7em; height:1.7em; fill:currentColor; display:block; flex:none }
[hidden] { display:none !important }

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
.step i { display:none; position:absolute; font:700 .72em/1 var(--lp-font); top:55%; transform:translateY(-32%) }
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
.tick { position:absolute; top:10px; width:3px; height:6px; margin-left:-1.5px; background:rgba(0,0,0,.75); pointer-events:none }
.tip { position:absolute; bottom:28px; left:0; pointer-events:none; text-align:center; opacity:0; width:max-content; max-width:240px }
.seek:hover .tip, .seek.drag .tip { opacity:1 }
.tip .thumb { border-radius:8px; margin:0 auto 6px; border:2px solid var(--lp-fg); background-repeat:no-repeat; box-sizing:content-box }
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
.root:not(.touch) .center .step, .root:not(.touch).started:not(.ended) .big, .busy .big, .touch:not(.low) .bar .step, .low .center .step, .touch .bar .play, .touch .vol { display:none }
.touch .bar .step { min-width:calc(48px*var(--lp-scale)) } .touch .bar .step svg { width:2em; height:2em } .touch .bar .step i { display:block; font-size:.62em }
.idle .center { opacity:0; visibility:hidden }

.shade { position:absolute; inset:0; background:#000; pointer-events:none }
.rail { position:absolute; top:50%; width:44px; height:clamp(120px,44cqh,200px); transform:translateY(-50%); padding:18px 0 12px; border-radius:22px; background:rgba(16,17,20,.55); display:flex; flex-direction:column; align-items:center; gap:10px; cursor:pointer; touch-action:none; transition:opacity .2s }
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

.cues { position:absolute; left:6%; right:6%; bottom:5cqh; text-align:center; pointer-events:none; transition:transform .2s;
  font-size:calc(clamp(13px,4.6cqh,44px)*var(--lp-cue-scale)); line-height:1.35; font-weight:500; color:var(--lp-cue-color) }
.cues span { background:var(--lp-cue-bg); padding:.1em .45em; border-radius:.22em; white-space:pre-line; -webkit-box-decoration-break:clone; box-decoration-break:clone }
.root:not(.idle) .cues { transform:translateY(calc(-82px*var(--lp-scale))) }

.skip { position:absolute; right:22px; z-index:1; bottom:calc(96px*var(--lp-scale)); padding:10px 18px; border-radius:var(--lp-radius); background:var(--lp-fg); color:#111; font-weight:650 }
.skip:hover { background:var(--lp-accent); color:var(--lp-on-accent) }
.toast { position:absolute; top:50%; transform:translateY(-50%); padding:12px 18px; border-radius:999px; background:rgba(0,0,0,.6); font-weight:650; font-size:1.1em; opacity:0; pointer-events:none; transition:opacity .2s }
.toast.on { opacity:1; transition:none }
.toast.left { left:12% } .toast.right { right:12% } .toast.mid { left:50%; top:16%; transform:translate(-50%,0) }

.menu { position:absolute; right:14px; bottom:calc(86px*var(--lp-scale)); width:min(300px,calc(100% - 28px)); max-height:calc(100% - 86px*var(--lp-scale) - 14px); overflow:auto; overscroll-behavior:contain;
  background:var(--lp-surface); border-radius:var(--lp-radius); padding:6px; box-shadow:0 12px 40px rgba(0,0,0,.5); scrollbar-width:thin; scrollbar-color:rgba(255,255,255,.3) transparent }
.head { display:flex; align-items:center; gap:6px; padding:8px 10px; font-weight:650; width:100% }
button.head { padding-left:4px; justify-content:flex-start; border-radius:calc(var(--lp-radius)*.7) }
.item { display:flex; width:100%; justify-content:flex-start; align-items:center; gap:10px; min-height:42px; padding:6px 10px; border-radius:calc(var(--lp-radius)*.7) }
button.item:hover, button.head:hover { background:rgba(255,255,255,.08) }
.item svg { width:1.2em; height:1.2em } .item .grow { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.note { margin:0; padding:8px 10px; font-size:.92em; opacity:.72; text-wrap:pretty }
.ask { display:flex; gap:6px; padding:4px 6px 8px } .ask input { all:unset; flex:1; min-width:0; box-sizing:border-box; padding:9px 12px; border-radius:calc(var(--lp-radius)*.7); background:rgba(255,255,255,.1); user-select:text; -webkit-user-select:text; cursor:text }
.ask input:focus { box-shadow:0 0 0 2px var(--lp-accent) } .ask button { padding:0 14px; border-radius:calc(var(--lp-radius)*.7); background:var(--lp-accent); color:var(--lp-on-accent); font-weight:650 }
.busy2 { display:block; width:14px; height:14px; border-radius:50%; border:2px solid rgba(255,255,255,.3); border-top-color:var(--lp-accent); animation:spin .8s linear infinite }
.item small, .item .val { font-size:.92em; opacity:.62; white-space:nowrap; max-width:55%; overflow:hidden; text-overflow:ellipsis }
.item .tick2 { width:1.2em; color:var(--lp-accent) }
.item .round { width:32px; height:32px; border-radius:50%; background:rgba(255,255,255,.1) } .stepv { min-width:62px; text-align:center }
.switch { width:36px; height:21px; border-radius:21px; background:rgba(255,255,255,.25); position:relative; flex:none; transition:background .15s }
.switch::after { content:""; position:absolute; left:3px; top:3px; width:15px; height:15px; border-radius:50%; background:#fff; transition:transform .15s }
[aria-checked=true] .switch { background:var(--lp-accent) } [aria-checked=true] .switch::after { transform:translateX(15px) }

.error { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:16px; padding:24px; text-align:center; background:var(--lp-backdrop) }
.error p { margin:0; max-width:42ch; font-size:1.05em; text-wrap:balance }
.error button { padding:10px 20px; border-radius:var(--lp-radius); background:var(--lp-accent); color:var(--lp-on-accent); font-weight:650 }

@container (max-width:560px) {
  .menu { left:0; right:0; bottom:0; width:100%; max-height:92%; border-radius:var(--lp-radius) var(--lp-radius) 0 0; padding-bottom:max(10px,env(safe-area-inset-bottom)) }
  .top, .bar { padding-left:6px; padding-right:6px } .skip { right:12px }
  .btn { min-width:calc(38px*var(--lp-scale)) }
}
@container (max-width:460px) {
  .bar .fit, .root:not(.touch) .bar .step, .touch .bar .pip { display:none }
  .touch .bar { position:relative } .touch .time { position:absolute; left:6px; top:-20px }
}
@container (max-height:250px) { .rail { display:none } }
@container (max-height:480px) { .skip { right:72px } }
@media (prefers-reduced-motion:reduce) { * { transition:none !important } .spin { animation-duration:2.4s } }
`;
