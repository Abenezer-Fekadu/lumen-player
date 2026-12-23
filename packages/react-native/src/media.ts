import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import type { VideoPlayer as NativePlayer } from 'expo-video';
import type { CastAdapter, CastDevice, CastState, EngineSink, MediaItem, SourceType } from '@lumen-player/core';

interface Shown { title: string; artist: string; artwork: string; uri: string; next: boolean; previous: boolean; step: number; stepBack: number }
interface Sound { skipSilence: boolean; equaliser: string; boost: number; level: boolean; unplug: boolean; channels: string }
interface Remote { time: number; duration: number; paused: boolean; waiting: boolean; ended: boolean; failed: boolean; reason: '' | 'network' | 'format'; code: number }
interface Events {
  /** Another app shared something while this one runs. Ask with `takeShared`. */
  shared: Record<string, never>;
  command: { name: 'next' | 'previous' };
  devices: { devices: CastDevice[] };
  cast: { status: CastState['status']; device: string | null; failed: boolean };
  remote: Remote;
}
/** The Android side: playing on while the app is away, and sending videos to TVs. */
export interface MediaModule {
  attach(player: NativePlayer, stay: boolean): void;
  detach(): void;
  show(what: Shown | null): void;
  setPicture(on: boolean): void;
  /** How a player sounds. */
  tune(player: NativePlayer, sound: Sound): void;
  /** Hides the system's own buttons while a video fills the screen. */
  setImmersive(on: boolean): void;
  /** Call this before a player other than the attached one is released. */
  untune(player: NativePlayer): void;
  /** Answers once the phone is held this way. False when another question replaced it. */
  waitForTurn(wide: boolean): Promise<boolean>;
  /** Saves the picture on the screen among the phone's pictures. */
  snapshot(player: NativePlayer, name: string): Promise<void>;
  /** A picture of a video for a list, as the address of a small file. '' when it has none, null when dropped. */
  thumb(uri: string): Promise<string | null>;
  /** The name of a file that another app handed over. */
  nameOf(uri: string): Promise<string | null>;
  /** What another app shared with this one, once: files, or a text with a link in it. */
  takeShared(): { files: string[]; text: string | null } | null;
  /** What a music file says about itself. `cover` is the address of a small file, or ''. */
  tags(uri: string): Promise<{ title: string; artist: string; album: string; cover: string }>;
  dropThumb(uri: string): void;
  /** A small picture of a moment in a video file, as an address. */
  frame(uri: string, headers: Record<string, string>, time: number, size: number): Promise<string | null>;
  /** Closes the file that `frame` keeps open. */
  endFrames(): void;
  scan(on: boolean): void;
  connect(id: string): void;
  disconnect(): void;
  mirror(): void;
  castLoad(item: { uri: string; type: SourceType; title: string; artwork: string; start: number; text: string | null }): void;
  castText(vtt: string | null): void;
  castPlay(): void;
  castPause(): void;
  castSeek(time: number): void;
  castVolume(volume: number): void;
  addListener<K extends keyof Events>(name: K, run: (e: Events[K]) => void): { remove(): void };
}
export const media = Platform.OS === 'android' ? requireOptionalNativeModule<MediaModule>('LumenMedia') : null;

/** Chromecast and DLNA. The TV loads the video itself; files on the phone are served to it over the Wi-Fi. */
export class DeviceCast implements CastAdapter {
  on = false;
  /** Where the other screen is. */
  time = 0;
  private subs: { remove(): void }[] = [];
  private level = -1;
  private text: string | null = null;

  constructor(private native: MediaModule, private moved: (on: boolean) => void) {}

  attach(sink: EngineSink) {
    sink.cast({ available: true });
    this.subs = [
      this.native.addListener('devices', ({ devices }) => sink.cast({ devices })),
      this.native.addListener('cast', ({ status, device, failed }) => {
        const was = this.on;
        this.on = status === 'on';
        sink.cast({ status, device });
        if (this.on !== was) this.moved(this.on);
        if (failed) sink.castFailed();
      }),
      this.native.addListener('remote', (r) => {
        if (!this.on) return;
        if (r.failed) { sink.castFailed(r.reason || undefined, r.code); return this.disconnect(); }
        this.time = r.time;
        sink.update({ ready: true, currentTime: r.time, bufferedEnd: r.time, paused: r.paused, waiting: r.waiting, ...(r.duration > 0 && { duration: r.duration }) });
        if (r.ended) sink.ended();
      }),
    ];
  }

  scan(on: boolean) { this.native.scan(on); }
  connect(id: string) { this.native.connect(id); }
  disconnect() { this.native.disconnect(); }
  mirror() { this.native.mirror(); }
  /** Text that comes before the video it belongs to goes along with it. */
  setText(vtt: string | null) { this.text = vtt; this.native.castText(vtt); }

  load(item: MediaItem & { type: SourceType }, start: number) {
    this.time = start;
    this.level = -1;
    this.native.castLoad({ uri: item.src, type: item.type, title: item.title ?? '', artwork: item.poster ?? '', start, text: this.text });
    this.text = null;
  }
  play() { this.native.castPlay(); }
  pause() { this.native.castPause(); }
  seek(time: number) { this.time = time; this.native.castSeek(time); }
  /** The TV keeps its own volume until the viewer changes it here. */
  volume(v: number) { if (this.on && this.level >= 0 && v !== this.level) this.native.castVolume(v); this.level = v; }

  destroy() { this.subs.forEach((s) => s.remove()); if (this.on) this.disconnect(); this.scan(false); }
}
