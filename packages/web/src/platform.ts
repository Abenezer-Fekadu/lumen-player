import type { ExternalTextTrack, MediaItem, Player, StorageAdapter } from '@lumen-player/core';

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
    ['seekbackward', (d) => player.seekBy(-(d.seekOffset ?? player.config.seekStep))],
    ['seekforward', (d) => player.seekBy(d.seekOffset ?? player.config.seekStep)],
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
    if (item?.title && typeof MediaMetadata !== 'undefined')
      session.metadata = new MediaMetadata({ title: item.title, artist: item.subtitle, artwork: item.poster ? [{ src: item.poster }] : [] });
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

const SUBTITLE = /\.(srt|vtt)$/i;
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|ogv|avi|3gp|ts|mp3|m4a)$/i;
const base = (name: string) => name.replace(/\.[^.]+$/, '');

async function readSubtitle(file: File): Promise<ExternalTextTrack> {
  const bytes = await file.arrayBuffer();
  let content: string;
  try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { content = new TextDecoder('windows-1252').decode(bytes); } // common for older .srt files
  const language = /\.([a-z]{2,3})$/i.exec(base(file.name))?.[1]?.toLowerCase();
  return { label: base(file.name), language, content, default: true };
}

/**
 * Plays files picked or dropped by the viewer. They are streamed from disk, never read into memory.
 * Subtitle files with a matching name go with their video; a lone subtitle file is added to the current one.
 * Returns false when nothing in the list was usable.
 */
export async function openFiles(player: Player, files: Iterable<File>): Promise<boolean> {
  const all = [...files];
  const videos = all.filter((f) => !SUBTITLE.test(f.name) && (/^(video|audio)\//.test(f.type) || VIDEO.test(f.name)));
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
      textTracks: subs.filter((s) => videos.length === 1 || s.name.startsWith(name)).map((s) => s.track),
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
