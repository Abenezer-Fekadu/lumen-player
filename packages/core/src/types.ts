import type { Labels, PlayerConfig } from './config';

export type SourceType = 'hls' | 'dash' | 'file';

export interface ExternalTextTrack {
  label: string;
  language?: string;
  /** URL of a .vtt or .srt file. */
  src?: string;
  /** Raw VTT/SRT text; use this for local subtitle files. */
  content?: string;
  default?: boolean;
}

/** A separate audio file played in step with the video: a dub, a commentary, a better mix. */
export interface ExternalAudioTrack {
  label: string;
  language?: string;
  src: string;
  default?: boolean;
}

export interface Chapter {
  start: number;
  title: string;
}

/** A range the viewer can jump over. `credits` offers the next item when there is one. */
export interface SkipMarker {
  kind: 'intro' | 'recap' | 'credits';
  start: number;
  end: number;
}

export interface DrmConfig {
  type: 'widevine' | 'fairplay' | 'playready' | 'clearkey';
  licenseServer: string;
  headers?: Record<string, string>;
  certificateUrl?: string;
}

export interface MediaItem {
  src: string;
  /** Stable identity used to remember the position. Defaults to a hash of `src`. */
  id?: string;
  /** Detected from the URL when omitted. */
  type?: SourceType;
  /** It is known to be sound without a picture, whatever its address looks like. The screen for music then shows from the start. */
  sound?: boolean;
  /** Plays as if incognito mode were on: it leaves no history, and the lock screen does not name it. */
  private?: boolean;
  title?: string;
  subtitle?: string;
  poster?: string;
  /** Small picture for the list of episodes and the ambient light. Defaults to `poster`. */
  picture?: string;
  headers?: Record<string, string>;
  drm?: DrmConfig;
  textTracks?: ExternalTextTrack[];
  audioTracks?: ExternalAudioTrack[];
  /** Items with the same value share the intro and outro marks a viewer sets. Defaults to this item alone. */
  series?: string;
  /** Kept in the history so your app can open the item again. Leave out signed or private URLs. */
  ref?: string;
  chapters?: Chapter[];
  markers?: SkipMarker[];
  /** WebVTT storyboard with `sprite.jpg#xywh=` cues, for seek previews. */
  thumbnails?: string;
  startTime?: number;
}

export interface Quality {
  id: string;
  height: number;
  bitrate?: number;
}

export interface MediaTrack {
  id: string;
  label: string;
  language?: string;
}

export type ErrorCode = 'network' | 'unsupported' | 'decode' | 'drm' | 'unknown';

export interface PlayerError {
  code: ErrorCode;
  /** Technical detail for logs. Show `labels.errors[code]` to viewers. */
  detail?: string;
}

/** What an engine reports. Everything else in the state is owned by the core. */
export interface EngineState {
  ready: boolean;
  paused: boolean;
  waiting: boolean;
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  isLive: boolean;
  videoWidth: number;
  videoHeight: number;
  qualities: Quality[];
  /** Height currently being played, whatever the selection is. */
  activeHeight: number;
  audioTracks: MediaTrack[];
  audioTrackId: string | null;
  engineTextTracks: MediaTrack[];
  pip: boolean;
  /** Subtitle lines from an in-stream track the engine wants the UI to draw. */
  engineCues: string[];
}

/** `original` shows one pixel as one pixel; shapes such as `16:9` stretch the picture to that shape. */
export type Fit = 'contain' | 'cover' | 'fill' | 'original' | '16:9' | '4:3' | '21:9';

/** A TV or speaker the video can be sent to. */
export interface CastDevice { id: string; name: string; /** What it is, such as "Chromecast". */ about?: string }
export interface CastState {
  /** There is something to choose from, or the platform has its own chooser. */
  available: boolean;
  status: 'off' | 'connecting' | 'on';
  /** Name of the device in use. */
  device: string | null;
  devices: CastDevice[];
}
/** Sending the video to another screen. While connected, the engine passes everything on to that screen. */
export interface CastAdapter {
  /** Looks for devices while on. */
  scan?(on: boolean): void;
  connect?(id: string): void | Promise<void>;
  /** For platforms with a chooser of their own. */
  prompt?(): void | Promise<void>;
  /** Opens the system's screen mirroring. */
  mirror?(): void;
  disconnect(): void;
  /** WebVTT of the separate subtitles in use, for devices that can draw them. */
  setText?(vtt: string | null): void;
}

export interface EngineSink {
  cast(patch: Partial<CastState>): void;
  /** The other screen could not play this. */
  castFailed(reason?: 'network' | 'format', code?: number): void;
  update(patch: Partial<EngineState>): void;
  ended(): void;
  error(error: PlayerError): void;
}

export interface EngineFeatures {
  pip: boolean;
  /** False on platforms where only hardware buttons may set volume. */
  volume: boolean;
  /** The viewer can change the brightness, by the screen or by dimming the picture. */
  brightness?: boolean;
}

/** An audio file the core keeps in step with the video. */
export interface AudioCompanion {
  time(): number;
  play(): void;
  pause(): void;
  seek(time: number): void;
  setRate(rate: number): void;
  setVolume(volume: number, muted: boolean): void;
  destroy(): void;
}

/** Implement this to add a playback backend (libVLC, Shaka, Cast, ...). */
/** Sounds of the phone that a song can become. */
export type Tone = 'ringtone' | 'notification' | 'alarm';

/** What is known about a file. Everything may be missing. */
export interface MediaFacts {
  title?: string; artist?: string; album?: string; genre?: string; year?: string;
  /** Bytes, and milliseconds since 1970. */ size?: number; modified?: number; path?: string;
  width?: number; height?: number; frameRate?: number; videoCodec?: string;
  audioCodec?: string; /** Hertz. */ sampleRate?: number; channels?: number; /** Bits per second, of the whole file. */ bitrate?: number;
}

/** Something that sound can come out of. */
export interface Speaker { id: string; /** '' when it is only known by its kind. */ name: string; kind: 'phone' | 'headphones' | 'bluetooth' | 'speaker' | 'tv' | 'usb' | 'car'; /** The sound comes out of it now. */ on?: boolean }
export interface SpeakerChooser {
  /** Tells what is connected, now and whenever that changes. */
  watch(run: (all: Speaker[]) => void): () => void;
  /** `null` leaves it to the device. */
  choose(id: string | null): void;
  /** Opens the place where others can be connected. */
  more?(): void;
}

export interface MediaEngine {
  readonly name: string;
  readonly features: EngineFeatures;
  attach(sink: EngineSink, config: PlayerConfig): void;
  /** Must cancel whatever was loading before. */
  load(item: MediaItem & { type: SourceType }, startTime: number): void | Promise<void>;
  unload(): void;
  play(): void | Promise<void>;
  pause(): void;
  seek(time: number): void;
  setVolume(volume: number, muted: boolean): void;
  /** When present, the volume slider moves the device's own media volume (0 to 1) instead of the player's. */
  readonly deviceVolume?: { get(): number; set(volume: number): void };
  setRate(rate: number): void;
  /** `null` means automatic. */
  setQuality(id: string | null): void;
  /** Ceiling for automatic quality, from the power policy. */
  setMaxHeight(height: number | null): void;
  setAudioTrack(id: string): void;
  setTextTrack(id: string | null): void;
  /** Needed for `audioTracks` on items and for audio files added by the viewer. */
  openAudio?(track: ExternalAudioTrack, onError: () => void): AudioCompanion;
  readonly cast?: CastAdapter;
  /** Saves what is on the screen as a picture, in full size. Rejects when that is not possible. */
  snapshot?(name: string): Promise<void>;
  /** Whether `clip` can cut the open item. */
  readonly canClip?: boolean;
  /** Makes a file of a part and offers it to other apps. False when `stopClip` ended it. */
  clip?(from: number, to: number, name: string, progress: (done: number) => void): Promise<boolean>;
  stopClip?(): void;
  /** Without a picture nothing is decoded for it, which saves battery. */
  setPicture?(on: boolean): void;
  /** What is open is a song: sound without a picture of its own. */
  readonly music?: boolean;
  /** Makes the open song a sound of the phone. `asking` calls when the viewer has to allow that first. */
  setTone?(kind: Tone, asking: () => void): Promise<boolean>;
  readonly speakers?: SpeakerChooser;
  /** The song that is open goes on by itself and fades out, while the next `load` begins and fades in. False when that cannot be. */
  crossfade?(seconds: number): boolean;
  /** What the open file says about itself. */
  details?(item: MediaItem): Promise<MediaFacts>;
  /** The `audio` options about how it sounds do something here. */
  readonly tunes?: boolean;
  getBrightness?(): Promise<number>;
  /** `null` gives control back to the device. */
  setBrightness?(value: number | null): void;
  setPip?(on: boolean): void | Promise<void>;
  /** The UI is hidden, so progress can be reported less often. */
  setIdle?(idle: boolean): void;
  configure?(config: PlayerConfig): void;
  destroy(): void;
}

export interface CustomControl {
  id: string;
  label: string;
  /** SVG path data on a 24x24 grid; works on web and native. */
  icon: string;
  slot?: 'top' | 'bottom';
  active?: boolean;
  onPress(player: PlayerLike): void;
}

export interface SubtitleSearchState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  query: string;
  language: string;
  results: SubtitleResult[];
  /** The result being downloaded. */
  busyId: string | null;
  error: SubtitleErrorCode | null;
}

export interface SubtitleResult {
  id: string;
  label: string;
  language?: string;
  detail?: string;
}

export type SubtitleErrorCode = 'key' | 'limit' | 'network';
export class SubtitleError extends Error {
  constructor(readonly code: SubtitleErrorCode) { super(code); }
}

export interface SubtitleQuery {
  title: string;
  season?: number;
  episode?: number;
  year?: number;
  language: string;
  item: MediaItem;
}

/** Where "Find subtitles online" looks. `openSubtitles()` is built in; write your own for another service. */
/** What is known about a piece of music. */
export interface Song { title: string; artist?: string; album?: string; /** Seconds. */ duration?: number }
export interface LyricsResult { id: string; title: string; artist: string; album?: string; duration?: number; /** The lines have times. */ /** False when it may be another song, so that the viewer has to choose. */ sure?: boolean; synced: boolean; /** LRC or plain text. */ text: string }
/** Finds the words of songs. The likeliest go first. Fails with a `SubtitleError`. */
export interface LyricsProvider { name: string; search(song: Song): Promise<LyricsResult[]> }

export interface SubtitleProvider {
  name: string;
  search(query: SubtitleQuery): Promise<SubtitleResult[]>;
  /** Returns the SRT or WebVTT text. */
  download(result: SubtitleResult): Promise<string>;
  /** For services that need a key from the viewer. */
  setup?: { label: string; hint: string; ready(): boolean; save(value: string): void | Promise<void> };
}

export interface PickedFile { name: string; src?: string; content?: string }
/** Lets the viewer add files from inside the player, and keep subtitles. */
export interface FileAdapter {
  pick?(kind: 'audio' | 'subtitles'): Promise<PickedFile[]>;
  save?(name: string, text: string): void | Promise<void>;
}

export interface HistoryEntry {
  key: string;
  title?: string;
  subtitle?: string;
  poster?: string;
  ref?: string;
  /** Where it last stopped, in seconds. */
  time: number;
  duration: number;
  /** When it was last watched, in milliseconds since 1970. */
  at: number;
  finished: boolean;
}

/** A stretch of listening that happened outside the player, for `player.addListened`. Times in seconds. */
export interface Listened {
  item: MediaItem;
  /** When it ended, in milliseconds since 1970. */
  at: number;
  /** Where the song was by then. */
  time: number; duration: number; finished: boolean;
  /** How long this stretch was, and how long the song was heard by then in all. */
  seconds: number; heard: number;
  /** The song counts as played: with this stretch, and by now. */
  play: boolean; counted: boolean;
}

export interface PlayerState extends EngineState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** What the viewer asked for; stays true while buffering. */
  wantsPlay: boolean;
  started: boolean;
  ended: boolean;
  error: PlayerError | null;
  item: MediaItem | null;
  playlist: MediaItem[];
  index: number;
  volume: number;
  muted: boolean;
  rate: number;
  fit: Fit;
  /** Only the sound plays. */
  audioOnly: boolean;
  /** What comes next is in no order. */
  shuffled: boolean;
  /** What the sound can come out of. Empty when that cannot be chosen. */
  speakers: Speaker[];
  /** The one the viewer chose, or null for whatever the device prefers. */
  speakerId: string | null;
  /** What the open file says about itself, once somebody asked with `readFacts()`. */
  facts: MediaFacts | null;
  /** The words of the song fill the screen. */
  reading: boolean;
  cast: CastState;
  /** Selected quality id, or `null` for automatic. */
  qualityId: string | null;
  textTracks: MediaTrack[];
  textTrackId: string | null;
  textOffset: number;
  textScale: number;
  cues: string[];
  /** Subtitles in another language, shown under the first. */
  secondTrackId: string | null;
  secondOffset: number;
  secondCues: string[];
  /** A part that is played over and over once it has both ends. */
  part: { start: number | null; end: number | null } | null;
  /** How fast that part plays, as a part of `rate`. */
  partRate: number;
  /** How much of a clip of the part is made, from 0 to 1, while that goes on. */
  clipping: number | null;
  /** From the item, its chapters, or the viewer's own marks. */
  markers: SkipMarker[];
  marker: SkipMarker | null;
  audioOffset: number;
  /** Saved moments in this video, in order. */
  bookmarks: Bookmark[];
  /** The viewer gave this one a heart. */
  favourite: boolean;
  /** The moment whose name is being changed. */
  renaming: number | null;
  /** 0 to 1. */
  brightness: number;
  subtitleSearch: SubtitleSearchState;
  /** Minutes chosen, `end` for the end of this video, or `null`. */
  sleep: number | 'end' | null;
  /** When the sleep timer pauses, in milliseconds since 1970. */
  sleepAt: number | null;
  /** The connection dropped and the player is trying again by itself. */
  reconnecting: boolean;
  fullscreen: boolean;
  controlsVisible: boolean;
  locked: boolean;
  /** The device says its battery is low or in low-power mode. */
  deviceLowPower: boolean;
  powerSave: boolean;
  customControls: CustomControl[];
}

/** A moment the viewer saved. */
export interface Bookmark { time: number; name?: string }
/** The moments saved in one video. */
export interface BookmarkEntry { key: string; title?: string; ref?: string; poster?: string; duration: number; /** When it last changed. */ at: number; marks: Bookmark[] }

/** Something the viewer gave a heart. */
export interface FavouriteEntry { key: string; title?: string; subtitle?: string; ref?: string; poster?: string; /** It is sound without a picture. */ sound?: boolean; duration: number; at: number }

export interface PlayerEvents {
  play: void;
  pause: void;
  ended: MediaItem;
  itemchange: MediaItem | null;
  seek: number;
  error: PlayerError;
  configchange: PlayerConfig;
  /** Fired about every 5s of playback, for "continue watching" rows. */
  progress: { item: MediaItem; time: number; duration: number };
  historychange: void;
  bookmarkschange: void;
  favouriteschange: void;
  /** A short message for the viewer. */
  notice: string;
  destroy: void;
}

export interface PlayerLike {
  readonly config: PlayerConfig;
  readonly labels: Labels;
  getState(): PlayerState;
}

export interface StorageAdapter {
  get(key: string): string | null | Promise<string | null>;
  set(key: string, value: string): void | Promise<void>;
  remove(key: string): void | Promise<void>;
}
