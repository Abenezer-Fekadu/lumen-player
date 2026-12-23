import type { BookmarkEntry, StorageAdapter } from './types';

const KEY = 'lumen:bookmarks';

/** Every video with saved moments, the latest change first. */
export async function readBookmarks(storage: StorageAdapter | null): Promise<BookmarkEntry[]> {
  try {
    const list: unknown = JSON.parse((await storage?.get(KEY)) ?? '[]');
    return Array.isArray(list) ? list.filter((e): e is BookmarkEntry => !!e && typeof e.key === 'string' && Array.isArray(e.marks)) : [];
  } catch { return []; }
}
export async function writeBookmarks(storage: StorageAdapter | null, list: BookmarkEntry[]) {
  try { await storage?.set(KEY, JSON.stringify(list)); } catch { /* full or blocked: not remembered */ }
}
