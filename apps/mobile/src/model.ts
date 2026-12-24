export interface Near { name: string; uri: string }
/** A file in a list. `ref` finds it again later, also after a restart. */
export interface Entry {
  id: string; ref: string; name: string;
  /** What a song says about itself. */
  title?: string; artist?: string;
  /** It is a song, though its name does not say so. */
  sound?: boolean;
  /** Seconds, milliseconds since 1970, pixels. Folders added by hand do not tell these. */
  duration?: number; modified?: number; width?: number; height?: number; size?: number;
  /** Where it is, to show to people. */
  path?: string;
  /** What to draw a preview from. */
  thumb?: string;
  uri?: string;
}
export interface Place { id: string; name: string; kind: 'album' | 'folder' | 'home'; count?: number;
  /** The folder it is in, to tell folders with the same name apart. */
  where?: string }
export interface Listing { places: Place[]; entries: Entry[]; near: Near[] }
export interface Details { size: number; modified: number; path: string }

export const base = (name: string) => name.replace(/\.[^.]+$/, '');
export const isSubtitle = (name: string) => /\.(srt|vtt)$/i.test(name);
export const isAudio = (name: string) => /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|mka)$/i.test(name);
export const isVideo = (name: string) => /\.(mp4|m4v|mov|mkv|webm|avi|ts|m2ts|3gp|mpg|mpeg)$/i.test(name);
const keys = new Map<string, string>();
/** "Episode 2" before "Episode 10". Comparing prepared text is many times faster on phones than `localeCompare`. */
const keyOf = (name: string) => {
  let key = keys.get(name);
  if (key === undefined) keys.set(name, (key = name.normalize('NFD').toLowerCase().replace(/\d+/g, (d) => d.padStart(12, '0'))));
  return key;
};
export const byName = (a: { name: string }, b: { name: string }) => { const x = keyOf(a.name), y = keyOf(b.name); return x < y ? -1 : x > y ? 1 : 0; };
export const sizeText = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);

/** What the Android side of `modules/library` tells about a video. */
export interface Found { uri: string; name: string; duration: number; modified: number; width: number; height: number; size: number; path: string; folder: string }
/** And about a song. */
export interface FoundSong { uri: string; name: string; duration: number; modified: number; title: string; artist: string; size: number; path: string; folder: string }
export const toSongs = (found: FoundSong[]): Entry[] => found.map((f) => {
  const id = `media:${f.uri}`;
  return { id, ref: id, name: f.name || f.title || 'Song', title: f.title || undefined, artist: f.artist || undefined, uri: f.uri, thumb: f.uri, duration: f.duration, modified: f.modified, size: f.size, path: f.path.replace(/^\/storage\/emulated\/\d+\//, '') };
});
/** From the first of December until the Christmas of the eastern churches, the seventh of January. */
export const isFestive = (d: Date) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 7);

export interface Library { videos: Entry[]; albums: Place[]; inside: Map<string, Entry[]> }

/** All videos, and the folders they are in: each folder once, however many videos it has. */
export function toLibrary(found: Found[]): Library {
  const inside = new Map<string, Entry[]>(), albums: Place[] = [];
  const videos = found.map((f): Entry => {
    const id = `media:${f.uri}`, path = f.path.replace(/^\/storage\/emulated\/\d+\//, '');
    const entry: Entry = { id, ref: id, name: f.name || 'Video', uri: f.uri, thumb: f.uri, duration: f.duration, modified: f.modified, width: f.width, height: f.height, size: f.size, path };
    const list = inside.get(f.folder);
    if (list) list.push(entry);
    else {
      const parts = path.replace(/^\/storage\/[^/]+/, 'SD card').split('/').slice(0, -1);
      inside.set(f.folder, [entry]);
      albums.push({ id: f.folder, kind: 'album', name: parts.at(-1) ?? 'Internal storage', where: parts.slice(0, -1).join('/') });
    }
    return entry;
  });
  for (const a of albums) a.count = inside.get(a.id)!.length;
  return { videos, albums: albums.sort((a, b) => byName(a, b) || byName({ name: a.where! }, { name: b.where! })), inside };
}

/** The videos and folders to list, without the folders that the viewer left out. */
export function shownOf({ videos, albums, inside }: Library, hidden: string[]): Pick<Library, 'videos' | 'albums'> {
  const out = albums.filter((a) => hidden.includes(a.id));
  if (!out.length) return { videos, albums };
  const shown = albums.filter((a) => !out.includes(a)), gone = new Set(out.flatMap((a) => inside.get(a.id) ?? []).map((e) => e.id));
  // On iPhones a video can be in several albums. One that is shown is enough.
  for (const a of shown) for (const e of inside.get(a.id) ?? []) gone.delete(e.id);
  return { videos: videos.filter((e) => !gone.has(e.id)), albums: shown };
}
