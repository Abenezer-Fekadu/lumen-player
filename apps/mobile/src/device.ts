import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { Album, Asset, AssetField, getPermissionsAsync, MediaType, Query, requestPermissionsAsync, type AssetMetadata } from 'expo-media-library';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { Linking, Platform } from 'react-native';
import { byName, isAudio, isVideo, type Details, type Entry, type Listing, type Near, type Place } from './model';

// Everything that asks the phone. `device.web.ts` stands in for it when the interface is opened in a browser.

export type Access = 'granted' | 'ask' | 'settings';
export async function access(ask: boolean): Promise<Access> {
  let p = await getPermissionsAsync(false, ['video']);
  if (!p.granted && ask && p.canAskAgain) p = await requestPermissionsAsync(false, ['video']);
  return p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'settings';
}
export const openSettings = () => void Linking.openSettings();

const entry = (a: AssetMetadata): Entry => ({
  id: `media:${a.id}`, ref: `media:${a.id}`, name: a.filename ?? 'Video', thumb: a.id,
  duration: (a.duration ?? 0) / 1000, modified: a.modificationTime ?? 0, width: a.width ?? 0, height: a.height ?? 0,
});
const videos = () => new Query().eq(AssetField.MEDIA_TYPE, MediaType.VIDEO).orderBy({ key: AssetField.MODIFICATION_TIME, ascending: false });
export const allVideos = async (): Promise<Entry[]> => (await videos().exeForMetadata()).map(entry);

/** Folders on the device that have videos in them. */
export async function albums(): Promise<Place[]> {
  const list = (await Album.getAlbumsMetadata()).filter((a) => a.title);
  const found = await Promise.all(list.map(async (a): Promise<Place> => ({ id: a.id, name: a.title, kind: 'album', count: (await videos().album(new Album(a.id)).exeForMetadata()).length })));
  return found.filter((p) => p.count).sort(byName);
}

export async function open(place: Place): Promise<Listing> {
  if (place.kind === 'album') return { places: [], near: [], entries: (await videos().album(new Album(place.id)).exeForMetadata()).map(entry) };
  const all = new Directory(place.id).list().filter((f) => !f.name.startsWith('.')), files = all.filter((f): f is File => f instanceof File);
  const video = files.filter((f) => isVideo(f.name)), playable = video.length ? video : files.filter((f) => isAudio(f.name));
  return {
    places: all.filter((f) => f instanceof Directory).map((d): Place => ({ id: d.uri, name: d.name, kind: 'folder' })).sort(byName),
    entries: playable.map((f): Entry => ({ id: `file:${f.uri}`, ref: `folder:${JSON.stringify([place, f.name])}`, name: f.name, uri: f.uri, thumb: isVideo(f.name) ? f.uri : '' })).sort(byName),
    near: files.filter((f) => !playable.includes(f)).map((f) => ({ name: f.name, uri: f.uri })),
  };
}
/** Null when cancelled. */
export async function pickFolder(): Promise<Place | null> {
  try { const d = await Directory.pickDirectoryAsync(); return { id: d.uri, name: d.name || 'Folder', kind: 'folder' }; } catch { return null; }
}

export const addressOf = async (e: Entry): Promise<string> => e.uri ?? new Asset(e.id.slice(6)).getUri();
export const nameOf = (id: string) => new Asset(id).getFilename();
export const readText = (uri: string) => new File(uri).text();

export async function details(e: Entry): Promise<Details> {
  const uri = await addressOf(e), file = new File(uri);
  const known = (read: () => number | null) => { try { return read() || 0; } catch { return 0; } };
  let path = uri;
  try { path = decodeURIComponent(uri); } catch { /* keep it as it is */ }
  return { size: known(() => file.size), modified: e.modified || known(() => file.lastModified), path: path.replace(/^file:\/\//, '').replace(/^content:.*\/document\/[^:]*:/, '') };
}

/** The system's file picker. Null when cancelled. */
export async function pickFiles(what: 'video' | 'audio' | 'subtitles'): Promise<(Near & { size: number })[] | null> {
  const picked = await DocumentPicker.getDocumentAsync({
    multiple: true,
    type: Platform.OS !== 'ios' ? '*/*' : what === 'audio' ? 'public.audio' : what === 'subtitles' ? ['public.text', 'public.data'] : ['public.movie', 'public.audio', 'public.text', 'public.data'],
    // Android can stream from where the file is. Copying a film first would be slow and need twice the space.
    copyToCacheDirectory: Platform.OS === 'ios',
  });
  return picked.canceled ? null : picked.assets.map((a) => ({ name: a.name, uri: a.uri, size: a.size ?? 0 }));
}

export async function saveText(name: string, text: string) {
  const file = new File(Paths.cache, name.replace(/[/\\:*?"<>|]/g, ' '));
  file.create({ overwrite: true });
  file.write(text);
  if (await isAvailableAsync()) await shareAsync(file.uri, { mimeType: 'text/plain', dialogTitle: name });
}
