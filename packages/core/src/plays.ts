import { historyKey } from './history';
import type { PlayerConfig } from './config';
import type { Listened, MediaItem, PlayerState, StorageAdapter } from './types';

/** What was listened to in one year. It never leaves the device. */
interface Kept { since: number; songs: Record<string, [plays: number, seconds: number, title: string, artist: string, ref: string]>; months: number[]; hours: number[] }
export interface PlayedSong { key: string; title: string; artist: string; ref: string; plays: number; seconds: number }
export interface Year {
  year: number; /** When counting began, in milliseconds since 1970. */ since: number;
  seconds: number; plays: number;
  /** All songs and artists, the most played first. */
  songs: PlayedSong[]; artists: { name: string; plays: number; seconds: number }[];
  /** Seconds for each month, and for each hour of the day. */
  months: number[]; hours: number[];
}

const keyOf = (year: number) => `lumen:plays:${year}`;
/** Storage on phones cannot hold notes of any size. */
const MOST = 5000;
const none = (now: number): Kept => ({ since: now, songs: {}, months: Array<number>(12).fill(0), hours: Array<number>(24).fill(0) });
async function read(storage: StorageAdapter | null, year: number): Promise<Kept | null> {
  try {
    const kept = JSON.parse((await storage?.get(keyOf(year))) ?? 'null') as Kept | null;
    return kept && typeof kept.songs === 'object' && kept.months?.length === 12 && kept.hours?.length === 24 ? kept : null;
  } catch { return null; }
}

/** The year as a story: what was heard most, and when. Null when nothing was counted. */
export async function readYear(storage: StorageAdapter | null, year: number): Promise<Year | null> {
  const kept = await read(storage, year);
  if (!kept) return null;
  const songs = Object.entries(kept.songs).map(([key, [plays, seconds, title, artist, ref]]): PlayedSong => ({ key, plays, seconds, title, artist, ref })), artists = new Map<string, Year['artists'][number]>();
  if (!songs.length) return null;
  for (const s of songs) {
    if (!s.artist) continue;
    const id = s.artist.toLowerCase(), one = artists.get(id) ?? { name: s.artist, plays: 0, seconds: 0 };
    one.plays += s.plays; one.seconds += s.seconds;
    artists.set(id, one);
  }
  const most = (a: { plays: number; seconds: number }, b: { plays: number; seconds: number }) => b.plays - a.plays || b.seconds - a.seconds;
  return {
    year, since: kept.since, months: kept.months, hours: kept.hours, seconds: kept.months.reduce((n, x) => n + x, 0), plays: songs.reduce((n, s) => n + s.plays, 0),
    songs: songs.sort(most), artists: [...artists.values()].sort(most),
  };
}
export async function forgetYear(storage: StorageAdapter | null, year: number) { try { await storage?.remove(keyOf(year)); } catch { /* nothing to forget */ } }

/** Counts the songs that are played, and for how long. A song counts once half a minute or half of it was heard. */
export class Tally {
  private item: MediaItem | null = null;
  private counted = false;
  private heard = 0;
  private waiting = 0;
  private seen = 0;
  private job: Promise<void> = Promise.resolve();
  /** What was just heard elsewhere. If it goes on here, it is still the same time of listening. */
  private before: Listened | null = null;

  constructor(private config: () => PlayerConfig, private now = () => Date.now()) {}

  follow(s: PlayerState, was: PlayerState) {
    const now = this.now(), on = (x: PlayerState) => !x.paused && !x.waiting;
    if (s.item && this.item && historyKey(s.item) !== historyKey(this.item) || (!s.item && this.item)) this.close();
    if (!s.item?.sound || !this.config().remember.plays || this.config().incognito || s.item.private) { this.item = null; return; }
    if (!this.item) {
      const { before } = this, same = before && historyKey(before.item) === historyKey(s.item) && now - before.at < 60_000;
      this.heard = same ? before.heard : 0;
      this.counted = !!same && before.counted;
      this.seen = now;
      this.before = null;
    }
    this.item = s.item;
    const moved = s.currentTime - was.currentTime;
    if (moved && historyKey(s.item) === historyKey(was.item ?? s.item)) {
      // Times come rarely while the app is away, so a long step is only a jump when the clock says so.
      const could = ((now - this.seen) / 1000) * s.rate * 1.3 + 1.5;
      if (on(was) && moved > 0 && moved <= could) this.add(moved / s.rate, s.duration);
      // Once around: it counts again.
      else if (moved < 0 && s.currentTime < 3 && s.duration > 0 && was.currentTime > s.duration - 5) { this.heard = 0; this.counted = false; }
      this.seen = now;
    } else if (on(s) !== on(was)) this.seen = now;
    if (s.paused && !was.paused) this.close(false);
  }
  private add(seconds: number, duration: number) {
    this.heard += seconds;
    this.waiting += seconds;
    const enough = !this.counted && this.heard >= Math.min(30, duration > 0 ? duration / 2 : 30);
    if (enough) this.counted = true;
    if (enough || this.waiting >= 60) this.keep(enough);
  }
  /** Writes down what is left. */
  close(over = true) { if (this.item && this.waiting >= 1) this.keep(false); if (over) { this.item = null; this.waiting = 0; } }
  /** Counts what was heard elsewhere. */
  include(list: Listened[]) {
    if (!this.config().remember.plays) return;
    for (const e of list) this.write(e.item, e.seconds, e.heard, e.play, new Date(e.at));
    const last = list[list.length - 1];
    if (last && !last.finished) this.before = last;
  }
  private keep(play: boolean) {
    const seconds = this.waiting;
    this.waiting = 0;
    if (this.item) this.write(this.item, seconds, this.heard, play, new Date(this.now()));
  }
  private write(item: MediaItem, seconds: number, heard: number, play: boolean, at: Date) {
    const { storage } = this.config();
    if (!storage) return;
    const key = historyKey(item);
    this.job = this.job.then(async () => {
      const year = at.getFullYear(), kept = (await read(storage, year)) ?? none(at.getTime()), old = kept.songs[key];
      // What was only tried does not make a list of songs, but its time does count once it is there.
      // Its own time then includes what was heard of it before it counted.
      if (old || play) kept.songs[key] = [(old?.[0] ?? 0) + (play ? 1 : 0), Math.round(old ? old[1] + seconds : Math.max(seconds, heard)), item.title ?? '', item.subtitle ?? '', item.ref ?? ''];
      kept.months[at.getMonth()] = Math.round(kept.months[at.getMonth()] + seconds);
      kept.hours[at.getHours()] = Math.round(kept.hours[at.getHours()] + seconds);
      const all = Object.entries(kept.songs);
      if (all.length > MOST) kept.songs = Object.fromEntries(all.sort(([, a], [, b]) => b[0] - a[0] || b[1] - a[1]).slice(0, MOST * 0.9));
      await storage.set(keyOf(year), JSON.stringify(kept));
    }).catch(() => { /* full or blocked: not counted */ });
  }
  /** Once everything is written down. */
  settled() { return this.job; }
}
