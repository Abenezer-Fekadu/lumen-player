import type { ErrorCode, PlayerState, StorageAdapter } from './types';
import type { PlayerPlugin } from './player';

export interface Theme {
  /** Progress, active states and focus. */
  accent: string;
  /** Text and icons drawn on top of `accent`. */
  onAccent: string;
  /** Text and icons drawn over video. */
  foreground: string;
  /** Menus and sheets. Keep it opaque: blurring over video costs GPU every frame. */
  surface: string;
  /** Letterbox colour. True black lets OLED pixels switch off. */
  backdrop: string;
  radius: number;
  /** Scales buttons and text. */
  scale: number;
  fontFamily: string | null;
}

export interface ControlFlags {
  title: boolean;
  seekButtons: boolean;
  volume: boolean;
  time: boolean;
  subtitles: boolean;
  settings: boolean;
  speed: boolean;
  quality: boolean;
  audio: boolean;
  pip: boolean;
  airplay: boolean;
  fullscreen: boolean;
  fit: boolean;
  lock: boolean;
  playlist: boolean;
  skipMarkers: boolean;
}

export interface Labels {
  play: string; pause: string; replay: string; back: string; forward: string;
  mute: string; unmute: string; volume: string; seek: string;
  subtitles: string; off: string; settings: string; quality: string; auto: string;
  speed: string; normal: string; audio: string; pip: string; airplay: string;
  fullscreen: string; exitFullscreen: string; fill: string; fitScreen: string;
  lock: string; unlock: string; next: string; previous: string;
  skipIntro: string; skipRecap: string; skipCredits: string; nextEpisode: string;
  batterySaver: string; subtitleDelay: string; subtitleSize: string;
  live: string; retry: string; close: string; backToMenu: string; upTo: string;
  errors: Record<ErrorCode, string>;
}

export interface PlayerConfig {
  autoplay: boolean;
  loop: boolean;
  muted: boolean;
  volume: number;
  rate: number;
  rates: number[];
  /** Seconds moved by the skip buttons, double-tap and arrow keys. */
  seekStep: number;
  fit: PlayerState['fit'];
  autoNext: boolean;
  /** BCP-47 codes, matched on the language part. */
  preferredAudioLanguage: string | null;
  preferredTextLanguage: string | null;
  remember: { position: boolean; preferences: boolean };
  /** Keep playing with the app in the background (native only). */
  background: boolean;
  controls: ControlFlags;
  /** Milliseconds without input before the controls hide. */
  hideDelay: number;
  /** Set `longPressRate` to 0 to turn hold-to-speed-up off. */
  gestures: { doubleTapSeek: boolean; longPressRate: number };
  keyboard: boolean;
  theme: Theme;
  subtitles: { color: string; background: string; scale: number };
  labels: Labels;
  power: {
    /** `auto` follows the device's battery or low-power mode. */
    saver: 'auto' | 'on' | 'off';
    /** Never pick automatic qualities above this. */
    maxHeight: number | null;
    saverMaxHeight: number;
    /** Don't decode more pixels than the player shows (web; native engines do this themselves). */
    capToPlayerSize: boolean;
    bufferSeconds: number;
  };
  storage: StorageAdapter | null;
  plugins: PlayerPlugin[];
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends unknown[] | StorageAdapter | null | ((...a: never[]) => unknown)
    ? T[K]
    : T[K] extends object ? DeepPartial<T[K]> : T[K];
};
export type PlayerOptions = DeepPartial<PlayerConfig>;

export const defaultLabels: Labels = {
  play: 'Play', pause: 'Pause', replay: 'Watch again', back: 'Back {n} seconds', forward: 'Forward {n} seconds',
  mute: 'Mute', unmute: 'Unmute', volume: 'Volume', seek: 'Seek',
  subtitles: 'Subtitles', off: 'Off', settings: 'Settings', quality: 'Quality', auto: 'Auto',
  speed: 'Speed', normal: 'Normal', audio: 'Audio', pip: 'Picture in picture', airplay: 'AirPlay',
  fullscreen: 'Full screen', exitFullscreen: 'Exit full screen', fill: 'Fill screen', fitScreen: 'Fit to screen',
  lock: 'Lock controls', unlock: 'Unlock controls', next: 'Next', previous: 'Previous',
  skipIntro: 'Skip intro', skipRecap: 'Skip recap', skipCredits: 'Skip credits', nextEpisode: 'Next episode',
  batterySaver: 'Battery saver', subtitleDelay: 'Delay', subtitleSize: 'Size',
  live: 'Live', retry: 'Try again', close: 'Close', backToMenu: 'Back', upTo: 'Up to {n}',
  errors: {
    network: 'The video could not be reached. Check the link or your connection.',
    unsupported: 'This device cannot play this video format.',
    decode: 'Playback stopped because part of the video is damaged.',
    drm: 'This video is protected and could not be unlocked.',
    unknown: 'Something went wrong while playing this video.',
  },
};

export const defaultConfig: PlayerConfig = {
  autoplay: false, loop: false, muted: false, volume: 1, rate: 1,
  rates: [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2],
  seekStep: 10, fit: 'contain', autoNext: true,
  preferredAudioLanguage: null, preferredTextLanguage: null,
  remember: { position: true, preferences: true },
  background: false,
  controls: {
    title: true, seekButtons: true, volume: true, time: true, subtitles: true, settings: true, speed: true,
    quality: true, audio: true, pip: true, airplay: true, fullscreen: true, fit: true, lock: true,
    playlist: true, skipMarkers: true,
  },
  hideDelay: 3000,
  gestures: { doubleTapSeek: true, longPressRate: 2 },
  keyboard: true,
  theme: {
    accent: '#ffb23e', onAccent: '#1d1203', foreground: '#ffffff', surface: '#17181c', backdrop: '#000000',
    radius: 12, scale: 1, fontFamily: null,
  },
  subtitles: { color: '#ffffff', background: 'rgba(0,0,0,0.62)', scale: 1 },
  labels: defaultLabels,
  power: { saver: 'auto', maxHeight: null, saverMaxHeight: 720, capToPlayerSize: true, bufferSeconds: 30 },
  storage: null,
  plugins: [],
};

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype;

/** Merges plain objects deeply. Arrays, class instances and functions are replaced. */
export function mergeConfig<T extends object>(base: T, patch: DeepPartial<T> | undefined): T {
  const out = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (value === undefined || key === '__proto__') continue;
    out[key] = key !== 'storage' && isPlain(value) && isPlain(out[key]) ? mergeConfig(out[key] as object, value) : value;
  }
  return out as T;
}
