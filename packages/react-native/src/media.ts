import { requireOptionalNativeModule } from 'expo';
import { AppState, Platform } from 'react-native';
import type { VideoPlayer as NativePlayer } from 'expo-video';
import type { CastAdapter, CastDevice, CastState, EngineSink, MediaFacts, MediaItem, SourceType, Speaker, Tone } from '@lumen-player/core';

interface Shown { title: string; artist: string; artwork: string; uri: string; next: boolean; previous: boolean; step: number; stepBack: number; /** For the widget: who it is, or '' for what nobody else should see. */ key: string; liked: boolean | null; /** When the sleep timer stops it. 0 when it does not, -1 after this one, null when there is no such timer. */ sleepAt: number | null }
interface Sound { skipSilence: boolean; equaliser: string; boost: number; level: boolean; unplug: boolean; channels: string }
/** Colours such as #17181c. */
export interface WidgetLook { panel: string; raised: string; ink: string; dim: string; accent: string; onAccent: string }
interface Remote { time: number; duration: number; paused: boolean; waiting: boolean; ended: boolean; failed: boolean; reason: '' | 'network' | 'format'; code: number }
interface Events {
  /** Another app shared something while this one runs. Ask with `takeShared`. */
  shared: Record<string, never>;
  command: { name: 'next' | 'previous' | 'like' | 'sleep' };
  /** The widget wants to go on with something. Ask with `takeResume`. */
  resume: Record<string, never>;
  devices: { devices: CastDevice[] };
  cast: { status: CastState['status']; device: string | null; failed: boolean };
  remote: Remote;
  speakers: { all: Speaker[] };
  /** How much of a clip is made, from 0 to 1. */
  clip: { done: number };
  /** Something in the home network was found. */
  home: Home;
}
/** A computer or drive that shares folders ('smb'), or a media server ('dlna'), in the same network. */
export interface Home { id: string; kind: 'smb' | 'dlna'; name: string; host: string; user?: string; password?: string }
export interface HomeFile {
  /** Leads further into a folder, or to a file. */
  path: string; name: string; folder: boolean;
  /** Bytes, and milliseconds since 1970. */
  size: number; modified: number;
  /** Only media servers tell the rest. `address` can be played as it is. */
  address: string; duration: number; width: number; height: number; sound: boolean; artist: string; captions: string;
}
/** The Android side: playing on while the app is away, and sending videos to TVs. */
export interface MediaModule {
  attach(player: NativePlayer, stay: boolean): void;
  detach(): void;
  show(what: Shown | null): void;
  setPicture(on: boolean): void;
  /** How a player sounds. */
  tune(player: NativePlayer, sound: Sound): void;
  /** The first goes quiet while the second, still empty, comes up with its first sound. False when that cannot be done. */
  crossfade(from: NativePlayer, to: NativePlayer, seconds: number): boolean;
  /** Makes a song on the phone as loud as the others. '' leaves it as it is. */
  normalise(player: NativePlayer, uri: string): void;
  /** While on, `speakers` tells what is connected. */
  watchSpeakers(on: boolean): void;
  chooseSpeaker(id: string | null): void;
  moreSpeakers(): void;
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
  /** A picture for the screen of music, made out of a scene of a video or a cover with bars. '' when the picture can stay as it is. */
  artwork(uri: string): Promise<string>;
  /** The name of a file that another app handed over. */
  nameOf(uri: string): Promise<string | null>;
  /** What another app shared with this one, once: files, or a text with a link in it. */
  takeShared(): { files: string[]; text: string | null } | null;
  /** Draws lines of a song as a picture in the colours of its cover, and gives its address. `colour` is for songs without one. */
  lyricsCard(lines: string[], title: string, artist: string, cover: string, colour: number): Promise<string>;
  /** Opens the system's sheet for a file that this module made. */
  share(uri: string, type: string): void;
  /** Makes a file for `share` out of a part of a video or song. Null when `stopClip` stopped it. */
  clip(uri: string, from: number, to: number, name: string, sound: boolean): Promise<string | null>;
  stopClip(): void;
  keepCar(json: string): void;
  /** The settings that also hold for music that plays without the app. */
  followAlone(json: string): void;
  /** What was heard without the app since the last time, as JSON. */
  heardAlone(): Promise<string>;
  homeSearch(): Promise<boolean>;
  homeLook(host: string): Promise<Home>;
  homeList(home: Home, path: string): Promise<string>;
  homeAddress(home: Home, path: string): Promise<string>;
  homeText(home: Home, path: string): Promise<string>;
  homeForget(id: string): void;
  /** What the widget asks to go on with, once: its key in the history. */
  takeResume(): string | null;
  /** Whether the app has a widget and the home screen takes one from it. */
  canOfferWidget(): boolean;
  /** Asks the viewer to put the widget on the home screen. */
  offerWidget(): boolean;
  paintWidget(look: WidgetLook): void;
  /** Forgets what the widget remembers unless it is one of these. */
  keepWidget(keys: string[], title: string, artist: string, songs: string): void;
  /** What plays without the app, begun on the widget: a song of the phone, and where it is in seconds. */
  playsAlone(): Promise<{ uri: string; at: number; shuffled: boolean; sleep: number } | null>;
  /** The hearts that were given and taken back without the app since the last time, as JSON. */
  lovedAlone(): Promise<string>;
  /** What a music file says about itself. `cover` is the address of a small file, or ''. */
  tags(uri: string): Promise<{ title: string; artist: string; album: string; genre?: string; cover: string }>;
  /** What a file on the phone says about itself, for people who want to know more. */
  details(uri: string): Promise<MediaFacts>;
  /** Looks at the sound of a player for `levels`. */
  watch(player: NativePlayer, on: boolean): void;
  /** How loud it is now, from low notes to high ones, each from 0 to 1. */
  levels(): number[];
  /** Whether the viewer lets this app change the sounds of the phone. `askTone` opens the page for it. */
  canSetTone(): boolean;
  askTone(): void;
  setTone(uri: string, title: string, kind: Tone): Promise<void>;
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

/**
 * Makes a song on the phone its ringtone, or the sound of notifications or alarms. The first time, Android has a page
 * where the viewer allows that: `asking` is called, and this waits until they are back. False when they said no.
 * The app needs the permission `android.permission.WRITE_SETTINGS`.
 */
export async function setTone(uri: string, title: string, kind: Tone, asking?: () => void): Promise<boolean> {
  if (!media) return false;
  if (!media.canSetTone()) {
    asking?.();
    const back = new Promise<void>((done) => {
      let left = false;
      const sub = AppState.addEventListener('change', (s) => { if (s !== 'active') left = true; else if (left) { sub.remove(); done(); } });
    });
    media.askTone();
    await back;
    if (!media.canSetTone()) return false;
  }
  await media.setTone(uri, title, kind);
  return true;
}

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
