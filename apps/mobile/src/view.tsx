import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { details } from './device';
import type { Details, Entry } from './model';

/** How lists of videos look: a choice of the viewer, the same on every screen. */
export const layouts = { list: 'List', large: 'Large pictures', compact: 'Names only' } as const;
export const fields = { quality: 'Quality', size: 'Size', date: 'Date', format: 'Format', resolution: 'Resolution', folder: 'Folder' } as const;
export type Layout = keyof typeof layouts;
export type Field = keyof typeof fields;
interface View { layout: Layout; fields: Field[]; set: (next: { layout?: Layout; fields?: Field[] }) => void }

const start = { layout: 'list' as Layout, fields: ['quality', 'size', 'date'] as Field[] };
const Context = createContext<View>({ ...start, set: () => {} });
export const useView = () => useContext(Context);

const KEY = 'lumen:view';
export function ViewProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState(start);
  useEffect(() => { AsyncStorage.getItem(KEY).then((v) => { if (v) setView({ ...start, ...(JSON.parse(v) as typeof start) }); }).catch(() => {}); }, []);
  const value = useMemo((): View => ({ ...view, set: (next) => { const all = { ...view, ...next }; setView(all); void AsyncStorage.setItem(KEY, JSON.stringify(all)).catch(() => {}); } }), [view]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

// ---- size and place, which the phone only tells file by file ----
const known = new Map<string, Details>();
const told = (e: Entry): Details | null => (e.path !== undefined ? { size: e.size ?? 0, modified: e.modified ?? 0, path: e.path } : null);
export async function infoOf(entry: Entry): Promise<Details> {
  let info = told(entry) ?? known.get(entry.id);
  if (!info) known.set(entry.id, (info = await details(entry)));
  return info;
}
/** Asks when a row is drawn, so only files on the screen are looked at. */
export function useInfo(entry: Entry, wanted: boolean): Details | null {
  const [, redraw] = useState(0), now = told(entry) ?? known.get(entry.id) ?? null;
  useEffect(() => {
    if (!wanted || known.has(entry.id) || entry.path !== undefined || /^https?:/.test(entry.ref)) return;
    let on = true;
    infoOf(entry).then(() => { if (on) redraw((n) => n + 1); }, () => {});
    return () => { on = false; };
  }, [entry, wanted]);
  return now;
}
/** All sizes, for sorting. A few at a time, to keep the app responsive. */
export function useSizes(entries: Entry[], wanted: boolean): Map<string, number> | null {
  const [sizes, setSizes] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let on = true;
    void (async () => {
      const found = new Map<string, number>();
      for (let i = 0; i < entries.length && on; i += 16) {
        await Promise.all(entries.slice(i, i + 16).map(async (e) => { try { found.set(e.id, (await infoOf(e)).size); } catch { /* gone */ } }));
      }
      if (on) setSizes(found);
    })();
    return () => { on = false; };
  }, [entries, wanted]);
  return sizes;
}

/** 4K, 1080p and so on. Wide films are judged by their width, as a 1920 × 800 film is still 1080p. */
export function qualityOf({ width = 0, height = 0 }: Entry): string {
  const lines = Math.max(Math.min(width, height), (Math.max(width, height) * 9) / 16);
  return !lines ? '' : lines >= 2000 ? '4K' : lines >= 1400 ? '1440p' : lines >= 1000 ? '1080p' : lines >= 700 ? '720p' : lines >= 460 ? '480p' : `${Math.round(lines)}p`;
}
