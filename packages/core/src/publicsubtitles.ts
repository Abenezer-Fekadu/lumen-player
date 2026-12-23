import { languageName } from './languages';
import { SubtitleError, type SubtitleProvider, type SubtitleQuery, type SubtitleResult } from './types';

export interface PublicSubtitlesOptions {
  /** Finds a film or series by its name. Any catalogue add-on of the Stremio protocol works. */
  catalogue?: string;
  /** Lists the subtitles of a title. Any subtitle add-on of the Stremio protocol works. */
  subtitles?: string;
  /** Milliseconds to wait for an answer, before asking once more. */
  patience?: number;
}

interface Meta { id: string; imdb_id?: string; name: string; releaseInfo?: string }
interface Sub { id: string | number; url: string; lang: string; subtitleFileName?: string; movieReleaseName?: string }

/** The three-letter codes such services use, where they are not simply longer forms of ours. */
const codes: Record<string, string[]> = {
  am: ['amh'], ar: ['ara'], bn: ['ben'], cs: ['cze', 'ces'], da: ['dan'], de: ['ger', 'deu'], el: ['ell', 'gre'], en: ['eng'], es: ['spa', 'spl', 'spn'], fa: ['per', 'fas'],
  fi: ['fin'], fr: ['fre', 'fra', 'frc'], he: ['heb'], hi: ['hin'], hu: ['hun'], id: ['ind'], it: ['ita'], ja: ['jpn'], ko: ['kor'], nl: ['dut', 'nld'], no: ['nor', 'nob'],
  pl: ['pol'], 'pt-br': ['pob', 'pt-br'], 'pt-pt': ['por'], ro: ['rum', 'ron'], ru: ['rus'], so: ['som'], sv: ['swe'], sw: ['swa'], th: ['tha'], tr: ['tur'], uk: ['ukr'], vi: ['vie'],
  'zh-cn': ['chi', 'zho', 'zht', 'ze'],
};
const matches = (lang: string, wanted: string) => {
  const want = wanted.toLowerCase(), have = lang.toLowerCase(), short = want.split('-')[0];
  const list = codes[want] ?? codes[short] ?? (short === 'pt' ? codes['pt-pt'] : []);
  return list.includes(have) || have === want || have === short;
};
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const words = (s: string) => plain(s).split(' ').filter(Boolean);
/** How much of `a` is also in `b`, from 0 to 1. */
const shared = (a: string, b: string) => { const have = new Set(words(b)), all = words(a); return all.length ? all.filter((w) => have.has(w)).length / all.length : 0; };

/** Subtitles without an account or a key, from the public add-on services that also serve Stremio. */
export function publicSubtitles({ catalogue = 'https://v3-cinemeta.strem.io', subtitles = 'https://opensubtitles-v3.strem.io', patience = 10_000 }: PublicSubtitlesOptions = {}): SubtitleProvider {
  const links = new Map<string, string>();
  const get = async (url: string) => {
    // A phone between two networks can leave a request open for good, so ask twice and wait only so long.
    const ask = () => {
      let timer: ReturnType<typeof setTimeout>;
      const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('timeout')), patience); });
      return Promise.race([fetch(url), late]).finally(() => clearTimeout(timer));
    };
    let res: Response;
    try { res = await ask().catch(ask); } catch { throw new SubtitleError('network'); }
    if (res.status === 429) throw new SubtitleError('limit');
    if (!res.ok) throw new SubtitleError('network');
    return res;
  };
  const json = async <T>(url: string) => { const res = await get(url); try { return (await res.json()) as T; } catch { throw new SubtitleError('network'); } };

  /** The likeliest titles first: the same name, then the same year, then the order of the service. */
  async function titles({ title, year }: SubtitleQuery, kind: 'movie' | 'series'): Promise<Meta[]> {
    const { metas } = await json<{ metas?: Meta[] }>(`${catalogue}/catalog/${kind}/top/search=${encodeURIComponent(title)}.json`);
    const score = (m: Meta) => (plain(m.name) === plain(title) ? 2 : 0) + (year && m.releaseInfo?.startsWith(String(year)) ? 3 : 0);
    const found = (metas ?? []).map((m, i) => ({ m, i, score: score(m) })).sort((a, b) => b.score - a.score || a.i - b.i);
    // With a certain match, others would only be in the way.
    const sure = found.filter((x) => x.score >= (year ? 5 : 2));
    // The service also answers with titles that only sound alike.
    return (sure.length ? sure : found.filter((x) => shared(title, x.m.name) >= 0.5)).slice(0, 3).map((x) => x.m);
  }

  return {
    name: 'OpenSubtitles',
    async search(query: SubtitleQuery) {
      const { season, episode, language } = query, series = episode !== undefined, at = `${season ?? 1}:${episode}`;
      const kind = series ? 'series' : 'movie';
      let found = await titles(query, kind);
      // File names often say more than the title. What is too much stands at the end.
      for (let left = words(query.title), n = 0; !found.length && left.length > 1 && n < 3; n++) found = await titles({ ...query, title: (left = left.slice(0, -1)).join(' ') }, kind);
      const lists = await Promise.allSettled(found.map((m) => json<{ subtitles?: Sub[] }>(`${subtitles}/subtitles/${series ? 'series' : 'movie'}/${m.imdb_id ?? m.id}${series ? `:${at}` : ''}.json`)));
      const failed = lists.find((x) => x.status === 'rejected');
      if (failed && lists.every((x) => x.status === 'rejected')) throw failed.reason;
      return lists.flatMap((list, i): SubtitleResult[] => {
        if (list.status === 'rejected') return [];
        const m = found[i], name = series ? `${m.name} S${String(season ?? 1).padStart(2, '0')}E${String(episode).padStart(2, '0')}` : m.releaseInfo ? `${m.name} (${m.releaseInfo})` : m.name;
        const mine = (list.value.subtitles ?? []).filter((s) => s.url && matches(s.lang, language));
        // The release that is playing fits best, as its timing is the same.
        const release = (s: Sub) => (s.subtitleFileName || s.movieReleaseName || '').replace(/\.(srt|sub|vtt|ssa|ass|txt)$/i, '').trim();
        const playing = query.item.title ?? '', ranked = mine.map((s, n) => ({ s, n, fit: shared(playing, release(s)) })).sort((a, b) => b.fit - a.fit || a.n - b.n);
        const used = new Map<string, number>();
        return ranked.map(({ s }) => {
          const id = String(s.id), file = release(s), label = file.length > 5 ? file : name, times = (used.get(label) ?? 0) + 1;
          links.set(id, s.url);
          used.set(label, times);
          return { id, label: times > 1 ? `${label} · ${times}` : label, language, detail: label === name ? languageName(language) : name };
        });
      });
    },
    async download({ id }) {
      const url = links.get(id);
      if (!url) throw new SubtitleError('network');
      return (await get(url)).text();
    },
  };
}
