import type { ErrorCode, FileAdapter, Fit, LyricsProvider, PlayerState, StorageAdapter, SubtitleErrorCode, SubtitleProvider, Tone, Speaker } from './types';
import type { FactName } from './facts';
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
  /** Lets viewers repeat a part. */
  part: boolean;
  quality: boolean;
  audio: boolean;
  pip: boolean;
  airplay: boolean;
  fullscreen: boolean;
  fit: boolean;
  lock: boolean;
  playlist: boolean;
  skipMarkers: boolean;
  /** Lets viewers mark where an intro and outro are. */
  editMarkers: boolean;
  /** Brightness on the left and volume on the right, shown with the controls. */
  sideSliders: boolean;
  /** Play and pause between the skip buttons at the bottom. */
  playButton: boolean;
  brightness: boolean;
  /** A button with the sleep timer, which also shows how long is left. */
  sleep: boolean;
  /** A camera button that saves the present picture. */
  snapshot: boolean;
  /** A picture of the moment under the finger while the timeline is dragged. */
  preview: boolean;
  /** Sending the video to a TV. */
  cast: boolean;
  /** A button that opens the list of episodes, or of whatever plays next. */
  episodes: boolean;
  /** Moments the viewer saves in a video, to go back to. */
  bookmarks: boolean;
  /** A heart for what the viewer likes. Needs `storage`. */
  favourites: boolean;
}

/** Buttons that can stand in either row of the player. */
export type ButtonName = 'cast' | 'sleep' | 'snapshot' | 'bookmarks' | 'pip' | 'episodes' | 'speed' | 'subtitles' | 'audio' | 'lock' | 'fit' | 'settings' | 'fullscreen';
export type ButtonPlace = 'top' | 'bottom' | 'off';

export interface Labels {
  play: string; pause: string; replay: string; back: string; forward: string;
  mute: string; unmute: string; volume: string; seek: string;
  subtitles: string; off: string; settings: string; quality: string; auto: string;
  speed: string; normal: string; audio: string; pip: string; airplay: string;
  fullscreen: string; exitFullscreen: string; fit: string; fits: Record<Fit, string>;
  lock: string; unlock: string; next: string; previous: string;
  skipIntro: string; skipRecap: string; skipCredits: string; nextEpisode: string;
  batterySaver: string; subtitleDelay: string; subtitleSize: string;
  live: string; retry: string; close: string; backToMenu: string; upTo: string;
  favourite: string; unfavourite: string; bookmarks: string; addBookmark: string; bookmarkAdded: string; bookmarkName: string; noBookmarks: string; saved: string; rename: string; remove: string; buttons: string; watching: string; picture: string; player: string;
  /** Names that fit under an icon. */
  short: Record<ButtonName, string>;
  brightness: string; audioDelay: string; originalAudio: string; addAudio: string; addSubtitles: string;
  saveSubtitles: string; findSubtitles: string; search: string; title: string; language: string; searching: string; noSubtitles: string; searchIn: string; showPicture: string; sound: string; lyrics: string; findLyrics: string; noLyrics: string; unsureLyrics: string; changeLyrics: string; synced: string; shareLyrics: string; shareHint: string; share: string; shareFailed: string; growLyrics: string; shrinkLyrics: string; lyricsTime: string; lyricsLater: string; lyricsEarlier: string; speakers: string; speakerAuto: string; speakerMore: string; speakerKinds: Record<Speaker['kind'], string>; details: string; facts: Record<FactName, string>; repeat: string; cover: string; more: string;
  subtitlesAdded: string; subtitlesSaved: string; notSaved: string; fileUnreadable: string; audioFailed: string; save: string; saveKey: string;
  markers: string; autoSkip: string; introStart: string; introEnd: string; outroStart: string; clearMarkers: string; skipped: string; markersHint: string;
  sleep: string; minutes: string; endOfVideo: string; sleeping: string; reconnecting: string;
  snapshot: string; snapshotSaved: string; snapshotFailed: string;
  covers: Record<'square' | 'disc' | 'flower', string>; waves: string; lookOfCover: string; shuffle: string; useAs: string; tones: Record<Tone, string>; toneSet: Record<Tone, string>; toneAsk: string; toneFailed: string;
  episodes: string; upNext: string; nowPlaying: string; ambient: string;
  sleepLeft: string; moreTime: string; audioOnly: string; subtitleStyle: string; secondSubtitles: string; secondHint: string; part: string; partHint: string; startHere: string; endHere: string; partStart: string; partEnd: string; partSpeed: string; partStop: string; partFrom: string; clip: string; clipping: string; clipFailed: string; clipStop: string; partUntil: string; choose: string; adjust: string; getSubtitles: string; getAudio: string; customise: string; subtitleSample: string; privateVideo: string;
  rotation: string; rotations: Record<PlayerConfig['rotation'], string>; rotate: string;
  cast: string; casting: string; castingHere: string; connecting: string; searchingDevices: string; stopCasting: string; mirror: string; castFailed: string; castUnreachable: string; castFormat: string; castHint: string;
  subtitleErrors: Record<SubtitleErrorCode, string>;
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
  /** Seconds for going back, when that should differ from `seekStep`. */
  seekBackStep: number | null;
  fit: PlayerState['fit'];
  autoNext: boolean;
  /** Soft light in the colours of the video around the picture. Off while saving battery. */
  ambient: boolean;
  /** Skip intros, recaps and credits without asking. */
  autoSkip: boolean;
  /** Times to reconnect by itself when the network drops during playback. */
  reconnect: number;
  /** BCP-47 codes, matched on the language part. */
  preferredAudioLanguage: string | null;
  preferredTextLanguage: string | null;
  remember: {
    position: boolean; preferences: boolean;
    /** What was watched and where it stopped, for lists like "Continue watching". */
    history: boolean;
    /** Counts songs and hours for `player.listened()`. They stay on the device. */
    plays: boolean;
  };
  /** Keep playing when the viewer leaves the app, with buttons in the notifications and on the lock screen (native only). `pip` shrinks to a small window instead. */
  background: boolean | 'pip';
  /** Nothing about what is watched is written down: no history, no positions, no subtitles, no choices. */
  incognito: boolean;
  /**
   * How a player that fills the screen turns (native only). `auto` follows how the phone is held, also when the
   * phone's own rotation is off. `system` leaves it to the phone.
   */
  rotation: 'auto' | 'system' | 'landscape' | 'portrait';
  controls: ControlFlags;
  /** Milliseconds without input before the controls hide. */
  hideDelay: number;
  /** Set `longPressRate` to 0 to turn hold-to-speed-up off. */
  gestures: {
    doubleTapSeek: boolean; longPressRate: number;
    /** Swipe up and down on the left (brightness) and right (volume) of a full-screen player. */
    brightness: boolean; volume: boolean;
  };
  layout: {
    seekButtons: 'bottom' | 'center';
    /** Where each button stands. One that is `off` can still be reached through the menu, unless `controls` turns it off. */
    buttons: Record<ButtonName, ButtonPlace>;
    /** Names under the icons. */
    buttonLabels: boolean;
    /** How dark the brightness and volume sliders are behind, from 0 (see-through) to 1. */
    sliderShade: number;
  };
  keyboard: boolean;
  theme: Theme;
  subtitles: {
    color: string;
    /** Of the second subtitles, when two are shown. */
    secondColor: string;
    /** Any CSS colour. `backgroundOpacity` applies to those written as #rrggbb; `rgba()` brings its own. */
    background: string; backgroundOpacity: number; scale: number;
    font: 'standard' | 'serif' | 'mono' | 'condensed'; bold: boolean;
    /** What keeps letters readable without a background. */
    edge: 'none' | 'shadow' | 'outline'; edgeColor: string;
    /** How far above the lower edge, as a part of the height. */
    position: number;
  };
  labels: Labels;
  /** Playing sound, with or without a picture (native only; the effects need Android). */
  audio: {
    /** How the cover of a song looks. */
    cover: 'square' | 'disc' | 'flower';
    /** Bars around the cover that move with the sound. */
    waves: boolean;
    /** Seconds in which one song goes over into the next. 0 is off. */
    crossfade: number;
    /** Every song on the device plays about as loud as the others. */
    normalise: boolean;
    /** Looks for the words of a song when it starts, to show them under the player. Otherwise when the viewer opens them. */
    lyrics: boolean;
    /** Whether the cover turns and the lines move: 'auto' follows what the viewer asked their device for. */
    motion: 'auto' | 'always' | 'never';
    /** Open videos as sound only. The picture is a tap away. */
    only: boolean;
    /** Keep playing sound without a picture when the viewer leaves the app, whatever `background` says. */
    background: boolean;
    /** Leave out silent parts while there is no picture. */
    skipSilence: boolean;
    equaliser: 'off' | 'bass' | 'treble' | 'voice' | 'soft';
    /** What each ear hears: `mono` mixes both sides, `left` and `right` play one side in both ears, `swap` exchanges them. */
    channels: 'stereo' | 'mono' | 'left' | 'right' | 'swap' | 'leftBoth' | 'rightBoth';
    /** Decibels louder than the file. */
    boost: number;
    /** Quiet parts louder and loud parts quieter. */
    level: boolean;
    /** Pause when headphones are taken out or lose their connection. */
    unplug: boolean;
    /** What happens to the sound of other apps. */
    others: 'pause' | 'lower' | 'mix';
  };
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
  files: FileAdapter | null;
  subtitleProvider: SubtitleProvider | null;
  /** Words to music. They are looked for when the viewer opens them. */
  lyricsProvider: LyricsProvider | null;
  plugins: PlayerPlugin[];
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends unknown[] | StorageAdapter | FileAdapter | SubtitleProvider | LyricsProvider | null | ((...a: never[]) => unknown)
    ? T[K]
    : T[K] extends object ? DeepPartial<T[K]> : T[K];
};
export type PlayerOptions = DeepPartial<PlayerConfig>;

export const defaultLabels: Labels = {
  play: 'Play', pause: 'Pause', replay: 'Watch again', back: 'Back {n} seconds', forward: 'Forward {n} seconds',
  mute: 'Mute', unmute: 'Unmute', volume: 'Volume', seek: 'Seek',
  subtitles: 'Subtitles', off: 'Off', settings: 'Settings', quality: 'Quality', auto: 'Auto',
  speed: 'Speed', normal: 'Normal', audio: 'Audio', pip: 'Picture in picture', airplay: 'AirPlay',
  fullscreen: 'Full screen', exitFullscreen: 'Exit full screen', 
  fit: 'Picture size', fits: { contain: 'Best fit', cover: 'Crop to fill', fill: 'Stretch', original: 'Original size', '16:9': '16:9', '4:3': '4:3', '21:9': '21:9' },
  lock: 'Lock controls', unlock: 'Unlock controls', next: 'Next', previous: 'Previous',
  skipIntro: 'Skip intro', skipRecap: 'Skip recap', skipCredits: 'Skip outro', nextEpisode: 'Next episode',
  batterySaver: 'Battery saver', subtitleDelay: 'Delay', subtitleSize: 'Size',
  live: 'Live', retry: 'Try again', close: 'Close', backToMenu: 'Back', upTo: 'Up to {n}',
  favourite: 'Add to favourites', unfavourite: 'Remove from favourites', bookmarks: 'Bookmarks', addBookmark: 'Bookmark this moment', bookmarkAdded: 'Bookmark added at {n}', bookmarkName: 'Name of the bookmark', noBookmarks: 'Save moments you want to come back to. They are kept for this video.', saved: 'Saved moments', rename: 'Rename', remove: 'Remove',
  buttons: 'Buttons', watching: 'Playback', picture: 'Picture', player: 'Player',
  short: { cast: 'Cast', sleep: 'Sleep', snapshot: 'Photo', bookmarks: 'Marks', pip: 'Pop out', episodes: 'List', speed: 'Speed', subtitles: 'Subtitles', audio: 'Audio', lock: 'Lock', fit: 'Size', settings: 'Settings', fullscreen: 'Full' },
  brightness: 'Brightness', audioDelay: 'Delay', originalAudio: 'Original audio', addAudio: 'Add audio file', addSubtitles: 'Add subtitle file',
  saveSubtitles: 'Save subtitle file', findSubtitles: 'Find subtitles online', search: 'Search', title: 'Title', language: 'Language',
  searching: 'Searching…', noSubtitles: 'No subtitles found. Try a shorter title or another language.',
  searchIn: 'Search in {n}', showPicture: 'Show the picture', sound: 'Sound', lyrics: 'Lyrics', findLyrics: 'Song and artist', noLyrics: 'No lyrics found. Try the name of the song and the artist.', unsureLyrics: 'None of these fits for certain. Choose the right one, or search in other words.', changeLyrics: 'Find other lyrics', synced: 'In time', shareLyrics: 'Share lines', shareHint: 'Tap the lines you want', share: 'Share', shareFailed: 'The picture could not be made', growLyrics: 'Lyrics on the whole screen', shrinkLyrics: 'Make the lyrics small', lyricsTime: 'Timing', lyricsLater: '{n} s later', lyricsEarlier: '{n} s earlier', details: 'Details',
  speakers: 'Play sound on', speakerAuto: 'Automatic', speakerMore: 'Connect another one', speakerKinds: { phone: 'This device', headphones: 'Headphones', bluetooth: 'Bluetooth', speaker: 'Speaker', tv: 'TV', usb: 'USB sound', car: 'Car' },
  facts: { title: 'Title', artist: 'Artist', album: 'Album', genre: 'Genre', year: 'Year', length: 'Length', format: 'Format', size: 'Size', picture: 'Picture', video: 'Video', audio: 'Audio', bitrate: 'Data rate', changed: 'Changed', location: 'Location' },
  repeat: 'Repeat', cover: 'Change the look of the cover', more: 'More',
  subtitlesAdded: 'Subtitles added', subtitlesSaved: 'Subtitle file saved', notSaved: 'The file could not be saved',
  fileUnreadable: 'That file could not be read', audioFailed: 'That audio file could not be played', save: 'Save', saveKey: 'Save key',
  markers: 'Intro and outro', autoSkip: 'Skip automatically', introStart: 'Intro starts here', introEnd: 'Intro ends here',
  outroStart: 'Outro starts here', clearMarkers: 'Remove my marks', skipped: 'Skipped',
  markersHint: 'Move to the right moment, then mark it. Marks are kept for every video in the same folder or series.',
  sleep: 'Sleep timer', minutes: '{n} minutes', endOfVideo: 'End of this video', sleeping: 'Paused by the sleep timer', reconnecting: 'Connection lost. Reconnecting…',
  covers: { square: 'Rounded', disc: 'Disc', flower: 'Flower' }, waves: 'Sound waves', lookOfCover: 'Cover', shuffle: 'Shuffle', useAs: 'Use this song as',
  tones: { ringtone: 'Ringtone', notification: 'Notification sound', alarm: 'Alarm sound' }, toneSet: { ringtone: 'This is your ringtone now', notification: 'This is your notification sound now', alarm: 'This is your alarm sound now' },
  toneAsk: 'Switch on “Allow modifying system settings”, then come back', toneFailed: 'The sound could not be changed',
  episodes: 'Episodes', upNext: 'Up next', nowPlaying: 'Now playing', ambient: 'Ambient light',
  snapshot: 'Save this picture', snapshotSaved: 'Picture saved', snapshotFailed: 'This picture could not be saved',
  sleepLeft: '{n} min left', moreTime: '10 minutes more', audioOnly: 'Sound only', subtitleStyle: 'Colours and style', part: 'Repeat a part', partHint: 'Mark where it starts, play on, and mark where it ends. It then plays over and over.', startHere: 'Start here', endHere: 'End here', partStart: 'Start', partEnd: 'End', partSpeed: 'Speed of this part', partStop: 'Stop repeating', partFrom: 'From {n}', clip: 'Share this part', clipping: 'Making the clip · {n}%', clipFailed: 'No clip could be made of this part', clipStop: 'Stop making the clip', partUntil: 'Until {n}', secondSubtitles: 'Second subtitles', secondHint: 'For two languages at once: add or find subtitles in the other language too, then choose them here.', choose: 'Choose', adjust: 'Adjust', getSubtitles: 'Add and save', getAudio: 'Add', customise: 'Customise the player', subtitleSample: 'This is how subtitles look', privateVideo: 'Private video',
  rotation: 'Rotation', rotations: { auto: 'Automatic', system: 'As the phone is set', landscape: 'Landscape', portrait: 'Portrait' }, rotate: 'Turn the picture',
  cast: 'Cast to a TV', casting: 'Playing on {n}', castingHere: 'Playing on another screen', connecting: 'Connecting to {n}…', searchingDevices: 'Looking for devices on this Wi-Fi…', stopCasting: 'Stop casting',
  mirror: 'Mirror the whole screen', castFailed: 'The device could not play this video', castUnreachable: 'The TV could not reach this phone. Both have to be on the same Wi-Fi, not a guest network, with any VPN off.', castFormat: 'The TV cannot play this kind of file. MP4 with H.264 video and AAC sound works on most.',
  castHint: 'The TV has to be on the same Wi-Fi as this phone.',
  subtitleErrors: {
    key: 'The service did not accept the key. Check it and save it again.',
    limit: 'The download limit for today has been reached.',
    network: 'The service could not be reached. Check your connection.',
  },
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
  seekStep: 10, seekBackStep: null, fit: 'contain', autoNext: true, ambient: true, autoSkip: false, reconnect: 4,
  preferredAudioLanguage: null, preferredTextLanguage: null,
  remember: { position: true, preferences: true, history: true, plays: false },
  background: false, incognito: false, rotation: 'auto',
  controls: {
    title: true, seekButtons: true, volume: true, time: true, subtitles: true, settings: true, speed: true, part: true,
    quality: true, audio: true, pip: true, airplay: true, fullscreen: true, fit: true, lock: true,
    playlist: true, skipMarkers: true, editMarkers: true, sideSliders: true, brightness: true, playButton: true, sleep: true, preview: true, snapshot: true, episodes: true, cast: true, bookmarks: true, favourites: true,
  },
  hideDelay: 3000,
  gestures: { doubleTapSeek: true, longPressRate: 2, brightness: true, volume: true },
  layout: {
    seekButtons: 'bottom', sliderShade: 0.3, buttonLabels: false,
    buttons: {
      cast: 'top', sleep: 'top', snapshot: 'top', bookmarks: 'top', pip: 'top', episodes: 'top', settings: 'top',
      speed: 'off', subtitles: 'bottom', audio: 'bottom', lock: 'bottom', fit: 'bottom', fullscreen: 'bottom',
    },
  },
  keyboard: true,
  theme: {
    accent: '#ffb23e', onAccent: '#1d1203', foreground: '#ffffff', surface: '#17181c', backdrop: '#000000',
    radius: 12, scale: 1, fontFamily: null,
  },
  subtitles: { color: '#ffffff', secondColor: '#ffe066', background: '#000000', backgroundOpacity: 0.6, scale: 1, font: 'standard', bold: false, edge: 'none', edgeColor: '#000000', position: 0.05 },
  labels: defaultLabels,
  audio: { cover: 'disc', waves: true, motion: 'auto', lyrics: true, crossfade: 0, normalise: true, only: false, background: true, skipSilence: false, equaliser: 'off', channels: 'stereo', boost: 0, level: false, unplug: true, others: 'pause' },
  power: { saver: 'auto', maxHeight: null, saverMaxHeight: 720, capToPlayerSize: true, bufferSeconds: 30 },
  storage: null,
  files: null,
  subtitleProvider: null,
  lyricsProvider: null,
  plugins: [],
};

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype;

const ADAPTERS = ['storage', 'files', 'subtitleProvider', 'lyricsProvider'];

/** Merges plain objects deeply. Arrays, class instances and functions are replaced. */
export function mergeConfig<T extends object>(base: T, patch: DeepPartial<T> | undefined): T {
  const out = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (value === undefined || key === '__proto__') continue;
    out[key] = !ADAPTERS.includes(key) && isPlain(value) && isPlain(out[key]) ? mergeConfig(out[key] as object, value) : value;
  }
  return out as T;
}

/** How far one skip goes, back (-1) or forward (1). */
export const stepOf = (config: Pick<PlayerConfig, 'seekStep' | 'seekBackStep'>, dir: 1 | -1) => (dir < 0 ? config.seekBackStep ?? config.seekStep : config.seekStep);

/** The colour behind subtitles, with its strength. */
export function subtitleBackground({ background, backgroundOpacity }: PlayerConfig['subtitles']): string {
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(background);
  return hex ? `rgba(${hex.slice(1).map((x) => parseInt(x, 16)).join(',')},${backgroundOpacity})` : background;
}

/** Buttons whose switch became a place. */
const moved = ['cast', 'sleep', 'snapshot', 'pip', 'episodes', 'subtitles', 'audio', 'lock', 'fit', 'fullscreen'] as const;
/** Options saved by an earlier version, in the form of this one. */
export function upgradeOptions(options: PlayerOptions): PlayerOptions {
  let next = options;
  const old = /^rgba\(0,0,0,([\d.]+)\)$/.exec(options.subtitles?.background ?? '');
  if (old) next = { ...next, subtitles: { ...next.subtitles, background: '#000000', backgroundOpacity: Math.round(Number(old[1]) * 10) / 10 } };
  if (moved.some((name) => next.controls?.[name] !== undefined)) {
    const controls = { ...next.controls }, buttons = { ...next.layout?.buttons };
    for (const name of moved) {
      if (controls[name] === false) buttons[name] ??= 'off';
      delete controls[name];
    }
    next = { ...next, controls, layout: { ...next.layout, buttons } };
  }
  return next;
}
