import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Home, HomeFile } from '@lumen-player/react-native';
import { homeNetwork, secrets } from './device';
import { byName, isAudio, isVideo, type Entry, type Listing, type Place } from './model';

/** Computers and media servers at home. A place on one is its id with a path, a file is that after `home:`. Names and passwords are kept apart, encrypted. */
const KEY = 'lumen:homes';
const at = (id: string, path: string) => `${id}\n${path}`;
const parts = (id: string): [string, string] => { const cut = id.indexOf('\n'); return cut < 0 ? [id, ''] : [id.slice(0, cut), id.slice(cut + 1)]; };
export const placeOfHome = (h: Home): Place => ({ id: at(h.id, ''), name: h.name, kind: 'home' });
export const isHome = (ref: string) => ref.startsWith('home:');

let all: Promise<Home[]> | null = null;
export const homes = (): Promise<Home[]> => (all ??= AsyncStorage.getItem(KEY).then((v) => (v ? (JSON.parse(v) as Home[]) : []), () => []));
/** Remembers one, or where it is now. With a name, that person signs in from now on. */
export async function keepHome({ user, password, ...home }: Home): Promise<Home[]> {
  const list = await homes(), next = list.some((h) => h.id === home.id) ? list.map((h) => (h.id === home.id ? home : h)) : [...list, home];
  if (user !== undefined) { homeNetwork?.forget(home.id); await secrets.set(home.id, user ? JSON.stringify([user, password ?? '']) : null); }
  all = Promise.resolve(next);
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  return next;
}
export async function dropHome(id: string): Promise<Home[]> {
  const next = (await homes()).filter((h) => h.id !== id);
  homeNetwork?.forget(id);
  await secrets.set(id, null);
  all = Promise.resolve(next);
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  return next;
}
async function known(id: string): Promise<Home> {
  const home = (await homes()).find((h) => h.id === id);
  if (!home || !homeNetwork) throw Object.assign(new Error('Not known any more'), { code: 'HOME_GONE' });
  const kept = await secrets.get(id);
  const [user, password] = kept ? (JSON.parse(kept) as [string, string]) : ['', ''];
  return { ...home, user, password };
}

// Media servers give an address for each file, which can change from day to day.
const addresses = new Map<string, string>();
export async function openHome(place: Place): Promise<Listing> {
  const [id, path] = parts(place.id), home = await known(id), found = await homeNetwork!.list(home, path);
  const server = home.kind === 'dlna', files = found.filter((f) => !f.folder), kindOf = (f: HomeFile) => (server ? (f.sound ? 'audio' : 'video') : isVideo(f.name) ? 'video' : isAudio(f.name) ? 'audio' : '');
  for (const f of files) if (f.address) addresses.set(at(id, f.path), f.address);
  const video = files.filter((f) => kindOf(f) === 'video'), playable = server ? files : video.length ? video : files.filter((f) => kindOf(f) === 'audio'), chosen = new Set(playable);
  const where = server ? home.name : [home.name, ...path.split('/')].filter(Boolean).join(' / ');
  return {
    places: found.filter((f) => f.folder).map((f): Place => ({ id: at(id, f.path), name: f.name, kind: 'home' })).sort(byName),
    entries: playable.map((f): Entry => ({
      id: `home:${at(id, f.path)}`, ref: `home:${JSON.stringify([place, f.name])}`, name: f.name, thumb: '', size: f.size || undefined, modified: f.modified || undefined, path: `${where} / ${f.name}`,
      duration: f.duration || undefined, width: f.width || undefined, height: f.height || undefined, ...(kindOf(f) === 'audio' && { sound: true }), artist: f.sound && f.artist ? f.artist : undefined,
    })).sort(byName),
    near: server ? files.filter((f) => f.captions).map((f) => ({ name: `${f.name}.srt`, uri: f.captions })) : files.filter((f) => !chosen.has(f)).map((f) => ({ name: f.name, uri: `home:${at(id, f.path)}` })),
  };
}
/** The words of a subtitle file, given as `home:` with its place. */
export async function homeText(uri: string): Promise<string> {
  const [id, path] = parts(uri.slice(5));
  return homeNetwork!.text(await known(id), path);
}
/** Where the player finds it. `ref` leads to the folder, for files of a media server that were not listed lately. */
export async function homeAddress(entry: string, ref?: string): Promise<string> {
  const key = entry.slice(5), [id, path] = parts(key), home = await known(id);
  if (home.kind === 'smb') return homeNetwork!.address(home, path);
  if (!addresses.has(key) && ref) await openHome((JSON.parse(ref.slice(5)) as [Place, string])[0]);
  const found = addresses.get(key);
  if (!found) throw Object.assign(new Error('Not there any more'), { code: 'HOME_GONE' });
  return found;
}
