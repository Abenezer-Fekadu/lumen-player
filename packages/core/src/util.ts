import type { SourceType } from './types';

export function formatTime(seconds: number, withHours = seconds >= 3600): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return withHours ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** Reads the format from the path, then from the query, so signed and proxied links work. */
export function detectType(src: string): SourceType {
  const path = src.split(/[?#]/)[0].toLowerCase();
  if (/\.m3u8$/.test(path)) return 'hls';
  if (/\.mpd$/.test(path)) return 'dash';
  if (/\.(mp4|m4v|webm|mkv|mov|avi|ts|ogv|3gp|mp3|m4a)$/.test(path)) return 'file';
  if (/^(blob|file|content|data):/.test(path)) return 'file';
  if (/\.ism\/manifest\(format=m3u8/.test(path)) return 'hls';
  if (/\.ism\/manifest\(format=mpd/.test(path)) return 'dash';
  const rest = src.slice(path.length).toLowerCase();
  if (/m3u8/.test(rest)) return 'hls';
  if (/\.mpd/.test(rest)) return 'dash';
  return 'file';
}

/** Short stable key, so full (possibly signed) URLs never end up in storage. */
export function hash(text: string): string {
  let a = 0x811c9dc5, b = 0x1505;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = (Math.imul(b, 33) + text.charCodeAt(i)) | 0;
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const sameLanguage = (a?: string | null, b?: string | null) =>
  !!a && !!b && a.toLowerCase().split('-')[0] === b.toLowerCase().split('-')[0];

export const fill = (template: string, n: string | number) => template.replace('{n}', String(n));

export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length &&
    ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
