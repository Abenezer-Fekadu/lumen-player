import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { Album, Asset, AssetField, getPermissionsAsync, MediaType, Query, requestPermissionsAsync, type AssetMetadata } from 'expo-media-library';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { requireNativeModule } from 'expo';
import * as Lock from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { Linking, PermissionsAndroid, Platform } from 'react-native';
import { byName, isAudio, isVideo, toLibrary, toSongs, type Details, type Entry, type Found, type FoundSong, type Library, type Listing, type Near, type Place } from './model';

// Everything that asks the phone. `device.web.ts` stands in for it when the interface is opened in a browser.

export type Access = 'granted' | 'ask' | 'settings';
export async function access(ask: boolean): Promise<Access> {
  let p = await getPermissionsAsync(false, ['video']);
  if (!p.granted && ask && p.canAskAgain) p = await requestPermissionsAsync(false, ['video']);
  return p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'settings';
}
/** Looks of the app icon. Null where it cannot be changed. */
export const appIcon = (): string | null => android?.icon() ?? null;
export const setAppIcon = (name: string) => android?.setIcon(name);
/** Music needs a permission of its own, and is only listed on Android: iPhones keep theirs from apps. */
export const hasSongs = Platform.OS === 'android';
export async function songAccess(ask: boolean): Promise<Access> {
  let p = await getPermissionsAsync(false, ['audio']);
  if (!p.granted && ask && p.canAskAgain) p = await requestPermissionsAsync(false, ['audio']);
  return p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'settings';
}
let lastSongs: { text: string; songs: Entry[] } | null = null;
/** Every song on the phone, by name. The same list again when nothing changed. */
export async function songs(): Promise<Entry[]> {
  if (!android) return [];
  const text = await android.songs();
  if (text !== lastSongs?.text) lastSongs = { text, songs: toSongs(JSON.parse(text) as FoundSong[]) };
  return lastSongs.songs;
}
export const openSettings = () => void Linking.openSettings();

const entry = (a: AssetMetadata): Entry => ({
  id: `media:${a.id}`, ref: `media:${a.id}`, name: a.filename ?? 'Video', thumb: a.id,
  duration: (a.duration ?? 0) / 1000, modified: a.modificationTime ?? 0, width: a.width ?? 0, height: a.height ?? 0,
});
const videos = () => new Query().eq(AssetField.MEDIA_TYPE, MediaType.VIDEO).orderBy({ key: AssetField.MODIFICATION_TIME, ascending: false });

const android = Platform.OS === 'android' ? requireNativeModule<{ vaultList(): Promise<string>; vaultTake(uri: string, name: string, info: string): Promise<string | null>; vaultGiveBack(id: string, sound: boolean): Promise<boolean>; vaultDrop(id: string): Promise<boolean>; vaultUndo(id: string, original: string): Promise<boolean>; vaultStop(): void; veil(on: boolean): void; addListener(name: 'moving', run: (e: { part: number }) => void): { remove(): void }; videos(): Promise<string>; songs(): Promise<string>; icon(): string; setIcon(name: string): void; list(folder: string): Promise<string>; remove(uri: string): Promise<boolean>; canManage(): boolean | null; askManage(): void; bars(light: boolean): void }>('LumenLibrary') : null;
let last: { text: string; library: Library } | null = null;
/** Every video on the phone and the folders they are in. Gives the same object again when nothing changed. */
export async function library(): Promise<Library> {
  if (android) {
    const text = await android.videos();
    if (text !== last?.text) last = { text, library: toLibrary(JSON.parse(text) as Found[]) };
    return last.library;
  }
  const all = (await videos().exeForMetadata()).map(entry), inside = new Map<string, Entry[]>(), albums: Place[] = [];
  for (const a of await Album.getAlbumsMetadata()) {
    if (!a.title || inside.has(a.id)) continue;
    const list = (await videos().album(new Album(a.id)).exeForMetadata()).map(entry);
    inside.set(a.id, list);
    if (list.length) albums.push({ id: a.id, name: a.title, kind: 'album', count: list.length });
  }
  return { videos: all, albums: albums.sort(byName), inside };
}

export async function open(place: Place): Promise<Listing> {
  if (place.kind === 'album') return { places: [], near: [], entries: (await library()).inside.get(place.id) ?? [] };
  const found = android ? JSON.parse(await android.list(place.id)) as Item[] : new Directory(place.id).list().map((f): Item => ({ uri: f.uri, name: f.name, folder: f instanceof Directory }));
  const all = found.filter((f) => !f.name.startsWith('.')), files = all.filter((f) => !f.folder);
  const video = files.filter((f) => isVideo(f.name)), playable = video.length ? video : files.filter((f) => isAudio(f.name)), chosen = new Set(playable);
  return {
    places: all.filter((f) => f.folder).map((d): Place => ({ id: d.uri, name: d.name, kind: 'folder' })).sort(byName),
    entries: playable.map((f): Entry => ({ id: `file:${f.uri}`, ref: `folder:${JSON.stringify([place, f.name])}`, name: f.name, uri: f.uri, thumb: isVideo(f.name) ? f.uri : '', size: f.size, modified: f.modified, path: f.path })).sort(byName),
    near: files.filter((f) => !chosen.has(f)).map((f) => ({ name: f.name, uri: f.uri })),
  };
}
interface Item { uri: string; name: string; folder: boolean; size?: number; modified?: number; path?: string }
/** Deletes a file for good. False when the viewer said no to the system's own question. */
export async function remove(e: Entry): Promise<boolean> {
  if (e.ref.startsWith('folder:')) {
    if (android) return android.remove(await addressOf(e));
    new File(await addressOf(e)).delete();
    return true;
  }
  if (android && Number(Platform.Version) < 30) {
    // Older phones have no question of their own, but need this permission once.
    if (await PermissionsAndroid.request('android.permission.WRITE_EXTERNAL_STORAGE') !== 'granted') return false;
    return android.remove(e.id.slice(6));
  }
  try { await new Asset(e.id.slice(6)).delete(); } catch { /* it was refused, which the next line finds out */ }
  if (android) return ![...(JSON.parse(await android.videos()) as Found[]), ...(isAudio(e.name) ? (JSON.parse(await android.songs()) as FoundSong[]) : [])].some((f) => f.uri === e.id.slice(6));
  try { await new Asset(e.id.slice(6)).getFilename(); return false; } catch { return true; }
}
/** Android asks once more before a file goes. From version 12 on, the viewer can turn that off for this app. */
export const asksTwice = () => android?.canManage() === false;
/** Dark or light buttons at the bottom of the phone. */
export const paintBars = (light: boolean) => android?.bars(light);
export const stopAskingTwice = () => android?.askManage();

/** Null when cancelled. */
export async function pickFolder(): Promise<Place | null> {
  try { const d = await Directory.pickDirectoryAsync(); return { id: d.uri, name: d.name || 'Folder', kind: 'folder' }; } catch { return null; }
}

export const addressOf = async (e: Entry): Promise<string> => e.uri ?? (android ? e.id.slice(6) : new Asset(e.id.slice(6)).getUri());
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

// ---- computers at home, see homes.ts ----
export { homeNetwork } from '@lumen-player/react-native';
/** Small secrets, encrypted with a key that never leaves the phone. */
const secretKey = (name: string) => `lumen.${Array.from(name, (ch) => ch.codePointAt(0)!.toString(16)).join('-')}`;
export const secrets = {
  // One that cannot be read any more, as on a new phone, is asked for again.
  get: (name: string): Promise<string | null> => SecureStore.getItemAsync(secretKey(name)).catch(() => null),
  set: (name: string, value: string | null): Promise<void> => (value === null ? SecureStore.deleteItemAsync(secretKey(name)) : SecureStore.setItemAsync(secretKey(name), value)).catch(() => {}),
};

// ---- the private folder: files that only this app can read, see Vault.kt ----
export const hasPrivate = Platform.OS === 'android';
/** Without a lock on the phone, the folder could not be opened again. */
export const hasLock = async () => await Lock.getEnrolledLevelAsync() !== Lock.SecurityLevel.NONE;
/** Asks for a fingerprint, a face, or the PIN of the phone. 'none': the phone has no lock at all. */
export async function unlock(): Promise<'open' | 'closed' | 'none'> {
  if (!(await hasLock())) return 'none';
  return (await Lock.authenticateAsync({ promptMessage: 'Private folder', promptSubtitle: 'Open it with your fingerprint, face or PIN', cancelLabel: 'Cancel' })).success ? 'open' : 'closed';
}
export const lockSettings = () => void Linking.sendIntent('android.settings.SECURITY_SETTINGS').catch(() => Linking.openSettings());
type Kept = Pick<Entry, 'name' | 'duration' | 'modified' | 'width' | 'height' | 'title' | 'artist' | 'sound' | 'size'> & { id: string; uri: string };
export async function privateFiles(): Promise<Entry[]> {
  return (JSON.parse(await android!.vaultList()) as Kept[]).map((f): Entry => ({ ...f, id: `private:${f.id}`, ref: `private:${f.id}`, thumb: f.uri, path: 'Private folder' })).sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0));
}
/** Shows how much of a file is moved, from 0 to 1, while `run` goes on. */
async function moving<T>(tell: (part: number) => void, run: () => Promise<T>): Promise<T> {
  const sub = android!.addListener('moving', (e) => tell(e.part));
  try { return await run(); } finally { sub.remove(); }
}
/** Moves a file into the private folder. False when it was stopped, or Android was not allowed to take it away from where it was. */
export async function hide(e: Entry, tell: (part: number) => void): Promise<boolean> {
  const from = await addressOf(e), sound = e.sound || isAudio(e.name);
  const info = { duration: e.duration, modified: e.modified, width: e.width, height: e.height, title: e.title, artist: e.artist, sound: sound || undefined, path: e.path };
  const id = await moving(tell, () => android!.vaultTake(from, e.name, JSON.stringify(info)));
  if (!id) return false;
  let gone = false;
  try { gone = await remove(e); } catch { /* whether it is still there is what counts */ }
  return gone || !(await android!.vaultUndo(id, from));
}
/** Moves it back among the videos or songs of the phone. False when stopped. */
export const show = (e: Entry, tell: (part: number) => void) => moving(tell, () => android!.vaultGiveBack(e.id.slice(8), !!e.sound || isAudio(e.name)));
export const dropPrivate = (e: Entry) => android!.vaultDrop(e.id.slice(8));
export const stopMoving = () => android?.vaultStop();
/** Keeps what is on the screen out of screenshots and the list of open apps. */
export const veil = (on: boolean) => android?.veil(on);
