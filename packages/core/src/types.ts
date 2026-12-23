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
  title?: string;
  subtitle?: string;
  poster?: string;
  headers?: Record<string, string>;
  drm?: DrmConfig;
  textTracks?: ExternalTextTrack[];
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

export interface EngineSink {
  update(patch: Partial<EngineState>): void;
  ended(): void;
  error(error: PlayerError): void;
}

export interface EngineFeatures {
  pip: boolean;
  /** False on platforms where only hardware buttons may set volume. */
  volume: boolean;
}

/** Implement this to add a playback backend (libVLC, Shaka, Cast, ...). */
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
  setRate(rate: number): void;
  /** `null` means automatic. */
  setQuality(id: string | null): void;
  /** Ceiling for automatic quality, from the power policy. */
  setMaxHeight(height: number | null): void;
  setAudioTrack(id: string): void;
  setTextTrack(id: string | null): void;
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
  fit: 'contain' | 'cover';
  /** Selected quality id, or `null` for automatic. */
  qualityId: string | null;
  textTracks: MediaTrack[];
  textTrackId: string | null;
  textOffset: number;
  textScale: number;
  cues: string[];
  marker: SkipMarker | null;
  fullscreen: boolean;
  controlsVisible: boolean;
  locked: boolean;
  /** The device says its battery is low or in low-power mode. */
  deviceLowPower: boolean;
  powerSave: boolean;
  customControls: CustomControl[];
}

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
