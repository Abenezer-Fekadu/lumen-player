import type { Theme } from './config';

/** Colours for a whole app, not only the player. `second` is a companion to the accent, for small highlights. */
export interface AppTheme {
  id: string; name: string; light?: boolean;
  bg: string; panel: string; raised: string; line: string; ink: string; dim: string; bad: string;
  accent: string; onAccent: string; second: string;
  /** The accent on top of video, where a colour made for light pages would be too dark. */
  video?: string;
}

export const themes: AppTheme[] = [
  { id: 'ember', name: 'Ember', bg: '#0c0d10', panel: '#17181c', raised: '#24262d', line: '#2f323a', ink: '#f3f1ec', dim: '#a5a29b', accent: '#ffb23e', onAccent: '#1d1203', second: '#ff8a73', bad: '#ff9d8a' },
  { id: 'ocean', name: 'Ocean', bg: '#07111a', panel: '#0f1d29', raised: '#1a2d3d', line: '#25404f', ink: '#eaf4fb', dim: '#94adbd', accent: '#3fc9ee', onAccent: '#04212b', second: '#8ea5ff', bad: '#ff9d8a' },
  { id: 'forest', name: 'Forest', bg: '#0a120d', panel: '#131e17', raised: '#1f2e24', line: '#2d4034', ink: '#eef5ee', dim: '#9db4a4', accent: '#7ddb8f', onAccent: '#06210d', second: '#e8cb62', bad: '#ff9d8a' },
  { id: 'orchid', name: 'Orchid', bg: '#120d19', panel: '#1d1627', raised: '#2c2239', line: '#3d3050', ink: '#f5effb', dim: '#b1a3c3', accent: '#c99bff', onAccent: '#230c40', second: '#ff93c4', bad: '#ff9d8a' },
  { id: 'rose', name: 'Rose', bg: '#170d10', panel: '#23151a', raised: '#342028', line: '#482e38', ink: '#fbeff1', dim: '#c4a4ac', accent: '#ff8699', onAccent: '#3a0610', second: '#ffc47e', bad: '#ffb08a' },
  { id: 'midnight', name: 'Midnight', bg: '#0a0d1b', panel: '#13182e', raised: '#1f2644', line: '#2e3761', ink: '#eef0ff', dim: '#a1a9cd', accent: '#93a6ff', onAccent: '#0a1140', second: '#62e2ca', bad: '#ff9d8a' },
  { id: 'black', name: 'Pure black', bg: '#000000', panel: '#101011', raised: '#1e1e20', line: '#2d2d30', ink: '#ffffff', dim: '#a3a3a8', accent: '#ffffff', onAccent: '#000000', second: '#b9c2d0', bad: '#ff9d8a' },
  { id: 'daylight', name: 'Daylight', light: true, bg: '#f4f6fa', panel: '#ffffff', raised: '#e6eaf2', line: '#d5dbe6', ink: '#14171f', dim: '#565e6c', accent: '#2f5fdd', onAccent: '#ffffff', second: '#b8431f', bad: '#b3261e', video: '#9db8ff' },
  { id: 'clay', name: 'Clay', light: true, bg: '#f8f2ea', panel: '#fffdf9', raised: '#efe5d8', line: '#ddd0bf', ink: '#2a211a', dim: '#695b4e', accent: '#ab441c', onAccent: '#ffffff', second: '#236a5a', bad: '#a3231b', video: '#ffb08c' },
];

const channel = (hex: string, at: number) => { const v = parseInt(hex.slice(at, at + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const luminance = (hex: string) => 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
/** Black or white text, whichever reads better on a colour. */
const readable = (hex: string) => (luminance(hex) > 0.2 ? '#14110a' : '#ffffff');

/** A theme by its id, with the viewer's own accent if they chose one. */
export function getTheme(id: string | null | undefined, accent?: string): AppTheme {
  const theme = themes.find((t) => t.id === id) ?? themes[0];
  return accent && /^#[\da-f]{6}$/i.test(accent) ? { ...theme, accent, onAccent: readable(accent), video: undefined } : theme;
}
/** The colours the player takes from an app's theme. Its menus stay dark, as they lie over video. */
export function playerColours(t: AppTheme): Partial<Theme> {
  const accent = t.video ?? t.accent;
  return { accent, onAccent: readable(accent), surface: t.light ? '#1b1d23' : t.panel };
}
