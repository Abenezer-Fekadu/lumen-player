export interface Near { name: string; uri: string }
/** A file in a list. `ref` finds it again later, also after a restart. */
export interface Entry {
  id: string; ref: string; name: string;
  /** Seconds, milliseconds since 1970, pixels. Folders added by hand do not tell these. */
  duration?: number; modified?: number; width?: number; height?: number;
  /** What to draw a preview from. */
  thumb?: string;
  uri?: string;
}
export interface Place { id: string; name: string; kind: 'album' | 'folder'; count?: number }
export interface Listing { places: Place[]; entries: Entry[]; near: Near[] }
export interface Details { size: number; modified: number; path: string }

export const base = (name: string) => name.replace(/\.[^.]+$/, '');
export const isSubtitle = (name: string) => /\.(srt|vtt)$/i.test(name);
export const isAudio = (name: string) => /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|mka)$/i.test(name);
export const isVideo = (name: string) => /\.(mp4|m4v|mov|mkv|webm|avi|ts|m2ts|3gp|mpg|mpeg)$/i.test(name);
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
export const sizeText = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
