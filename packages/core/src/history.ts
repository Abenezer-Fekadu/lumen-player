import type { HistoryEntry, MediaItem, StorageAdapter } from './types';
import { formatTime, hash } from './util';

const KEY = 'lumen:history';
const LIMIT = 100;

/** The identity an item is remembered by. */
export const historyKey = (item: Pick<MediaItem, 'id' | 'src'>) => item.id ?? hash(item.src);

/** What was watched, latest first. */
export async function readHistory(storage: StorageAdapter | null): Promise<HistoryEntry[]> {
  try {
    const list: unknown = JSON.parse((await storage?.get(KEY)) ?? '[]');
    return Array.isArray(list) ? list.filter((e): e is HistoryEntry => !!e && typeof e.key === 'string' && Number.isFinite(e.time)) : [];
  } catch { return []; }
}

export async function writeHistory(storage: StorageAdapter | null, list: HistoryEntry[]) {
  try { await storage?.set(KEY, JSON.stringify(list.slice(0, LIMIT))); } catch { /* full or blocked: not remembered */ }
}

/** "Stopped at 23:10 of 1:42:00, yesterday". Written out because React Native has no Intl.RelativeTimeFormat. */
export function historyLabel(entry: HistoryEntry, now = Date.now()): string {
  const min = Math.max(0, (now - entry.at) / 60_000), day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(entry.at)) / 86_400_000), some = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  const when = min < 1 ? 'just now' : min < 60 ? some(Math.floor(min), 'minute') : days === 0 ? some(Math.floor(min / 60), 'hour')
    : days === 1 ? 'yesterday' : days < 30 ? some(days, 'day') : new Date(entry.at).toLocaleDateString();
  return entry.finished ? `Watched ${when}` : `Stopped at ${formatTime(entry.time, entry.duration >= 3600)} of ${formatTime(entry.duration)}, ${when}`;
}
