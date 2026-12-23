import { type LyricsProvider, type LyricsResult, type Song, SubtitleError } from './types';

export interface LyricLine { /** Seconds, or null when the words are not timed. */ time: number | null; text: string }
export interface Lyrics { synced: boolean; lines: LyricLine[] }

/** Reads LRC, the usual format for timed lyrics, and plain text. */
export function parseLyrics(text: string): Lyrics {
  const timed: { time: number; text: string }[] = [], plain: string[] = [];
  let shift = 0;
  for (const raw of text.replace(/^\ufeff/, '').split(/\r\n?|\n/)) {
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

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** How much of `a` is also in `b`, from 0 to 1. */
const shared = (a: string, b: string) => { const have = new Set(plain(b).split(' ')), all = plain(a).split(' ').filter(Boolean); return all.length ? all.filter((w) => have.has(w)).length / all.length : 0; };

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
      let found = song.artist ? await ask(q({ track_name: song.title, artist_name: song.artist })) : [];
      if (!found.length) found = await ask(q({ q: [song.artist, song.title].filter(Boolean).join(' ') }));
      if (!found.length && song.artist) found = await ask(q({ track_name: song.title }));
      const score = (t: Track) => {
        const off = song.duration && t.duration ? Math.abs(song.duration - t.duration) : null;
        return (plain(t.trackName) === plain(song.title) ? 3 : 2 * shared(song.title, t.trackName)) + (song.artist ? 3 * shared(song.artist, t.artistName) : 0)
          // Timed words only fit a recording of the same length.
          + (off === null ? 0 : off < 3 ? 3 : off < 8 ? 1 : off > 30 ? -2 : 0) + (t.syncedLyrics ? 1.5 : 0);
      };
      return found.filter((t) => (t.syncedLyrics || t.plainLyrics) && shared(song.title, `${t.trackName} ${t.artistName}`) >= 0.5)
        .map((t, i) => ({ t, i, s: score(t) })).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, 20)
        .map(({ t }): LyricsResult => ({ id: String(t.id), title: t.trackName, artist: t.artistName, album: t.albumName, duration: t.duration, synced: !!t.syncedLyrics, text: (t.syncedLyrics || t.plainLyrics)! }));
    },
  };
}
