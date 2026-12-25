import { isSong } from './speakers';
import { defaultConfig, mergeConfig, type Labels, type PlayerConfig, type PlayerOptions } from './config';
import { readBookmarks, writeBookmarks } from './bookmarks';
import { forgetYear, readYear, Tally, type Year } from './plays';
import { readFavourites, writeFavourites } from './favourites';
import { historyKey, readHistory, writeHistory } from './history';
import { nameTracks } from './languages';
import { findMarkers, type Marks } from './markers';
import { parseTitle } from './opensubtitles';
import { fits, nextFit } from './fit';
import { cuesAt, parseCues, toVtt, type Cue } from './subtitles';
import type {
  Bookmark, BookmarkEntry, FavouriteEntry,
  AudioCompanion, CastState, CustomControl, EngineSink, EngineState, ExternalAudioTrack, ExternalTextTrack, Fit, HistoryEntry, Listened, MediaEngine, MediaItem,
  MediaTrack, PlayerError, PlayerEvents, PlayerState, SkipMarker, SubtitleSearchState,
  Tone,
} from './types';
import { SubtitleError } from './types';
import { clamp, detectType, fill, formatTime, hash, sameLanguage, shallowEqual } from './util';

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

export interface LoadOptions {
  index?: number; autoplay?: boolean; startTime?: number;
  /** Play without a picture. */
  audioOnly?: boolean;
}

const PREFS = 'lumen:prefs';
const SAVE_EVERY = 5;
/** The history is one larger record, so it is written less often than the position. */
const HISTORY_EVERY = 30_000;
const SUBTITLES = 'lumen:subs';
const KEPT_SUBTITLES = 20;
/** A part to repeat is at least this long, in seconds. */
const SHORTEST = 0.5;
const RECONNECT_AFTER = [1000, 3000, 8000, 15000];
const emptySearch: SubtitleSearchState = { status: 'idle', query: '', language: 'en', results: [], busyId: null, error: null };

const emptyEngineState: EngineState = {
  ready: false, paused: true, waiting: false, currentTime: 0, duration: 0, bufferedEnd: 0, isLive: false,
  videoWidth: 0, videoHeight: 0, qualities: [], activeHeight: 0, audioTracks: [], audioTrackId: null,
  engineTextTracks: [], pip: false, engineCues: [],
};
const perItemState = {
  ...emptyEngineState, wantsPlay: false, started: false, ended: false, error: null, qualityId: null,
  textTracks: [], textTrackId: null, textOffset: 0, cues: [], secondTrackId: null, secondOffset: 0, secondCues: [], part: null, clipping: null, markers: [], marker: null, bookmarks: [], favourite: false, renaming: null, facts: null, audioOffset: 0, subtitleSearch: emptySearch, reconnecting: false,
} satisfies Partial<PlayerState>;

interface Prefs { volume?: number; muted?: boolean; rate?: number; text?: string; /** The language of the second subtitles. */ second?: string; audio?: string; textScale?: number; searchLanguage?: string }

const markerKey = (m: SkipMarker) => `${m.kind}:${m.start}`;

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
  private secondText: Cue[] | null = null;
  private partTimer: ReturnType<typeof setTimeout> | undefined;
  private partAt = 0;
  private clipToken = 0;
  private cueTimer: ReturnType<typeof setTimeout> | undefined;
  private hideTimer: ReturnType<typeof setTimeout> | undefined;
  private holds = new Set<string>();
  private lastSaved = 0;
  private textDecided = false;
  private audioDecided = false;
  private prefs: Prefs = {};
  private prefsReady: Promise<void>;
  private destroyed = false;
  private engineAudio: { tracks: MediaTrack[]; id: string | null } = { tracks: [], id: null };
  private externalAudio: ExternalAudioTrack[] = [];
  private companion: AudioCompanion | null = null;
  private companionId: string | null = null;
  private lastSync = 0;
  private rateNow = 1;
  private marks: Marks = {};
  private autoSkipped = new Set<string>();
  private historyAt = 0;
  private historyJob: Promise<void> = Promise.resolve();
  private bookmarkJob: Promise<void> = Promise.resolve();
  private tally = new Tally(() => this._config);
  private favouriteJob: Promise<void> = Promise.resolve();
  private sleepTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnects = 0;
  private steadyFrom = 0;
  private revivedAt = -Infinity;
  private baseBrightness = 1;
  private searchToken = 0;

  constructor(readonly engine: MediaEngine, options?: PlayerOptions) {
    const c = (this._config = mergeConfig(defaultConfig, options));
    this.state = {
      ...perItemState, status: 'idle', item: null, playlist: [], index: -1, shuffled: false, reading: false, partRate: 1,
      volume: c.volume, muted: c.muted, rate: c.rate, fit: c.fit, textScale: c.subtitles.scale,
      fullscreen: false, controlsVisible: true, locked: false, deviceLowPower: false,
      powerSave: c.power.saver === 'on', customControls: [], speakers: [], speakerId: null, brightness: 1, sleep: null, sleepAt: null, audioOnly: false,
      cast: { available: false, status: 'off', device: null, devices: [] },
    };
    const sink: EngineSink = {
      update: (patch) => this.onEngineUpdate(patch),
      ended: () => this.onEnded(),
      error: (error) => this.fail(error),
      cast: (patch) => this.onCast(patch),
      castFailed: (reason, code) => {
        const { labels: l } = this, src = this.state.item?.src ?? '', kind = /\.([a-z\d]{2,4})(?:[?#]|$)/i.exec(src)?.[1].toUpperCase();
        const about = [kind, code && `${code}`].filter(Boolean).join(', ');
        this.notify(reason === 'network' ? l.castUnreachable : reason === 'format' ? `${l.castFormat}${about && ` (${about})`}` : l.castFailed);
      },
    };
    engine.attach(sink, c);
    this.unwatchSpeakers = engine.speakers?.watch((speakers) => {
      // One that was taken away gives the choice back to the device.
      const lost = this.state.speakerId !== null && !speakers.some((x) => x.id === this.state.speakerId);
      if (lost) engine.speakers!.choose(null);
      this.set({ speakers, ...(lost && { speakerId: null }) });
    });
    this.applyVolume();
    this.syncLevels();
    engine.setRate(c.rate);
    this.rateNow = c.rate;
    this.applyPower();
    void engine.getBrightness?.().then((b) => { this.baseBrightness = b; this.set({ brightness: b }); }, () => {});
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
    this.tally.follow(this.state, prev);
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
    if (input !== this.state.playlist) this.forgetOrder();
    this.reconnects = 0;
    // Within a playlist it stays as the viewer has it now.
    if (options.audioOnly !== undefined || this.state.status === 'idle') this.setAudioOnly(options.audioOnly ?? (this._config.audio.only && !!this.engine.setPicture));
    return this.open(input, options);
  }

  /** `keep` reopens the same item after a failure without losing what the viewer had chosen or added. */
  private async open(input: string | MediaItem | MediaItem[], options: LoadOptions, keep = false): Promise<void> {
    const playlist = (Array.isArray(input) ? input : [input]).map((i) => (typeof i === 'string' ? { src: i } : i));
    if (!playlist.length) return this.unload();
    const index = clamp(options.index ?? 0, 0, playlist.length - 1);
    this.savePosition();
    const token = ++this.loadToken;
    const old = this.state;
    const kept = keep ? {
      texts: this.externalTracks, audio: this.externalAudio, textId: old.textTrackId, secondId: old.secondTrackId, audioId: old.audioTrackId, skipped: this.autoSkipped,
    } : null;
    if (!kept) this.stopClip();
    this.resetItem();
    const listed = playlist[index];
    this.set({
      ...perItemState, status: 'loading', playlist, index, item: listed, wantsPlay: options.autoplay ?? this._config.autoplay,
      ...(kept ? { currentTime: old.currentTime, duration: old.duration, started: old.started, textOffset: old.textOffset, secondOffset: old.secondOffset, part: old.part, clipping: old.clipping, audioOffset: old.audioOffset, reconnecting: this.reconnects > 0 } : {}),
    });
    if (old.part) this.applyRate(this.normalRate);
    this.poke();
    try {
      await this.prefsReady;
      let item = listed;
      for (const transform of this.transforms) item = await transform(item);
      const [saved, marks, bookmarks, texts, favourite] = await Promise.all([
        this.recallPosition(item), this.readJson<Marks>(this.marksKey(item)), kept ? old.bookmarks : this.recallBookmarks(item), kept ? [] : this.recallSubtitles(item), kept ? old.favourite : this.isFavourite(historyKey(item)),
      ]);
      const startTime = options.startTime ?? item.startTime ?? saved;
      if (token !== this.loadToken) return;
      this.marks = marks ?? {};
      this.externalTracks = kept?.texts ?? [...(item.textTracks ?? []), ...texts];
      this.externalAudio = kept?.audio ?? item.audioTracks ?? [];
      if (kept) this.autoSkipped = kept.skipped;
      this.set({ item, currentTime: startTime, bookmarks, favourite });
      this.updateMarkers();
      if (kept) this.textDecided = !kept.textId?.startsWith('eng:');
      this.syncTextTracks();
      if (kept?.textId?.startsWith('ext:')) void this.applyTextTrack(kept.textId);
      if (kept?.secondId) void this.applySecond(kept.secondId);
      this.publishAudio();
      if (kept?.audioId?.startsWith('ext:')) this.openCompanion(kept.audioId);
      else if (!kept) this.pickAudio();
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
    this.stopClip();
    this.resetItem();
    this.engine.unload();
    this.restoreBrightness();
    this.setAudioOnly(false);
    this.set({ ...perItemState, status: 'idle', item: null, playlist: [], index: -1, controlsVisible: true });
    this.applyRate(this.normalRate);
    this.forgetOrder();
    this.emit('itemchange', null);
  }

  retry() {
    const { playlist, index, currentTime } = this.state;
    this.reconnects = 0;
    if (index >= 0) void this.open(playlist, { index, autoplay: true, startTime: currentTime }, true);
  }
  /** Call when the device is back online; does nothing unless the player is waiting to reconnect. */
  reconnectNow() {
    if (!this.state.reconnecting || this.reconnectTimer === undefined) return;
    clearTimeout(this.reconnectTimer);
    this.reconnect();
  }
  private reconnect() {
    this.reconnectTimer = undefined;
    const { playlist, index, currentTime, wantsPlay } = this.state;
    void this.open(playlist, { index, autoplay: wantsPlay, startTime: currentTime }, true);
  }

  private unwatchSpeakers?: () => void;
  /** Where the sound comes out: one of `speakers`, or null for whatever the device prefers. */
  chooseSpeaker(id: string | null) {
    if (id !== null && !this.state.speakers.some((x) => x.id === id)) return;
    this.engine.speakers?.choose(id);
    this.set({ speakerId: id });
  }

  private asked: MediaItem | null = null;
  /** Looks into the open file for the page with its details. Once for each file. */
  readFacts() {
    const { item } = this.state;
    if (!item || item === this.asked || !this.engine.details) return;
    this.asked = item;
    this.engine.details(item).then((facts) => { if (this.state.item === item) this.set({ facts }); }, () => {});
  }

  /** Shows the words of the song, where the player has a place for them. */
  setReading(reading: boolean) { this.set({ reading }); }

  /** The list as it was, while it is shuffled. */
  private ordered: MediaItem[] | null = null;
  private forgetOrder() { this.ordered = null; if (this.state.shuffled) this.set({ shuffled: false }); }
  /** Mixes what comes after the present item, or puts everything back in order. What plays goes on playing. */
  setShuffle(on: boolean) {
    const { playlist, index } = this.state, now = playlist[index];
    if (!now || on === this.state.shuffled) return;
    if (!on) {
      const list = this.ordered ?? playlist;
      this.ordered = null;
      return this.set({ playlist: list, index: Math.max(0, list.indexOf(now)), shuffled: false });
    }
    const rest = playlist.filter((_, i) => i !== index);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    this.ordered = playlist;
    this.set({ playlist: [now, ...rest], index: 0, shuffled: true });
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
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    this.searchToken++;
    this.closeCompanion();
    this.engineAudio = { tracks: [], id: null };
    this.externalAudio = [];
    this.marks = {};
    this.autoSkipped = new Set();
    this.historyAt = 0;
    this.externalTracks = [];
    clearTimeout(this.partTimer);
    this.externalCues = this.secondText = null;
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
    this.refresh(to, true);
    this.syncCompanion(true);
    this.emit('seek', to);
  }
  seekBy(delta: number) { this.seek(this.state.currentTime + delta); }

  setVolume(volume: number, muted = volume === 0) {
    volume = clamp(volume, 0, 1);
    this.set({ volume, muted });
    this.engine.deviceVolume?.set(volume);
    this.applyVolume();
    if (!this.engine.deviceVolume) this.savePrefs({ volume, muted });
  }
  private applyVolume() {
    const { deviceVolume } = this.engine, { volume: level, muted: off } = this.state;
    // A device at zero is silent by itself. Not muting too lets the phone's own buttons bring the sound back.
    const volume = deviceVolume ? 1 : level, muted = deviceVolume ? off && level > 0 : off;
    this.engine.setVolume(volume, muted || !!this.companion);
    this.companion?.setVolume(volume, muted);
  }
  /** The device's volume can change outside the player. Call this before showing it. */
  syncLevels() {
    const now = this.engine.deviceVolume?.get(), { volume, muted } = this.state;
    // Devices have few steps, so a small difference is only rounding.
    if (now === undefined || Math.abs(now - volume) < 0.04) return;
    this.set({ volume: now, muted: now === 0 || (muted && volume > 0) });
    this.applyVolume();
  }
  toggleMute() {
    const { volume, muted } = this.state;
    // Unmuting at zero would stay silent.
    this.setVolume(muted && volume === 0 ? 0.5 : volume, !muted);
  }
  setRate(rate: number) {
    this.set({ rate });
    this.applyRate(this.normalRate);
    this.savePrefs({ rate });
  }
  /** Temporary speed for press-and-hold; pass `null` to return to the chosen speed. */
  boost(rate: number | null) { this.applyRate(rate ?? this.normalRate); }
  private get normalRate() { return this.state.rate * (this.repeats ? this.state.partRate : 1); }
  private applyRate(rate: number) {
    this.rateNow = rate;
    this.engine.setRate(rate);
    this.companion?.setRate(rate);
  }

  /** 0 to 1. On web this dims the picture; phones change the screen for as long as the player is open. */
  setBrightness(value: number) {
    const brightness = clamp(value, 0, 1);
    this.engine.setBrightness?.(brightness);
    this.set({ brightness });
  }
  private restoreBrightness() {
    if (this.state.brightness === this.baseBrightness) return;
    this.engine.setBrightness?.(null);
    this.set({ brightness: this.baseBrightness });
  }

  /** Pauses after some minutes, or at the end of this video. `null` cancels. */
  setSleep(sleep: PlayerState['sleep']) {
    clearTimeout(this.sleepTimer);
    const sleepAt = typeof sleep === 'number' ? Date.now() + sleep * 60_000 : null;
    this.set({ sleep, sleepAt });
    if (sleepAt) this.sleepTimer = setTimeout(() => this.checkSleep(), sleepAt - Date.now());
  }
  /** Minutes until the sleep timer pauses, rounded up. */
  get sleepLeft() { const { sleepAt } = this.state; return sleepAt === null ? null : Math.max(1, Math.ceil((sleepAt - Date.now()) / 60_000)); }
  /** Phones hold timers back while an app is in the background, so progress looks at the clock too. */
  private checkSleep() {
    if (this.state.sleepAt === null || Date.now() < this.state.sleepAt) return;
    clearTimeout(this.sleepTimer);
    this.set({ sleep: null, sleepAt: null });
    if (!this.state.wantsPlay) return;
    this.pause();
    this.notify(this.labels.sleeping);
  }

  /** Shows a short message over the video. */
  notify(text: string) { this.emit('notice', text); }

  setFit(fit: Fit) { if (fits.includes(fit)) this.set({ fit }); }
  /** The next way to put the picture on the screen, and says which one it is. */
  cycleFit() {
    this.setFit(nextFit(this.state.fit));
    this.notify(this.labels.fits[this.state.fit]);
  }
  /** Saves the picture on the screen, named after the video and the moment. */
  async snapshot(): Promise<boolean> {
    const { item, currentTime, ready } = { ...this.state, ready: this.state.status === 'ready' };
    if (!this.engine.snapshot || !item || !ready) return false;
    const name = `${(item.title ?? 'Video').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim().slice(0, 80) || 'Video'} ${formatTime(currentTime, currentTime >= 3600).replace(/:/g, '.')}`;
    let saved = true;
    try { await this.engine.snapshot(name); } catch { saved = false; }
    this.notify(saved ? this.labels.snapshotSaved : this.labels.snapshotFailed);
    return saved;
  }
  setAudioOnly(audioOnly: boolean) {
    if (audioOnly === this.state.audioOnly) return;
    this.engine.setPicture?.(!audioOnly);
    this.set({ audioOnly });
  }

  // ---- other screens -----------------------------------------------------

  private onCast(patch: Partial<CastState>) {
    const was = this.state.cast.status, cast = { ...this.state.cast, ...patch };
    this.set({ cast });
    // A separate sound track cannot be kept in step with another device.
    if (cast.status === 'on' && was !== 'on') { this.closeCompanion(); this.publishAudio(); this.castText(); }
    this.poke();
  }
  private castText() {
    if (this.state.cast.status === 'on') this.engine.cast?.setText?.(this.externalCues?.length ? toVtt(this.externalCues, this.state.textOffset) : null);
  }
  setFullscreen(fullscreen: boolean) { this.set({ fullscreen }); }
  setPip(on: boolean) { return this.engine.setPip?.(on); }

  // ---- tracks ------------------------------------------------------------

  setQuality(id: string | null) {
    this.engine.setQuality(id);
    this.set({ qualityId: id });
  }

  setAudioTrack(id: string) {
    this.audioDecided = true;
    this.applyAudioTrack(id);
    this.savePrefs({ audio: this.state.audioTracks.find((t) => t.id === id)?.language });
  }
  private applyAudioTrack(id: string) {
    if (id.startsWith('ext:')) return this.openCompanion(id);
    this.closeCompanion();
    if (id !== 'main') { this.engine.setAudioTrack(id); this.engineAudio.id = id; }
    this.publishAudio();
  }

  get canAddAudio() { return !!this.engine.openAudio && !!this._config.files?.pick; }
  addAudioTrack(track: ExternalAudioTrack, select = true) {
    this.externalAudio = [...this.externalAudio, track];
    this.publishAudio();
    if (select) this.setAudioTrack(`ext:${this.externalAudio.length - 1}`);
  }
  /** Positive values play an added audio file later. */
  setAudioOffset(seconds: number) {
    this.set({ audioOffset: Math.round(seconds * 100) / 100 });
    this.syncCompanion(true);
  }

  private publishAudio() {
    const { tracks, id } = this.engineAudio;
    const external = this.engine.openAudio ? this.externalAudio : [];
    const own = tracks.length || !external.length ? nameTracks(tracks) : [{ id: 'main', label: this.labels.originalAudio }];
    this.set({
      audioTracks: [...own, ...external.map((t, i) => ({ id: `ext:${i}`, label: t.label, language: t.language }))],
      audioTrackId: this.companionId ?? id ?? own[0]?.id ?? null,
    });
  }
  private openCompanion(id: string) {
    const track = this.externalAudio[Number(id.slice(4))];
    if (!track || !this.engine.openAudio || this.state.cast.status === 'on') return;
    this.closeCompanion();
    this.companionId = id;
    this.companion = this.engine.openAudio(track, () => {
      if (this.companionId !== id) return;
      this.closeCompanion();
      this.publishAudio();
      this.notify(this.labels.audioFailed);
    });
    this.companion.setRate(this.rateNow);
    this.applyVolume();
    this.syncCompanion(true);
    this.publishAudio();
  }
  private closeCompanion() {
    if (!this.companion) return;
    this.companion.destroy();
    this.companion = this.companionId = null;
    this.applyVolume();
  }
  /** Follows the video. Small drift is left alone, because every correction can be heard. */
  private syncCompanion(force = false) {
    const c = this.companion;
    if (!c) return;
    const { currentTime, audioOffset, paused, waiting, status } = this.state;
    const at = currentTime - audioOffset, now = Date.now();
    if (force || (Math.abs(c.time() - at) > 0.25 && now - this.lastSync > 2000)) {
      c.seek(Math.max(0, at));
      this.lastSync = now;
    }
    if (status === 'ready' && !paused && !waiting && at >= 0) c.play(); else c.pause();
  }

  /** Lets the viewer choose files with `config.files` and adds them to this video. */
  async pickTracks(kind: 'audio' | 'subtitles') {
    const token = this.loadToken;
    try {
      const files = (await this._config.files?.pick?.(kind)) ?? [];
      if (token !== this.loadToken) return;
      files.forEach((f, i) => {
        const label = f.name.replace(/\.[^.]+$/, ''), language = /\.([a-z]{2,3})$/i.exec(label)?.[1]?.toLowerCase();
        if (kind === 'subtitles') this.addTextTrack({ label, language, content: f.content, src: f.src }, i === 0);
        else if (f.src) this.addAudioTrack({ label, language, src: f.src }, i === 0);
      });
    } catch { if (token === this.loadToken) this.notify(this.labels.fileUnreadable); }
  }

  setTextTrack(id: string | null) {
    this.savePrefs({ text: id ? this.state.textTracks.find((t) => t.id === id)?.language ?? '' : 'off' });
    const { textTrackId: old, secondTrackId: second } = this.state;
    void this.applyTextTrack(id);
    if (!id) void this.applySecond(null);
    else if (second === id) void this.applySecond(old?.startsWith('ext:') && old !== id ? old : null); // they change places
    else if (!second) this.pickSecond();
  }

  /** Shows another subtitle file under the first, such as a translation. Tracks inside the video itself cannot be second. */
  setSecondTrack(id: string | null) {
    if (id && (!id.startsWith('ext:') || id === this.state.textTrackId)) return;
    this.savePrefs({ second: id ? this.state.textTracks.find((t) => t.id === id)?.language ?? '' : '' });
    void this.applySecond(id);
  }
  setSecondOffset(seconds: number) {
    this.set({ secondOffset: Math.round(seconds * 100) / 100 });
    this.refresh(this.state.currentTime);
  }
  /** Which tracks can be second at the moment. */
  get secondTracks() { return this.state.textTracks.filter((t) => t.id.startsWith('ext:') && t.id !== this.state.textTrackId); }
  /** The same two languages as last time, when this video has both. */
  private pickSecond() {
    const wanted = this.prefs.second, pick = wanted && this.state.textTrackId ? this.secondTracks.find((t) => sameLanguage(t.language, wanted)) : undefined;
    if (pick) void this.applySecond(pick.id);
  }
  private async applySecond(id: string | null) {
    this.secondText = null;
    this.set({ secondTrackId: id, secondCues: [], ...(!id && { secondOffset: 0 }) });
    if (!id) return;
    const token = this.loadToken, here = () => token === this.loadToken && this.state.secondTrackId === id;
    try {
      const cues = await this.cuesOf(id);
      if (!here()) return;
      this.secondText = cues;
      this.refresh(this.state.currentTime);
    } catch { if (here()) this.set({ secondTrackId: null }); }
  }
  private async cuesOf(id: string): Promise<Cue[]> {
    const track = this.externalTracks[Number(id.slice(4))];
    return parseCues(track?.content ?? (track?.src ? await fetchText(track.src) : ''));
  }

  /** Subtitles added as text come back with the same video next time. */
  addTextTrack(track: ExternalTextTrack, select = true) {
    this.externalTracks = [...this.externalTracks, track];
    if (track.content) void this.keepSubtitle(track);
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

  /** The text of the subtitle file in use, if it is a separate file. */
  async subtitleText(): Promise<{ name: string; text: string } | null> {
    const { textTrackId: id, item } = this.state;
    const track = id?.startsWith('ext:') ? this.externalTracks[Number(id.slice(4))] : undefined;
    if (!track) return null;
    const text = track.content ?? (track.src ? await fetchText(track.src) : '');
    const name = `${item?.title ?? track.label}${track.language ? `.${track.language}` : ''}`.replace(/[\\/:*?"<>|]+/g, ' ');
    return { name: `${name}.${/^\uFEFF?WEBVTT/.test(text) ? 'vtt' : 'srt'}`, text };
  }
  async saveSubtitle() {
    try {
      const file = await this.subtitleText();
      if (!file || !this._config.files?.save) return;
      await this._config.files.save(file.name, file.text);
      this.notify(this.labels.subtitlesSaved);
    } catch { this.notify(this.labels.notSaved); }
  }

  /** Searches `config.subtitleProvider`. Leave `query` out to use the title of the video. */
  async searchSubtitles(change: { query?: string; language?: string } = {}) {
    const provider = this._config.subtitleProvider, { item, subtitleSearch: last } = this.state;
    if (!provider || !item) return;
    const query = change.query ?? (last.query || item.title || '');
    const language = change.language ?? (last.status === 'idle'
      ? this.prefs.searchLanguage ?? this._config.preferredTextLanguage ?? 'en' : last.language);
    if (change.language) this.savePrefs({ searchLanguage: language });
    const token = ++this.searchToken;
    const update = (patch: Partial<SubtitleSearchState>) => {
      if (token === this.searchToken) this.set({ subtitleSearch: { ...this.state.subtitleSearch, busyId: null, ...patch } });
    };
    if (!query.trim() || (provider.setup && !provider.setup.ready())) return update({ status: 'idle', query, language, results: [], error: null });
    update({ status: 'loading', query, language, results: [], error: null });
    try {
      update({ status: 'ready', results: await provider.search({ ...parseTitle(query), language, item }) });
    } catch (e) { update({ status: 'error', error: e instanceof SubtitleError ? e.code : 'network' }); }
  }
  async downloadSubtitle(id: string) {
    const provider = this._config.subtitleProvider, { subtitleSearch: search } = this.state;
    const result = search.results.find((r) => r.id === id);
    if (!provider || !result || search.busyId) return;
    const token = this.searchToken;
    this.set({ subtitleSearch: { ...search, busyId: id, error: null } });
    let error: SubtitleSearchState['error'] = null;
    try {
      const content = await provider.download(result);
      if (token !== this.searchToken) return;
      if (!parseCues(content).length) throw new SubtitleError('network');
      this.addTextTrack({ label: result.label, language: result.language, content });
      this.notify(this.labels.subtitlesAdded);
    } catch (e) { error = e instanceof SubtitleError ? e.code : 'network'; }
    if (token === this.searchToken) this.set({ subtitleSearch: { ...this.state.subtitleSearch, busyId: null, error } });
  }

  private async applyTextTrack(id: string | null) {
    this.textDecided = true;
    this.externalCues = null;
    clearTimeout(this.cueTimer);
    this.set({ textTrackId: id, cues: [] });
    this.engine.setTextTrack(id?.startsWith('eng:') ? id.slice(4) : null);
    if (!id?.startsWith('ext:')) { this.refresh(this.state.currentTime); return this.castText(); }
    const token = this.loadToken;
    try {
      const cues = await this.cuesOf(id);
      if (token !== this.loadToken || this.state.textTrackId !== id) return;
      this.externalCues = cues;
      this.castText();
      this.refresh(this.state.currentTime);
    } catch {
      // A missing subtitle file must not stop the film; just show that none is on.
      if (token === this.loadToken && this.state.textTrackId === id) this.set({ textTrackId: null });
    }
  }

  private syncTextTracks() {
    const textTracks = [
      ...this.externalTracks.map((t, i) => ({ id: `ext:${i}`, label: t.label, language: t.language })),
      ...nameTracks(this.state.engineTextTracks).map((t) => ({ ...t, id: `eng:${t.id}` })),
    ];
    this.set({ textTracks });
    if (this.textDecided || !textTracks.length) return;
    const wanted = this.prefs.text ?? this._config.preferredTextLanguage;
    if (wanted === 'off') return;
    const fallback = this.externalTracks.findIndex((t) => t.default);
    const pick = textTracks.find((t) => sameLanguage(t.language, wanted)) ?? textTracks[fallback];
    if (!pick) return;
    void this.applyTextTrack(pick.id);
    this.pickSecond();
  }

  // ---- intro and outro ----------------------------------------------------

  private updateMarkers() {
    const { item, duration } = this.state;
    this.set({ markers: findMarkers(item, duration, this.marks) });
    this.refresh(this.state.currentTime);
  }
  get hasMarks() { return Object.keys(this.marks).length > 0; }
  /** Marks a moment for this item, and for others with the same `series`. `null` removes the viewer's marks. */
  setMark(what: keyof Marks | null, time = this.state.currentTime) {
    const { item, duration } = this.state;
    if (!item) return;
    if (what === null) this.marks = {};
    else {
      const at = what === 'outro' ? Math.max(0, duration - time) : time;
      this.marks = { ...this.marks, [what]: Math.round(at * 10) / 10 };
      // Being asked to skip straight after marking would be a surprise.
      if (what === 'introStart' && (this.marks.introEnd ?? Infinity) <= at) delete this.marks.introEnd;
    }
    if (this.incognito) { /* only for now */ }
    else if (what) void this.store('set', this.marksKey(item), JSON.stringify(this.marks));
    else void this.store('remove', this.marksKey(item));
    this.updateMarkers();
    this.state.markers.forEach((m) => { if (what && time >= m.start && time < m.end) this.autoSkipped.add(markerKey(m)); });
  }
  /** Jumps past `marker`; past the credits, that is the next item when there is one. */
  skipMarker(marker = this.state.marker) {
    if (!marker) return;
    if (marker.kind === 'credits' && this.hasNext) this.next(); else this.seek(marker.end);
  }
  private maybeAutoSkip(marker: SkipMarker) {
    // Once per marker, so going back to watch an intro works.
    if (!this._config.autoSkip || this.state.paused || this.autoSkipped.has(markerKey(marker))) return;
    this.autoSkipped.add(markerKey(marker));
    const token = this.loadToken;
    // Not a timer: those wait while a phone's app is in the background.
    void Promise.resolve().then(() => {
      const now = this.state.marker;
      if (token !== this.loadToken || !now || markerKey(now) !== markerKey(marker)) return;
      this.notify(this.labels.skipped);
      this.skipMarker(marker);
    });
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
    if (this.reconnectTimer !== undefined) return; // what is left of the broken source
    if (this.destroyed || this.state.status === 'idle' || this.state.status === 'error') {
      if (patch.pip !== undefined) this.set({ pip: patch.pip });
      return;
    }
    const prev = this.state;
    const { audioTracks, audioTrackId, ...rest } = patch;
    const next: Partial<PlayerState> = rest;
    if (audioTracks) this.engineAudio.tracks = audioTracks;
    if (audioTrackId !== undefined) this.engineAudio.id = audioTrackId;
    if (patch.ready && prev.status === 'loading') {
      next.status = 'ready';
    }
    if (patch.paused !== undefined && patch.paused !== prev.paused) {
      if (!patch.paused) { next.started = true; next.ended = false; next.wantsPlay = true; }
      // Headphones unplugged, a phone call, media keys: follow what really happened.
      else if (prev.status === 'ready') next.wantsPlay = false;
    }
    if (patch.engineCues && prev.textTrackId?.startsWith('eng:')) next.cues = patch.engineCues;
    if (next.status === 'ready') { next.reconnecting = false; this.steadyFrom = prev.currentTime; }
    this.set(next);
    if (next.status === 'ready') this.poke();

    if (patch.engineTextTracks) this.syncTextTracks();
    if (audioTracks || audioTrackId !== undefined) this.publishAudio();
    if (audioTracks) this.pickAudio();
    if (patch.duration !== undefined && patch.duration !== prev.duration) this.updateMarkers();
    if (patch.ready) this.castText();
    if (this.companion && (patch.currentTime !== undefined || patch.paused !== undefined || patch.waiting !== undefined)) this.syncCompanion();
    if (patch.currentTime !== undefined) {
      this.checkSleep();
      this.refresh(patch.currentTime);
      this.maybeCrossfade();
      if (this.reconnects && patch.currentTime > this.steadyFrom + 10) this.reconnects = 0;
      if (Math.abs(patch.currentTime - this.lastSaved) >= SAVE_EVERY && !this.state.paused) this.savePosition(true);
    }
    if (patch.paused !== undefined && patch.paused !== prev.paused) {
      this.emit(patch.paused ? 'pause' : 'play', undefined);
      if (patch.paused) { this.savePosition(); clearTimeout(this.cueTimer); clearTimeout(this.partTimer); this.poke(); }
      else this.refresh(this.state.currentTime);
    }
  }

  private pickAudio() {
    if (this.audioDecided) return;
    const wanted = this.prefs.audio ?? this._config.preferredAudioLanguage;
    const { audioTracks, audioTrackId } = this.state;
    const fallback = this.externalAudio.findIndex((t) => t.default);
    const pick = audioTracks.find((t) => sameLanguage(t.language, wanted)) ?? audioTracks.find((t) => t.id === `ext:${fallback}`);
    if (!pick) return;
    this.audioDecided = true;
    if (pick.id !== audioTrackId) this.applyAudioTrack(pick.id);
  }

  /** Goes over to the next song a little before this one ends, where the engine can play both. */
  private maybeCrossfade() {
    const { crossfade } = this._config.audio, { item, playlist, index, currentTime, duration, paused, status, isLive, sleep, rate } = this.state, next = playlist[index + 1];
    if (!crossfade || !this.engine.crossfade || !item || !next || paused || isLive || status !== 'ready' || sleep === 'end' || this.repeats || this._config.loop || !this._config.autoNext) return;
    const left = (duration - currentTime) / rate;
    // A short sound would be fading all the time.
    if (left > crossfade || left < 0.5 || duration < crossfade * 3 || !(this.engine.music || isSong(item)) || !isSong(next)) return;
    if (!this.engine.crossfade(left)) return;
    // It counts as heard to the end.
    this.set({ currentTime: duration });
    this.onEnded();
  }

  private onEnded() {
    const { item, part } = this.state;
    if (!item) return;
    if (this.repeats) { this.seek(part!.start!); void this.play(); return; }
    this.forgetPosition(item);
    this.recordHistory(true);
    this.emit('ended', item);
    if (this.state.item !== item) return; // a handler already moved on
    if (this.state.sleep === 'end') {
      this.set({ ended: true, wantsPlay: false, sleep: null });
      this.poke();
    } else if (this._config.loop) {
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
    const { status } = this.state;
    if (status === 'idle' || this.reconnectTimer !== undefined) return;
    clearTimeout(this.cueTimer);
    // A link that never worked is an error; one that did is worth another try.
    if (error.code === 'network' && (status === 'ready' || this.reconnects > 0) && this.reconnects < this._config.reconnect) {
      this.savePosition();
      this.companion?.pause();
      if (!this.state.reconnecting) this.notify(this.labels.reconnecting);
      // "Loading" keeps the picture and the spinner while waiting.
      this.set({ status: 'loading', waiting: true, reconnecting: true });
      this.reconnectTimer = setTimeout(() => this.reconnect(), RECONNECT_AFTER[Math.min(this.reconnects++, RECONNECT_AFTER.length - 1)]);
      return;
    }
    // A phone can lose its decoder, to another app for example. That is no reason to stop a film that played well.
    if (status === 'ready' && error.code !== 'network' && error.code !== 'drm' && Date.now() - this.revivedAt > 30_000) {
      this.revivedAt = Date.now();
      this.savePosition();
      return this.reconnect();
    }
    this.closeCompanion();
    this.set({ status: 'error', error, waiting: false, wantsPlay: false, reconnecting: false, cues: [], secondCues: [] });
    this.poke();
    this.emit('error', error);
  }

  /** Nothing about what plays is written down: the viewer wants that, or it is private. */
  get incognito() { return this._config.incognito || !!this.state.item?.private; }

  // ---- repeating a part ---------------------------------------------------

  /** Whether a part has both ends, so that it is repeated. */
  get repeats() { const { part } = this.state; return !!part && part.start !== null && part.end !== null; }
  /** Marks where the part to repeat starts or ends: now, unless told otherwise. */
  markPart(which: 'start' | 'end', time = this.state.currentTime) {
    const { duration, isLive, part: old } = this.state;
    if (isLive || !(duration > 0)) return;
    const part = { start: null, end: null, ...old, [which]: clamp(Math.round(time * 100) / 100, 0, duration) };
    // An end before the start: the newer mark counts.
    if (part.start !== null && part.end !== null && part.end - part.start < SHORTEST) part[which === 'start' ? 'end' : 'start'] = null;
    this.setPart(part);
  }
  /** Moves an end by some seconds, and plays what is there. */
  movePart(which: 'start' | 'end', by: number) {
    const { part, duration } = this.state;
    if (!part || part[which] === null) return;
    const from = which === 'end' ? (part.start ?? -SHORTEST) + SHORTEST : 0, to = which === 'start' ? (part.end ?? duration) - SHORTEST : duration;
    const at = clamp(Math.round((part[which] + by) * 100) / 100, from, Math.max(from, to));
    this.setPart({ ...part, [which]: at });
    this.seek(which === 'start' ? at : Math.max(part.start ?? 0, at - 2));
  }
  setPartRate(partRate: number) {
    this.set({ partRate: clamp(partRate, 0.25, 1) });
    this.applyRate(this.normalRate);
  }
  clearPart() { this.setPart(null); }
  get canClip() { return this.repeats && !!this.engine.clip && !!this.engine.canClip; }
  /** Makes a clip of the part, and offers it to other apps. */
  async shareClip(): Promise<boolean> {
    const { part, item, clipping } = this.state;
    if (!this.canClip || clipping !== null) return false;
    const { start, end } = part as { start: number; end: number }, token = ++this.clipToken, mine = () => token === this.clipToken;
    const at = (t: number) => formatTime(t, end >= 3600).replace(/:/g, '.');
    this.set({ clipping: 0 });
    this.hold('clip', true); // shows how far it is
    let made = false;
    try {
      made = await this.engine.clip!(start, end, `${item?.title ?? this.labels.clip} ${at(start)}-${at(end)}`, (done) => { if (mine()) this.set({ clipping: clamp(done, 0, 1) }); });
    } catch { if (mine()) this.notify(this.labels.clipFailed); }
    if (mine()) this.stopClip();
    return made;
  }
  stopClip() {
    if (this.state.clipping === null) return;
    this.clipToken++;
    this.engine.stopClip?.();
    this.set({ clipping: null });
    this.hold('clip', false);
  }
  private setPart(part: PlayerState['part']) {
    this.set({ part });
    this.applyRate(this.normalRate);
    this.refresh(this.state.currentTime);
    this.poke();
  }
  /** Goes back to the start of the part when it is over. True when it did. */
  private watchPart(time: number): boolean {
    clearTimeout(this.partTimer);
    const { part, paused, waiting } = this.state;
    if (!this.repeats || paused || waiting) return false;
    const { start, end } = part as { start: number; end: number };
    if (time >= end - 0.02) {
      // What the player still says about the moment before the jump is not the end once more.
      if (Date.now() - this.partAt < 400) return false;
      this.partAt = Date.now();
      this.seek(start);
      return true;
    }
    this.partTimer = setTimeout(() => this.watchPart(end), ((end - time) / this.rateNow) * 1000);
    return false;
  }

  /** Recomputes what depends on time, and wakes up exactly when the next subtitle changes. */
  private refresh(time: number, sought = false) {
    if (this.watchPart(time)) return;
    const marker = this.state.markers.find((m) => time >= m.start && time < m.end) ?? null;
    if (marker !== this.state.marker) this.set({ marker });
    if (marker && sought) this.autoSkipped.add(markerKey(marker));
    else if (marker) this.maybeAutoSkip(marker);
    if (!this.externalCues && !this.secondText) return;
    clearTimeout(this.cueTimer);
    let next = Infinity;
    const show = (all: Cue[] | null, later: number, name: 'cues' | 'secondCues') => {
      if (!all) return;
      const now = cuesAt(all, time - later + 0.02);
      if (!shallowEqual(now.lines, this.state[name])) this.set({ [name]: now.lines });
      next = Math.min(next, now.next + later);
    };
    show(this.externalCues, this.state.textOffset, 'cues');
    show(this.secondText, this.state.secondOffset, 'secondCues');
    if (next !== Infinity && !this.state.paused && !this.state.waiting) this.cueTimer = setTimeout(() => this.refresh(next), ((next - time) / this.rateNow) * 1000);
  }

  // ---- bookmarks ----------------------------------------------------------

  /** Saves a moment of this video, the present one unless told otherwise. */
  addBookmark(time = this.state.currentTime, name?: string) {
    const { item, bookmarks, isLive, duration } = this.state, at = Math.floor(time);
    if (!item || isLive || !(duration > 0)) return;
    if (!bookmarks.some((b) => b.time === at)) this.keepBookmarks([...bookmarks, { time: at, ...(name && { name }) }].sort((a, b) => a.time - b.time));
    this.notify(fill(this.labels.bookmarkAdded, formatTime(at, duration >= 3600)));
  }
  /** Only a song that is a file on the phone can become one of its sounds. */
  get canUseAsTone() { return !!this.engine.setTone && !!this.engine.music; }
  /** Makes the open song the ringtone, the sound of notifications or that of alarms. */
  async useAs(kind: Tone) {
    const { toneSet, toneAsk, toneFailed } = this.labels;
    if (!this.canUseAsTone) return;
    try { if (await this.engine.setTone!(kind, () => this.notify(toneAsk))) this.notify(toneSet[kind]); } catch { this.notify(toneFailed); }
  }
  removeBookmark(time: number) { this.keepBookmarks(this.state.bookmarks.filter((b) => b.time !== time)); }
  /** An empty name takes it away again. */
  nameBookmark(time: number, name: string) {
    this.keepBookmarks(this.state.bookmarks.map((b) => (b.time !== time ? b : name.trim() ? { time, name: name.trim() } : { time })));
  }
  /** Asks for a new name in the menu, or stops asking. */
  renameBookmark(time: number | null) { this.set({ renaming: time }); }
  /** Every video with saved moments, the latest change first. */
  async allBookmarks(): Promise<BookmarkEntry[]> {
    await this.bookmarkJob;
    return readBookmarks(this._config.storage);
  }
  /** Forgets the moments of one video, or a single one of them. */
  forgetBookmarks(key: string, time?: number) {
    const { item, bookmarks } = this.state;
    if (item && historyKey(item) === key) this.set({ bookmarks: time === undefined ? [] : bookmarks.filter((b) => b.time !== time) });
    return this.changeBookmarks((list) => list.flatMap((e) => {
      if (e.key !== key) return [e];
      const marks = time === undefined ? [] : e.marks.filter((b) => b.time !== time);
      return marks.length ? [{ ...e, marks }] : [];
    }));
  }
  private keepBookmarks(marks: Bookmark[]) {
    const { item, duration } = this.state;
    if (!item) return;
    this.set({ bookmarks: marks, renaming: null });
    if (this.incognito || !this._config.storage) return; // only for now
    const entry: BookmarkEntry = { key: historyKey(item), title: item.title, ref: item.ref, poster: /^https?:/.test(item.poster ?? '') ? item.poster : undefined, duration: Math.floor(duration), at: Date.now(), marks };
    void this.changeBookmarks((list) => [...(marks.length ? [entry] : []), ...list.filter((e) => e.key !== entry.key)]);
  }
  private changeBookmarks(change: (list: BookmarkEntry[]) => BookmarkEntry[]) {
    const { storage } = this._config;
    return (this.bookmarkJob = this.bookmarkJob.then(async () => {
      await writeBookmarks(storage, change(await readBookmarks(storage)));
      this.emit('bookmarkschange', undefined);
    }));
  }
  private async recallBookmarks(item: MediaItem) { return (await this.allBookmarks()).find((e) => e.key === historyKey(item))?.marks ?? []; }

  // ---- favourites ---------------------------------------------------------

  /** Hearts are remembered, so there are none in incognito mode. */
  get canFavourite() { const { controls, storage } = this._config; return controls.favourites && !!storage && !this.incognito && !!this.state.item; }
  /** Gives this one a heart, or takes it back. */
  toggleFavourite() { const { item, favourite } = this.state; if (item && this.canFavourite) void this.setFavourite(item, !favourite); }
  /** The same for anything, also while something else plays. `duration` in seconds, if you know it. */
  setFavourite(item: MediaItem, on: boolean, duration = 0): Promise<void> {
    const key = historyKey(item), here = this.state.item;
    if (here && historyKey(here) === key) { this.set({ favourite: on }); duration ||= this.state.duration; }
    return this.changeFavourites((list) => {
      const others = list.filter((e) => e.key !== key);
      return on ? [{
        key, title: item.title, subtitle: item.subtitle, ref: item.ref, poster: /^https?:/.test(item.poster ?? '') ? item.poster : undefined, ...(item.sound && { sound: true }),
        duration: Math.floor(duration), at: Date.now(),
      }, ...others] : others;
    });
  }
  /** Everything with a heart, the latest first. */
  async favourites(): Promise<FavouriteEntry[]> {
    await this.favouriteJob;
    return readFavourites(this._config.storage);
  }
  async isFavourite(key: string) { return (await this.favourites()).some((e) => e.key === key); }
  /** Takes the heart from something that is gone. */
  forgetFavourite(key: string) {
    const { item } = this.state;
    if (item && historyKey(item) === key) this.set({ favourite: false });
    return this.changeFavourites((list) => list.filter((e) => e.key !== key));
  }
  private changeFavourites(change: (list: FavouriteEntry[]) => FavouriteEntry[]) {
    const { storage } = this._config;
    return (this.favouriteJob = this.favouriteJob.then(async () => {
      await writeFavourites(storage, change(await readFavourites(storage)));
      this.emit('favouriteschange', undefined);
    }));
  }

  // ---- memory ------------------------------------------------------------

  private positionKey = (item: MediaItem) => `lumen:pos:${historyKey(item)}`;
  private marksKey = (item: MediaItem) => `lumen:marks:${hash(item.series ?? historyKey(item))}`;

  /** Remembers the position now. Platform packages call this when the app or page goes away. */
  save() { this.savePosition(); this.tally.close(false); }

  /** What was listened to in a year, with `remember.plays`. Null when nothing was counted. */
  async listened(year = new Date().getFullYear()): Promise<Year | null> { this.tally.close(false); await this.tally.settled(); return readYear(this._config.storage, year); }
  async forgetListened(year = new Date().getFullYear()) { await this.tally.settled(); await forgetYear(this._config.storage, year); }

  private savePosition(routine = false) {
    const { item, currentTime: time, duration, isLive, started, ended } = this.state;
    if (!item || !started || ended || isLive || !(duration > 0)) return;
    this.lastSaved = time;
    this.emit('progress', { item, time, duration });
    // Opening something by mistake is not watching it.
    if (time >= 5 && (!routine || Date.now() - this.historyAt >= HISTORY_EVERY)) this.recordHistory();
    if (!this._config.remember.position || this.incognito) return;
    if (time < 10 || time > duration * 0.95) this.forgetPosition(item);
    else void this.store('set', this.positionKey(item), JSON.stringify([Math.floor(time), Math.floor(duration)]));
  }
  /** What was watched and where it stopped, latest first. */
  async history(): Promise<HistoryEntry[]> {
    await this.historyJob;
    return readHistory(this._config.storage);
  }
  /** Marks something as watched to its end, or as not watched, without opening it. */
  async setWatched(item: MediaItem, watched: boolean, duration = 0) {
    const key = historyKey(item);
    await this.store('remove', `lumen:pos:${key}`);
    await this.changeHistory((list) => {
      const old = list.find((e) => e.key === key), length = duration || old?.duration || 0, rest = list.filter((e) => e.key !== key);
      return watched ? [{ ...old, key, title: item.title, subtitle: item.subtitle, ref: item.ref, time: Math.floor(length), duration: Math.floor(length), at: Date.now(), finished: true }, ...rest] : rest;
    });
  }
  /**
   * Adds what was heard outside this player, such as in a service of the phone, oldest first: to the history, the places where
   * things stopped, and the year in music, as far as each is remembered. Leave out what was heard in incognito mode.
   */
  async addListened(list: Listened[]) {
    if (!list.length) return;
    const { remember, storage } = this._config, here = this.state.item, last = new Map(list.map((e) => [historyKey(e.item), e]));
    this.tally.include(list);
    // What is open here is known better, and what is too short was only tried.
    const news = [...last.values()].filter((e) => e.time >= 5 && e.duration > 0 && !(here && historyKey(here) === historyKey(e.item)));
    if (storage && (remember.history || remember.position) && news.length) {
      const known = new Map((await this.history()).map((e) => [e.key, e.at])), newer = news.filter((e) => !((known.get(historyKey(e.item)) ?? 0) > e.at));
      if (remember.position) for (const { item, time, duration, finished } of newer) {
        if (finished || time < 10 || time > duration * 0.95) await this.store('remove', this.positionKey(item)); else await this.store('set', this.positionKey(item), JSON.stringify([Math.floor(time), Math.floor(duration)]));
      }
      if (remember.history) await this.changeHistory((old) => {
        const added = newer.map(({ item, at, time, duration, finished }): HistoryEntry => {
          const done = finished || time > duration * 0.95;
          return { key: historyKey(item), title: item.title, subtitle: item.subtitle, ref: item.ref, poster: /^https?:/.test(item.poster ?? '') ? item.poster : undefined, time: Math.floor(finished ? duration : time), duration: Math.floor(duration), at, finished: done };
        }), keys = new Set(added.map((e) => e.key));
        return [...added, ...old.filter((e) => !keys.has(e.key))].sort((a, b) => b.at - a.at);
      });
    }
    await this.tally.settled();
  }
  /** Forgets one entry with its position, or everything. */
  async clearHistory(key?: string) {
    const gone = (await this.history()).filter((e) => key === undefined || e.key === key);
    for (const e of gone) await this.store('remove', `lumen:pos:${e.key}`);
    await this.changeHistory((list) => (key === undefined ? [] : list.filter((e) => e.key !== key)));
  }
  private recordHistory(ended = false) {
    const { item, currentTime, duration, marker } = this.state;
    if (!item || !this._config.remember.history || !this._config.storage || this.incognito) return;
    this.historyAt = Date.now();
    const key = historyKey(item);
    const entry: HistoryEntry = {
      key, title: item.title, subtitle: item.subtitle, ref: item.ref, poster: /^https?:/.test(item.poster ?? '') ? item.poster : undefined,
      time: Math.floor(ended ? duration : currentTime), duration: Math.floor(duration), at: Date.now(),
      finished: ended || currentTime > duration * 0.95 || marker?.kind === 'credits',
    };
    void this.changeHistory((list) => [entry, ...list.filter((e) => e.key !== key)]);
  }
  /** One change at a time, so that none is lost. */
  private changeHistory(change: (list: HistoryEntry[]) => HistoryEntry[]) {
    const { storage } = this._config;
    return (this.historyJob = this.historyJob.then(async () => {
      await writeHistory(storage, change(await readHistory(storage)));
      this.emit('historychange', undefined);
    }));
  }

  /** Keeps a subtitle file with a video that is not playing, to be on when it is opened. */
  addSubtitleFor(item: MediaItem, track: ExternalTextTrack) { return this.keepSubtitle(track, item, true); }
  private async keepSubtitle(track: ExternalTextTrack, item = this.state.item, asked = false) {
    if (!item || !this._config.remember.preferences || !this._config.storage || ((this._config.incognito || item.private) && !asked)) return;
    const key = historyKey(item), own = `${SUBTITLES}:${key}`;
    const had = (await this.readJson<ExternalTextTrack[]>(own)) ?? [];
    if (had.some((t) => t.content === track.content)) return;
    await this.store('set', own, JSON.stringify([...had.map((t) => ({ ...t, default: false })), { ...track, default: true }]));
    const keys = [key, ...((await this.readJson<string[]>(SUBTITLES)) ?? []).filter((k) => k !== key)];
    for (const old of keys.slice(KEPT_SUBTITLES)) await this.store('remove', `${SUBTITLES}:${old}`);
    await this.store('set', SUBTITLES, JSON.stringify(keys.slice(0, KEPT_SUBTITLES)));
  }
  private async recallSubtitles(item: MediaItem): Promise<ExternalTextTrack[]> {
    if (!this._config.remember.preferences) return [];
    const saved = await this.readJson<ExternalTextTrack[]>(`${SUBTITLES}:${historyKey(item)}`);
    // A file picked together with its video is both given and remembered.
    return Array.isArray(saved) ? saved.filter((t) => !item.textTracks?.some((x) => x.content === t.content)) : [];
  }

  private forgetPosition(item: MediaItem) { if (!this._config.incognito && !item.private) void this.store('remove', this.positionKey(item)); }
  private async recallPosition(item: MediaItem): Promise<number> {
    if (!this._config.remember.position) return 0;
    const saved = Number((await this.readJson<number[]>(this.positionKey(item)))?.[0]);
    return Number.isFinite(saved) ? saved : 0;
  }

  private savePrefs(patch: Prefs) {
    if (!this._config.remember.preferences) return;
    this.prefs = { ...this.prefs, ...patch };
    if (!this.incognito) void this.store('set', PREFS, JSON.stringify(this.prefs));
  }
  private async restorePrefs() {
    if (!this._config.remember.preferences || !this._config.storage) return;
    const saved = await this.readJson<Prefs>(PREFS);
    if (!saved || this.destroyed) return;
    this.prefs = { ...saved, ...this.prefs };
    const { volume, muted, rate, textScale } = this.prefs;
    const patch: Partial<PlayerState> = {};
    if (typeof volume === 'number' && !this.engine.deviceVolume) patch.volume = clamp(volume, 0, 1);
    // An app that asks for muted playback keeps it.
    if (typeof muted === 'boolean' && !this.engine.deviceVolume) patch.muted = muted || this._config.muted;
    if (typeof rate === 'number' && this._config.rates.includes(rate)) patch.rate = rate;
    if (typeof textScale === 'number') patch.textScale = clamp(textScale, 0.5, 2.5);
    this.set(patch);
    this.applyVolume();
    this.applyRate(this.normalRate);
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
    this.unwatchSpeakers?.();
    if (this.destroyed) return;
    this.stopClip();
    this.savePosition();
    this.loadToken++;
    clearTimeout(this.cueTimer);
    clearTimeout(this.partTimer);
    clearTimeout(this.hideTimer);
    clearTimeout(this.sleepTimer);
    clearTimeout(this.reconnectTimer);
    this.closeCompanion();
    this.restoreBrightness();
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
