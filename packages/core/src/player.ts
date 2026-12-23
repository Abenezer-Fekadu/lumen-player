import { defaultConfig, mergeConfig, type Labels, type PlayerConfig, type PlayerOptions } from './config';
import { cuesAt, parseCues, type Cue } from './subtitles';
import type {
  CustomControl, EngineSink, EngineState, ExternalTextTrack, MediaEngine, MediaItem, PlayerError, PlayerEvents, PlayerState,
} from './types';
import { clamp, detectType, hash, sameLanguage, shallowEqual } from './util';

export interface PluginContext {
  player: Player;
  /** Rewrite an item just before it loads: sign URLs, fetch subtitles, swap CDNs. */
  transformItem(fn: (item: MediaItem) => MediaItem | Promise<MediaItem>): void;
}
export interface PlayerPlugin {
  name: string;
  /** Return a function to clean up when the player is destroyed. */
  setup(ctx: PluginContext): void | (() => void);
}

export interface LoadOptions { index?: number; autoplay?: boolean; startTime?: number }

const PREFS = 'lumen:prefs';
const SAVE_EVERY = 5;

const emptyEngineState: EngineState = {
  ready: false, paused: true, waiting: false, currentTime: 0, duration: 0, bufferedEnd: 0, isLive: false,
  videoWidth: 0, videoHeight: 0, qualities: [], activeHeight: 0, audioTracks: [], audioTrackId: null,
  engineTextTracks: [], pip: false, engineCues: [],
};
const perItemState = {
  ...emptyEngineState, wantsPlay: false, started: false, ended: false, error: null, qualityId: null,
  textTracks: [], textTrackId: null, textOffset: 0, cues: [], marker: null,
} satisfies Partial<PlayerState>;

interface Prefs { volume?: number; muted?: boolean; rate?: number; text?: string; audio?: string; textScale?: number }

/** Platform-neutral player. Pair it with an engine and any interface you like. */
export class Player {
  private _config: PlayerConfig;
  private state: PlayerState;
  private listeners = new Set<(state: PlayerState, prev: PlayerState) => void>();
  private handlers = new Map<string, Set<(payload: never) => void>>();
  private transforms: ((item: MediaItem) => MediaItem | Promise<MediaItem>)[] = [];
  private cleanups: (() => void)[] = [];
  private loadToken = 0;
  private externalTracks: ExternalTextTrack[] = [];
  private externalCues: Cue[] | null = null;
  private cueTimer: ReturnType<typeof setTimeout> | undefined;
  private hideTimer: ReturnType<typeof setTimeout> | undefined;
  private holds = new Set<string>();
  private lastSaved = 0;
  private textDecided = false;
  private audioDecided = false;
  private prefs: Prefs = {};
  private prefsReady: Promise<void>;
  private destroyed = false;

  constructor(readonly engine: MediaEngine, options?: PlayerOptions) {
    const c = (this._config = mergeConfig(defaultConfig, options));
    this.state = {
      ...perItemState, status: 'idle', item: null, playlist: [], index: -1,
      volume: c.volume, muted: c.muted, rate: c.rate, fit: c.fit, textScale: c.subtitles.scale,
      fullscreen: false, controlsVisible: true, locked: false, deviceLowPower: false,
      powerSave: c.power.saver === 'on', customControls: [],
    };
    const sink: EngineSink = {
      update: (patch) => this.onEngineUpdate(patch),
      ended: () => this.onEnded(),
      error: (error) => this.fail(error),
    };
    engine.attach(sink, c);
    engine.setVolume(c.volume, c.muted);
    engine.setRate(c.rate);
    this.applyPower();
    this.prefsReady = this.restorePrefs();
    for (const plugin of c.plugins) this.use(plugin);
  }

  // ---- state -------------------------------------------------------------

  get config(): PlayerConfig { return this._config; }
  get labels(): Labels { return this._config.labels; }
  getState = (): PlayerState => this.state;

  subscribe = (fn: (state: PlayerState, prev: PlayerState) => void): (() => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  /** Calls `fn` now and whenever the selected value changes (compared shallowly). */
  select<T>(selector: (state: PlayerState) => T, fn: (value: T) => void): () => void {
    let last = selector(this.state);
    fn(last);
    return this.subscribe((state) => {
      const value = selector(state);
      if (shallowEqual(value, last)) return;
      last = value;
      fn(value);
    });
  }

  on<K extends keyof PlayerEvents>(event: K, fn: (payload: PlayerEvents[K]) => void): () => void {
    const set = this.handlers.get(event) ?? new Set();
    this.handlers.set(event, set.add(fn as (payload: never) => void));
    return () => void set.delete(fn as (payload: never) => void);
  }

  private emit<K extends keyof PlayerEvents>(event: K, payload: PlayerEvents[K]) {
    this.handlers.get(event)?.forEach((fn) => fn(payload as never));
  }

  private set(patch: Partial<PlayerState>) {
    const prev = this.state;
    const changed = (Object.keys(patch) as (keyof PlayerState)[]).some((k) => !Object.is(prev[k], patch[k]));
    if (!changed || this.destroyed) return;
    this.state = { ...prev, ...patch };
    this.listeners.forEach((fn) => fn(this.state, prev));
  }

  /** Change any option while running: theme, controls, labels, power, ... */
  configure(options: PlayerOptions) {
    const c = (this._config = mergeConfig(this._config, options));
    this.engine.configure?.(c);
    if (options.fit) this.set({ fit: c.fit });
    if (options.volume !== undefined || options.muted !== undefined) this.setVolume(c.volume, c.muted);
    if (options.rate !== undefined) this.setRate(c.rate);
    if (options.subtitles?.scale !== undefined) this.set({ textScale: c.subtitles.scale });
    this.applyPower();
    this.emit('configchange', c);
  }

  use(plugin: PlayerPlugin): this {
    const cleanup = plugin.setup({ player: this, transformItem: (fn) => void this.transforms.push(fn) });
    if (cleanup) this.cleanups.push(cleanup);
    return this;
  }

  /** Adds (or replaces, by id) a button that both interfaces draw. Returns a remover. */
  addControl(control: CustomControl): () => void {
    const others = this.state.customControls.filter((c) => c.id !== control.id);
    this.set({ customControls: [...others, control] });
    return () => this.set({ customControls: this.state.customControls.filter((c) => c.id !== control.id) });
  }

  // ---- loading -----------------------------------------------------------

  async load(input: string | MediaItem | MediaItem[], options: LoadOptions = {}): Promise<void> {
    const playlist = (Array.isArray(input) ? input : [input]).map((i) => (typeof i === 'string' ? { src: i } : i));
    if (!playlist.length) return this.unload();
    const index = clamp(options.index ?? 0, 0, playlist.length - 1);
    this.savePosition();
    const token = ++this.loadToken;
    this.resetItem();
    const listed = playlist[index];
    this.set({ ...perItemState, status: 'loading', playlist, index, item: listed, wantsPlay: options.autoplay ?? this._config.autoplay });
    this.poke();
    try {
      await this.prefsReady;
      let item = listed;
      for (const transform of this.transforms) item = await transform(item);
      const startTime = options.startTime ?? item.startTime ?? (await this.recallPosition(item));
      if (token !== this.loadToken) return;
      this.externalTracks = item.textTracks ?? [];
      this.set({ item, currentTime: startTime });
      this.syncTextTracks();
      this.emit('itemchange', item);
      await this.engine.load({ ...item, type: item.type ?? detectType(item.src) }, startTime);
      // Not awaited: a browser's play() stays pending until there is data, which may never come.
      if (token === this.loadToken && this.state.wantsPlay) void this.play();
    } catch (e) {
      if (token === this.loadToken) this.fail({ code: 'unknown', detail: String(e) });
    }
  }

  unload() {
    this.savePosition();
    this.loadToken++;
    this.resetItem();
    this.engine.unload();
    this.set({ ...perItemState, status: 'idle', item: null, playlist: [], index: -1, controlsVisible: true });
    this.emit('itemchange', null);
  }

  retry() {
    const { playlist, index, currentTime } = this.state;
    if (index >= 0) void this.load(playlist, { index, autoplay: true, startTime: currentTime });
  }

  goTo(index: number, autoplay = true) {
    const { playlist } = this.state;
    if (playlist[index]) void this.load(playlist, { index, autoplay });
  }
  get hasNext() { return this.state.index >= 0 && this.state.index < this.state.playlist.length - 1; }
  get hasPrevious() { return this.state.index > 0; }
  next() { if (this.hasNext) this.goTo(this.state.index + 1); }
  previous() { if (this.hasPrevious) this.goTo(this.state.index - 1); }

  private resetItem() {
    clearTimeout(this.cueTimer);
    this.externalTracks = [];
    this.externalCues = null;
    this.textDecided = this.audioDecided = false;
    this.lastSaved = 0;
  }

  // ---- playback ----------------------------------------------------------

  async play(): Promise<void> {
    const { status, ended } = this.state;
    if (status === 'idle' || status === 'error') return;
    if (ended) this.seek(0);
    this.set({ wantsPlay: true });
    this.poke();
    const token = this.loadToken;
    try {
      await this.engine.play();
    } catch (e) {
      // Browsers refuse to start with sound before the viewer interacts; show the play button instead.
      if (token === this.loadToken && (e as Error)?.name === 'NotAllowedError') this.set({ wantsPlay: false });
    }
  }
  pause() {
    this.set({ wantsPlay: false });
    this.engine.pause();
    this.poke();
  }
  toggle() { if (this.state.wantsPlay) this.pause(); else void this.play(); }

  seek(time: number) {
    const { duration, status } = this.state;
    if (status === 'idle' || status === 'error' || !Number.isFinite(time)) return;
    const to = clamp(time, 0, duration > 0 ? duration : Infinity);
    this.engine.seek(to);
    this.set({ currentTime: to, ended: false });
    this.refresh(to);
    this.emit('seek', to);
  }
  seekBy(delta: number) { this.seek(this.state.currentTime + delta); }

  setVolume(volume: number, muted = volume === 0) {
    volume = clamp(volume, 0, 1);
    this.engine.setVolume(volume, muted);
    this.set({ volume, muted });
    this.savePrefs({ volume, muted });
  }
  toggleMute() {
    const { volume, muted } = this.state;
    // Unmuting at zero would stay silent.
    this.setVolume(muted && volume === 0 ? 0.5 : volume, !muted);
  }
  setRate(rate: number) {
    this.engine.setRate(rate);
    this.set({ rate });
    this.savePrefs({ rate });
  }
  /** Temporary speed for press-and-hold; pass `null` to return to the chosen speed. */
  boost(rate: number | null) { this.engine.setRate(rate ?? this.state.rate); }

  setFit(fit: PlayerState['fit']) { this.set({ fit }); }
  setFullscreen(fullscreen: boolean) { this.set({ fullscreen }); }
  setPip(on: boolean) { return this.engine.setPip?.(on); }

  // ---- tracks ------------------------------------------------------------

  setQuality(id: string | null) {
    this.engine.setQuality(id);
    this.set({ qualityId: id });
  }

  setAudioTrack(id: string) {
    this.audioDecided = true;
    this.engine.setAudioTrack(id);
    this.set({ audioTrackId: id });
    this.savePrefs({ audio: this.state.audioTracks.find((t) => t.id === id)?.language });
  }

  setTextTrack(id: string | null) {
    this.savePrefs({ text: id ? this.state.textTracks.find((t) => t.id === id)?.language ?? '' : 'off' });
    void this.applyTextTrack(id);
  }

  addTextTrack(track: ExternalTextTrack, select = true) {
    this.externalTracks = [...this.externalTracks, track];
    if (select) this.textDecided = true;
    this.syncTextTracks();
    if (select) void this.applyTextTrack(`ext:${this.externalTracks.length - 1}`);
  }

  /** Positive values show subtitles later. */
  setTextOffset(seconds: number) {
    this.set({ textOffset: Math.round(seconds * 100) / 100 });
    this.refresh(this.state.currentTime);
  }
  setTextScale(scale: number) {
    const textScale = clamp(Math.round(scale * 100) / 100, 0.5, 2.5);
    this.set({ textScale });
    this.savePrefs({ textScale });
  }

  private async applyTextTrack(id: string | null) {
    this.textDecided = true;
    this.externalCues = null;
    clearTimeout(this.cueTimer);
    this.set({ textTrackId: id, cues: [] });
    this.engine.setTextTrack(id?.startsWith('eng:') ? id.slice(4) : null);
    if (!id?.startsWith('ext:')) return;
    const token = this.loadToken;
    const track = this.externalTracks[Number(id.slice(4))];
    try {
      const text = track?.content ?? (track?.src ? await fetchText(track.src) : '');
      if (token !== this.loadToken || this.state.textTrackId !== id) return;
      this.externalCues = parseCues(text);
      this.refresh(this.state.currentTime);
    } catch {
      // A missing subtitle file must not stop the film; just show that none is on.
      if (token === this.loadToken && this.state.textTrackId === id) this.set({ textTrackId: null });
    }
  }

  private syncTextTracks() {
    const textTracks = [
      ...this.externalTracks.map((t, i) => ({ id: `ext:${i}`, label: t.label, language: t.language })),
      ...this.state.engineTextTracks.map((t) => ({ ...t, id: `eng:${t.id}` })),
    ];
    this.set({ textTracks });
    if (this.textDecided || !textTracks.length) return;
    const wanted = this.prefs.text ?? this._config.preferredTextLanguage;
    if (wanted === 'off') return;
    const fallback = this.externalTracks.findIndex((t) => t.default);
    const pick = textTracks.find((t) => sameLanguage(t.language, wanted)) ?? textTracks[fallback];
    if (pick) void this.applyTextTrack(pick.id);
  }

  // ---- interface visibility ----------------------------------------------

  /** Call on any viewer activity: shows the controls and restarts the hide timer. */
  poke() {
    clearTimeout(this.hideTimer);
    if (!this.state.controlsVisible) {
      this.engine.setIdle?.(false);
      this.set({ controlsVisible: true });
    }
    this.hideTimer = setTimeout(() => this.hideControls(), this._config.hideDelay);
  }
  hideControls() {
    clearTimeout(this.hideTimer);
    const { wantsPlay, status, controlsVisible } = this.state;
    if (!controlsVisible || !wantsPlay || status !== 'ready' || this.holds.size) return;
    this.engine.setIdle?.(true);
    this.set({ controlsVisible: false });
  }
  /** Keeps the controls up while something (a menu, a drag) needs them. */
  hold(reason: string, on: boolean) {
    if (on === this.holds.has(reason)) return; // releasing what was never held must not wake the controls
    if (on) this.holds.add(reason); else this.holds.delete(reason);
    this.poke();
  }
  setLocked(locked: boolean) { this.set({ locked }); this.poke(); }

  // ---- power -------------------------------------------------------------

  /** Platform packages report the device's battery state here. */
  setDeviceLowPower(deviceLowPower: boolean) {
    this.set({ deviceLowPower });
    this.applyPower();
  }
  private applyPower() {
    const { saver, maxHeight, saverMaxHeight } = this._config.power;
    const powerSave = saver === 'on' || (saver === 'auto' && this.state.deviceLowPower);
    this.set({ powerSave });
    this.engine.setMaxHeight(powerSave ? Math.min(maxHeight ?? Infinity, saverMaxHeight) : maxHeight);
  }

  // ---- engine events -----------------------------------------------------

  private onEngineUpdate(patch: Partial<EngineState>) {
    if (this.destroyed || this.state.status === 'idle' || this.state.status === 'error') {
      if (patch.pip !== undefined) this.set({ pip: patch.pip });
      return;
    }
    const prev = this.state;
    const next: Partial<PlayerState> = { ...patch };
    if (patch.ready && prev.status === 'loading') {
      next.status = 'ready';
    }
    if (patch.paused !== undefined && patch.paused !== prev.paused) {
      if (!patch.paused) { next.started = true; next.ended = false; next.wantsPlay = true; }
      // Headphones unplugged, a phone call, media keys: follow what really happened.
      else if (prev.status === 'ready') next.wantsPlay = false;
    }
    if (patch.engineCues && prev.textTrackId?.startsWith('eng:')) next.cues = patch.engineCues;
    this.set(next);
    if (next.status === 'ready') this.poke();

    if (patch.engineTextTracks) this.syncTextTracks();
    if (patch.audioTracks) this.pickAudio();
    if (patch.currentTime !== undefined) {
      this.refresh(patch.currentTime);
      if (Math.abs(patch.currentTime - this.lastSaved) >= SAVE_EVERY && !this.state.paused) this.savePosition();
    }
    if (patch.paused !== undefined && patch.paused !== prev.paused) {
      this.emit(patch.paused ? 'pause' : 'play', undefined);
      if (patch.paused) { this.savePosition(); clearTimeout(this.cueTimer); this.poke(); }
      else this.refresh(this.state.currentTime);
    }
  }

  private pickAudio() {
    if (this.audioDecided) return;
    const wanted = this.prefs.audio ?? this._config.preferredAudioLanguage;
    const { audioTracks, audioTrackId } = this.state;
    const pick = audioTracks.find((t) => sameLanguage(t.language, wanted));
    if (!pick) return;
    this.audioDecided = true;
    if (pick.id === audioTrackId) return;
    this.engine.setAudioTrack(pick.id);
    this.set({ audioTrackId: pick.id });
  }

  private onEnded() {
    const { item } = this.state;
    if (!item) return;
    this.forgetPosition(item);
    this.emit('ended', item);
    if (this.state.item !== item) return; // a handler already moved on
    if (this._config.loop) {
      this.engine.seek(0);
      void this.play();
    } else if (this._config.autoNext && this.hasNext) {
      this.next();
    } else {
      this.set({ ended: true, wantsPlay: false });
      this.poke();
    }
  }

  private fail(error: PlayerError) {
    if (this.state.status === 'idle') return;
    clearTimeout(this.cueTimer);
    this.set({ status: 'error', error, waiting: false, wantsPlay: false, cues: [] });
    this.poke();
    this.emit('error', error);
  }

  /** Recomputes what depends on time, and wakes up exactly when the next subtitle changes. */
  private refresh(time: number) {
    const marker = this.state.item?.markers?.find((m) => time >= m.start && time < m.end) ?? null;
    if (marker !== this.state.marker) this.set({ marker });
    if (!this.externalCues) return;
    clearTimeout(this.cueTimer);
    const at = time - this.state.textOffset;
    const { lines, next } = cuesAt(this.externalCues, at + 0.02);
    if (!shallowEqual(lines, this.state.cues)) this.set({ cues: lines });
    if (next !== Infinity && !this.state.paused && !this.state.waiting) {
      this.cueTimer = setTimeout(() => this.refresh(next + this.state.textOffset), ((next - at) / this.state.rate) * 1000);
    }
  }

  // ---- memory ------------------------------------------------------------

  private positionKey = (item: MediaItem) => `lumen:pos:${item.id ?? hash(item.src)}`;

  private savePosition() {
    const { item, currentTime: time, duration, isLive, started, ended } = this.state;
    if (!item || !started || ended || isLive || !(duration > 0)) return;
    this.lastSaved = time;
    this.emit('progress', { item, time, duration });
    if (!this._config.remember.position) return;
    if (time < 10 || time > duration * 0.95) this.forgetPosition(item);
    else void this.store('set', this.positionKey(item), JSON.stringify([Math.floor(time), Math.floor(duration)]));
  }
  private forgetPosition(item: MediaItem) { void this.store('remove', this.positionKey(item)); }
  private async recallPosition(item: MediaItem): Promise<number> {
    if (!this._config.remember.position) return 0;
    const saved = Number((await this.readJson<number[]>(this.positionKey(item)))?.[0]);
    return Number.isFinite(saved) ? saved : 0;
  }

  private savePrefs(patch: Prefs) {
    if (!this._config.remember.preferences) return;
    this.prefs = { ...this.prefs, ...patch };
    void this.store('set', PREFS, JSON.stringify(this.prefs));
  }
  private async restorePrefs() {
    if (!this._config.remember.preferences || !this._config.storage) return;
    const saved = await this.readJson<Prefs>(PREFS);
    if (!saved || this.destroyed) return;
    this.prefs = { ...saved, ...this.prefs };
    const { volume, muted, rate, textScale } = this.prefs;
    const patch: Partial<PlayerState> = {};
    if (typeof volume === 'number') patch.volume = clamp(volume, 0, 1);
    // An app that asks for muted playback keeps it.
    if (typeof muted === 'boolean') patch.muted = muted || this._config.muted;
    if (typeof rate === 'number' && this._config.rates.includes(rate)) patch.rate = rate;
    if (typeof textScale === 'number') patch.textScale = clamp(textScale, 0.5, 2.5);
    this.set(patch);
    this.engine.setVolume(this.state.volume, this.state.muted);
    this.engine.setRate(this.state.rate);
  }

  /** Storage can be full, blocked or missing; playback must not care. */
  private async store(op: 'set' | 'remove', key: string, value = '') {
    try { await this._config.storage?.[op](key, value); } catch { /* not remembered */ }
  }
  private async readJson<T>(key: string): Promise<T | null> {
    try {
      const raw = await this._config.storage?.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch { return null; }
  }

  destroy() {
    if (this.destroyed) return;
    this.savePosition();
    this.loadToken++;
    clearTimeout(this.cueTimer);
    clearTimeout(this.hideTimer);
    this.cleanups.forEach((fn) => fn());
    this.emit('destroy', undefined);
    this.destroyed = true;
    this.engine.destroy();
    this.listeners.clear();
    this.handlers.clear();
  }
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}
