// The web build is only for working on the interface without a phone, so it shows made-up files.
import type { Details, Entry, Listing, Near, Place } from './model';

const day = 86_400_000, now = Date.now();
const video = (n: number, name: string, duration: number, height = 1080): Entry =>
  ({ id: `media:${n}`, ref: `media:${n}`, name, duration, modified: now - n * day, width: Math.round((height * 16) / 9), height, thumb: `/media/thumb${n % 5}.jpg`, uri: '/media/clip.mp4' });
const list = [video(1, 'Lake at sunrise.mp4', 40), video(2, 'Birthday.mov', 754, 2160), { ...video(3, 'Screen recording 14.mp4', 95), width: 1080, height: 2400 }, video(10, 'Trip to Bahir Dar.mp4', 5130), video(12, 'Trip to Axum.mp4', 3120, 720)];
const places: Record<string, Entry[]> = { cam: list.slice(0, 2), rec: [list[2]], trips: list.slice(3) };

export type Access = 'granted' | 'ask' | 'settings';
export const access = async (_ask: boolean): Promise<Access> => 'granted';
export const openSettings = () => {};
export const allVideos = async () => list;
export const albums = async (): Promise<Place[]> => [{ id: 'cam', name: 'Camera', kind: 'album', count: 2 }, { id: 'rec', name: 'Screen recordings', kind: 'album', count: 1 }, { id: 'trips', name: 'Trips', kind: 'album', count: 2 }];
export async function open(place: Place): Promise<Listing> {
  if (place.kind === 'album') return { places: [], entries: places[place.id], near: [] };
  if (place.id === 'extras') return { places: [], entries: [], near: [] };
  const entry = (n: number): Entry => ({ id: `file:${n}`, ref: `folder:${JSON.stringify([place, `Episode ${n}.mp4`])}`, name: `Episode ${n}.mp4`, uri: '/media/clip.mp4', thumb: '' });
  return { places: [{ id: 'extras', name: 'Extras', kind: 'folder' }], entries: [entry(1), entry(2)], near: [{ name: 'Episode 2.en.srt', uri: '/media/clip.en.srt' }] };
}
export const pickFolder = async (): Promise<Place | null> => ({ id: 'show', name: 'My show', kind: 'folder' });
export const addressOf = async (e: Entry) => e.uri!;
export const nameOf = async (id: string) => list.find((e) => e.id === `media:${id}`)!.name;
export const readText = async (uri: string) => (await fetch(uri)).text();
export const details = async (e: Entry): Promise<Details> => ({ size: Math.round((e.duration ?? 40) * 640_000), modified: e.modified ?? now, path: `/storage/emulated/0/Movies/${e.name}` });
export const pickFiles = async (_what: 'video' | 'audio' | 'subtitles'): Promise<(Near & { size: number })[] | null> => null;
export const saveText = async (_name: string, _text: string) => {};
