import type { FavouriteEntry, StorageAdapter } from './types';

const KEY = 'lumen:favourites';

/** What the viewer gave a heart, the latest first. */
export async function readFavourites(storage: StorageAdapter | null): Promise<FavouriteEntry[]> {
  try {
    const list: unknown = JSON.parse((await storage?.get(KEY)) ?? '[]');
    return Array.isArray(list) ? list.filter((e): e is FavouriteEntry => !!e && typeof e.key === 'string') : [];
  } catch { return []; }
}

export async function writeFavourites(storage: StorageAdapter | null, list: FavouriteEntry[]) {
  try { await storage?.set(KEY, JSON.stringify(list)); } catch { /* full or blocked: not remembered */ }
}
