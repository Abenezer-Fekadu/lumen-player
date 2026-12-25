import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import app from '../app.json';
import notes from './notes.json';
import { between, datesOf, read, type Answer, type Note, type Release } from './release';

interface Native {
  download(url: string, name: string, sha256: string | null): Promise<string>;
  /** False when the viewer said no. The app ends when it is replaced, so true is rarely seen. */
  install(path: string): Promise<boolean>;
  addListener(name: 'progress', run: (e: { part: number }) => void): { remove(): void };
}
// The tests in a browser bring one of their own.
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('LumenUpdater') : (globalThis as { lumenUpdater?: Native }).lumenUpdater ?? null;
export const version = app.expo.version;
const from = (app.expo.extra as { updates?: string } | undefined)?.updates;
/** Not on iPhones and not in store versions, which are updated by the store. */
export const updatable = !!native && !!from;

const KEY = 'lumen:updates', FRESH = 6 * 3600_000;
interface Kept { auto?: boolean; /** The version that ran last. */ last?: string; /** The newest version that was shown by itself. Each is shown once. */ announced?: string }
export interface Updates {
  /** A newer version, once one is known. */
  release: Release | null;
  /** When the versions came out. */
  dates: Record<string, string>;
  checking: boolean; /** GitHub has answered. */ answered: boolean; /** Why it did not. */ error: string;
  /** It goes on when its sheet is closed. `ready` waits for the viewer. */
  stage: 'idle' | 'loading' | 'ready'; part: number; problem: string;
  /** What to show: the new version, or what the last update changed. */
  sheet: 'update' | 'changed' | null; changed: Note[];
  auto: boolean; setAuto(on: boolean): void;
  /** With `ifOld`, only when the last answer is from some hours ago, and without a word when it fails. */
  check(ifOld?: boolean): void;
  get(): void; open(): void; close(): void;
}
type State = Pick<Updates, 'release' | 'dates' | 'checking' | 'answered' | 'error' | 'stage' | 'part' | 'problem' | 'sheet' | 'changed'>;

/** Looks for a new version when the app starts and when it comes back after a while, tells of each one once, and after an update of what changed. */
export function useUpdates(playing: boolean): Updates {
  const [s, set] = useState<State>({ release: null, dates: {}, checking: false, answered: false, error: '', stage: 'idle', part: 0, problem: '', sheet: null, changed: [] });
  const [auto, setAuto] = useState(true), kept = useRef<Kept>({}), now = useRef({ s, playing });
  now.current = { s, playing };
  const checked = useRef(0), asking = useRef(false), getting = useRef(false), path = useRef<string | null>(null);
  const keep = (more: Kept) => { kept.current = { ...kept.current, ...more }; void AsyncStorage.setItem(KEY, JSON.stringify(kept.current)).catch(() => {}); };

  const look = useCallback(async ({ quiet, offer }: { quiet: boolean; offer: boolean }) => {
    if (!updatable || asking.current || getting.current) return;
    asking.current = true;
    set((x) => ({ ...x, checking: true, error: '' }));
    try {
      const r = await fetch(`https://api.github.com/repos/${from}/releases?per_page=50`, { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'GitHub is limiting requests from your network. Try again in an hour.' : 'GitHub gave no answer that can be used. Try again later.');
      const answers = await r.json() as Answer[], release = read(answers, version);
      checked.current = Date.now();
      if (release?.version !== now.current.s.release?.version) path.current = null;
      const tell = offer && !!release && release.version !== kept.current.announced;
      if (release) keep({ announced: release.version });
      set((x) => ({ ...x, release, dates: datesOf(answers), checking: false, answered: true, stage: path.current ? x.stage : 'idle', problem: '', sheet: x.sheet ?? (tell ? 'update' : null) }));
    } catch (e) { set((x) => ({ ...x, checking: false, error: quiet ? '' : e instanceof TypeError ? 'GitHub could not be reached. Check your connection.' : (e as Error).message })); }
    asking.current = false;
  }, []);

  useEffect(() => {
    if (!updatable) return;
    let live = true;
    void (async () => {
      const [text, history] = await Promise.all([AsyncStorage.getItem(KEY), AsyncStorage.getItem('lumen:history')]).catch(() => [null, null]);
      if (!live) return;
      try { kept.current = JSON.parse(text ?? '{}') as Kept; } catch { /* start fresh */ }
      const { last, auto: on = true } = kept.current;
      setAuto(on);
      if (last !== version) keep({ last: version });
      if (!on) return;
      // Versions before this one did not write down which they were. Who has a history had one of them.
      const changed = last ? between(notes, last, version) : history ? notes.filter((n) => n.version === version) : [];
      if (last !== version && changed.length) set((x) => ({ ...x, changed, sheet: 'changed' }));
      void look({ quiet: true, offer: !(last !== version && changed.length) });
    })();
    // Coming back to the app is often coming back to a connection.
    const back = AppState.addEventListener('change', (to) => { if (to === 'active' && (kept.current.auto ?? true) && Date.now() - checked.current > FRESH) void look({ quiet: true, offer: true }); });
    const progress = native!.addListener('progress', ({ part }) => set((x) => (x.stage === 'loading' ? { ...x, part } : x)));
    return () => { live = false; back.remove(); progress.remove(); };
  }, [look]);

  const get = async () => {
    const { release } = s;
    if (!release || getting.current) return;
    getting.current = true;
    try {
      if (!path.current) {
        set((x) => ({ ...x, stage: 'loading', part: 0, problem: '' }));
        path.current = await native!.download(release.url, `lumen-${release.version}.apk`, release.sha256);
        set((x) => ({ ...x, stage: 'ready', part: 1 }));
        // Android's question would come out of nowhere over a video, or once the sheet is gone. Then the sheet asks first.
        if (now.current.s.sheet !== 'update' || now.current.playing || AppState.currentState !== 'active') { getting.current = false; return set((x) => ({ ...x, sheet: 'update' })); }
      }
      set((x) => ({ ...x, problem: '' }));
      getting.current = false; // the question can be left open, and asked again
      await native!.install(path.current);
    } catch (e) {
      const conflict = String(e).includes('conflict') || String(e).includes('signatures do not match'), had = !!path.current;
      if (!conflict) path.current = null;
      set((x) => ({ ...x, stage: path.current ? 'ready' : 'idle', problem: conflict ? 'This copy was made with another key. Uninstall it, then install the new version from GitHub.' : had ? 'Android could not install the update.' : 'The download was interrupted. Check your connection and try again.' }));
    }
    getting.current = false;
  };
  return {
    ...s, auto,
    setAuto: (on) => { setAuto(on); keep({ auto: on }); },
    check: (ifOld = false) => { if (!ifOld || Date.now() - checked.current > FRESH) void look({ quiet: ifOld, offer: false }); },
    get: () => void get(),
    open: () => set((x) => ({ ...x, sheet: 'update' })), close: () => set((x) => ({ ...x, sheet: null })),
  };
}
