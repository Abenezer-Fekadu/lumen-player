import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { getTheme, type AppTheme } from '@lumen-player/react-native';

/** The theme's id, and the viewer's own accent when they chose one. */
export interface Look { id: string; accent?: string }
const KEY = 'lumen:look';
/** Before themes, only the player's accent was kept. */
export const readLook = async (oldAccent?: string): Promise<Look> => {
  try { const v = await AsyncStorage.getItem(KEY); if (v) return JSON.parse(v) as Look; } catch { /* start fresh */ }
  return { id: 'ember', accent: oldAccent };
};

/** The colours in use. They change as a whole, by `ThemeProvider`, before anything is drawn. */
export const c: AppTheme = { ...getTheme('ember') };
let version = 0;
/** Styles made from `c`, made again after the colours change. */
export function themed<T extends object>(make: () => T): T {
  let made = make(), at = version;
  // An empty target: styles are frozen, and a proxy may not answer differently for a frozen object.
  return new Proxy({} as T, { get: (_t, key) => { if (at !== version) { made = make(); at = version; } return Reflect.get(made, key) as unknown; } });
}

interface Themed { look: Look; choose: (next: Look) => void }
const Context = createContext<Themed>({ look: { id: 'ember' }, choose: () => {} });
/** Memoised components call this to be drawn again in the new colours. */
export const useLook = () => useContext(Context);
export function ThemeProvider({ saved, children }: { saved: Look; children: ReactNode }) {
  const [look, setLook] = useState(saved), used = useRef<Look | null>(null);
  if (used.current !== look) { Object.assign(c, { light: false, video: undefined }, getTheme(look.id, look.accent)); version++; used.current = look; }
  const choose = useCallback((next: Look) => { setLook(next); void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {}); }, []);
  return <Context.Provider value={useMemo(() => ({ look, choose }), [look, choose])}>{children}</Context.Provider>;
}
/** A colour made see-through, for tinted backgrounds. */
export const tint = (hex: string, alpha: number) => hex + Math.round(alpha * 255).toString(16).padStart(2, '0');
