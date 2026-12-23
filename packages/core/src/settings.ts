import type { IconName } from './icons';
import { subtitleLanguages } from './languages';

/** A settings screen as data, so each app only decides how a row looks. Paths point into `PlayerConfig`. */
export type SettingField = { path: string; label: string } & (
  | { type: 'toggle' }
  | { type: 'color'; presets: string[] }
  | { type: 'range'; min: number; max: number; step: number }
  | { type: 'select'; options: [label: string, value: unknown][] });
/** One section of the settings, with a page of its own on phones. */
export interface SettingGroup { title: string; about: string; icon: IconName; fields: SettingField[] }

const languages: [string, unknown][] = [['No preference', null], ...subtitleLanguages.map(([code, name]): [string, unknown] => [name, code])];
const seconds = (list: number[], times = 1): [string, unknown][] => list.map((n) => [`${n} seconds`, n * times]);
const toggle = (path: string, label: string): SettingField => ({ path, label, type: 'toggle' });

export const settingGroups: SettingGroup[] = [
  { title: 'Playback', about: 'Skipping, resuming, languages', icon: 'play', fields: [
    { path: 'seekStep', label: 'Skip by', type: 'select', options: seconds([5, 10, 15, 30]) },
    toggle('remember.position', 'Resume where I stopped'),
    toggle('autoNext', 'Play next automatically'),
    toggle('autoSkip', 'Skip intros and outros automatically'),
    { path: 'preferredAudioLanguage', label: 'Audio language', type: 'select', options: languages },
    { path: 'preferredTextLanguage', label: 'Subtitle language', type: 'select', options: languages },
  ] },
  { title: 'Appearance', about: 'Colours, sizes, where buttons sit', icon: 'sun', fields: [
    { path: 'theme.accent', label: 'Accent', type: 'color', presets: ['#ffb23e', '#ff7a6b', '#ff93c4', '#c99bff', '#6fd3ff', '#8fe388', '#ffffff'] },
    toggle('ambient', 'Ambient light around the video'),
    { path: 'theme.scale', label: 'Control size', type: 'range', min: 0.8, max: 1.4, step: 0.1 },
    { path: 'theme.radius', label: 'Corners', type: 'range', min: 0, max: 28, step: 2 },
    { path: 'layout.seekButtons', label: 'Skip buttons', type: 'select', options: [['At the bottom', 'bottom'], ['In the middle', 'center']] },
    { path: 'hideDelay', label: 'Hide controls after', type: 'select', options: seconds([2, 3, 5, 8], 1000) },
  ] },
  { title: 'Subtitles', about: 'Colour, size, online search', icon: 'subtitles', fields: [
    { path: 'subtitles.color', label: 'Subtitle colour', type: 'color', presets: ['#ffffff', '#ffe066', '#9be7ff', '#b6f2a1'] },
    { path: 'subtitles.background', label: 'Background', type: 'select', options: [['Dark', 'rgba(0,0,0,0.62)'], ['Solid', 'rgba(0,0,0,1)'], ['None', 'rgba(0,0,0,0)']] },
    { path: 'subtitles.scale', label: 'Size', type: 'range', min: 0.5, max: 2.5, step: 0.25 },
  ] },
  { title: 'Gestures', about: 'Swipes, double-tap, hold to speed up', icon: 'forward', fields: [
    toggle('gestures.brightness', 'Swipe left side for brightness'),
    toggle('gestures.volume', 'Swipe right side for volume'),
    toggle('gestures.doubleTapSeek', 'Double-tap sides to skip'),
    { path: 'gestures.longPressRate', label: 'Hold to speed up', type: 'select', options: [['Off', 0], ['1.5×', 1.5], ['2×', 2], ['3×', 3]] },
  ] },
  { title: 'Buttons', about: 'What the player shows', icon: 'settings', fields: [
    toggle('controls.seekButtons', 'Skip back and forward'), toggle('controls.sideSliders', 'Brightness and volume sliders'),
    toggle('controls.volume', 'Volume'), toggle('controls.time', 'Time'), toggle('controls.subtitles', 'Subtitles'),
    toggle('controls.fit', 'Fill screen'), toggle('controls.pip', 'Picture in picture'), toggle('controls.title', 'Title'), toggle('controls.episodes', 'List of episodes'),
  ] },
  { title: 'Battery', about: 'Saving power, highest quality', icon: 'battery', fields: [
    { path: 'power.saver', label: 'Battery saver', type: 'select', options: [['Automatic', 'auto'], ['On', 'on'], ['Off', 'off']] },
    { path: 'power.maxHeight', label: 'Highest quality', type: 'select', options: [['No limit', null], ['1080p', 1080], ['720p', 720], ['480p', 480]] },
  ] },
  { title: 'Privacy', about: 'Watch history', icon: 'lock', fields: [toggle('remember.history', 'Keep a watch history')] },
];

export const getSetting = (config: object, path: string) =>
  path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], config);

/** A copy of `options` with one value changed, ready to save and to pass to `player.configure()`. */
export function withSetting<T extends object>(options: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split('.');
  const inner = (options as Record<string, unknown>)[head];
  return { ...options, [head]: rest.length ? withSetting((inner ?? {}) as object, rest.join('.'), value) : value };
}
