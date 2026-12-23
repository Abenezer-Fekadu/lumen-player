export interface Release { version: string; notes: string; url: string; size: number; sha256: string | null }
export interface Answer { tag_name?: string; body?: string; draft?: boolean; prerelease?: boolean; assets?: { name: string; browser_download_url: string; size: number; digest?: string | null }[] }

export function newer(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}
/** The release in GitHub's answer, if it is newer than this version and has an app to install. */
export function read(answer: Answer, mine: string): Release | null {
  const next = /^v?(\d+\.\d+\.\d+)$/.exec(answer.tag_name ?? '')?.[1], file = answer.assets?.find((a) => a.name.endsWith('.apk'));
  if (!next || !file || answer.draft || answer.prerelease || !newer(next, mine) || !file.browser_download_url.startsWith('https://github.com/')) return null;
  return { version: next, notes: (answer.body ?? '').replace(/^#+ */gm, '').replace(/\*\*/g, '').trim(), url: file.browser_download_url, size: file.size, sha256: /^sha256:([\da-f]{64})$/.exec(file.digest ?? '')?.[1] ?? null };
}
