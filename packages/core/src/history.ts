import type { HistoryEntry, MediaItem, StorageAdapter } from './types';
import { hash } from './util';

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
