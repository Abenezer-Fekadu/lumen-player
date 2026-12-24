import type { Home, HomeFile } from '@lumen-player/react-native';
// The web build is only for working on the interface without a phone, so it shows made-up files.
import { toLibrary, toSongs, type Details, type Entry, type Found, type Library, type Listing, type Near, type Place } from './model';

const day = 86_400_000, now = Date.now();
// The same shape as Android gives, including two folders with one name and a video in no folder.
const found = (n: number, folder: string, name: string, duration: number, height = 1080): Found => ({
  uri: String(n), name, duration, modified: now - n * day, width: Math.round((height * 16) / 9), height, size: Math.round(duration * 640_000), folder, path: `/storage/emulated/0/${folder}${folder && '/'}${name}`,
});
const list = [
  found(1, 'DCIM/Camera', 'Lake at sunrise.mp4', 40), found(2, 'DCIM/Camera', 'Birthday.mov', 754, 2160), { ...found(3, 'Movies/Screen recordings', 'Screen recording 14.mp4', 95), width: 1080, height: 2400 },
  found(10, 'Movies/Trips', 'Trip to Bahir Dar.mp4', 5130), found(12, 'Movies/Trips', 'Trip to Axum.mp4', 3120, 720),
  found(20, 'Movies/Nile Stories', 'Nile Stories S01E10.mp4', 1500), found(21, 'Movies/Nile Stories', 'Nile Stories S01E09.mp4', 1480),
];
// `?many=2000` makes a big library, to see that it stays quick.
const many = Number(new URLSearchParams(location.search).get('many') ?? 0);
for (let i = 0; i < many; i++) list.push(found(100 + i, i % 2 ? 'Download/Camera' : 'DCIM/Camera', `Clip ${i}.mp4`, 30 + i));
const { videos, albums, inside } = toLibrary(list);
for (const v of videos) { v.uri = '/media/clip.mp4'; v.thumb = `/media/thumb${Number(v.id.slice(6)) % 5}.jpg`; }

export type Access = 'granted' | 'ask' | 'settings';
export const access = async (_ask: boolean): Promise<Access> => 'granted';
export const openSettings = () => {};
export const hasSongs = true;
let worn = 'black';
export const appIcon = (): string | null => worn;
export const setAppIcon = (name: string) => { worn = name; };
export const songAccess = access;
const tunes = toSongs([['Tizita', 'Mulatu', 214], ['Yekermo Sew', 'Mulatu', 245], ['Morning Rain', '', 187], ['Blue Nile', 'Selam', 301]].map(([title, artist, duration], i) => ({
  uri: `song${i}`, name: `${title as string}.mp3`, title: title as string, artist: artist as string, duration: duration as number, modified: now - i * day, size: (duration as number) * 24_000, path: `/storage/emulated/0/Music/${title as string}.mp3`, folder: 'Music',
})));
tunes.forEach((x, i) => { x.uri = '/media/Someone%20-%20Hello.mp3'; x.thumb = i % 2 ? '' : `/media/thumb${i + 1}.jpg`; });
export const songs = async () => tunes.filter((x) => !gone.has(x.id));
let shown: { count: number; library: Library } = { count: 0, library: { videos, albums, inside } };
export const library = async (): Promise<Library> => {
  if (gone.size !== shown.count) { const left = toLibrary(list.filter((f) => !gone.has(`media:${f.uri}`))); for (const v of left.videos) Object.assign(v, { uri: '/media/clip.mp4', thumb: videos.find((x) => x.id === v.id)!.thumb }); shown = { count: gone.size, library: left }; }
  return shown.library;
};
export async function open(place: Place): Promise<Listing> {
  if (place.kind === 'album') return { places: [], entries: (await library()).inside.get(place.id) ?? [], near: [] };
  if (place.id === 'extras') return { places: [], entries: [], near: [] };
  const entry = (n: number): Entry => ({ id: `file:${n}`, ref: `folder:${JSON.stringify([place, `Episode ${n}.mp4`])}`, name: `Episode ${n}.mp4`, uri: '/media/clip.mp4', thumb: '' });
  return { places: [{ id: 'extras', name: 'Extras', kind: 'folder' }], entries: [entry(1), entry(2)].filter((e) => !gone.has(e.id)), near: [{ name: 'Episode 2.en.srt', uri: '/media/clip.en.srt' }] };
}
const gone = new Set<string>();
export const remove = async (e: Entry) => { gone.add(e.id); return true; };
export const asksTwice = () => false;
export const paintBars = (_light: boolean) => {};
export const stopAskingTwice = () => {};
export const pickFolder = async (): Promise<Place | null> => ({ id: 'show', name: 'My show', kind: 'folder' });
export const addressOf = async (e: Entry) => e.uri!;
export const nameOf = async (id: string) => videos.find((e) => e.id === `media:${id}`)!.name;
export const readText = async (uri: string) => (await fetch(uri)).text();
export const details = async (e: Entry): Promise<Details> => ({ size: Math.round((e.duration ?? 40) * 640_000), modified: e.modified ?? now, path: `/storage/emulated/0/Movies/${e.name}` });
export const pickFiles = async (_what: 'video' | 'audio' | 'subtitles'): Promise<(Near & { size: number })[] | null> => null;
export const saveText = async (_name: string, _text: string) => {};

export const hasPrivate = true;
let held: Entry[] = [], stopped = false;
export const unlock = async (): Promise<'open' | 'closed' | 'none'> => (new URLSearchParams(location.search).has('nolock') ? 'none' : 'open');
export const hasLock = async () => !new URLSearchParams(location.search).has('nolock');
export const lockSettings = () => {};
export const privateFiles = async () => held;
const slowly = async (tell: (part: number) => void) => { stopped = false; for (let i = 1; i <= 10 && !stopped; i++) { await new Promise((r) => setTimeout(r, 60)); tell(i / 10); } return !stopped; };
export const hide = async (e: Entry, tell: (part: number) => void) => { if (!(await slowly(tell))) return false; await remove(e); held = [{ ...e, id: `private:${e.id}`, ref: `private:${e.id}`, path: 'Private folder' }, ...held]; return true; };
export const show = async (e: Entry, tell: (part: number) => void) => { if (!(await slowly(tell))) return false; held = held.filter((x) => x !== e); gone.delete(e.id.slice(8)); return true; };
export const dropPrivate = async (e: Entry) => { held = held.filter((x) => x !== e); return true; };
export const stopMoving = () => { stopped = true; };
export const veil = (_on: boolean) => {};

const pc: Home = { id: 'smb:study', kind: 'smb', name: 'STUDY', host: '192.168.1.20' }, tv: Home = { id: 'dlna:hall', kind: 'dlna', name: 'Drive in the hall', host: 'http://192.168.1.30/' };
const fileAt = (path: string, more: Partial<HomeFile> = {}): HomeFile => ({ path, name: path.split('/').at(-1)!, folder: false, size: 0, modified: 0, address: '', duration: 0, width: 0, height: 0, sound: false, artist: '', captions: '', ...more });
const fail = (code: string) => Object.assign(new Error(code), { code });
export const homeNetwork = {
  async search(found: (home: Home) => void) { for (const h of [pc, tv]) { await new Promise((r) => setTimeout(r, 300)); found(h); } return true; },
  look: async (host: string) => { if (host !== pc.host) throw fail('HOME_AWAY'); return pc; },
  async list(home: Home, path = ''): Promise<HomeFile[]> {
    if (home.kind === 'dlna') return path ? [fileAt('7', { name: 'Lake', address: '/media/clip.mp4', duration: 40, width: 1920, height: 1080, captions: '/media/clip.en.srt' })] : [fileAt('64', { name: 'Video', folder: true })];
    if (!path) return [fileAt('Films', { folder: true })];
    if (home.user !== 'abebe' || home.password !== 'right') throw fail('HOME_DENIED');
    return [fileAt('Films/Old ones', { folder: true }), fileAt('Films/Harbour.mp4', { size: 9e8, modified: now }), fileAt('Films/Harbour.en.srt')];
  },
  address: async (_home: Home, _path: string) => '/media/clip.mp4',
  text: async (_home: Home, _path: string) => (await fetch('/media/clip.en.srt')).text(),
  forget: (_id: string) => {},
};
const box = new Map<string, string>();
export const secrets = { get: async (name: string) => box.get(name) ?? null, set: async (name: string, value: string | null) => { if (value === null) box.delete(name); else box.set(name, value); } };
