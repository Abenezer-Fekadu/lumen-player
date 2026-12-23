import { Player, defaultConfig, mergeConfig, type MediaItem, type PlayerOptions } from '@lumen-player/core';
import { HtmlEngine } from './engine';
import { localStorageAdapter, mediaSession, watchBattery, watchPage } from './platform';
import { css } from './styles';
import { mountUi } from './ui';

export * from '@lumen-player/core';
export { HtmlEngine } from './engine';
export { belongs, browserFiles, isAudio, isSubtitle, isVideo, localStorageAdapter, openFiles, readSubtitle } from './platform';

export type WebPlayerOptions = PlayerOptions & {
  /** Set false to use the player without the built-in interface and draw your own. */
  ui?: boolean;
};

// Importing on a server must not fail; the element only exists in browsers.
const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * `<lumen-player src="…" poster="…" video-title="…" autoplay muted loop>`
 * Set `options` before inserting it, or call `element.player.configure()` at any time.
 */
export class LumenPlayerElement extends Base {
  static observedAttributes = ['src'];
  options: WebPlayerOptions = {};
  private _player: Player | null = null;
  private cleanups: (() => void)[] = [];

  /** Available once the element is in the page. */
  get player(): Player {
    if (!this._player) throw new Error('<lumen-player> must be in the document before its player is used');
    return this._player;
  }

  connectedCallback() {
    if (this._player) return; // moved within the page
    const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = css;
    const video = document.createElement('video');
    video.playsInline = true;
    video.preload = 'metadata';
    video.setAttribute('x-webkit-airplay', 'allow');
    const frame = document.createElement('div');
    frame.className = 'root';
    frame.tabIndex = -1;
    frame.append(video);
    root.replaceChildren(style, frame);

    const { ui = true, ...options } = this.options;
    const flags: PlayerOptions = {};
    for (const name of ['autoplay', 'muted', 'loop'] as const) if (this.hasAttribute(name)) flags[name] = true;
    const config = mergeConfig(mergeConfig(defaultConfig, { storage: localStorageAdapter, ...options }), flags);
    const player = (this._player = new Player(new HtmlEngine(video), config));
    if (ui) this.cleanups.push(mountUi(player, this, frame, video));
    this.cleanups.push(mediaSession(player), watchBattery(player), watchPage(player));
    const src = this.getAttribute('src');
    if (src) this.loadAttributes(src);
  }

  /** Puts keyboard focus on the player so its shortcuts work. */
  focus(options?: FocusOptions) { this.shadowRoot?.querySelector<HTMLElement>('.root')?.focus(options); }

  disconnectedCallback() {
    // Frameworks move elements by removing and re-adding them; only stop if it stays out.
    queueMicrotask(() => { if (!this.isConnected) this.destroy(); });
  }

  attributeChangedCallback(_name: string, old: string | null, value: string | null) {
    if (!this._player || old === value) return;
    if (value) this.loadAttributes(value); else this._player.unload();
  }

  private loadAttributes(src: string) {
    const item: MediaItem = {
      src, title: this.getAttribute('video-title') ?? undefined, poster: this.getAttribute('poster') ?? undefined,
    };
    void this.player.load(item);
  }

  destroy() {
    this._player?.destroy();
    this.cleanups.forEach((f) => f());
    this.cleanups = [];
    this._player = null;
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('lumen-player')) customElements.define('lumen-player', LumenPlayerElement);

/** Creates a player inside `target` and returns it. Remove with `player.destroy()`. */
export function createPlayer(target: Element | string, options: WebPlayerOptions = {}): Player {
  const parent = typeof target === 'string' ? document.querySelector(target) : target;
  if (!parent) throw new Error(`No element matches "${target}"`);
  const el = new LumenPlayerElement();
  el.options = options;
  parent.append(el);
  const { player } = el;
  player.on('destroy', () => el.remove());
  return player;
}

declare global {
  interface HTMLElementTagNameMap { 'lumen-player': LumenPlayerElement }
}
