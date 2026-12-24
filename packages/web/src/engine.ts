import type {
  AudioCompanion, CastAdapter, EngineSink, ErrorCode, ExternalAudioTrack, MediaEngine, MediaItem, MediaTrack, PlayerConfig, Quality, SourceType, SpeakerChooser,
} from '@lumen-player/core';
import { download } from './download';
import type Hls from 'hls.js';
import type { MediaPlayerClass } from 'dashjs';

type Item = MediaItem & { type: SourceType };
interface AudioTrackLike { id: string; label: string; language: string; enabled: boolean }
type AudioTrackListLike = EventTarget & { length: number; [i: number]: AudioTrackLike };
type AppleVideo = HTMLVideoElement & {
  audioTracks?: AudioTrackListLike;
  webkitSetPresentationMode?(mode: string): void;
  webkitPresentationMode?: string;
};

/** Safari's own HLS stack is the most efficient choice there, and the only one that can AirPlay. */
const isApple = () => /apple/i.test(navigator.vendor);
const list = <T>(l: ArrayLike<T> | undefined | null): T[] => (l ? Array.from(l) : []);
const heightOf = (level: { height?: number; width?: number }) => level.height || Math.round(((level.width ?? 0) * 9) / 16);

/** One way to drive each streaming library, so the rest of the engine doesn't care which is loaded. */
interface Stream {
  /** Heights in ascending order; index doubles as the quality id. */
  setQuality(index: number | null): void;
  setCeiling(index: number): void;
  setAudio(id: string): void;
  setText(id: string | null): void;
  destroy(): void;
}

/** Plays through one `<video>`: natively for files and Safari HLS, else with hls.js or dash.js loaded on demand. */
export class HtmlEngine implements MediaEngine {
  readonly name = 'html';
  readonly features = {
    pip: typeof document !== 'undefined' && (!!document.pictureInPictureEnabled || isApple()),
    // iOS ignores volume set from a page.
    volume: typeof navigator !== 'undefined' && !(/iP(hone|ad|od)/.test(navigator.userAgent) || (isApple() && navigator.maxTouchPoints > 1)),
    brightness: true, // drawn by the interface, as pages cannot change the screen
  };
  /** Sound files that play along. */
  private others = new Set<HTMLMediaElement>();
  private send(x: HTMLMediaElement) { x.setSinkId?.(this.speaker).catch(() => {}); }
  private sink!: EngineSink;
  private config!: PlayerConfig;
  private stream: Stream | null = null;
  private levels: Quality[] = [];
  private maxHeight: number | null = null;
  private quality: number | null = null;
  private rate = 1;
  private token = 0;
  private abort = new AbortController();
  private resize?: ResizeObserver;
  private wakeLock: WakeLockSentinel | null = null;

  /** The browser's own chooser. AirPlay has a button of its own. */
  readonly cast?: CastAdapter;

  /** Only where the browser tells their names, such as in the desktop app. */
  readonly speakers?: SpeakerChooser;
  private speaker = '';

  constructor(readonly video: HTMLVideoElement) {
    const devices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if ('setSinkId' in video && devices?.enumerateDevices) this.speakers = {
      watch: (run) => {
        const look = () => void devices.enumerateDevices().then((all) => {
          const named = all.filter((x) => x.kind === 'audiooutput' && x.label && x.deviceId !== 'default' && x.deviceId !== 'communications');
          run(named.map((x) => ({ id: x.deviceId, name: x.label, kind: /hdmi|displayport/i.test(x.label) ? 'tv' : /bluetooth/i.test(x.label) ? 'bluetooth' : /usb/i.test(x.label) ? 'usb' : 'speaker' })));
        }, () => {});
        look();
        devices.addEventListener('devicechange', look);
        return () => devices.removeEventListener('devicechange', look);
      },
      choose: (id) => { this.speaker = id ?? ''; for (const x of [video, ...this.others]) this.send(x); },
    };
    if ('remote' in video && !('webkitShowPlaybackTargetPicker' in video)) {
      const prompt = () => video.remote.prompt().catch(() => {}); // closed without choosing
      this.cast = { prompt, disconnect: () => void prompt() };
    }
  }

  attach(sink: EngineSink, config: PlayerConfig) {
    this.sink = sink;
    this.config = config;
    const v = this.video as AppleVideo;
    const on = (names: string, fn: () => void, target: EventTarget = v) =>
      names.split(' ').forEach((n) => target.addEventListener(n, fn, { signal: this.abort.signal }));

    on('loadedmetadata durationchange resize', () => {
      const live = v.duration === Infinity;
      sink.update({
        duration: live ? this.seekableEnd() : v.duration || 0, isLive: live,
        videoWidth: v.videoWidth, videoHeight: v.videoHeight, activeHeight: v.videoHeight,
      });
    });
    on('loadeddata canplay', () => sink.update({ ready: true, waiting: false }));
    on('playing', () => sink.update({ paused: false, waiting: false }));
    on('play', () => { sink.update({ paused: false }); void this.keepAwake(true); });
    on('pause', () => { void this.keepAwake(false); if (!v.ended) sink.update({ paused: true }); });
    on('waiting seeking', () => sink.update({ waiting: true }));
    on('seeked', () => sink.update({ waiting: v.readyState < 3, currentTime: v.currentTime }));
    on('timeupdate', () => {
      if (v.seeking) return;
      sink.update({
        currentTime: v.currentTime, bufferedEnd: this.bufferedEnd(),
        ...(v.duration === Infinity ? { duration: this.seekableEnd() } : {}),
      });
    });
    on('progress', () => sink.update({ bufferedEnd: this.bufferedEnd() }));
    on('ended', () => { sink.update({ paused: true }); sink.ended(); });
    on('error', () => { if (v.error && v.getAttribute('src')) this.reportMediaError(v.error); });
    on('enterpictureinpicture', () => sink.update({ pip: true }));
    on('leavepictureinpicture', () => sink.update({ pip: false }));
    on('webkitpresentationmodechanged', () => sink.update({ pip: v.webkitPresentationMode === 'picture-in-picture' }));
    if (this.cast) {
      const { remote } = v;
      on('connecting', () => sink.cast({ status: 'connecting' }), remote);
      on('connect', () => sink.cast({ status: 'on' }), remote);
      on('disconnect', () => sink.cast({ status: 'off' }), remote);
      remote.watchAvailability((available) => sink.cast({ available })).catch(() => {});
    }
    on('addtrack', () => this.watchCues(), v.textTracks);
    on('visibilitychange', () => void this.keepAwake(!v.paused), document);

    if (typeof ResizeObserver !== 'undefined') {
      this.resize = new ResizeObserver(() => this.applyCeiling());
      this.resize.observe(v);
    }
  }

  configure(config: PlayerConfig) { this.config = config; this.applyCeiling(); }

  async load(item: Item, startTime: number) {
    this.unload();
    const token = this.token;
    const v = this.video as AppleVideo;
    const nativeHls = item.type === 'hls' && !!v.canPlayType('application/vnd.apple.mpegurl') &&
      (isApple() || typeof MediaSource === 'undefined');

    if (item.type === 'hls' && !nativeHls) {
      const { default: HlsClass } = await import('hls.js');
      if (token !== this.token) return;
      if (!HlsClass.isSupported()) return this.sink.error({ code: 'unsupported' });
      this.stream = this.openHls(HlsClass, item, startTime);
    } else if (item.type === 'dash') {
      const dash = await import('dashjs');
      if (token !== this.token) return;
      this.stream = this.openDash(dash, item, startTime);
    } else {
      v.src = item.src;
      if (startTime > 0) v.addEventListener('loadedmetadata', () => { v.currentTime = startTime; }, { once: true, signal: this.abort.signal });
      this.watchNativeTracks(v, token);
      v.load();
    }
    // Loading a new source resets the rate.
    v.defaultPlaybackRate = v.playbackRate = this.rate;
  }

  unload() {
    this.token++;
    this.stream?.destroy();
    this.stream = null;
    this.levels = [];
    this.quality = null;
    if (this.video.getAttribute('src')) {
      this.video.removeAttribute('src');
      this.video.load();
    }
  }

  play() { return this.video.play(); }
  pause() { this.video.pause(); }
  seek(time: number) { this.video.currentTime = time; }
  setVolume(volume: number, muted: boolean) { this.video.volume = volume; this.video.muted = muted; }
  setRate(rate: number) {
    this.rate = rate;
    this.video.playbackRate = rate;
  }
  setQuality(id: string | null) {
    this.quality = id === null ? null : Number(id);
    this.stream?.setQuality(this.quality);
  }
  setMaxHeight(height: number | null) { this.maxHeight = height; this.applyCeiling(); }

  setAudioTrack(id: string) {
    if (this.stream) return this.stream.setAudio(id);
    list((this.video as AppleVideo).audioTracks).forEach((t, i) => { t.enabled = String(i) === id; });
  }
  openAudio(track: ExternalAudioTrack, onError: () => void): AudioCompanion {
    const a = new Audio(track.src);
    a.preload = 'auto';
    this.others.add(a);
    if (this.speaker) this.send(a);
    a.addEventListener('error', () => { if (a.getAttribute('src')) onError(); });
    let wanted = false;
    return {
      time: () => a.currentTime,
      play: () => { wanted = true; if (a.paused && !a.ended) a.play().catch(() => {}); },
      pause: () => { if (wanted || !a.paused) a.pause(); wanted = false; },
      seek: (t) => { a.currentTime = t; },
      setRate: (r) => { a.defaultPlaybackRate = a.playbackRate = r; },
      setVolume: (volume, muted) => { a.volume = volume; a.muted = muted; },
      destroy: () => { this.others.delete(a); a.pause(); a.removeAttribute('src'); a.load(); },
    };
  }
  setTextTrack(id: string | null) {
    this.sink.update({ engineCues: [] });
    if (this.stream) return this.stream.setText(id);
    // "hidden" keeps cues coming without the browser drawing them, so the player's own style applies.
    list(this.video.textTracks).forEach((t, i) => { t.mode = String(i) === id ? 'hidden' : 'disabled'; });
  }

  /** Downloads the picture. Browsers refuse it when the video's server does not allow other sites to read it. */
  async snapshot(name: string) {
    const v = this.video, canvas = document.createElement('canvas');
    if (!v.videoWidth || v.readyState < 2) throw new Error('no picture');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext('2d')!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/png'));
    download(`${name}.png`, blob);
  }
  async setPip(on: boolean) {
    const v = this.video as AppleVideo;
    if (document.pictureInPictureEnabled) {
      if (on) await v.requestPictureInPicture();
      else if (document.pictureInPictureElement === v) await document.exitPictureInPicture();
    } else v.webkitSetPresentationMode?.(on ? 'picture-in-picture' : 'inline');
  }

  destroy() {
    this.unload();
    this.abort.abort();
    this.resize?.disconnect();
    void this.keepAwake(false);
  }

  // ---- streaming libraries -------------------------------------------------

  private openHls(HlsClass: typeof Hls, item: Item, startTime: number): Stream {
    const { power } = this.config;
    const headers = Object.entries(item.headers ?? {});
    const hls = new HlsClass({
      startPosition: startTime > 0 ? startTime : -1,
      maxBufferLength: power.bufferSeconds,
      maxMaxBufferLength: Math.max(60, power.bufferSeconds),
      backBufferLength: 30,
      ...(headers.length ? { xhrSetup: (xhr: XMLHttpRequest) => headers.forEach(([k, val]) => xhr.setRequestHeader(k, val)) } : {}),
      ...(item.drm ? {
        emeEnabled: true,
        drmSystems: {
          [{ widevine: 'com.widevine.alpha', playready: 'com.microsoft.playready', fairplay: 'com.apple.fps', clearkey: 'org.w3.clearkey' }[item.drm.type]]: {
            licenseUrl: item.drm.licenseServer, serverCertificateUrl: item.drm.certificateUrl,
          },
        },
        licenseXhrSetup: (xhr: XMLHttpRequest) =>
          Object.entries(item.drm?.headers ?? {}).forEach(([k, val]) => xhr.setRequestHeader(k, val)),
      } : {}),
    });
    const E = HlsClass.Events;
    const track = (t: { name: string; lang?: string }, i: number): MediaTrack => ({ id: String(i), label: t.name || t.lang || `${i + 1}`, language: t.lang });
    hls.subtitleDisplay = false;
    hls.on(E.MANIFEST_PARSED, () => {
      this.setLevels(hls.levels.map((l, i) => ({ id: String(i), height: heightOf(l), bitrate: l.bitrate })));
    });
    hls.on(E.AUDIO_TRACKS_UPDATED, () => this.sink.update({ audioTracks: hls.audioTracks.map(track), audioTrackId: String(Math.max(0, hls.audioTrack)) }));
    hls.on(E.AUDIO_TRACK_SWITCHED, (_e, d) => this.sink.update({ audioTrackId: String(d.id) }));
    hls.on(E.SUBTITLE_TRACKS_UPDATED, () => {
      hls.subtitleTrack = -1; // the core decides which track is on
      this.sink.update({ engineTextTracks: hls.subtitleTracks.map(track) });
    });
    let networkRetries = 2, mediaRetries = 1;
    hls.on(E.FRAG_BUFFERED, () => { networkRetries = 2; });
    hls.on(E.ERROR, (_e, d) => {
      if (!d.fatal) return;
      const T = HlsClass.ErrorTypes;
      const manifest = d.details.startsWith('manifest');
      if (d.type === T.NETWORK_ERROR && !manifest && networkRetries-- > 0) return hls.startLoad();
      if (d.type === T.MEDIA_ERROR && mediaRetries-- > 0) return hls.recoverMediaError();
      const code: ErrorCode = d.type === T.NETWORK_ERROR ? (d.details === HlsClass.ErrorDetails.MANIFEST_PARSING_ERROR ? 'unsupported' : 'network')
        : d.type === T.MEDIA_ERROR ? (/incompatible|addCodec/i.test(d.details) ? 'unsupported' : 'decode')
        : d.type === T.KEY_SYSTEM_ERROR ? 'drm' : 'unknown';
      this.sink.error({ code, detail: d.details });
    });
    hls.loadSource(item.src);
    hls.attachMedia(this.video);
    return {
      setQuality: (i) => { hls.nextLevel = i ?? -1; },
      setCeiling: (i) => { hls.autoLevelCapping = i; },
      setAudio: (id) => { hls.audioTrack = Number(id); },
      setText: (id) => { hls.subtitleTrack = id === null ? -1 : Number(id); },
      destroy: () => hls.destroy(),
    };
  }

  private openDash(dash: typeof import('dashjs'), item: Item, startTime: number): Stream {
    const player: MediaPlayerClass = dash.MediaPlayer().create();
    const { power } = this.config;
    player.updateSettings({
      debug: { logLevel: 0 },
      streaming: { buffer: { bufferTimeDefault: power.bufferSeconds, bufferTimeAtTopQuality: power.bufferSeconds, bufferToKeep: 30 } },
    });
    const headers = item.headers;
    if (headers)
      player.addRequestInterceptor((request) => {
        request.headers = { ...request.headers, ...headers };
        return Promise.resolve(request);
      });
    if (item.drm)
      player.setProtectionData({
        [{ widevine: 'com.widevine.alpha', playready: 'com.microsoft.playready', fairplay: 'com.apple.fps', clearkey: 'org.w3.clearkey' }[item.drm.type]]: {
          serverURL: item.drm.licenseServer, httpRequestHeaders: item.drm.headers ?? {},
        },
      });
    const E = dash.MediaPlayer.events;
    let representations: { id: string; bandwidth: number }[] = [];
    let texts: string[] = [];
    player.on(E.STREAM_INITIALIZED, () => {
      const reps = player.getRepresentationsByType('video').slice().sort((a, b) => a.bandwidth - b.bandwidth);
      representations = reps.map((r) => ({ id: r.id, bandwidth: r.bandwidth }));
      this.setLevels(reps.map((r, i) => ({ id: String(i), height: heightOf(r), bitrate: r.bandwidth })));
      const audio = player.getTracksFor('audio'), current = player.getCurrentTrackFor('audio');
      const text = player.getTracksFor('text');
      texts = text.map((t) => String(t.index));
      const name = (t: { lang?: string | null; labels: { text: string }[] }, i: number): MediaTrack =>
        ({ id: String(i), label: t.labels?.[0]?.text || t.lang || `${i + 1}`, language: t.lang ?? undefined });
      this.sink.update({
        audioTracks: audio.map(name), audioTrackId: audio.length ? String(Math.max(0, audio.findIndex((t) => t.index === current?.index))) : null,
        engineTextTracks: text.map(name),
      });
    });
    player.on(E.ERROR, (e: { error?: { code?: number; message?: string } | string }) => {
      const err = typeof e.error === 'object' ? e.error : undefined;
      const code = err?.code ?? 0;
      this.sink.error({
        code: code >= 100 && code < 200 ? 'drm' : [10, 11, 31, 32].includes(code) ? 'unsupported' : [15, 16, 17, 25, 26, 27, 28, 29, 30].includes(code) ? 'network' : 'unknown',
        detail: err?.message ?? String(e.error),
      });
    });
    player.initialize(this.video, item.src, false, startTime > 0 ? startTime : undefined);
    return {
      setQuality: (i) => {
        player.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: i === null } } } });
        if (i !== null && representations[i]) player.setRepresentationForTypeById('video', representations[i].id, true);
      },
      setCeiling: (i) => player.updateSettings({
        streaming: { abr: { maxBitrate: { video: i < 0 || !representations[i] ? -1 : Math.ceil(representations[i].bandwidth / 1000) } } },
      }),
      setAudio: (id) => { const t = player.getTracksFor('audio')[Number(id)]; if (t) player.setCurrentTrack(t); },
      setText: (id) => { player.enableText(id !== null); if (id !== null && texts[Number(id)]) player.setTextTrack(Number(id)); },
      destroy: () => player.destroy(),
    };
  }

  private setLevels(levels: Quality[]) {
    this.levels = levels;
    // Offer each height once, at its best bitrate, highest first.
    const best = new Map<number, Quality>();
    for (const q of levels) if (q.height && (best.get(q.height)?.bitrate ?? -1) < (q.bitrate ?? 0)) best.set(q.height, q);
    this.sink.update({ qualities: [...best.values()].sort((a, b) => b.height - a.height) });
    this.applyCeiling();
  }

  /** Limits automatic quality to what is visible and what the power policy allows. */
  private applyCeiling() {
    if (!this.stream || !this.levels.length) return;
    let limit = this.maxHeight ?? Infinity;
    const box = this.video.clientHeight * Math.min(window.devicePixelRatio || 1, 2);
    if (this.config.power.capToPlayerSize && box > 0) {
      // The smallest rendition that still fills the player.
      const heights = this.levels.map((l) => l.height).filter((h) => h >= box);
      if (heights.length) limit = Math.min(limit, Math.min(...heights));
    }
    let top = -1;
    this.levels.forEach((l, i) => { if (l.height <= limit && (top < 0 || (l.bitrate ?? 0) >= (this.levels[top].bitrate ?? 0))) top = i; });
    if (top < 0) top = this.levels.reduce((m, l, i, a) => ((l.bitrate ?? 0) < (a[m].bitrate ?? 0) ? i : m), 0);
    this.stream.setCeiling(limit === Infinity ? -1 : top);
  }

  // ---- details -------------------------------------------------------------

  private watchNativeTracks(v: AppleVideo, token: number) {
    v.addEventListener('loadedmetadata', () => {
      if (token !== this.token) return;
      const audio = list(v.audioTracks);
      const text = list(v.textTracks).filter((t) => t.kind === 'subtitles' || t.kind === 'captions');
      const name = (t: { label: string; language: string }, i: number) => ({ id: String(i), label: t.label || t.language || `${i + 1}`, language: t.language });
      this.sink.update({
        audioTracks: audio.map(name), audioTrackId: audio.length ? String(Math.max(0, audio.findIndex((t) => t.enabled))) : null,
        engineTextTracks: text.map(name),
      });
    }, { once: true, signal: this.abort.signal });
  }

  private watched = new WeakSet<TextTrack>();
  private watchCues() {
    for (const track of list(this.video.textTracks)) {
      if (this.watched.has(track)) continue;
      this.watched.add(track);
      track.addEventListener('cuechange', () => {
        if (track.mode !== 'hidden' || (track.kind !== 'subtitles' && track.kind !== 'captions')) return;
        this.sink.update({
          engineCues: list(track.activeCues).map((c) => (c as VTTCue).getCueAsHTML?.().textContent ?? (c as VTTCue).text ?? '').filter(Boolean),
        });
      }, { signal: this.abort.signal });
    }
  }

  private seekableEnd() { const r = this.video.seekable; return r.length ? r.end(r.length - 1) : 0; }
  private bufferedEnd() {
    const { buffered: b, currentTime: t } = this.video;
    for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.1 && b.end(i) >= t) return b.end(i);
    return t;
  }

  private reportMediaError(e: MediaError) {
    if (this.stream) return; // hls.js and dash.js recover from, or report, these themselves
    const code: ErrorCode = e.code === 2 ? 'network' : e.code === 3 ? 'decode' : 'unsupported';
    // Browsers report "unsupported" for unreachable links too, so ask the server before blaming the format.
    const src = this.video.currentSrc, token = this.token;
    if (code !== 'unsupported' || !/^https?:/.test(src)) return this.sink.error({ code, detail: e.message });
    fetch(src, { method: 'HEAD', mode: 'no-cors' }).then((r) => (r.type === 'opaque' || r.ok ? code : 'network'), (): ErrorCode => 'network')
      .then((c) => { if (token === this.token) this.sink.error({ code: c, detail: e.message }); });
  }

  /** Holds the screen on only while a visible video is playing. */
  private async keepAwake(on: boolean) {
    try {
      if (on && document.visibilityState === 'visible' && this.video.videoHeight !== 0) {
        if (!this.wakeLock || this.wakeLock.released) this.wakeLock = await navigator.wakeLock?.request('screen');
        if (this.video.paused) await this.keepAwake(false);
      } else {
        const lock = this.wakeLock;
        this.wakeLock = null;
        await lock?.release();
      }
    } catch { /* browsers already keep the screen on for most playing videos */ }
  }
}
