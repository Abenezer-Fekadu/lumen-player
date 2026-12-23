import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import app from '../app.json';
import { read, type Answer, type Release } from './release';

interface Native {
  download(url: string, name: string, sha256: string | null): Promise<string>;
  /** False when the viewer said no. The app ends when it is replaced, so true is rarely seen. */
  install(path: string): Promise<boolean>;
  addListener(name: 'progress', run: (e: { part: number }) => void): { remove(): void };
}
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('LumenUpdater') : null;
export const version = app.expo.version;
const from = (app.expo.extra as { updates?: string } | undefined)?.updates;
/** Not on iPhones and not in store versions, which are updated by the store. */
export const updatable = !!native && !!from;

const KEY = 'lumen:updates', EVERY = 6 * 3600_000;
interface Kept { auto: boolean; at: number; later?: string }
export type Stage = 'idle' | 'checking' | 'latest' | 'found' | 'loading' | 'ready' | 'failed';
export interface Updates { stage: Stage; release: Release | null; part: number; problem: string; auto: boolean; /** Shown by itself, not asked for in the settings. */ offer: boolean; setAuto(on: boolean): void; check(): void; get(): void; later(): void }

/** Looks for a new version when the app opens, a few times a day at most. */
export function useUpdates(): Updates {
  const [s, set] = useState<{ stage: Stage; release: Release | null; part: number; problem: string; offer: boolean }>({ stage: 'idle', release: null, part: 0, problem: '', offer: false });
  const [auto, keepAuto] = useState(true), kept = useRef<Kept>({ auto: true, at: 0 }), busy = useRef(false), path = useRef<string | null>(null);
  const keep = (next: Partial<Kept>) => { kept.current = { ...kept.current, ...next }; void AsyncStorage.setItem(KEY, JSON.stringify(kept.current)).catch(() => {}); };

  const look = useCallback(async (quiet: boolean) => {
    if (!updatable || busy.current) return;
    busy.current = true;
    if (!quiet) set((x) => ({ ...x, stage: 'checking', problem: '' }));
    try {
      const r = await fetch(`https://api.github.com/repos/${from}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
      keep({ at: Date.now() });
      if (!r.ok) throw new Error(r.status === 404 ? 'No version can be found on GitHub. Its page may be private.' : 'GitHub is busy. Try again later.');
      const release = read(await r.json() as Answer, version);
      path.current = null;
      if (release) set({ stage: 'found', release, part: 0, problem: '', offer: quiet && kept.current.later !== release.version });
      else if (!quiet) set((x) => ({ ...x, stage: 'latest', release: null }));
    } catch (e) { if (!quiet) set((x) => ({ ...x, stage: 'failed', problem: e instanceof TypeError ? 'Could not reach GitHub. Check the connection and try again.' : (e as Error).message })); }
    busy.current = false;
  }, []);

  useEffect(() => {
    if (!updatable) return;
    const due = () => { if (kept.current.auto && Date.now() - kept.current.at > EVERY) void look(true); };
    let sub: { remove(): void } | undefined, live = true;
    void AsyncStorage.getItem(KEY).then((t) => {
      try { kept.current = { ...kept.current, ...JSON.parse(t ?? '{}') as Partial<Kept> }; } catch { /* start fresh */ }
      if (!live) return;
      keepAuto(kept.current.auto);
      due();
      sub = AppState.addEventListener('change', (state) => { if (state === 'active') due(); });
    }, () => {});
    const progress = native!.addListener('progress', ({ part }) => set((x) => (x.stage === 'loading' ? { ...x, part } : x)));
    return () => { live = false; sub?.remove(); progress.remove(); };
  }, [look]);

  const get = async () => {
    const { release } = s;
    if (!release || busy.current) return;
    busy.current = true;
    set((x) => ({ ...x, stage: 'loading', problem: '' }));
    try {
      path.current ??= await native!.download(release.url, `lumen-${release.version}.apk`, release.sha256);
      set((x) => ({ ...x, stage: 'ready', part: 1 }));
      busy.current = false; // Android's question can be left open, and asked again
      await native!.install(path.current);
    } catch (e) {
      const conflict = String(e).includes('conflict') || String(e).includes('signatures do not match');
      set((x) => ({ ...x, stage: 'failed', problem: conflict ? 'This copy was made with another key. Uninstall it, then install the new version from GitHub.' : path.current ? 'Android could not install the update.' : 'The download did not finish. Try again.' }));
      if (!conflict) path.current = null;
    }
    busy.current = false;
  };
  return {
    ...s, auto,
    setAuto: (on) => { keepAuto(on); keep({ auto: on }); },
    check: () => void look(false), get: () => void get(),
    later: () => { if (s.release) keep({ later: s.release.version }); set((x) => ({ ...x, offer: false })); },
  };
}
