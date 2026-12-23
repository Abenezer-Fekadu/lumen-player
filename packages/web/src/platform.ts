import { download } from './download';
import { stepOf } from '@lumen-player/core';
import type { ExternalAudioTrack, ExternalTextTrack, FileAdapter, PickedFile, MediaItem, Player, StorageAdapter } from '@lumen-player/core';

export const localStorageAdapter: StorageAdapter = {
  get: (k) => localStorage.getItem(k),
  set: (k, v) => localStorage.setItem(k, v),
  remove: (k) => localStorage.removeItem(k),
};

interface Battery extends EventTarget { charging: boolean; level: number }

/** Reports low battery where the browser tells us (Chromium). */
export function watchBattery(player: Player): () => void {
  const abort = new AbortController();
  const get = (navigator as { getBattery?: () => Promise<Battery> }).getBattery;
  get?.call(navigator).then((battery) => {
    if (abort.signal.aborted) return;
    const report = () => player.setDeviceLowPower(!battery.charging && battery.level <= 0.2);
    for (const e of ['levelchange', 'chargingchange']) battery.addEventListener(e, report, { signal: abort.signal });
    report();
  }, () => {});
  return () => abort.abort();
}

/** Lock-screen, headset and keyboard media keys. The page has one session, so whoever plays last owns it. */
export function mediaSession(player: Player): () => void {
  const session = navigator.mediaSession;
  if (!session) return () => {};
  let owner = false;
  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', () => void player.play()],
    ['pause', () => player.pause()],
    ['seekbackward', (d) => player.seekBy(-(d.seekOffset ?? stepOf(player.config, -1)))],
    ['seekforward', (d) => player.seekBy(d.seekOffset ?? stepOf(player.config, 1))],
    ['seekto', (d) => { if (d.seekTime !== undefined && d.seekTime !== null) player.seek(d.seekTime); }],
  ];
  const set = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
    try { session.setActionHandler(action, fn); } catch { /* action not supported here */ }
  };
  const position = () => {
    const { duration, currentTime, rate, isLive } = player.getState();
    if (owner && !isLive && duration > 0)
      try { session.setPositionState({ duration, position: Math.min(currentTime, duration), playbackRate: rate }); } catch { /* ignore */ }
  };
  const claim = () => {
    owner = true;
    const { item } = player.getState();
    if (player.config.incognito) session.metadata = typeof MediaMetadata === 'undefined' ? null : new MediaMetadata({ title: player.labels.privateVideo });
    else if (item?.title && typeof MediaMetadata !== 'undefined')
      session.metadata = new MediaMetadata({ title: item.title, artist: item.subtitle, artwork: item.poster || item.picture ? [{ src: (item.poster || item.picture)! }] : [] });
    handlers.forEach(([a, fn]) => set(a, fn));
    set('nexttrack', player.hasNext ? () => player.next() : null);
    set('previoustrack', player.hasPrevious ? () => player.previous() : null);
    session.playbackState = 'playing';
    position();
  };
  const offs = [
    player.on('play', claim),
    player.on('pause', () => { if (owner) { session.playbackState = 'paused'; position(); } }),
    player.on('seek', position),
  ];
  return () => {
    offs.forEach((f) => f());
    if (!owner) return;
    handlers.forEach(([a]) => set(a, null));
    set('nexttrack', null);
    set('previoustrack', null);
    session.metadata = null;
    session.playbackState = 'none';
  };
}

/** Saves when the page goes away, and reconnects as soon as the device is online. */
export function watchPage(player: Player): () => void {
  const abort = new AbortController(), { signal } = abort;
  addEventListener('pagehide', () => player.save(), { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) player.save(); }, { signal });
  addEventListener('online', () => player.reconnectNow(), { signal });
  return () => abort.abort();
}

const SUBTITLE = /\.(srt|vtt)$/i;
const AUDIO = /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|mka)$/i;
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|ogv|avi|3gp|ts|mp3|m4a)$/i;
const base = (name: string) => name.replace(/\.[^.]+$/, '');

export const isSubtitle = (name: string) => SUBTITLE.test(name);
export const isAudio = (name: string) => AUDIO.test(name);
export const isVideo = (name: string) => VIDEO.test(name) && !AUDIO.test(name);
const languageOf = (name: string) => /\.([a-z]{2,3})$/i.exec(name)?.[1]?.toLowerCase();

export async function readSubtitle(file: File): Promise<ExternalTextTrack> {
  const bytes = await file.arrayBuffer();
  let content: string;
  try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { content = new TextDecoder('windows-1252').decode(bytes); } // common for older .srt files
  return { label: base(file.name), language: languageOf(base(file.name)), content, default: true };
}

/** Pass as `files` to let viewers add subtitle and audio files from the player's menus, and save subtitles. */
export const browserFiles: FileAdapter = {
  pick: (kind) => new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = kind === 'audio' ? 'audio/*,.mka,.flac,.opus' : '.srt,.vtt';
    input.addEventListener('cancel', () => resolve([]));
    input.addEventListener('change', () => resolve(Promise.all([...(input.files ?? [])].map(async (f): Promise<PickedFile> =>
      kind === 'audio' ? { name: f.name, src: URL.createObjectURL(f) } : { name: f.name, content: (await readSubtitle(f)).content }))));
    input.click();
  }),
  save(name, text) {
    download(name, new Blob([text], { type: 'text/plain' }));
  },
};

/** The files that belong to `video`: same name to begin with, or simply all of them when it is the only video. */
export const belongs = (video: string, name: string, only: boolean) => only || base(name).toLowerCase().startsWith(base(video).toLowerCase());

/**
 * Plays files picked or dropped by the viewer. They are streamed from disk, never read into memory.
 * Subtitle and audio files with a matching name go with their video; without a video, subtitles are added to the current one.
 * Returns false when nothing in the list was usable.
 */
export async function openFiles(player: Player, files: Iterable<File>): Promise<boolean> {
  const all = [...files];
  let videos = all.filter((f) => !SUBTITLE.test(f.name) && !AUDIO.test(f.name) && (/^video\//.test(f.type) || VIDEO.test(f.name)));
  let audio = all.filter((f) => AUDIO.test(f.name) || /^audio\//.test(f.type));
  if (!videos.length) { videos = audio; audio = []; } // music is fine on its own
  const subs = await Promise.all(all.filter((f) => SUBTITLE.test(f.name)).map(async (f) => ({ name: base(f.name), track: await readSubtitle(f) })));
  if (!videos.length) {
    if (!subs.length || !player.getState().item) return false;
    subs.forEach(({ track }, i) => player.addTextTrack(track, i === 0));
    return true;
  }
  const urls: string[] = [];
  const items = videos.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((file): MediaItem => {
    const src = URL.createObjectURL(file);
    urls.push(src);
    const name = base(file.name);
    return {
      src, type: 'file', title: name, id: `file:${file.name}:${file.size}:${file.lastModified}`,
      textTracks: subs.filter((s) => belongs(file.name, `${s.name}.srt`, videos.length === 1)).map((s) => s.track),
      audioTracks: audio.filter((a) => belongs(file.name, a.name, videos.length === 1)).map((a): ExternalAudioTrack => {
        const url = URL.createObjectURL(a);
        urls.push(url);
        return { label: base(a.name), language: languageOf(base(a.name)), src: url };
      }),
    };
  });
  const release = () => { urls.forEach((u) => URL.revokeObjectURL(u)); offs.forEach((f) => f()); };
  const loading = player.load(items, { autoplay: true });
  const offs = [
    player.on('itemchange', (item) => { if (!item || !player.getState().playlist.some((i) => urls.includes(i.src))) release(); }),
    player.on('destroy', release),
  ];
  await loading;
  return true;
}
