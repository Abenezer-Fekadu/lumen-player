/** What changed in a version, newest version first in lists. */
export interface Note { version: string; lines: string[] }
export interface Release { version: string; /** Every version since the installed one. */ news: Note[]; url: string; size: number; sha256: string | null }
export interface Answer { tag_name?: string; body?: string; published_at?: string; draft?: boolean; prerelease?: boolean; assets?: { name: string; browser_download_url: string; size: number; digest?: string | null }[] }

export function newer(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}
/** The points of a text in Markdown. Only what is bold stays marked. */
export const linesOf = (text: string) => text.split('\n').map((l) => l.replace(/^\s*([-*]|#+)\s+/, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/`/g, '').trim()).filter(Boolean);

/** A point as it is drawn: what it is about, when it begins with that in bold, and the rest in pieces. */
export function pointOf(line: string): { lead: string; rest: { text: string; bold: boolean }[] } {
  const [, lead = '', body] = /^(?:\*\*(.+?)[.:]?\*\*\s+)?(.*)$/s.exec(line)!;
  const rest = body.split(/\*\*(.+?)\*\*/).map((text, i) => ({ text, bold: i % 2 === 1 })).filter((p) => p.text);
  // It begins a line of its own there.
  if (lead && rest[0]) rest[0].text = rest[0].text[0].toUpperCase() + rest[0].text.slice(1);
  return { lead, rest };
}

/** What changed after one version, up to another, the newest first. */
export const between = (notes: Note[], after: string, upTo: string) => notes.filter((n) => newer(n.version, after) && !newer(n.version, upTo));
/** When each version came out. */
export const datesOf = (answers: Answer[]): Record<string, string> => Object.fromEntries(answers.flatMap((a) => (a.tag_name && a.published_at ? [[a.tag_name.replace(/^v/, ''), a.published_at]] : [])));

/** The newest release in GitHub's answer that this version can be replaced with, and what changed on the way there. */
export function read(answers: Answer[], mine: string): Release | null {
  const next = answers.flatMap((a) => {
    const version = /^v?(\d+\.\d+\.\d+)$/.exec(a.tag_name ?? '')?.[1];
    return version && !a.draft && !a.prerelease && newer(version, mine) ? [{ version, a, file: a.assets?.find((f) => f.name.endsWith('.apk') && f.browser_download_url.startsWith('https://github.com/')) }] : [];
  }).sort((x, y) => (newer(x.version, y.version) ? -1 : 1));
  const best = next.find((n) => n.file);
  if (!best) return null;
  const news = next.filter((n) => !newer(n.version, best.version)).map((n) => ({ version: n.version, lines: linesOf(n.a.body ?? '') })).filter((n) => n.lines.length);
  return { version: best.version, news, url: best.file!.browser_download_url, size: best.file!.size, sha256: /^sha256:([\da-f]{64})$/.exec(best.file!.digest ?? '')?.[1] ?? null };
}
