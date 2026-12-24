import {
  buttonOrder, clamp, detectType, fill, fitBadge, fitIcon, formatTime, icons, markerAction, partNote, menuParent, menuRows, menuState, menuTitle, offersAudio, offersCast, offersEpisodes, offersSubtitles, parseThumbnails, shallowEqual, stepOf, subtitleBackground,
  type ButtonName, type IconName, type MenuPage, type MenuRow, type Player, type Thumbnail,
} from '@lumen-player/core';

import { mountMusic } from './music';

type Props = Record<string, string | number | boolean | EventListener | undefined>;
type Child = Node | string | null | false | undefined;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}

function svg(path: string): SVGSVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', path);
  el.append(p);
  return el;
}
const icon = (name: IconName) => svg(icons[name]);

type AppleVideo = HTMLVideoElement & { webkitEnterFullscreen?(): void; webkitShowPlaybackTargetPicker?(): void };

/** Draws the interface into `root` and returns a function that removes it. */
export function mountUi(player: Player, host: HTMLElement, root: HTMLElement, video: HTMLVideoElement): () => void {
  let teardown: () => void;
  /** Survives a rebuild, so changing an option from the menu does not close it. */
  let page: MenuPage | null = null, opener: MenuPage = 'root';
  teardown = build();
  const off = player.on('configchange', () => { teardown(); teardown = build(); });
  return () => { off(); teardown(); };

  function build(): () => void {
    const view = new AbortController();
    const subs: (() => void)[] = [];
    const select = <T,>(s: (st: ReturnType<Player['getState']>) => T, fn: (v: T) => void) => subs.push(player.select(s, fn));
    const { config, labels: l } = player;
    const c = config.controls, t = config.theme, low = config.layout.seekButtons === 'bottom';

    const vars: Record<string, string> = {
      '--lp-accent': t.accent, '--lp-on-accent': t.onAccent, '--lp-fg': t.foreground, '--lp-surface': t.surface, '--lp-backdrop': t.backdrop,
      '--lp-radius': `${t.radius}px`, '--lp-scale': String(t.scale), '--lp-font': t.fontFamily ?? 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      '--lp-cue-color': config.subtitles.color, '--lp-cue-second': config.subtitles.secondColor, '--lp-cue-bg': subtitleBackground(config.subtitles), '--lp-rail': String(config.layout.sliderShade),
      '--lp-cue-font': { standard: 'inherit', serif: 'Georgia, "Times New Roman", serif', mono: 'ui-monospace, Menlo, Consolas, monospace', condensed: '"Arial Narrow", "Roboto Condensed", sans-serif-condensed, sans-serif' }[config.subtitles.font],
      '--lp-cue-weight': config.subtitles.bold ? '700' : '500', '--lp-cue-up': `${config.subtitles.position * 100}cqh`,
      '--lp-cue-edge': config.subtitles.edge === 'none' ? 'none'
        : (config.subtitles.edge === 'shadow' ? ['.05em .07em .16em', '0 0 .06em'] : ['-.06em -.06em 0', '.06em -.06em 0', '-.06em .06em 0', '.06em .06em 0', '0 .08em 0', '0 -.08em 0', '.08em 0 0', '-.08em 0 0']).map((x) => `${x} ${config.subtitles.edgeColor}`).join(),
    };
    for (const [k, v] of Object.entries(vars)) host.style.setProperty(k, v);

    // ---- buttons ----
    const button = (cls: string, label: string, content: Node, press: () => void) => {
      const b = h('button', { type: 'button', class: cls, 'aria-label': label, title: label }, content);
      b.addEventListener('click', (e) => { e.stopPropagation(); press(); player.poke(); });
      return b;
    };
    const setButton = (b: HTMLElement, name: IconName, label: string) => {
      b.replaceChildren(icon(name));
      b.setAttribute('aria-label', label);
      b.title = label;
    };
    const stepButton = (cls: string, dir: 1 | -1) => {
      const step = stepOf(config, dir);
      const b = button(`${cls} step`, fill(dir < 0 ? l.back : l.forward, step), icon(dir < 0 ? 'back' : 'forward'), () => player.seekBy(dir * step));
      b.append(h('i', {}, String(step)));
      return b;
    };

    const play = button('btn play', l.play, icon('play'), () => player.toggle());
    const big = button('big', l.play, icon('play'), () => player.toggle());
    const prev = button('btn', l.previous, icon('previous'), () => player.previous());
    const next = button('btn', l.next, icon('next'), () => player.next());
    const mute = button('btn', l.mute, icon('volume'), () => player.toggleMute());
    const volume = h('input', { type: 'range', min: 0, max: 1, step: 0.05, 'aria-label': l.volume });
    volume.addEventListener('input', () => { player.setVolume(Number(volume.value)); player.poke(); });
    const vol = h('div', { class: 'vol' }, mute, volume);
    const time = h('div', { class: 'time' });
    const subtitles = button('btn', l.subtitles, icon('subtitles'), () => toggleMenu('subtitles', subtitles));
    const audio = button('btn', l.audio, icon('audio'), () => toggleMenu('audio', audio));
    const episodes = button('btn', l.episodes, icon('list'), () => toggleMenu('episodes', episodes));
    const settings = button('btn settings', l.settings, icon('settings'), () => toggleMenu(root.classList.contains('sound') ? 'song' : 'root', settings));
    settings.append(icon('more'));
    const fit = button('btn fit', l.fit, icon('fitContain'), () => player.cycleFit());
    const camera = button('btn', l.snapshot, icon('camera'), () => void player.snapshot());
    const cast = button('btn', l.cast, icon('cast'), () => { const by = player.engine.cast; if (by?.connect) toggleMenu('cast', cast); else void by?.prompt?.(); });
    const left = h('span', { class: 'left' });
    const sleep = button('btn sleep', l.sleep, icon('moon'), () => toggleMenu('sleep', sleep));
    sleep.append(left);
    const pip = button('btn pip', l.pip, icon('pip'), () => void Promise.resolve(player.setPip(!player.getState().pip)).catch(() => {}));
    const airplay = button('btn', l.airplay, icon('airplay'), () => (video as AppleVideo).webkitShowPlaybackTargetPicker?.());
    const full = button('btn', l.fullscreen, icon('fullscreen'), () => toggleFullscreen());
    airplay.hidden = true;
    if (c.airplay && 'webkitShowPlaybackTargetPicker' in video) {
      video.addEventListener('webkitplaybacktargetavailabilitychanged', (e) => {
        airplay.hidden = (e as Event & { availability?: string }).availability !== 'available';
      }, { signal: view.signal });
    }
    const bookmarks = button('btn', l.bookmarks, icon('bookmark'), () => toggleMenu('bookmarks', bookmarks));
    const speeds = button('btn', l.speed, icon('speed'), () => toggleMenu('speed', speeds));
    /** The buttons that can stand in either row. */
    const movable: Partial<Record<ButtonName, [on: boolean, HTMLElement]>> = {
      cast: [true, cast], sleep: [c.sleep, sleep], snapshot: [c.snapshot && !!player.engine.snapshot, camera], bookmarks: [c.bookmarks, bookmarks], pip: [c.pip && player.engine.features.pip, pip], speed: [c.speed, speeds],
      subtitles: [c.subtitles, subtitles], audio: [c.audio, audio], fit: [c.fit, fit], episodes: [true, episodes], settings: [c.settings, settings], fullscreen: [c.fullscreen, full],
    };
    const placed = (place: 'top' | 'bottom') => buttonOrder.flatMap((name) => {
      const it = movable[name];
      if (!it?.[0] || config.layout.buttons[name] !== place) return [];
      it[1].dataset.short = l.short[name];
      return [it[1]];
    });
    const mix = button('btn mix', l.shuffle, icon('shuffle'), () => player.setShuffle(!player.getState().shuffled)), again = button('btn mix', l.repeat, icon('repeat'), () => player.configure({ loop: !player.config.loop }));
    again.setAttribute('aria-pressed', String(config.loop));
    const customTop = h('div', { class: 'row' }), customBottom = h('div', { class: 'row' });

    // ---- timeline ----
    const buffered = h('div', { class: 'buffered' }), played = h('div', { class: 'played' }), knob = h('div', { class: 'knob' });
    const thumb = h('div', { class: 'thumb', hidden: true }), tipText = h('b'), tip = h('div', { class: 'tip' }, thumb, tipText);
    const ticks = h('div'), pins = h('div'), partMark = h('div', { class: 'part', hidden: true }), partBar = h('div', { class: 'part-note', hidden: true });
    const seek = h('div', { class: 'seek', role: 'slider', tabindex: 0, 'aria-label': l.seek, 'aria-valuemin': 0 },
      h('div', { class: 'track' }, buffered, played), ticks, pins, partMark, knob, tip);
    let thumbs: Thumbnail[] = [];
    // Without a sheet of thumbnails, a second, silent copy of the file looks up the moment under the pointer.
    let peek: HTMLVideoElement | null = null, peekWant = 0, peekTimer: ReturnType<typeof setTimeout> | undefined;
    const closePeek = () => { clearTimeout(peekTimer); peek?.removeAttribute('src'); peek?.load(); peek?.remove(); peek = null; };
    const lookAt = (at: number) => {
      const { item, powerSave, videoWidth: vw, videoHeight: vh } = player.getState();
      if (!c.preview || !item || (item.type ?? detectType(item.src)) !== 'file' || thumbs.length || item.thumbnails || powerSave || !(vw > 0 && vh > 0)) return false;
      clearTimeout(peekTimer);
      peekTimer = setTimeout(closePeek, 15_000);
      peekWant = at;
      if (!peek) {
        const v = peek = h('video', { class: 'peek', muted: true, playsinline: true, preload: 'auto', src: item.src, 'aria-hidden': 'true' });
        v.muted = true;
        const go = () => { if (!v.seeking && Math.abs(v.currentTime - peekWant) > 0.4) v.currentTime = peekWant; };
        v.addEventListener('loadedmetadata', go);
        v.addEventListener('seeked', () => { v.classList.add('seen'); go(); });
        v.addEventListener('error', () => { v.hidden = true; });
      } else if (peek.readyState > 0 && !peek.seeking && Math.abs(peek.currentTime - at) > 0.4) peek.currentTime = at;
      if (!peek.parentNode) thumb.replaceChildren(peek);
      const tall = Math.min(176 * vh / vw, 150, root.clientHeight * 0.45);
      thumb.style.cssText = `width:${tall * vw / vh}px;height:${tall}px`;
      return !peek.hidden;
    };
    let dragTo: number | null = null;

    const paint = (at: number, duration: number) => {
      const f = duration > 0 ? clamp(at / duration, 0, 1) : 0;
      played.style.transform = `scaleX(${f})`;
      knob.style.transform = `translateX(${f * 100}%)`;
    };
    const paintTime = (at: number, duration: number, live: boolean) => {
      const long = duration >= 3600;
      time.classList.toggle('live', live);
      time.replaceChildren(...(live ? [l.live] : [formatTime(at, long), h('span', {}, ` / ${formatTime(duration, long)}`)]));
    };
    const timeAt = (e: PointerEvent) => {
      const r = seek.getBoundingClientRect();
      return clamp((e.clientX - r.left) / r.width, 0, 1) * player.getState().duration;
    };
    const showTip = (e: PointerEvent) => {
      const at = timeAt(e), r = seek.getBoundingClientRect();
      const { item, duration } = player.getState();
      const chapter = item?.chapters?.filter((ch) => ch.start <= at).pop();
      tipText.textContent = (chapter ? `${chapter.title} · ` : '') + formatTime(at, duration >= 3600);
      const cell = thumbs.find((x) => at >= x.start && at < x.end);
      thumb.hidden = !cell && !lookAt(at);
      if (cell) {
        thumb.style.cssText = `width:${cell.w}px;height:${cell.h}px;background-position:-${cell.x}px -${cell.y}px`;
        thumb.style.backgroundImage = `url(${JSON.stringify(cell.url)})`;
      }
      const half = tip.offsetWidth / 2;
      tip.style.transform = `translateX(${clamp(e.clientX - r.left - half, 0, Math.max(0, r.width - half * 2))}px)`;
    };
    seek.addEventListener('pointerdown', (e) => {
      if (e.button || !(player.getState().duration > 0)) return;
      seek.setPointerCapture(e.pointerId);
      seek.classList.add('drag');
      player.hold('drag', true);
      dragTo = timeAt(e);
      paint(dragTo, player.getState().duration);
      showTip(e);
    });
    seek.addEventListener('pointermove', (e) => {
      showTip(e);
      if (dragTo === null) return;
      const { duration, isLive } = player.getState();
      dragTo = timeAt(e);
      paint(dragTo, duration);
      paintTime(dragTo, duration, isLive);
    });
    const endDrag = (commit: boolean) => () => {
      if (dragTo === null) return;
      const to = dragTo;
      dragTo = null;
      seek.classList.remove('drag');
      if (commit) player.seek(to);
      player.hold('drag', false);
    };
    seek.addEventListener('pointerup', endDrag(true));
    seek.addEventListener('pointercancel', endDrag(false));

    // ---- brightness and volume, left and right ----
    const canDim = c.brightness && !!player.engine.features.brightness, canVolume = player.engine.features.volume;
    const rail = (side: 'left' | 'right', name: IconName, label: string, set: (v: number) => void) => {
      const level = h('div', { class: 'level' }), glyph = h('span', {}, icon(name));
      const el = h('div', { class: `rail ${side}`, role: 'slider', tabindex: 0, 'aria-label': label, 'aria-orientation': 'vertical', 'aria-valuemin': 0, 'aria-valuemax': 100 },
        h('div', { class: 'groove' }, level), glyph);
      const move = (e: PointerEvent) => {
        const r = el.firstElementChild!.getBoundingClientRect();
        set(clamp((r.bottom - e.clientY) / r.height, 0, 1));
      };
      const end = () => player.hold(side, false);
      el.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        e.stopPropagation();
        el.setPointerCapture(e.pointerId);
        player.hold(side, true);
        move(e);
      });
      el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture(e.pointerId)) move(e); });
      for (const e of ['pointerup', 'pointercancel']) el.addEventListener(e, end);
      el.addEventListener('keydown', (e) => {
        const d = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
        if (d === undefined) return;
        e.preventDefault();
        e.stopPropagation();
        player.poke();
        set(clamp(Number(el.getAttribute('aria-valuenow')) / 100 + d, 0, 1));
      });
      const paintRail = (v: number, now: IconName = name) => {
        level.style.transform = `scaleY(${v})`;
        el.setAttribute('aria-valuenow', String(Math.round(v * 100)));
        if (glyph.dataset.icon !== now) { glyph.dataset.icon = now; glyph.replaceChildren(icon(now)); }
      };
      return { el, paint: paintRail };
    };
    const dimRail = rail('left', 'sun', l.brightness, (v) => player.setBrightness(v));
    const volRail = rail('right', 'volume', l.volume, (v) => player.setVolume(v));
    // Only present while dimmed, so it costs nothing otherwise.
    const shade = h('div', { class: 'shade', hidden: true });

    // ---- layers ----
    const poster = h('img', { class: 'poster', alt: '', hidden: true });
    poster.addEventListener('error', () => { poster.hidden = true; });
    const cues = h('div', { class: 'cues', 'aria-live': 'off' });
    const title = h('div', { class: 'title' }), sub = h('div', { class: 'sub' });
    const spin = h('div', { class: 'spin', hidden: true, role: 'status' });
    const skip = h('button', { type: 'button', class: 'skip', hidden: true });
    skip.addEventListener('click', (e) => { e.stopPropagation(); markerAction(player)?.run(); });
    const toast = h('div', { class: 'toast' });
    const menu = h('div', { class: 'menu', role: 'dialog', hidden: true });
    const errorText = h('p');
    const retry = h('button', { type: 'button' }, l.retry);
    retry.addEventListener('click', () => player.retry());
    const error = h('div', { class: 'error', hidden: true, role: 'alert' }, errorText, retry);

    const hidden = h('span', { class: 'private', role: 'img', 'aria-label': 'Incognito', hidden: true }, icon('incognito'));
    const surface = h('div', { class: 'surface', style: 'position:absolute;inset:0' });
    const chrome = h('div', { class: 'chrome' },
      h('div', { class: 'top' }, h('div', { class: 'titles' }, c.title && title, c.title && sub), hidden, c.airplay && airplay, h('div', { class: 'row placed' }, ...placed('top'), customTop)),
      h('div', { class: 'bar' }, partBar, seek,
        h('div', { class: 'row' }, c.playlist && mix, c.playlist && prev, c.seekButtons && stepButton('btn', -1), c.playButton && play, c.seekButtons && stepButton('btn', 1), c.playlist && next, again,
          c.volume && player.engine.features.volume && vol, c.time && time, h('div', { class: 'spacer' }),
          h('div', { class: 'row placed' }, customBottom, ...placed('bottom')))));
    const center = h('div', { class: 'center' }, c.seekButtons && stepButton('', -1), big, c.seekButtons && stepButton('', 1));
    const rails = h('div', { class: 'rails' }, canDim && (c.sideSliders || config.gestures.brightness) && dimRail.el, canVolume && (c.sideSliders || config.gestures.volume) && volRail.el);
    root.classList.toggle('low', low);
    root.classList.toggle('named', config.layout.buttonLabels);
    root.classList.toggle('no-sliders', !c.sideSliders);
    const layers: HTMLElement[] = [poster, shade, cues, surface, chrome, center, rails, spin, skip, toast, menu, error];
    root.append(...layers);
    const music = mountMusic(player, root);
    // Over the surface, for the buttons under the cover. Everything else lets clicks through.
    surface.after(music.box);
    subs.push(music.stop);
    layers.push(music.box);

    // ---- ambient light: a tiny copy of the picture behind it, once a second and only where there are empty bars ----
    const glow = h('canvas', { class: 'glow', width: 24, height: 14, hidden: true, 'aria-hidden': 'true' });
    root.prepend(glow);
    layers.push(glow);
    const pen = config.ambient ? glow.getContext('2d') : null;
    let glowTimer: ReturnType<typeof setInterval> | undefined, bars = false, fresh = true;
    const draw = () => {
      if (!pen || !bars || video.readyState < 2 || document.hidden) return;
      pen.globalAlpha = fresh ? 1 : 0.5; // half of what was there, so that cuts fade
      fresh = false;
      try { pen.drawImage(video, 0, 0, glow.width, glow.height); } catch { /* not every stream can be copied */ }
    };
    const light = () => {
      const { videoWidth: vw, videoHeight: vh, fit: how, powerSave, wantsPlay, status, pip: away } = player.getState();
      const was = bars;
      bars = !!pen && !powerSave && !away && status === 'ready' && how === 'contain' && vw > 0 && vh > 0 && Math.abs((root.clientWidth / Math.max(1, root.clientHeight)) / (vw / vh) - 1) > 0.02;
      root.classList.toggle('ambient', bars);
      glow.hidden = !bars;
      clearInterval(glowTimer);
      if (!bars) return;
      if (!was) fresh = true;
      draw();
      if (wantsPlay) glowTimer = setInterval(draw, 1000);
    };
    video.addEventListener('seeked', () => { fresh = true; draw(); }, { signal: view.signal });

    // ---- menu ----
    let openedBy: HTMLElement | null = null;
    function renderMenu() {
      if (!page) return;
      const at = page, focused = (menu.getRootNode() as ShadowRoot).activeElement?.getAttribute('data-id');
      const draw = (r: MenuRow): HTMLElement => {
        const id = r.id;
        switch (r.kind) {
          case 'tiles':
            return h('div', { class: 'tiles' }, ...r.tiles.map((x) => h('button', { class: 'tile', type: 'button', ...(x.on !== undefined && { role: 'switch', 'aria-checked': String(x.on) }), 'data-id': x.id, onclick: () => { x.run(); if (x.closes) closeMenu(); } }, icon(x.icon), h('span', {}, x.label))));
          case 'options': {
            const inline = r.options.length <= 3 && r.options.reduce((n, o) => n + o.label.length, 0) <= 18;
            return h('div', { class: inline ? 'item' : 'item stack', role: 'radiogroup', 'aria-label': r.label },
              h('span', { class: 'line' }, r.icon && h('span', { class: 'sign' }, icon(r.icon)), h('span', { class: 'grow' }, r.label)),
              h('span', { class: inline ? 'parts' : 'chips' }, ...r.options.map((o, i) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(o.selected), 'aria-label': `${r.label}: ${o.label}`, 'data-id': `${id}:${i}`, onclick: () => r.pick(i) }, o.label))));
          }
          case 'link':
            return h('button', { class: 'item', type: 'button', 'data-id': id, onclick: () => openMenu(r.page) },
              r.icon && h('span', { class: 'sign' }, icon(r.icon)), h('span', { class: 'grow' }, r.label), h('span', { class: 'val' }, r.value), icon('chevron'));
          case 'choice': {
            const main = h('button', { class: r.picture !== undefined ? 'item episode' : r.detail && r.label.length > 24 ? 'item tall' : 'item', type: 'button', role: 'menuitemradio', 'aria-checked': String(r.selected), 'data-id': id, onclick: () => { r.select(); if (r.closes) closeMenu(); else if (r.page) openMenu(r.page); } },
              r.picture !== undefined && h('span', { class: 'pic' }, icon(r.blank ?? 'file'), !!r.picture && h('img', { src: r.picture, alt: '', loading: 'lazy' })),
              r.icon && h('span', { class: 'mark' }, icon(r.icon), !!r.badge && h('span', { class: 'shape' }, r.badge)),
              h('span', { class: 'grow' }, r.label, (r.picture !== undefined || r.label.length > 24) && !!r.detail && h('small', {}, r.detail)), r.picture === undefined && r.label.length <= 24 && r.detail && h('small', {}, r.detail),
              h('span', { class: 'tick2' }, r.busy ? h('span', { class: 'busy2' }) : r.selected && icon(r.picture === undefined ? 'check' : 'play')));
            return r.extras ? h('div', { class: 'both' }, main, ...r.extras.map((x) => h('button', { class: 'round', type: 'button', 'aria-label': `${x.label}: ${r.label}`, title: x.label, 'data-id': `${id}:${x.icon}`, onclick: () => x.run() }, icon(x.icon)))) : main;
          }
          case 'toggle':
            return h('button', { class: 'item', type: 'button', role: 'switch', 'aria-checked': String(r.on), 'data-id': id, onclick: () => r.toggle() },
              r.icon && h('span', { class: 'sign' }, icon(r.icon)), h('span', { class: 'grow' }, r.label), h('span', { class: 'switch' }));
          case 'action':
            return h('button', { class: 'item', type: 'button', 'data-id': id, onclick: () => { r.run(); if (r.closes) closeMenu(); } },
              r.icon && h('span', { class: 'sign act' }, icon(r.icon)), h('span', { class: 'grow' }, r.label), r.value && h('span', { class: 'val' }, r.value));
          case 'heading':
            return h('h3', { class: 'part' }, r.text);
          case 'sample':
            return h('p', { class: 'sample', 'aria-hidden': 'true' }, h('span', {}, r.text));
          case 'colours':
            return h('div', { class: 'item colours', role: 'radiogroup', 'aria-label': r.label }, h('span', { class: 'grow' }, r.label), h('span', { class: 'dots' }, ...r.colours.map((x) =>
              h('button', { class: 'colour', type: 'button', role: 'radio', 'aria-checked': String(x.selected), 'aria-label': `${r.label}: ${x.name}`, title: x.name, 'data-id': `${id}:${x.value}`, style: `--c:${x.value}`, onclick: () => r.pick(x.value) }))));
          case 'fact':
            return h('div', { class: 'item fact' }, h('span', { class: 'val' }, r.label), h('span', { class: 'grow' }, r.value));
          case 'note':
            return h('p', { class: 'note', role: 'status' }, r.text);
          case 'input': {
            const field = h('input', { type: 'text', 'aria-label': r.label, placeholder: r.label, 'data-id': id, autocomplete: 'off', spellcheck: 'false' });
            field.value = r.value;
            const form = h('form', { class: 'ask' }, field, h('button', { type: 'submit', 'data-id': `${id}!` }, r.button));
            form.addEventListener('submit', (e) => { e.preventDefault(); if (field.value.trim() || r.empty) r.submit(field.value.trim()); });
            return form;
          }
          case 'stepper':
            return h('div', { class: 'item' }, r.icon && h('span', { class: 'sign' }, icon(r.icon)), h('span', { class: 'grow' }, r.label),
              h('button', { class: 'round', type: 'button', 'aria-label': `${r.label} −`, 'data-id': `${id}-`, onclick: () => r.decrease() }, icon('minus')),
              h('span', { class: 'stepv' }, r.value),
              h('button', { class: 'round', type: 'button', 'aria-label': `${r.label} +`, 'data-id': `${id}+`, onclick: () => r.increase() }, icon('plus')));
        }
      };
      // Rows that belong together share a card. Thousands of episodes do without.
      const all = menuRows(player, at), rows: HTMLElement[] = [];
      let card: HTMLElement | null = null;
      for (const r of all) {
        if (at === 'episodes' || r.kind === 'heading' || r.kind === 'note' || r.kind === 'sample' || r.kind === 'tiles') { card = null; rows.push(draw(r)); continue; }
        if (!card) rows.push((card = h('div', { class: 'card' })));
        card.append(draw(r));
      }
      const name = menuTitle(player, at);
      const head = at === opener ? h('div', { class: 'head' }, name)
        : h('button', { class: 'head', type: 'button', 'aria-label': l.backToMenu, onclick: () => openMenu(menuParent(at, opener)) }, icon('chevronLeft'), name);
      const top = menu.scrollTop;
      menu.setAttribute('aria-label', name);
      menu.replaceChildren(head, ...rows);
      menu.scrollTop = menu.dataset.page === at ? top : 0;
      menu.dataset.page = at;
      if (focused) menu.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    }
    function openMenu(p: MenuPage) {
      page = p;
      menu.hidden = false;
      player.hold('menu', true);
      if (p === 'subtitleSearch' && player.getState().subtitleSearch.status === 'idle') void player.searchSubtitles();
      renderMenu();
      (menu.querySelector<HTMLElement>('[aria-checked=true]') ?? menu.querySelector('button'))?.focus({ preventScroll: p !== 'episodes' });
    }
    function toggleMenu(p: MenuPage, from: HTMLElement) {
      if (page) return closeMenu();
      opener = p;
      openedBy = from;
      openMenu(p);
    }
    function closeMenu() {
      if (!page) return;
      page = null;
      menu.hidden = true;
      openedBy?.focus({ preventScroll: true });
      player.hold('menu', false);
    }
    menu.addEventListener('click', (e) => e.stopPropagation());

    // ---- fullscreen ----
    async function toggleFullscreen() {
      const v = video as AppleVideo;
      try {
        if (document.fullscreenElement) return void (await document.exitFullscreen());
        if (!host.requestFullscreen) return v.webkitEnterFullscreen?.(); // iPhone: only the system player can go full screen
        await host.requestFullscreen({ navigationUI: 'hide' });
        const { videoWidth, videoHeight } = player.getState();
        if (root.classList.contains('touch') && videoWidth > videoHeight)
          await (screen.orientation as ScreenOrientation & { lock?(o: string): Promise<void> }).lock?.('landscape');
      } catch { /* refused by the browser or unsupported; stay as we are */ }
    }
    document.addEventListener('fullscreenchange', () => player.setFullscreen(document.fullscreenElement === host), { signal: view.signal });

    // ---- pointer ----
    let toastTimer: ReturnType<typeof setTimeout>;
    const say = (text: string, where: 'left' | 'right' | 'mid', ms = 550) => {
      toast.className = `toast on ${where}`;
      toast.textContent = text;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('on'), ms);
    };
    // Swipes belong to the page while the player is only a part of it.
    const fills = () => root.classList.toggle('fills', !!document.fullscreenElement || host.clientHeight >= innerHeight * 0.9);
    const sizes = new ResizeObserver(() => { fills(); light(); });
    sizes.observe(host);
    let swipe: { x: number; y: number; id: number; from: number; side: 'left' | 'right'; on: boolean } | null = null, swiped = false;
    surface.addEventListener('pointerdown', (e) => {
      swiped = false;
      const r = root.getBoundingClientRect(), y = (e.clientY - r.top) / r.height, side = e.clientX - r.left < r.width / 2 ? 'left' : 'right';
      const allowed = side === 'left' ? canDim && config.gestures.brightness : canVolume && config.gestures.volume;
      // The edges are where phones pull down their own panels.
      if (e.pointerType === 'mouse' || !allowed || !root.classList.contains('fills') || y < 0.08 || y > 0.94) return;
      const s = player.getState();
      swipe = { x: e.clientX, y: e.clientY, id: e.pointerId, from: side === 'left' ? s.brightness : s.muted ? 0 : s.volume, side, on: false };
    });
    surface.addEventListener('pointermove', (e) => {
      if (!swipe || e.pointerId !== swipe.id || boosting) return;
      const dx = e.clientX - swipe.x, dy = swipe.y - e.clientY;
      if (!swipe.on) {
        if (Math.abs(dx) > 14) swipe = null;
        if (!swipe || Math.abs(dy) < 14) return;
        swipe.on = swiped = true;
        swipe.y = e.clientY;
        clearTimeout(holdTimer);
        surface.setPointerCapture(e.pointerId);
        root.classList.add(`swipe-${swipe.side}`);
        return;
      }
      const v = clamp(swipe.from + dy / (root.clientHeight * 0.7), 0, 1);
      if (swipe.side === 'left') player.setBrightness(v); else player.setVolume(v);
    });
    const endSwipe = () => { swipe = null; root.classList.remove('swipe-left', 'swipe-right'); };
    for (const e of ['pointerup', 'pointercancel']) surface.addEventListener(e, endSwipe);
    subs.push(player.on('notice', (text) => { say(text, 'mid', Math.max(2200, text.length * 65)); }));

    let lastTap = 0, taps = 0, holdTimer: ReturnType<typeof setTimeout>, boosting = false;
    root.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { root.classList.remove('touch'); player.poke(); } }, { signal: view.signal });
    root.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') player.hideControls(); }, { signal: view.signal });
    root.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') root.classList.add('touch'); }, { signal: view.signal });
    const endBoost = () => {
      clearTimeout(holdTimer);
      if (!boosting) return;
      player.boost(null);
      toast.classList.remove('on');
      setTimeout(() => { boosting = false; }); // after the click that follows
    };
    surface.addEventListener('pointerdown', (e) => {
      const rate = config.gestures.longPressRate;
      if (e.button || !rate || player.getState().paused) return;
      holdTimer = setTimeout(() => {
        boosting = true;
        player.boost(rate);
        say(`${rate}×`, 'mid');
        clearTimeout(toastTimer);
      }, 450);
    });
    for (const e of ['pointerup', 'pointercancel', 'pointerleave']) surface.addEventListener(e, endBoost);
    surface.addEventListener('contextmenu', (e) => { if (root.classList.contains('touch')) e.preventDefault(); });
    surface.addEventListener('click', (e) => {
      if (boosting || swiped) return;
      root.focus({ preventScroll: true });
      if (page) return closeMenu();
      if (!root.classList.contains('touch')) return player.toggle();
      const r = root.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, now = e.timeStamp;
      const quick = now - lastTap < 320;
      lastTap = now;
      if (config.gestures.doubleTapSeek && quick && (x < 0.38 || x > 0.62)) {
        const dir = x < 0.5 ? -1 : 1, step = stepOf(config, dir);
        taps++;
        player.seekBy(dir * step);
        say(`${dir < 0 ? '−' : '+'}${taps * step} s`, dir < 0 ? 'left' : 'right');
        return;
      }
      taps = 0;
      if (player.getState().controlsVisible) player.hideControls(); else player.poke();
    });
    surface.addEventListener('dblclick', () => { if (!root.classList.contains('touch') && c.fullscreen) void toggleFullscreen(); });

    // ---- keyboard ----
    root.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' && page) { e.stopPropagation(); e.preventDefault(); return closeMenu(); }
      const target = e.composedPath()[0] as HTMLElement;
      const inMenu = menu.contains(target);
      if (inMenu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const all = [...menu.querySelectorAll('button')];
        all[(all.indexOf(target as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
        return e.preventDefault();
      }
      player.poke();
      if (!config.keyboard || inMenu || target.getAttribute('role') === 'slider' && /^Arrow(Up|Down)$/.test(e.key)) return;
      const onButton = target.tagName === 'BUTTON', onRange = target === volume;
      const s = player.getState();
      const nudge = (d: number) => { player.seekBy(d); say(`${d < 0 ? '−' : '+'}${Math.abs(d)} s`, d < 0 ? 'left' : 'right'); };
      const loud = (d: number) => { player.setVolume(s.volume + d); say(`${Math.round(player.getState().volume * 100)}%`, 'mid'); };
      const speed = (d: number) => {
        const r = config.rates[config.rates.indexOf(s.rate) + d];
        if (r) { player.setRate(r); say(`${r}×`, 'mid'); }
      };
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (/^[0-9]$/.test(key)) { if (!s.isLive) player.seek((s.duration * Number(key)) / 10); return e.preventDefault(); }
      const actions: Record<string, (() => void) | false> = {
        ' ': !onButton && (() => player.toggle()), k: () => player.toggle(), j: () => nudge(-stepOf(config, -1)), l: () => nudge(stepOf(config, 1)),
        ArrowLeft: !onRange && (() => nudge(-stepOf(config, -1))), ArrowRight: !onRange && (() => nudge(stepOf(config, 1))),
        ArrowUp: !onRange && (() => loud(0.1)), ArrowDown: !onRange && (() => loud(-0.1)),
        m: () => player.toggleMute(), b: c.bookmarks && (() => player.addBookmark()), f: c.fullscreen && (() => void toggleFullscreen()),
        c: () => player.setTextTrack(s.textTrackId ? null : s.textTracks[0]?.id ?? null),
        '<': () => speed(-1), '>': () => speed(1), n: () => player.next(), p: () => player.previous(),
      };
      const act = actions[key];
      if (act) { act(); e.preventDefault(); }
    }, { signal: view.signal });
    // Keep the controls up for people tabbing through them.
    root.addEventListener('focusin', () => player.poke(), { signal: view.signal });

    // ---- state to screen ----
    root.classList.toggle('touch', matchMedia('(hover: none)').matches);
    select((s) => s.controlsVisible, (v) => root.classList.toggle('idle', !v));
    select((s) => s.fit, (f) => {
      setButton(fit, fitIcon(f), `${l.fit}: ${l.fits[f]}`);
      const badge = fitBadge(f);
      if (badge) fit.append(h('span', { class: 'shape' }, badge));
      fit.setAttribute('aria-pressed', String(f !== 'contain'));
    });
    select((s) => [s.fit, s.videoWidth, s.videoHeight], () => {
      const { fit: f, videoWidth: vw, videoHeight: vh } = player.getState(), shape = f.includes(':'), own = f === 'original' && vw > 0;
      root.classList.toggle('cover', f === 'cover');
      root.classList.toggle('stretch', f === 'fill');
      root.classList.toggle('shaped', shape);
      root.classList.toggle('own', own);
      if (shape) root.style.setProperty('--shape', String(Number(f.split(':')[0]) / Number(f.split(':')[1])));
      if (own) { root.style.setProperty('--own-w', `${vw / devicePixelRatio}px`); root.style.setProperty('--own-h', `${vh / devicePixelRatio}px`); }
    });
    select((s) => s.cast, (now) => {
      cast.hidden = !offersCast(player);
      const text = now.status === 'on' ? l.castingHere : l.cast;
      cast.setAttribute('aria-label', text); cast.title = text;
      cast.setAttribute('aria-pressed', String(now.status !== 'off'));
    });
    select((s) => (s.controlsVisible ? [s.sleep, player.sleepLeft] : null), (now) => {
      if (!now) return;
      const n = player.sleepLeft, text = n === null ? l.sleep : `${l.sleep}, ${fill(l.sleepLeft, n)}`;
      left.textContent = n === null ? '' : `${n}m`;
      sleep.setAttribute('aria-label', text); sleep.title = text;
      sleep.setAttribute('aria-pressed', String(player.getState().sleep !== null));
    });
    select((s) => [s.wantsPlay, s.ended, s.started], ([on, ended, started]) => {
      const [name, label]: [IconName, string] = ended ? ['replay', l.replay] : on ? ['pause', l.pause] : ['play', l.play];
      setButton(play, name, label);
      setButton(big, name, label);
      root.classList.toggle('started', started);
      root.classList.toggle('ended', ended);
    });
    select((s) => s.status === 'loading' ? s.wantsPlay : s.status === 'ready' && s.waiting, (busy) => {
      spin.hidden = !busy;
      root.classList.toggle('busy', busy);
    });
    select((s) => s.status, (status) => {
      center.hidden = status === 'idle' || status === 'error';
      seek.setAttribute('aria-disabled', String(status !== 'ready'));
      chrome.hidden = status === 'idle' || status === 'error';
      if (chrome.hidden) closeMenu();
    });
    select((s) => s.error, (e) => {
      error.hidden = !e;
      if (e) errorText.textContent = l.errors[e.code];
    });
    select((s) => s.item, (item) => {
      title.textContent = item?.title ?? '';
      sub.textContent = item?.subtitle ?? '';
      if (item?.poster) poster.src = item.poster;
      ticks.replaceChildren();
      closePeek();
      thumbs = [];
      const src = item?.thumbnails;
      if (src) fetch(src).then((r) => (r.ok ? r.text() : '')).then((text) => {
        if (player.getState().item === item) thumbs = parseThumbnails(text, new URL(src, location.href).href);
      }).catch(() => {});
    });
    select((s) => !!s.item?.poster && !s.started, (show) => { poster.hidden = !show; });
    select((s) => [s.item, s.duration], () => {
      const { item, duration } = player.getState();
      ticks.replaceChildren(...(item?.chapters ?? []).filter((ch) => ch.start > 0 && ch.start < duration)
        .map((ch) => h('div', { class: 'tick', style: `left:${(ch.start / duration) * 100}%` })));
    });
    select((s) => [s.bookmarks, s.duration], () => {
      const { bookmarks: marks, duration } = player.getState();
      pins.replaceChildren(...(duration > 0 ? marks : []).map((b) => h('div', { class: 'pin', style: `left:${clamp(b.time / duration, 0, 1) * 100}%` })));
    });
    select((s) => [s.part, s.partRate, s.duration, s.clipping], () => {
      const { part, duration } = player.getState(), note = partNote(player), at = (t: number) => `${clamp(t / duration, 0, 1) * 100}%`;
      partMark.hidden = !part || !(duration > 0);
      partBar.hidden = !note;
      if (!part || !note) return;
      const { start, end } = part, whole = start !== null && end !== null;
      partMark.classList.toggle('whole', whole);
      partMark.style.left = at(start ?? end ?? 0);
      partMark.style.width = whole ? at(end - start) : '';
      const press = (label: string, run: () => void, ...inside: (string | Element)[]) => { const b = h('button', { type: 'button', 'aria-label': label }, ...inside); b.addEventListener('click', (e) => { e.stopPropagation(); run(); }); return b; };
      partBar.replaceChildren(...[icon('repeat'), h('span', {}, note.text), note.next && press(note.next.label, note.next.run, note.next.label), note.share && press(note.share.label, note.share.run, icon('share')), press(note.stop.label, note.stop.run, icon('close'))].filter((x) => x !== null));
    });
    select((s) => s.item, () => { hidden.hidden = !player.incognito; });
    select((s) => s.isLive, (live) => { bookmarks.hidden = live; });
    select((s) => s.rate, (r) => { speeds.setAttribute('aria-pressed', String(r !== 1)); });
    // Nothing below runs while the controls are hidden, so plain playback causes no DOM work at all.
    select((s) => (s.controlsVisible ? [s.currentTime, s.duration, s.bufferedEnd, s.isLive] : null), () => {
      const { currentTime, duration, bufferedEnd, isLive, controlsVisible } = player.getState();
      if (!controlsVisible) return;
      buffered.style.transform = `scaleX(${duration > 0 ? clamp(bufferedEnd / duration, 0, 1) : 0})`;
      if (dragTo !== null) return;
      paint(currentTime, duration);
      paintTime(currentTime, duration, isLive);
      seek.setAttribute('aria-valuemax', String(Math.round(duration)));
      seek.setAttribute('aria-valuenow', String(Math.round(currentTime)));
      seek.setAttribute('aria-valuetext', `${formatTime(currentTime)} / ${formatTime(duration)}`);
    });
    select((s) => [s.volume, s.muted], ([v, m]) => {
      const level = m ? 0 : (v as number);
      volume.value = String(level);
      volume.style.setProperty('--v', `${level * 100}%`);
      volRail.paint(level, level === 0 ? 'volumeOff' : 'volume');
      setButton(mute, level === 0 ? 'volumeOff' : 'volume', level === 0 ? l.unmute : l.mute);
    });
    select((s) => [s.cues, s.secondCues] as const, ([first, second]) => cues.replaceChildren(
      ...first.map((x) => h('div', {}, h('span', {}, x))), ...second.map((x) => h('div', { class: 'second' }, h('span', {}, x)))));
    select((s) => s.textScale, (x) => host.style.setProperty('--lp-cue-scale', String(x)));
    select((s) => [s.textTracks.length, s.textTrackId !== null], ([, on]) => {
      subtitles.hidden = !offersSubtitles(player);
      subtitles.setAttribute('aria-pressed', String(on));
    });
    select((s) => [s.videoWidth, s.videoHeight, s.fit, s.powerSave, s.wantsPlay, s.status, s.pip], light);
    select((s) => s.playlist.length, () => { episodes.hidden = !offersEpisodes(player); });
    select((s) => s.audioTracks.length, () => { audio.hidden = !offersAudio(player); });
    select((s) => s.shuffled, (x) => mix.setAttribute('aria-pressed', String(x)));
    select((s) => s.brightness, (b) => {
      dimRail.paint(b);
      shade.hidden = b >= 1;
      shade.style.opacity = String((1 - b) * 0.88);
    });
    select((s) => [s.playlist.length > 1, s.index, s.playlist.length], ([many]) => {
      prev.hidden = next.hidden = mix.hidden = !many;
      root.classList.toggle('many', !!many);
      prev.toggleAttribute('disabled', !player.hasPrevious);
      next.toggleAttribute('disabled', !player.hasNext);
    });
    select((s) => s.marker, () => {
      const action = markerAction(player);
      skip.hidden = !action;
      if (action) skip.textContent = action.label;
    });
    select((s) => s.fullscreen, (f) => setButton(full, f ? 'exitFullscreen' : 'fullscreen', f ? l.exitFullscreen : l.fullscreen));
    select((s) => s.pip, (p) => pip.setAttribute('aria-pressed', String(p)));
    select((s) => s.customControls, (list) => {
      const make = (slot: 'top' | 'bottom') => list.filter((x) => (x.slot ?? 'bottom') === slot).map((x) => {
        const b = button('btn', x.label, svg(x.icon), () => x.onPress(player));
        if (x.active !== undefined) b.setAttribute('aria-pressed', String(x.active));
        return b;
      });
      customTop.replaceChildren(...make('top'));
      customBottom.replaceChildren(...make('bottom'));
    });
    let menuKey: unknown = null;
    subs.push(player.subscribe((s) => {
      if (!page) return;
      const key = menuState(s);
      if (shallowEqual(key, menuKey)) return;
      menuKey = key;
      renderMenu();
    }));

    if (page) {
      menu.hidden = false;
      renderMenu();
      root.focus({ preventScroll: true }); // what had it is gone, and Escape should still close the menu
    }

    return () => {
      if (page && !root.isConnected) player.hold('menu', false);
      player.hold('left', false);
      player.hold('right', false);
      sizes.disconnect();
      clearInterval(glowTimer);
      endSwipe();
      player.hold('drag', false);
      endBoost();
      clearTimeout(toastTimer);
      subs.forEach((f) => f());
      view.abort();
      layers.forEach((n) => n.remove());
    };
  }
}
