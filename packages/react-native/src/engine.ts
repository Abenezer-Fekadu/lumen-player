import { createVideoPlayer, isPictureInPictureSupported, type VideoPlayer as NativePlayer, type VideoThumbnail, type VideoView } from 'expo-video';
import { requireOptionalNativeModule } from 'expo';
import * as Brightness from 'expo-brightness';
import { AppState, Platform } from 'react-native';
import type { AudioTrack, SubtitleTrack, VideoTrack } from 'expo-video';
import { DeviceCast, media, setTone } from './media';
import { isSong } from '@lumen-player/core';
import type { AudioCompanion, EngineSink, EngineState, ErrorCode, ExternalAudioTrack, MediaEngine, MediaItem, MediaTrack, PlayerConfig, Quality, SourceType, SpeakerChooser, Tone } from '@lumen-player/core';

/** The phone's media volume. Android only: iOS does not let apps change it. */
const phoneVolume = Platform.OS === 'android' ? requireOptionalNativeModule<{ getVolume(): number; setVolume(v: number): void }>('LumenVolume') : null;
const canPip = () => { try { return isPictureInPictureSupported(); } catch { return false; } };
const name = (t: AudioTrack | SubtitleTrack, i: number): MediaTrack =>
  ({ id: String(i), label: t.label || t.name || t.language || `${i + 1}`, language: t.language });

/** AVPlayer on iOS and Media3 ExoPlayer on Android, both decoding in hardware. */
export class ExpoVideoEngine implements MediaEngine {
  readonly name = 'expo-video';
  readonly features = { pip: canPip(), volume: true, brightness: Platform.OS !== 'web' };
  readonly deviceVolume = phoneVolume ? { get: () => phoneVolume.getVolume(), set: (v: number) => phoneVolume.setVolume(v) } : undefined;
  native: NativePlayer;
  /** Set by the component that is showing the picture. */
  view: VideoView | null = null;

  private sink!: EngineSink;
  private token = 0;
  /** The player has the present item, not only the wish to open it. */
  private opened = false;
  private startTime = 0;
  private rate = 1;
  private loaded = false;
  private heights: Quality[] = [];
  private quality: string | null = null;
  private maxHeight: number | null = null;
  private local = false;
  private subs: { remove(): void }[] = [];
  private incognito = false;
  private config!: PlayerConfig;
  private picture = true;
  /** The file has no picture of its own. */
  music = false;
  /** Players of sound that belongs to the video. */
  private others = new Set<NativePlayer>();
  private tuned = new WeakMap<NativePlayer, string>();
  readonly tunes = !!media;
  /** How loud the low, middle and high notes are now. Only while `watch` is on. */
  readonly levels = media ? () => media!.levels() : undefined;
  watch(on: boolean) { this.watching = on; media?.watch(this.native, on); }
  readonly setTone = media ? async (kind: Tone, asking: () => void) => {
    const item = this.item?.item;
    if (!item || !/^(content|file):/.test(item.src)) throw new Error('Only a file on the phone');
    return setTone(item.src, item.title ?? 'Lumen', kind, asking);
  } : undefined;
  private item: { item: MediaItem & { type: SourceType }; at: number } | null = null;
  private wanted = false;
  private time = 0;
  readonly cast?: DeviceCast;

  constructor() {
    this.native = createVideoPlayer(null);
    if (media) this.cast = new DeviceCast(media, (on) => this.moved(on));
  }

  attach(real: EngineSink, config: PlayerConfig) {
    // While another screen plays, only what that screen says counts.
    this.sink = {
      ...real,
      update: (patch: Partial<EngineState>) => { if (patch.currentTime !== undefined) this.time = patch.currentTime; if (!this.cast?.on) real.update(patch); },
      ended: () => { if (!this.cast?.on) real.ended(); },
      error: (e: Parameters<EngineSink['error']>[0]) => { if (!this.cast?.on) real.error(e); },
    };
    this.cast?.attach(real);
    const p = this.native;
    this.configure(config);
    this.setIdle(false);
    p.keepScreenOnWhilePlaying = true;
    p.preservesPitch = true;
    this.listen();
  }

  private listen() {
    const { native: p, sink } = this;
    this.subs = [
      p.addListener('statusChange', ({ status, error }) => {
        if (status === 'error') return sink.error({ code: codeOf(error?.message), detail: error?.message });
        if (!this.loaded) return;
        // One that is over by now is not worth drawing. Where a file keeps stopping for a moment, that adds up.
        if (status === 'loading' && p.status === 'loading') sink.update({ waiting: true });
        if (status === 'readyToPlay') {
          if (this.startTime > 0) { p.currentTime = this.startTime; this.startTime = 0; }
          sink.update({ ready: true, waiting: false, duration: finite(p.duration), isLive: p.isLive });
          // "Ready" can come just before "playing" after a rebuffer, so let it settle before believing in a pause.
          const token = this.token;
          setTimeout(() => { if (token === this.token && this.loaded && p.status === 'readyToPlay') sink.update({ paused: !p.playing }); }, 300);
        }
      }),
      p.addListener('playingChange', ({ isPlaying }) => {
        // While buffering the platform reports "not playing"; that is not a pause.
        // The news can also come late, with the player ready again, so look once more before believing in a pause.
        if (!this.loaded) return;
        if (isPlaying) return sink.update({ paused: false });
        const token = this.token;
        setTimeout(() => { if (token === this.token && this.loaded && p.status === 'readyToPlay' && !p.playing) sink.update({ paused: true }); }, 250);
      }),
      p.addListener('timeUpdate', ({ currentTime, bufferedPosition }) => {
        // Not a timer: those wait while the app is in the background.
        const late = this.leaving ? Date.now() - this.leftAt : 0;
        if (late > 60_000 || (late > 0 && !this.leaving!.playing)) this.drop();
        // News of the file before can still come in while the next one opens, and would be kept as its place.
        if (this.loaded && this.opened && !this.startTime)
          sink.update({ currentTime, bufferedEnd: Math.max(0, bufferedPosition), duration: finite(p.duration) });
      }),
      p.addListener('sourceLoad', (e) => {
        if (!this.loaded) return;
        this.setHeights(e.availableVideoTracks);
        this.setMusic(!e.availableVideoTracks.length && this.item?.item.type === 'file');
        sink.update({ duration: finite(e.duration), isLive: p.isLive });
        this.publishAudio(e.availableAudioTracks);
        this.publishText(e.availableSubtitleTracks);
      }),
      p.addListener('availableAudioTracksChange', (e) => this.publishAudio(e.availableAudioTracks)),
      p.addListener('availableSubtitleTracksChange', (e) => this.publishText(e.availableSubtitleTracks)),
      p.addListener('audioTrackChange', ({ audioTrack }) => {
        const i = p.availableAudioTracks.findIndex((t) => same(t, audioTrack));
        if (i >= 0) sink.update({ audioTrackId: String(i) });
      }),
      p.addListener('videoTrackChange', ({ videoTrack }) => {
        if (videoTrack) this.setMusic(false);
        if (videoTrack) sink.update({ activeHeight: videoTrack.size.height, videoWidth: videoTrack.size.width, videoHeight: videoTrack.size.height });
      }),
      p.addListener('playToEnd', () => {
        // Android says this once more when a file is opened, while the player is still empty. That can arrive late, with
        // the new file already playing, and must not count as its end.
        if (!this.loaded || (Platform.OS === 'android' && (p.status !== 'idle' || !(p.duration > 0)))) return;
        sink.update({ paused: true });
        sink.ended();
      }),
    ];
  }

  /** The player of the song before, while it fades out. */
  private leaving: NativePlayer | null = null;
  private leftAt = 0;
  private going = false;
  private watching = false;
  readonly crossfade = media ? (seconds: number) => {
    if (!this.music || !this.loaded || this.cast?.on) return false;
    const old = this.native, next = createVideoPlayer(null);
    if (!media!.crossfade(old, next, seconds)) { next.release(); return false; }
    this.subs.forEach((s) => s.remove());
    this.drop();
    this.leaving = old;
    this.leftAt = Date.now() + seconds * 1000 + 500;
    this.going = true;
    this.native = next;
    next.keepScreenOnWhilePlaying = next.preservesPitch = true;
    next.volume = old.volume;
    next.muted = old.muted;
    next.playbackRate = this.rate;
    next.timeUpdateEventInterval = old.timeUpdateEventInterval;
    this.loaded = false;
    this.configure(this.config);
    if (this.watching) media!.watch(next, true);
    this.listen();
    return true;
  } : undefined;
  private drop() {
    const old = this.leaving;
    if (!old) return;
    this.leaving = null;
    media?.untune(old);
    old.release();
  }

  readonly speakers?: SpeakerChooser = media ? {
    watch: (run) => {
      const sub = media!.addListener('speakers', ({ all }) => run(all));
      media!.watchSpeakers(true);
      return () => { sub.remove(); media!.watchSpeakers(false); };
    },
    choose: (id) => media!.chooseSpeaker(id),
    more: () => media!.moreSpeakers(),
  } : undefined;

  configure(config: PlayerConfig) {
    this.incognito = config.incognito;
    this.config = config;
    this.applySound();
    this.native.bufferOptions = { preferredForwardBufferDuration: config.power.bufferSeconds, waitsToMinimizeStalling: true };
  }
  /** Playing goes on when the viewer leaves the app. */
  get stays() { const { background, audio } = this.config; return background === true || (audio.background && (!this.picture || this.music)); }
  private applySound() {
    const stay = this.stays;
    // Android has a service of its own here, with next, previous and a picture. On iOS expo-video shows the controls.
    if (media) media.attach(this.native, stay);
    else { this.native.staysActiveInBackground = stay; this.native.showNowPlayingNotification = stay; }
    for (const p of [this.native, ...this.others]) this.tune(p);
    this.even();
  }
  private tune(p: NativePlayer) {
    const { skipSilence, others, ...sound } = this.config.audio;
    const mode = others === 'mix' ? 'mixWithOthers' : others === 'lower' ? 'duckOthers' : 'auto';
    if (p.audioMixingMode !== mode) p.audioMixingMode = mode;
    // Two players that each leave out silence would not stay together, and a picture would jump.
    const next = { equaliser: sound.equaliser, boost: sound.boost, level: sound.level, unplug: sound.unplug, channels: sound.channels, skipSilence: skipSilence && (!this.picture || this.music) && !this.others.size };
    const text = JSON.stringify(next);
    if (this.tuned.get(p) === text) return;
    this.tuned.set(p, text);
    media?.tune(p, next);
  }
  private even() { media?.normalise(this.native, this.config.audio.normalise && this.local && this.item && (this.music || !this.picture) ? this.item.item.src : ''); }
  private setMusic(music: boolean) { if (music !== this.music) { this.music = music; this.applySound(); } }

  async load(item: MediaItem & { type: SourceType }, startTime: number) {
    const token = ++this.token;
    if (!this.going) this.drop();
    this.going = false;
    this.loaded = this.opened = false;
    this.heights = [];
    this.quality = null;
    this.item = { item, at: startTime };
    this.time = startTime;
    this.wanted = false;
    if (this.cast?.on) return this.cast.load(item, startTime);
    this.startTime = startTime;
    this.local = Platform.OS !== 'web' && item.type === 'file' && !/^https?:/i.test(item.src);
    this.applyLimit();
    // Known from the name already, or else once the file is open.
    this.setMusic(item.type === 'file' ? isSong(item) : !!item.sound);
    this.even();
    const { drm } = item;
    // Set before the await: a small file can report that it is ready before replaceAsync resolves.
    this.loaded = true;
    try {
      await this.native.replaceAsync({
        uri: item.src,
        headers: item.headers,
        contentType: item.type === 'file' ? 'progressive' : item.type,
        metadata: this.incognito || item.private ? {} : { title: item.title, artist: item.subtitle, artwork: item.poster },
        drm: drm && { type: drm.type, licenseServer: drm.licenseServer, headers: drm.headers, certificateUrl: drm.certificateUrl },
      });
    } catch (e) {
      if (token === this.token) this.sink.error({ code: codeOf(String(e)), detail: String(e) });
      return;
    }
    if (token !== this.token) return;
    this.opened = true;
    this.native.playbackRate = this.rate;
  }

  /** A tiny picture of a moment in a file on the device. Null for streams, which would have to be downloaded twice. */
  async frame(time: number): Promise<VideoThumbnail | null> {
    if (!this.local || !this.loaded) return null;
    try { return (await this.native.generateThumbnailsAsync([time], { maxWidth: 48, maxHeight: 48 }))[0] ?? null; } catch { this.local = false; return null; }
  }

  /** The picture shown while the timeline is dragged. Null for streams in pieces, such as HLS. */
  async preview(time: number): Promise<{ uri: string } | VideoThumbnail | null> {
    const item = this.item?.item;
    if (!item || item.type !== 'file' || Platform.OS === 'web') return null;
    try {
      if (!media) return (await this.native.generateThumbnailsAsync([time], { maxWidth: 320, maxHeight: 320 }))[0] ?? null;
      const uri = await media.frame(item.src, item.headers ?? {}, time, 320);
      return uri ? { uri } : null;
    } catch { return null; }
  }
  readonly snapshot = media ? (name: string) => media!.snapshot(this.native, name) : undefined;
  endPreview() { media?.endFrames(); }
  /** Files on the phone, and links to a file that need nothing else to be opened. */
  get canClip() { const item = this.item?.item; return !!media && item?.type === 'file' && !Object.keys(item.headers ?? {}).length; }
  async clip(from: number, to: number, name: string, progress: (done: number) => void) {
    const item = this.item?.item;
    if (!media || !item) return false;
    const sub = media.addListener('clip', (e) => progress(e.done)), sound = this.music, mine = ++this.clips;
    try {
      const file = await media.clip(item.src, from, to, name, sound);
      if (!file) return false;
      // Android opens the sheet only over an app that is in sight.
      if (AppState.currentState !== 'active') await new Promise<void>((done) => { const wait = AppState.addEventListener('change', (s) => { if (s === 'active') { wait.remove(); done(); } }); });
      if (mine !== this.clips) return false;
      this.pause();
      media.share(file, sound ? 'audio/mp4' : 'video/mp4');
      return true;
    } finally { sub.remove(); }
  }
  stopClip() { this.clips++; media?.stopClip(); }
  private clips = 0;

  unload() {
    this.drop();
    this.setMusic(false);
    this.token++;
    this.loaded = false;
    this.item = null;
    if (this.cast?.on) this.cast.disconnect();
    this.native.pause();
    void this.native.replaceAsync(null).catch(() => {});
  }

  /** The picture moves to another screen, or comes back from it. */
  private moved(on: boolean) {
    const { item } = this;
    if (!item) { if (on) this.native.pause(); return; }
    this.drop();
    if (on) {
      const playing = this.native.playing || this.wanted;
      this.native.pause();
      this.cast!.load(item.item, this.time);
      if (playing) this.cast!.play();
    } else {
      this.time = this.cast!.time || this.time;
      this.wanted = false;
      this.sink.update({ paused: true, waiting: false });
      void this.load(item.item, this.time);
    }
  }

  play() { this.wanted = true; if (this.cast?.on) this.cast.play(); else this.native.play(); }
  pause() { this.wanted = false; this.drop(); if (this.cast?.on) this.cast.pause(); else this.native.pause(); }
  seek(time: number) {
    this.time = time;
    if (this.cast?.on) return this.cast.seek(time);
    if (this.startTime) this.startTime = time; else this.native.currentTime = time;
  }
  setVolume(volume: number, muted: boolean) { this.native.volume = volume; this.native.muted = muted; this.cast?.volume(muted ? 0 : volume); }
  setRate(rate: number) { this.rate = rate; this.native.playbackRate = rate; }

  /** The platforms choose renditions themselves; a chosen quality is the highest they may use. */
  setQuality(id: string | null) { this.quality = id; this.applyLimit(); }
  setMaxHeight(height: number | null) { this.maxHeight = height; this.applyLimit(); }
  private applyLimit() {
    const height = this.quality ? Number(this.quality) : this.maxHeight;
    // Wide enough for ultra-wide films, so only the height limits.
    this.native.maxResolution = height ? { width: Math.ceil(height * 2.4), height } : null;
  }

  /** Without a picture the film is only decoded as sound. */
  readonly setPicture = media ? (on: boolean) => { this.picture = on; media!.setPicture(on); this.applySound(); } : undefined;

  readonly details = media ? (item: MediaItem) => (/^(content|file):/.test(item.src) ? media!.details(item.src) : Promise.resolve({})) : undefined;

  setAudioTrack(id: string) { this.native.audioTrack = this.native.availableAudioTracks[Number(id)] ?? null; }
  /** A second native player. It is only sound, so it costs little next to the video. */
  openAudio(track: ExternalAudioTrack, onError: () => void): AudioCompanion {
    const p = createVideoPlayer(null);
    let gone = false, wanted = false, start: number | null = 0;
    this.others.add(p);
    this.applySound();
    p.showNowPlayingNotification = false;
    p.preservesPitch = true;
    const sub = p.addListener('statusChange', ({ status, error }) => {
      if (gone) return;
      if (status === 'error') { console.warn('lumen: audio file', error?.message); onError(); }
      // A position set before the file is open is lost, so set it now.
      if (status === 'readyToPlay' && start !== null) { p.currentTime = start; start = null; }
    });
    p.replaceAsync({ uri: track.src }).then(() => { if (!gone && wanted) p.play(); }, () => { if (!gone) onError(); });
    return {
      time: () => start ?? p.currentTime,
      play: () => { if (!wanted) { wanted = true; p.play(); } },
      pause: () => { if (wanted) { wanted = false; p.pause(); } },
      seek: (t) => { if (start !== null) start = t; else p.currentTime = t; },
      setRate: (r) => { p.playbackRate = r; },
      setVolume: (volume, muted) => { p.volume = volume; p.muted = muted; },
      destroy: () => { gone = true; sub.remove(); this.others.delete(p); media?.untune(p); p.release(); if (this.loaded) this.applySound(); },
    };
  }

  private deviceBrightness = 1;
  async getBrightness() {
    if (!this.features.brightness) return 1;
    return (this.deviceBrightness = Math.min(1, Math.max(0, await Brightness.getBrightnessAsync())));
  }
  setBrightness(value: number | null) {
    if (!this.features.brightness) return;
    // On Android this only affects the app's own window, and needs no permission.
    void (value === null && Platform.OS === 'android' ? Brightness.restoreSystemBrightnessAsync() : Brightness.setBrightnessAsync(value ?? this.deviceBrightness)).catch(() => {});
  }
  setTextTrack(id: string | null) {
    this.native.subtitleTrack = id === null ? null : this.native.availableSubtitleTracks[Number(id)] ?? null;
  }

  async setPip(on: boolean) {
    if (on) await this.view?.startPictureInPicture(); else await this.view?.stopPictureInPicture();
  }
  /** With the controls hidden nobody sees progress, so wake JavaScript once a second instead of four times. */
  setIdle(idle: boolean) { this.native.timeUpdateEventInterval = idle ? 1 : 0.25; }

  /** Called by the view, which is where the platforms report it. */
  reportPip(pip: boolean) { this.sink.update({ pip }); }

  destroy() {
    this.token++;
    this.loaded = false;
    this.subs.forEach((s) => s.remove());
    this.cast?.destroy();
    this.drop();
    media?.detach();
    this.native.release();
  }

  private setHeights(tracks: VideoTrack[]) {
    const best = new Map<number, Quality>();
    for (const { size, bitrate, isSupported } of tracks) {
      if (!size?.height || isSupported === false) continue;
      if ((best.get(size.height)?.bitrate ?? -1) < (bitrate ?? 0)) best.set(size.height, { id: String(size.height), height: size.height, bitrate: bitrate ?? undefined });
    }
    this.heights = [...best.values()].sort((a, b) => b.height - a.height);
    this.sink.update({ qualities: this.heights });
  }
  private publishAudio(tracks: AudioTrack[]) {
    if (!this.loaded) return;
    const current = tracks.findIndex((t) => same(t, this.native.audioTrack));
    this.sink.update({ audioTracks: tracks.map(name), audioTrackId: tracks.length ? String(Math.max(0, current)) : null });
  }
  private publishText(tracks: SubtitleTrack[]) { if (this.loaded) this.sink.update({ engineTextTracks: tracks.map(name) }); }
}

const finite = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
const same = (a: AudioTrack, b: AudioTrack | null) => !!b && (a.id && b.id ? a.id === b.id : a.label === b.label && a.language === b.language);

function codeOf(message = ''): ErrorCode {
  if (/drm|license|key session|fairplay|widevine/i.test(message)) return 'drm';
  if (/network|connect|resolve host|timed? ?out|offline|internet|http|response code|unreachable|not found/i.test(message)) return 'network';
  if (/unrecogni[sz]ed|unsupported|not supported|cannot open|could not be opened|none of the available extractors|format/i.test(message)) return 'unsupported';
  if (/decod|malformed|corrupt/i.test(message)) return 'decode';
  return Platform.OS === 'ios' ? 'unsupported' : 'unknown';
}
