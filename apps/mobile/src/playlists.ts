import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Entry } from './model';

export interface Playlist { id: string; name: string; entries: Entry[] }
export interface Playlists {
  all: Playlist[];
  create: (name: string, entries?: Entry[]) => string;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  /** Leaves out what is already in it. */
  add: (id: string, entries: Entry[]) => void;
  drop: (id: string, entry: string) => void;
  /** Takes a deleted file out of every playlist. */
  gone: (entry: string) => void;
  move: (id: string, entry: string, by: 1 | -1) => void;
}

const KEY = 'lumen:playlists';
/** Playlists kept on the device. They only point to files, so deleting one never deletes a video. */
export function usePlaylists(): Playlists {
  const [all, setAll] = useState<Playlist[]>([]), latest = useRef(all);
  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => { if (v) { latest.current = JSON.parse(v) as Playlist[]; setAll(latest.current); } }).catch(() => {});
  }, []);
  const save = useCallback((next: Playlist[]) => { latest.current = next; setAll(next); void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {}); }, []);
  const edit = (id: string, change: (p: Playlist) => Playlist) => save(latest.current.map((p) => (p.id === id ? change(p) : p)));
  return {
    all,
    create(name, entries = []) { const id = `${Date.now().toString(36)}${latest.current.length}`; save([{ id, name, entries }, ...latest.current]); return id; },
    rename: (id, name) => edit(id, (p) => ({ ...p, name })),
    remove: (id) => save(latest.current.filter((p) => p.id !== id)),
    add: (id, entries) => edit(id, (p) => ({ ...p, entries: [...p.entries, ...entries.filter((e) => !p.entries.some((x) => x.id === e.id))] })),
    drop: (id, entry) => edit(id, (p) => ({ ...p, entries: p.entries.filter((e) => e.id !== entry) })),
    gone: (entry) => { if (latest.current.some((p) => p.entries.some((e) => e.id === entry))) save(latest.current.map((p) => ({ ...p, entries: p.entries.filter((e) => e.id !== entry) }))); },
    move: (id, entry, by) => edit(id, (p) => {
      const list = [...p.entries], from = list.findIndex((e) => e.id === entry), to = from + by;
      if (from < 0 || to < 0 || to >= list.length) return p;
      [list[from], list[to]] = [list[to], list[from]];
      return { ...p, entries: list };
    }),
  };
}
