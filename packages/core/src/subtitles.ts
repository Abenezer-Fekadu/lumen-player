export interface Cue { start: number; end: number; text: string }

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const LINE = new RegExp(`${TIME.source}\\s*-->\\s*${TIME.source}`);
const ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': '\u00a0', '&lrm;': '\u200e', '&rlm;': '\u200f', '&quot;': '"', '&#39;': "'",
};

const toSeconds = (m: string[], i: number) =>
  Number(m[i] ?? 0) * 3600 + Number(m[i + 1]) * 60 + Number(m[i + 2]) + Number(m[i + 3].padEnd(3, '0')) / 1000;

/** Drops markup, so the result is always safe to draw as plain text. */
export const plainText = (text: string) =>
  text.replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '')
    .replace(/&(?:amp|lt|gt|nbsp|lrm|rlm|quot|#39);/g, (e) => ENTITIES[e]).trim();

/** Parses WebVTT and SRT; the two differ only in ways that don't matter here. */
export function parseCues(input: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => LINE.test(l));
    if (at < 0) continue;
    const m = LINE.exec(lines[at])!;
    const text = plainText(lines.slice(at + 1).join('\n'));
    const start = toSeconds(m, 1), end = toSeconds(m, 5);
    if (text && end > start) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

const stamp = (t: number) => {
  const ms = Math.max(0, Math.round(t * 1000)), two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)}.${String(ms % 1000).padStart(3, '0')}`;
};
/** Cues as a WebVTT file, for screens that draw subtitles themselves. */
export const toVtt = (cues: Cue[], offset = 0) =>
  `WEBVTT\n\n${cues.filter((c) => c.end + offset > 0).map((c) => `${stamp(c.start + offset)} --> ${stamp(c.end + offset)}\n${c.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}\n`).join('\n')}`;

/** Active lines at `time`, and when that answer next changes. */
export function cuesAt(cues: Cue[], time: number): { lines: string[]; next: number } {
  const lines: string[] = [];
  let next = Infinity;
  for (const cue of cues) {
    if (cue.start > time) { next = Math.min(next, cue.start); break; }
    if (cue.end > time) { lines.push(cue.text); next = Math.min(next, cue.end); }
  }
  return { lines, next };
}

export interface Thumbnail { start: number; end: number; url: string; x: number; y: number; w: number; h: number }

export function parseThumbnails(vtt: string, baseUrl: string): Thumbnail[] {
  return parseCues(vtt).flatMap((cue) => {
    const m = /^(.*?)(?:#xywh=(?:pixel:)?(\d+),(\d+),(\d+),(\d+))$/.exec(cue.text.split('\n')[0]);
    if (!m) return [];
    let url = m[1];
    try { url = new URL(m[1], baseUrl).href; } catch { /* already absolute, or no usable base */ }
    return [{ start: cue.start, end: cue.end, url, x: +m[2], y: +m[3], w: +m[4], h: +m[5] }];
  });
}
