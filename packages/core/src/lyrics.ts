import { alike, inLatin, known, plain, sounds } from './names';
import { type LyricsProvider, type LyricsResult, type Song, SubtitleError } from './types';

export interface LyricLine { /** Seconds, or null when the words are not timed. */ time: number | null; text: string }
export interface Lyrics { synced: boolean; lines: LyricLine[] }

/** Reads LRC, the usual format for timed lyrics, and plain text. */
export function parseLyrics(text: string): Lyrics {
  const timed: { time: number; text: string }[] = [], plain: string[] = [];
  let shift = 0;
  for (const raw of text.replace(moved, '').replace(/^\ufeff/, '').split(/\r\n?|\n/)) {
    const line = raw.trim(), about = /^\[([a-z#]+):(.*)\]$/i.exec(line);
    if (about) { if (about[1].toLowerCase() === 'offset') shift = Number(about[2]) / 1000 || 0; continue; }
    const stamps = /^(?:\[\d+:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+/.exec(line);
    // Times inside a line belong to single words.
    const words = line.slice(stamps?.[0].length ?? 0).replace(/<\d+:\d{1,2}(?:[.:]\d{1,3})?>/g, '').replace(/\s+/g, ' ').trim();
    if (!stamps) { plain.push(words); continue; }
    for (const [, m, s, part] of stamps[0].matchAll(/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g))
      timed.push({ time: Math.max(0, Number(m) * 60 + Number(s) + (part ? Number(`0.${part}`) : 0) - shift), text: words });
  }
  if (timed.length) return { synced: true, lines: timed.sort((a, b) => a.time - b.time) };
  while (plain.length && !plain[0]) plain.shift();
  while (plain.length && !plain.at(-1)) plain.pop();
  return { synced: false, lines: plain.map((x) => ({ time: null, text: x })) };
}

/** The line being sung, or -1 before the first. */
export function lineAt({ synced, lines }: Lyrics, time: number): number {
  if (!synced) return -1;
  let low = 0, high = lines.length;
  while (low < high) { const mid = (low + high) >> 1; if (lines[mid].time! <= time) low = mid + 1; else high = mid; }
  return low - 1;
}

const moved = /^\[lumen-later:(-?[\d.]+)\]\n/;
/** How many seconds later than written the viewer wants these words. It is kept in a line of its own before them. */
export const lyricsLater = (text: string): number => Number(moved.exec(text)?.[1] ?? 0) || 0;
export const withLater = (text: string, seconds: number): string => { const bare = text.replace(moved, ''), s = Math.round(seconds * 10) / 10; return s ? `[lumen-later:${s}]\n${bare}` : bare; };

/** A tap while choosing lines to share: they stay together, `most` of them. Null when none is left. */
export function pickLine(chosen: [from: number, to: number] | null, i: number, most = 6): [from: number, to: number] | null {
  if (!chosen) return [i, i];
  const [from, to] = chosen;
  if (i < from) return to - i < most ? [i, to] : [i, i];
  if (i > to) return i - from < most ? [from, i] : [i, i];
  if (from === to) return null;
  // Within them: the nearer end moves. A tap on an end takes that line out.
  return i === from ? [from + 1, to] : i === to ? [from, to - 1] : i - from < to - i ? [i, to] : [from, i];
}

const extras = /[([][^)\]]*\b(?:official|lyrics?|video|audio|visuali[sz]er|hd|hq|4k|mv|m\/v|remaster(?:ed)?|explicit|kbps|prod)\b[^)\]]*[)\]]/gi;
/** The song in a file name such as "03. Artist - Title (Official Video)". What the file says about itself goes first. */
export function songOf(name: string, tags: Partial<Song> = {}): Song {
  const clean = name.replace(/\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|mka|mp4|mkv|webm)$/i, '').replace(/_/g, ' ').replace(extras, ' ').replace(/\b\d{2,3} ?kbps\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const bare = clean.replace(/^\d{1,3}\s*(?:[.)]|\s-)\s*(?=\S)/, ''), cut = /^(.+?)\s+[-–—]\s+(.+)$/.exec(bare);
  const title = tags.title?.replace(extras, ' ').replace(/\s+/g, ' ').trim();
  // Tags without an artist are often just the file name once more.
  const both = title && !tags.artist ? /^(.+?)\s+[-–—]\s+(.+)$/.exec(title) : null;
  return {
    title: both?.[2] ?? title ?? cut?.[2] ?? (bare || clean || name), artist: tags.artist?.trim() || both?.[1] || (title ? undefined : cut?.[1]) || undefined,
    album: tags.album?.trim() || undefined, duration: tags.duration || undefined,
  };
}

/** How much of `a` is also in `b`, from 0 to 1. */
const shared = (a: string, b: string) => { const have = new Set(plain(b).split(' ')), all = plain(a).split(' ').filter(Boolean); return all.length ? all.filter((w) => have.has(w)).length / all.length : 0; };
/** Everything a title may be: without its singer, and each of its languages alone. */
function titles(name: string, artist: string): string[] {
  const bare = name.replace(extras, ' ').replace(/\b(?:feat|ft)\b\.?.*$/i, ' ').replace(/^\d{1,3}\s*[-.)]\s*/, '');
  const parts = [bare, ...bare.split(/[()[\]|/]|\s[-–—]\s/)].map((x) => x.replace(/^[\s\-–—]+|[\s\-–—]+$/g, '')).filter(Boolean);
  const own = parts.filter((x) => !alike(x, artist));
  return own.length ? own : parts;
}

interface Track { id: number; trackName: string; artistName: string; albumName?: string; duration?: number; instrumental?: boolean; plainLyrics?: string | null; syncedLyrics?: string | null }

/** Lyrics from LRCLIB, a free service that needs no account or key. */
export function lrclib({ baseUrl = 'https://lrclib.net', headers, patience = 12_000 }: { baseUrl?: string; headers?: Record<string, string>; patience?: number } = {}): LyricsProvider {
  const ask = async (query: string): Promise<Track[]> => {
    const once = () => {
      let timer: ReturnType<typeof setTimeout>;
      const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('timeout')), patience); });
      return Promise.race([fetch(`${baseUrl}/api/search?${query}`, { headers }), late]).finally(() => clearTimeout(timer));
    };
    let res: Response;
    try { res = await once().catch(once); } catch { throw new SubtitleError('network'); }
    if (res.status === 429) throw new SubtitleError('limit');
    if (!res.ok) throw new SubtitleError('network');
    try { const list: unknown = await res.json(); return Array.isArray(list) ? list as Track[] : []; } catch { throw new SubtitleError('network'); }
  };
  const q = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return {
    name: 'LRCLIB',
    async search(song) {
      const title = inLatin(song.title), artist = song.artist && known(song.artist), wanted = titles(song.title, song.artist ?? '');
      const fits = (t: Track) => { const all = titles(t.trackName, t.artistName); return wanted.some((x) => all.some((y) => alike(x, y))); };
      const by = (t: Track) => !!artist && (alike(artist, t.artistName.replace(/ - topic$/i, '')) || shared(artist, `${t.artistName} ${t.trackName}`) === 1);
      const tried = new Set<string>(), found = new Map<number, Track>();
      const add = async (query: string) => { if (!tried.has(query)) { tried.add(query); for (const t of await ask(query)) if (t.syncedLyrics || t.plainLyrics) found.set(t.id, t); } };
      const good = () => [...found.values()].some((t) => fits(t) && (!artist || by(t)));
      if (artist) await add(q({ track_name: title, artist_name: artist }));
      if (!good()) await add(q({ q: [artist, title].filter(Boolean).join(' ') }));
      // Other spellings of the title are only found among all songs of the singer.
      if (!good() && artist) await add(q({ artist_name: artist, q: artist }));
      if (!found.size && artist) await add(q({ track_name: title }));
      const words = title.split(/\s+/);
      if (!found.size && !artist && words.length > 2) await add(q({ q: words.slice(0, 2).join(' ') }));

      const off = (t: Track) => (song.duration && t.duration ? Math.abs(song.duration - t.duration) : null);
      const same = (t: Track) => wanted.some((x) => titles(t.trackName, t.artistName).some((y) => plain(x) === plain(y)));
      const all = [...found.values()], alone = new Set(all.filter((t) => same(t) && (off(t) ?? 99) <= 2).map((t) => sounds(t.artistName))).size === 1;
      /** Good enough to show without asking. Wrong words are worse than none. */
      const sure = (t: Track) => { const d = off(t); return artist ? fits(t) && by(t) && (d === null ? same(t) : d <= 12) : same(t) && d !== null && d <= 2 && alone; };
      const score = (t: Track) => {
        const d = off(t);
        return (sure(t) ? 20 : 0) + (same(t) ? 3 : fits(t) ? 2.5 : 2 * shared(title, t.trackName)) + (by(t) ? 3 : artist ? 3 * shared(artist, t.artistName) : 0)
          // Timed words only fit a recording of the same length.
          + (d === null ? 0 : d < 3 ? 3 : d < 8 ? 1 : d > 30 ? -2 : 0) + (t.syncedLyrics ? 1.5 : 0);
      };
      return all.filter((t) => fits(t) || by(t) || shared(title, `${t.trackName} ${t.artistName}`) >= 0.5 || (!artist && words.length > 2 && shared(words.slice(0, 2).join(' '), t.artistName) === 1))
        .map((t, i) => ({ t, i, s: score(t) })).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, 20)
        .map(({ t }): LyricsResult => ({ id: String(t.id), title: t.trackName, artist: t.artistName, album: t.albumName, duration: t.duration, synced: !!t.syncedLyrics, sure: sure(t), text: (t.syncedLyrics || t.plainLyrics)! }));
    },
  };
}
