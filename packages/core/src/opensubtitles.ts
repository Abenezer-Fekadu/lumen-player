import { SubtitleError, type StorageAdapter, type SubtitleProvider, type SubtitleQuery } from './types';

export interface OpenSubtitlesOptions {
  /** An API consumer key from opensubtitles.com. Leave it out to ask the viewer for theirs. */
  apiKey?: string;
  /** Keeps a key the viewer enters. */
  storage?: StorageAdapter | null;
  /** Sent with each request, as the service asks. */
  appName?: string;
  /** For a proxy on your own server, which can also keep your key out of the app. */
  baseUrl?: string;
}

const KEY = 'lumen:opensubtitles';

interface Found {
  attributes: {
    language?: string; release?: string; download_count?: number; hearing_impaired?: boolean;
    ai_translated?: boolean; machine_translated?: boolean; files?: { file_id: number; file_name?: string }[];
  };
}

/** Searches and downloads from opensubtitles.com. */
export function openSubtitles({ apiKey, storage, appName = 'LumenPlayer v0.1', baseUrl = 'https://api.opensubtitles.com/api/v1' }: OpenSubtitlesOptions = {}): SubtitleProvider {
  let key = apiKey ?? '';
  const loaded = (async () => { if (!key) { try { key = (await storage?.get(KEY)) ?? ''; } catch { /* ask again */ } } })();
  const call = async (path: string, init: RequestInit = {}) => {
    await loaded;
    let res: Response;
    try {
      res = await fetch(baseUrl + path, { ...init, headers: { Accept: 'application/json', ...(key ? { 'Api-Key': key } : {}), 'X-User-Agent': appName, ...init.headers } });
    } catch { throw new SubtitleError('network'); }
    if (res.status === 401 || res.status === 403) throw new SubtitleError('key');
    if (res.status === 406 || res.status === 429) throw new SubtitleError('limit');
    if (!res.ok) throw new SubtitleError('network');
    return res;
  };
  return {
    name: 'OpenSubtitles',
    async search({ title, season, episode, year, language }: SubtitleQuery) {
      // The service redirects unless parameters are lower case and in alphabetical order.
      const params: [string, string | number | undefined][] = [
        ['episode_number', episode], ['languages', language.toLowerCase()], ['order_by', 'download_count'],
        ['query', title.toLowerCase()], ['season_number', season], ['year', year],
      ];
      const query = params.filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(v!).replace(/%20/g, '+')}`).join('&');
      const { data = [] } = (await (await call(`/subtitles?${query}`)).json()) as { data?: Found[] };
      return data.flatMap(({ attributes: a }) => {
        const file = a.files?.[0];
        if (!file) return [];
        const notes = [a.hearing_impaired && 'SDH', (a.ai_translated || a.machine_translated) && 'AI', a.download_count && `↓ ${a.download_count.toLocaleString()}`];
        return [{ id: String(file.file_id), label: a.release || file.file_name || title, language: a.language, detail: notes.filter(Boolean).join(' · ') }];
      });
    },
    async download({ id }) {
      const res = await call('/download', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file_id: Number(id), sub_format: 'srt' }) });
      const { link } = (await res.json()) as { link?: string };
      if (!link) throw new SubtitleError('limit');
      try {
        const file = await fetch(link);
        if (file.ok) return await file.text();
      } catch { /* reported below */ }
      throw new SubtitleError('network');
    },
    ...(apiKey ? {} : {
      setup: {
        label: 'OpenSubtitles API key',
        hint: 'Subtitles come from opensubtitles.com, which needs a free key. Create one there under your profile, API consumers. It stays on this device.',
        ready: () => !!key,
        save: async (value: string) => { await loaded; key = value.trim(); await storage?.set(KEY, key); },
      },
    }),
  };
}

/** Code and own name, for the search page. */
export const subtitleLanguages: [string, string][] = [
  ['am', 'አማርኛ'], ['ar', 'العربية'], ['bn', 'বাংলা'], ['cs', 'Čeština'], ['da', 'Dansk'], ['de', 'Deutsch'], ['el', 'Ελληνικά'], ['en', 'English'],
  ['es', 'Español'], ['fa', 'فارسی'], ['fi', 'Suomi'], ['fr', 'Français'], ['he', 'עברית'], ['hi', 'हिन्दी'], ['hu', 'Magyar'], ['id', 'Indonesia'],
  ['it', 'Italiano'], ['ja', '日本語'], ['ko', '한국어'], ['nl', 'Nederlands'], ['no', 'Norsk'], ['pl', 'Polski'], ['pt-br', 'Português (Brasil)'],
  ['pt-pt', 'Português'], ['ro', 'Română'], ['ru', 'Русский'], ['so', 'Soomaali'], ['sv', 'Svenska'], ['sw', 'Kiswahili'], ['th', 'ไทย'], ['tr', 'Türkçe'],
  ['uk', 'Українська'], ['vi', 'Tiếng Việt'], ['zh-cn', '中文 (简体)'],
];

/** Reads what a release-style name is about: `Some.Show.S01E02.1080p.WEB` is "Some Show", season 1, episode 2. */
export function parseTitle(name: string): { title: string; season?: number; episode?: number; year?: number } {
  const clean = name.replace(/\.(mkv|mp4|avi|mov|webm|m4v|ts)$/i, '').replace(/[._]+/g, ' ').replace(/\[[^\]]*\]/g, ' ').trim();
  const show = /^(.*?)[\s(-]*\bs(\d{1,2})\s*e(\d{1,3})\b/i.exec(clean) ?? /^(.*?)[\s(-]*\b(\d{1,2})x(\d{2,3})\b/i.exec(clean);
  const tidy = (s: string) => s.replace(/[\s(-]+$/, '').replace(/\s+/g, ' ').trim();
  if (show && tidy(show[1])) return { title: tidy(show[1]), season: Number(show[2]), episode: Number(show[3]) };
  const film = /^(.+?)[\s(]+((?:19|20)\d{2})\b/.exec(clean);
  if (film) return { title: tidy(film[1]), year: Number(film[2]) };
  return { title: tidy(clean.replace(/\b(2160p|1080p|720p|480p|4k|web(-?dl|rip)?|blu-?ray|bdrip|hdtv|x26[45]|h ?26[45]|hevc)\b.*$/i, '')) || clean };
}
