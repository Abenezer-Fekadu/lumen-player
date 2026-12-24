import type { ExternalAudioTrack, ExternalTextTrack, FavouriteEntry, FileAdapter, MediaItem, PlayerPlugin } from '@lumen-player/react-native';
import { episodeOf, historyKey } from '@lumen-player/react-native';
import { addressOf, nameOf, open as openHere, pickFiles, readText as readHere, saveText } from './device';
import { homeAddress, homeText, isHome, openHome } from './homes';
import { base, byName, isAudio, isSubtitle, type Entry, type Near, type Place } from './model';

/** The same for files of the phone and those on a computer at home. */
export const open = (place: Place) => (place.kind === 'home' ? openHome(place) : openHere(place));
const whereIs = (e: Entry) => (isHome(e.ref) ? homeAddress(e.id, e.ref) : addressOf(e));
const reach = async (uri: string) => (isHome(uri) ? homeAddress(uri) : uri);
async function readText(uri: string): Promise<string> {
  if (isHome(uri)) return homeText(uri);
  if (!/^https?:/.test(uri)) return readHere(uri);
  const answer = await fetch(uri);
  if (!answer.ok) throw new Error(`${answer.status}`);
  return answer.text();
}

const language = (name: string) => /\.([a-z]{2,3})$/i.exec(base(name))?.[1]?.toLowerCase();

/** Subtitle and audio files that go with a video: same start of the name, or everything when it is the only video. */
async function sidecars(video: string, near: Near[], only: boolean): Promise<{ textTracks: ExternalTextTrack[]; audioTracks: ExternalAudioTrack[] }> {
  const mine = near.filter((f) => only || base(f.name).toLowerCase().startsWith(base(video).toLowerCase()));
  const texts = await Promise.all(mine.filter((f) => isSubtitle(f.name)).map(async (f): Promise<ExternalTextTrack | null> => {
    try { return { label: base(f.name), language: language(f.name), content: await readText(f.uri), default: true }; } catch { return null; }
  }));
  return { textTracks: texts.filter((t) => t !== null), audioTracks: await Promise.all(mine.filter((f) => isAudio(f.name)).map(async (f) => ({ label: base(f.name), language: language(f.name), src: await reach(f.uri) }))) };
}

/** Lets viewers add subtitle and audio files from the player's menus, and save subtitles. */
export const deviceFiles: FileAdapter = {
  async pick(kind) {
    const audio = kind === 'audio', right = ((await pickFiles(audio ? 'audio' : 'subtitles')) ?? []).filter((f) => (audio ? isAudio(f.name) : isSubtitle(f.name)));
    return Promise.all(right.map(async (f) => (audio ? { name: f.name, src: f.uri } : { name: f.name, content: await readText(f.uri) })));
  },
  save: saveText,
};

/** Videos chosen in the system's file picker, with the subtitle and audio files chosen along with them. */
export async function pickVideos(): Promise<MediaItem[] | null> {
  const picked = await pickFiles('video');
  if (!picked) return null;
  let videos = picked.filter((a) => !isSubtitle(a.name) && !isAudio(a.name)), near = picked.filter((a) => !videos.includes(a));
  if (!videos.length) { videos = near.filter((a) => isAudio(a.name)); near = near.filter((a) => isSubtitle(a.name)); } // music on its own
  return Promise.all(videos.sort(byName).map(async (a): Promise<MediaItem> => ({
    src: a.uri, type: 'file', title: base(a.name), id: `file:${a.name}:${a.size}`, ...(await sidecars(a.name, near, videos.length === 1)),
  })));
}

// Real addresses are looked up when a video plays, so a list of hundreds opens quickly.
const waiting = new Map<string, { entry: Entry; near?: Near[]; only: boolean }>();
/** Both `folder:` and `home:` have the place and the name after them. */
const insideOf = (ref: string) => (/^(folder|home):/.test(ref) ? (JSON.parse(ref.slice(ref.indexOf(':') + 1)) as [Place, string]) : undefined);
const folderOf = (ref: string) => insideOf(ref)?.[0];
export function toItems(entries: Entry[], near?: Near[], place?: Place): MediaItem[] {
  waiting.clear();
  return entries.map((entry) => {
    if (/^https?:/.test(entry.ref)) return { src: entry.ref, ref: entry.ref, title: entry.name, ...(entry.sound && { sound: true }) };
    const src = `lumen-file:${entry.id}`, from = place ?? folderOf(entry.ref), known = episodeOf(entry.name)?.show, show = known ? `show:${known}` : undefined;
    waiting.set(src, { entry, near, only: entries.length === 1 && !!near });
    const secret = entry.id.startsWith('private:');
    return { src, ...(secret && { private: true }), id: entry.id, ref: entry.ref, title: entry.title ?? base(entry.name), ...((entry.sound || isAudio(entry.name)) && { sound: true }), ...(entry.artist && { subtitle: entry.artist }), picture: entry.thumb || undefined, series: from ? `${from.kind}:${from.id}` : show };
  });
}
export const libraryPlugin: PlayerPlugin = {
  name: 'library-files',
  setup: ({ transformItem }) => transformItem(async (item) => {
    const found = waiting.get(item.src);
    if (!found) return item;
    // From a playlist: look in the file's own folder for what belongs to it.
    const folder = found.near ? undefined : folderOf(found.entry.ref);
    const near = found.near ?? (folder ? await open(folder).then((l) => l.near, () => []) : []);
    return { ...item, src: await whereIs(found.entry), type: 'file', ...(await sidecars(found.entry.name, near, found.only)) };
  }),
};

/** A history entry as something a playlist can hold. Null for files that cannot be found again. */
export const fromHistory = (e: { key: string; ref?: string; title?: string; duration: number }): Entry | null =>
  (e.ref ? { id: e.key, ref: e.ref, name: e.title ?? 'Video', duration: e.duration, thumb: e.ref.startsWith('media:') ? e.ref.slice(6) : e.ref.startsWith('folder:') ? e.key.slice(5) : '', ...(e.ref.startsWith('folder:') && { uri: e.key.slice(5) }) } : null);
/** A favourite as it is on the phone now. Without access to the files, as it was when it got its heart. */
export const fromFavourite = (e: FavouriteEntry, known: Map<string, Entry>): Entry | null => {
  const kept = known.get(e.key) ?? fromHistory(e);
  return kept && kept !== known.get(e.key) ? { ...kept, ...(e.subtitle && { artist: e.subtitle }), ...(e.sound && { sound: true }) } : kept;
};
export const fromLink = (src: string, name: string): Entry => ({ id: historyKey({ src }), ref: src, name, thumb: '' });

/** The videos to continue with from a history entry, or null when they are gone or no longer allowed. */
export async function reopen(ref: string): Promise<{ items: MediaItem[]; index: number } | null> {
  try {
    if (ref.startsWith('media:')) return { items: toItems([{ id: ref, ref, name: await nameOf(ref.slice(6)) }]), index: 0 };
    const [place, name] = insideOf(ref)!;
    const { entries, near } = await open(place), index = entries.findIndex((e) => e.name === name);
    return index < 0 ? null : { items: toItems(entries, near, place), index };
  } catch { return null; }
}
