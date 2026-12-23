import type { MediaTrack } from './types';
import { sameLanguage } from './util';

/** Code and own name. */
export const subtitleLanguages: [string, string][] = [
  ['am', 'አማርኛ'], ['ar', 'العربية'], ['bn', 'বাংলা'], ['cs', 'Čeština'], ['da', 'Dansk'], ['de', 'Deutsch'], ['el', 'Ελληνικά'], ['en', 'English'],
  ['es', 'Español'], ['fa', 'فارسی'], ['fi', 'Suomi'], ['fr', 'Français'], ['he', 'עברית'], ['hi', 'हिन्दी'], ['hu', 'Magyar'], ['id', 'Indonesia'],
  ['it', 'Italiano'], ['ja', '日本語'], ['ko', '한국어'], ['nl', 'Nederlands'], ['no', 'Norsk'], ['pl', 'Polski'], ['pt-br', 'Português (Brasil)'],
  ['pt-pt', 'Português'], ['ro', 'Română'], ['ru', 'Русский'], ['so', 'Soomaali'], ['sv', 'Svenska'], ['sw', 'Kiswahili'], ['th', 'ไทย'], ['tr', 'Türkçe'],
  ['uk', 'Українська'], ['vi', 'Tiếng Việt'], ['zh-cn', '中文 (简体)'],
];

/** The language's own name, or the code when it is not known. */
export function languageName(code: string): string {
  const own = subtitleLanguages.find(([c]) => c === code.toLowerCase())?.[1] ?? subtitleLanguages.find(([c]) => sameLanguage(c, code))?.[1];
  if (own) return own;
  try { return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code; } catch { return code; }
}

/** Streams often label tracks "stream_5" or "en". Show the language instead, numbered when it repeats. */
export function nameTracks(tracks: MediaTrack[]): MediaTrack[] {
  const seen = new Map<string, number>();
  return tracks.map((t) => {
    const poor = !t.label || /^((stream|track|audio|text|subtitles?)[ _-]*)?\d+$/i.test(t.label) || t.label.toLowerCase() === t.language?.toLowerCase();
    if (!poor || !t.language || t.language === 'und') return t;
    const name = languageName(t.language), n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return { ...t, label: n > 1 ? `${name} ${n}` : name };
  });
}
