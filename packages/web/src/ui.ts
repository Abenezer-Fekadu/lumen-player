import {
  clamp, fill, formatTime, icons, markerAction, menuRows, menuTitle, parseThumbnails, shallowEqual,
  type IconName, type MenuPage, type Player, type Thumbnail,
} from '@lumen-player/core';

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
  let teardown = build();
  const off = player.on('configchange', () => { teardown(); teardown = build(); });
  return () => { off(); teardown(); };

  function build(): () => void {
    const view = new AbortController();
    const subs: (() => void)[] = [];
    const select = <T,>(s: (st: ReturnType<Player['getState']>) => T, fn: (v: T) => void) => subs.push(player.select(s, fn));
    const { config, labels: l } = player;
    const c = config.controls, t = config.theme, step = config.seekStep;

    const vars: Record<string, string> = {
      '--lp-accent': t.accent, '--lp-on-accent': t.onAccent, '--lp-fg': t.foreground, '--lp-surface': t.surface, '--lp-backdrop': t.backdrop,
      '--lp-radius': `${t.radius}px`, '--lp-scale': String(t.scale), '--lp-font': t.fontFamily ?? 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      '--lp-cue-color': config.subtitles.color, '--lp-cue-bg': config.subtitles.background,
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
    const settings = button('btn', l.settings, icon('settings'), () => toggleMenu('root', settings));
    const fit = button('btn fit', l.fill, icon('fit'), () => player.setFit(player.getState().fit === 'cover' ? 'contain' : 'cover'));
    const pip = button('btn', l.pip, icon('pip'), () => void Promise.resolve(player.setPip(!player.getState().pip)).catch(() => {}));
    const airplay = button('btn', l.airplay, icon('airplay'), () => (video as AppleVideo).webkitShowPlaybackTargetPicker?.());
    const full = button('btn', l.fullscreen, icon('fullscreen'), () => toggleFullscreen());
    airplay.hidden = true;
    if (c.airplay && 'webkitShowPlaybackTargetPicker' in video) {
      video.addEventListener('webkitplaybacktargetavailabilitychanged', (e) => {
        airplay.hidden = (e as Event & { availability?: string }).availability !== 'available';
      }, { signal: view.signal });
    }
    const customTop = h('div', { class: 'row' }), customBottom = h('div', { class: 'row' });

    // ---- timeline ----
    const buffered = h('div', { class: 'buffered' }), played = h('div', { class: 'played' }), knob = h('div', { class: 'knob' });
    const thumb = h('div', { class: 'thumb', hidden: true }), tipText = h('b'), tip = h('div', { class: 'tip' }, thumb, tipText);
    const ticks = h('div');
    const seek = h('div', { class: 'seek', role: 'slider', tabindex: 0, 'aria-label': l.seek, 'aria-valuemin': 0 },
      h('div', { class: 'track' }, buffered, played), ticks, knob, tip);
    let thumbs: Thumbnail[] = [];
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
      thumb.hidden = !cell;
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

    const surface = h('div', { class: 'surface', style: 'position:absolute;inset:0' });
    const chrome = h('div', { class: 'chrome' },
      h('div', { class: 'top' }, h('div', { class: 'titles' }, c.title && title, c.title && sub), customTop),
      h('div', { class: 'bar' }, seek,
        h('div', { class: 'row' }, c.playlist && prev, play, c.playlist && next, c.seekButtons && stepButton('btn', -1), c.seekButtons && stepButton('btn', 1),
          c.volume && player.engine.features.volume && vol, c.time && time, h('div', { class: 'spacer' }),
          customBottom, c.subtitles && subtitles, c.settings && settings, c.fit && fit, c.pip && player.engine.features.pip && pip, c.airplay && airplay, c.fullscreen && full)));
    const center = h('div', { class: 'center' }, c.seekButtons && stepButton('', -1), big, c.seekButtons && stepButton('', 1));
    const layers = [poster, cues, surface, chrome, center, spin, skip, toast, menu, error];
    root.append(...layers);

    // ---- menu ----
    let page: MenuPage | null = null, opener: MenuPage = 'root', openedBy: HTMLElement | null = null;
    function renderMenu() {
      if (!page) return;
      const at = page, focused = (menu.getRootNode() as ShadowRoot).activeElement?.getAttribute('data-id');
      const rows = menuRows(player, at).map((r) => {
        const id = r.id;
        switch (r.kind) {
          case 'link':
            return h('button', { class: 'item', type: 'button', 'data-id': id, onclick: () => openMenu(r.page) },
              h('span', { class: 'grow' }, r.label), h('span', { class: 'val' }, r.value), icon('chevron'));
          case 'choice':
            return h('button', { class: 'item', type: 'button', role: 'menuitemradio', 'aria-checked': String(r.selected), 'data-id': id, onclick: () => r.select() },
              h('span', { class: 'tick2' }, r.selected && icon('check')), h('span', { class: 'grow' }, r.label), r.detail && h('small', {}, r.detail));
          case 'toggle':
            return h('button', { class: 'item', type: 'button', role: 'switch', 'aria-checked': String(r.on), 'data-id': id, onclick: () => r.toggle() },
              h('span', { class: 'grow' }, r.label), h('span', { class: 'switch' }));
          case 'stepper':
            return h('div', { class: 'item' }, h('span', { class: 'grow' }, r.label),
              h('button', { class: 'round', type: 'button', 'aria-label': `${r.label} −`, 'data-id': `${id}-`, onclick: () => r.decrease() }, icon('minus')),
              h('span', { class: 'stepv' }, r.value),
              h('button', { class: 'round', type: 'button', 'aria-label': `${r.label} +`, 'data-id': `${id}+`, onclick: () => r.increase() }, icon('plus')));
        }
      });
      const name = menuTitle(player, at);
      const head = at === opener ? h('div', { class: 'head' }, name)
        : h('button', { class: 'head', type: 'button', 'aria-label': l.backToMenu, onclick: () => openMenu(opener) }, icon('chevronLeft'), name);
      menu.setAttribute('aria-label', name);
      menu.replaceChildren(head, ...rows);
      if (focused) menu.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    }
    function openMenu(p: MenuPage) {
      page = p;
      menu.hidden = false;
      player.hold('menu', true);
      renderMenu();
      (menu.querySelector<HTMLElement>('[aria-checked=true]') ?? menu.querySelector('button'))?.focus({ preventScroll: true });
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
    const say = (text: string, where: 'left' | 'right' | 'mid') => {
      toast.className = `toast on ${where}`;
      toast.textContent = text;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('on'), 550);
    };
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
      if (boosting) return;
      root.focus({ preventScroll: true });
      if (page) return closeMenu();
      if (!root.classList.contains('touch')) return player.toggle();
      const r = root.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, now = e.timeStamp;
      const quick = now - lastTap < 320;
      lastTap = now;
      if (config.gestures.doubleTapSeek && quick && (x < 0.38 || x > 0.62)) {
        const dir = x < 0.5 ? -1 : 1;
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
      if (!config.keyboard || inMenu) return;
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
        ' ': !onButton && (() => player.toggle()), k: () => player.toggle(), j: () => nudge(-step), l: () => nudge(step),
        ArrowLeft: !onRange && (() => nudge(-step)), ArrowRight: !onRange && (() => nudge(step)),
        ArrowUp: !onRange && (() => loud(0.1)), ArrowDown: !onRange && (() => loud(-0.1)),
        m: () => player.toggleMute(), f: c.fullscreen && (() => void toggleFullscreen()),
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
      root.classList.toggle('cover', f === 'cover');
      setButton(fit, 'fit', f === 'cover' ? l.fitScreen : l.fill);
      fit.setAttribute('aria-pressed', String(f === 'cover'));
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
      setButton(mute, level === 0 ? 'volumeOff' : 'volume', level === 0 ? l.unmute : l.mute);
    });
    select((s) => s.cues, (lines) => cues.replaceChildren(...lines.map((x) => h('div', {}, h('span', {}, x)))));
    select((s) => s.textScale, (x) => host.style.setProperty('--lp-cue-scale', String(x)));
    select((s) => [s.textTracks.length > 0, s.textTrackId !== null], ([any, on]) => {
      subtitles.hidden = !any;
      subtitles.setAttribute('aria-pressed', String(on));
    });
    select((s) => [s.playlist.length > 1, s.index, s.playlist.length], ([many]) => {
      prev.hidden = next.hidden = !many;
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
      const key = [s.qualities, s.qualityId, s.activeHeight, s.rate, s.audioTracks, s.audioTrackId, s.textTracks, s.textTrackId, s.textOffset, s.textScale, s.powerSave];
      if (shallowEqual(key, menuKey)) return;
      menuKey = key;
      renderMenu();
    }));

    return () => {
      // A theme change while a menu is open must not leave the controls held.
      page = null;
      player.hold('menu', false);
      player.hold('drag', false);
      endBoost();
      clearTimeout(toastTimer);
      subs.forEach((f) => f());
      view.abort();
      layers.forEach((n) => n.remove());
    };
  }
}
