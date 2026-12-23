import { parseTitle } from './opensubtitles';

/** What a file name tells about its place in a series. `show` is empty for names like "Episode 3". */
export function episodeOf(name: string): { show: string; season: number; episode: number } | null {
  const full = parseTitle(name);
  if (full.episode !== undefined) return { show: full.title.toLowerCase(), season: full.season ?? 1, episode: full.episode };
  const clean = name.replace(/\.\w{2,4}$/, '').replace(/[._]+/g, ' ');
  const part = /^(.*?)[\s(-]*\b(?:episode|ep|part|chapter)\s*(\d{1,4})\b/i.exec(clean) ?? /^(.*?\D)\s+-\s+(\d{1,3})\b(?!\s*-)/.exec(clean);
  return part && { show: part[1].trim().toLowerCase(), season: 1, episode: Number(part[2]) };
}

/** The other episodes of the same show in a list, in order. Null when there are none. */
export function episodesOf<T>(list: T[], current: T, name: (x: T) => string, folder: (x: T) => string = () => ''): T[] | null {
  const mine = episodeOf(name(current));
  if (!mine) return null;
  // A season number is proof enough. Looser names only count within one folder.
  const sure = parseTitle(name(current)).episode !== undefined;
  const found = list.flatMap((x) => { const e = episodeOf(name(x)); return e && e.show === mine.show && (sure || folder(x) === folder(current)) ? [{ x, e }] : []; });
  return found.length > 1 ? found.sort((a, b) => a.e.season - b.e.season || a.e.episode - b.e.episode).map(({ x }) => x) : null;
}
