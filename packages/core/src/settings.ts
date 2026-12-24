import { defaultLabels, type ButtonName, type PlayerConfig } from './config';
import { fits } from './fit';
import type { IconName } from './icons';
import { subtitleLanguages } from './languages';

/** A settings screen as data, so each app only decides how a row looks. Paths point into `PlayerConfig`. */
export type SettingField = { path: string; label: string; /** Leave it out elsewhere. */ on?: 'native' | 'android' | 'web'; icon?: IconName; /** A heading above this one and those that follow. */ part?: string; /** Does nothing while this other setting has this value. */ unless?: [path: string, value: unknown] } & (
  | { type: 'toggle' }
  | { type: 'color'; presets: string[]; /** Read out, and shown where there is no room for the colours. */ names?: string[] }
  | { type: 'range'; min: number; max: number; step: number }
  | { type: 'select'; options: [label: string, value: unknown][]; /** Few and short: all of them can be shown at once. */ chips?: boolean });
/** One section of the settings, with a page of its own on phones. */
export interface SettingGroup { title: string; about: string; icon: IconName; fields: SettingField[] }

const languages: [string, unknown][] = [['No preference', null], ...subtitleLanguages.map(([code, name]): [string, unknown] => [name, code])];
const seconds = (list: number[], times = 1): [string, unknown][] => list.map((n) => [`${n} seconds`, n * times]);
const steps = [3, 5, 10, 15, 20, 30, 45, 60, 90];
/** For letters, what is behind them, and their edge. */
const shades: [string, string][] = [['#000000', 'Black'], ['#ffffff', 'White'], ['#20304f', 'Navy'], ['#3a1f52', 'Purple'], ['#5a1620', 'Wine'], ['#143d2a', 'Forest'], ['#5b5f66', 'Grey']];
const toggle = (path: string, label: string, part?: string): SettingField => ({ path, label, type: 'toggle', ...(part && { part }) });
const place = (name: ButtonName, label: string, icon: IconName, more: { part?: string; on?: 'native' } = {}): SettingField =>
  ({ path: `layout.buttons.${name}`, label, icon, type: 'select', chips: true, options: [['Top', 'top'], ['Bottom', 'bottom'], ['Hidden', 'off']], ...more });

export const settingGroups: SettingGroup[] = [
  { title: 'Playback', about: 'Skipping, resuming, languages', icon: 'play', fields: [
    { path: 'background', part: 'Screen', label: 'When I leave the app', type: 'select', on: 'native', options: [['Keep playing the sound', true], ['Small window', 'pip'], ['Pause', false]] },
    { path: 'rotation', label: 'Rotation', type: 'select', on: 'native', options: Object.entries(defaultLabels.rotations).map(([v, name]): [string, unknown] => [name, v]) },
    { path: 'fit', label: 'Picture size', type: 'select', options: fits.map((f): [string, unknown] => [defaultLabels.fits[f], f]) },
    { path: 'seekStep', part: 'Skipping', label: 'Skip forward by', type: 'select', options: seconds(steps) },
    { path: 'seekBackStep', label: 'Skip back by', type: 'select', options: [['Same as forward', null], ...seconds(steps)] },
    toggle('remember.position', 'Resume where I stopped', 'Watching on'),
    toggle('autoNext', 'Play next automatically'),
    toggle('autoSkip', 'Skip intros and outros automatically'),
    { path: 'preferredAudioLanguage', part: 'Languages', label: 'Audio language', type: 'select', options: languages },
    { path: 'preferredTextLanguage', label: 'Subtitle language', type: 'select', options: languages },
  ] },
  { title: 'Audio', about: 'Sound only, channels, equaliser', icon: 'audio', fields: [
    { ...toggle('audio.only', 'Open videos as sound only', 'Sound only'), on: 'android' },
    { ...toggle('audio.background', 'Keep playing when I leave the app'), on: 'android' },
    { ...toggle('audio.skipSilence', 'Skip silent parts'), on: 'android' },
    { path: 'audio.cover', part: 'Music', label: 'Cover', type: 'select', options: [['Disc', 'disc'], ['Rounded', 'square'], ['Flower', 'flower']] },
    toggle('audio.waves', 'Sound waves around the cover'),
    { ...toggle('audio.lyrics', 'Look for lyrics when a song starts'), on: 'android' },
    { path: 'audio.motion', label: 'Turning and moving', type: 'select', options: [['Like my device', 'auto'], ['Always', 'always'], ['Never', 'never']] },
    { path: 'audio.crossfade', label: 'Crossfade between songs', type: 'select', on: 'android', options: [['Off', 0], ['2 s', 2], ['4 s', 4], ['6 s', 6], ['8 s', 8], ['12 s', 12]] },
    { ...toggle('audio.normalise', 'Play all songs equally loud', 'Sound'), on: 'android' },
    { path: 'audio.equaliser', label: 'Equaliser', type: 'select', on: 'android', options: [['Off', 'off'], ['More bass', 'bass'], ['More treble', 'treble'], ['Clear voices', 'voice'], ['Soft', 'soft']] },
    { path: 'audio.channels', label: 'Channels', type: 'select', on: 'android', options: [['Stereo', 'stereo'], ['Mono', 'mono'], ['Left ear only', 'left'], ['Right ear only', 'right'], ['Swap sides', 'swap'], ['Left side in both ears', 'leftBoth'], ['Right side in both ears', 'rightBoth']] },
    { path: 'audio.boost', label: 'Extra volume', type: 'select', on: 'android', options: [['Off', 0], ['A little', 4], ['More', 8], ['A lot', 12]] },
    { ...toggle('audio.level', 'Even out loud and quiet parts'), on: 'android' },
    { ...toggle('audio.unplug', 'Pause when headphones are unplugged', 'Headphones and other apps'), on: 'android' },
    { path: 'audio.others', label: 'Sound of other apps', type: 'select', on: 'android', options: [['Pause it', 'pause'], ['Make it quieter', 'lower'], ['Play along', 'mix']] },
  ] },
  { title: 'Appearance', about: 'Themes, colours, sizes', icon: 'sun', fields: [
    { path: 'theme.accent', part: 'Colours', label: 'Accent', type: 'color', presets: ['#ffb23e', '#ff7a6b', '#ff93c4', '#c99bff', '#6fd3ff', '#8fe388', '#ffffff'] },
    toggle('ambient', 'Ambient light around the video'),
    { path: 'theme.scale', part: 'Controls', label: 'Control size', type: 'range', min: 0.8, max: 1.4, step: 0.1 },
    { path: 'theme.radius', label: 'Corners', type: 'range', min: 0, max: 28, step: 2 },
    { path: 'hideDelay', label: 'Hide controls after', type: 'select', options: seconds([2, 3, 5, 8, 15], 1000) },
    { path: 'layout.sliderShade', label: 'Slider background', type: 'range', min: 0, max: 0.8, step: 0.1 },
  ] },
  { title: 'Subtitles', about: 'Letters, colours, place', icon: 'subtitles', fields: [
    { path: 'subtitles.scale', part: 'Letters', label: 'Size', type: 'range', min: 0.5, max: 2.5, step: 0.25 },
    { path: 'subtitles.font', label: 'Letters', type: 'select', options: [['Standard', 'standard'], ['Serif', 'serif'], ['Typewriter', 'mono'], ['Narrow', 'condensed']] },
    toggle('subtitles.bold', 'Bold'),
    { path: 'subtitles.color', label: 'Text colour', type: 'color', presets: ['#ffffff', '#ffe066', '#9be7ff', '#b6f2a1', '#ffb3c7', '#ffb866', '#111111'], names: ['White', 'Yellow', 'Blue', 'Green', 'Pink', 'Orange', 'Black'] },
    { path: 'subtitles.secondColor', label: 'Second subtitles', type: 'color', presets: ['#ffe066', '#ffffff', '#9be7ff', '#b6f2a1', '#ffb3c7', '#ffb866', '#111111'], names: ['Yellow', 'White', 'Blue', 'Green', 'Pink', 'Orange', 'Black'] },
    { path: 'subtitles.background', part: 'Background', label: 'Background colour', type: 'color', presets: shades.map(([v]) => v), names: shades.map(([, n]) => n) },
    { path: 'subtitles.backgroundOpacity', label: 'Background strength', type: 'range', min: 0, max: 1, step: 0.1 },
    { path: 'subtitles.edge', part: 'Edge', label: 'Edge of the letters', type: 'select', options: [['None', 'none'], ['Shadow', 'shadow'], ['Outline', 'outline']] },
    { path: 'subtitles.edgeColor', label: 'Edge colour', unless: ['subtitles.edge', 'none'], type: 'color', presets: shades.map(([v]) => v), names: shades.map(([, n]) => n) },
    { path: 'subtitles.position', part: 'Place', label: 'Height on the screen', type: 'range', min: 0, max: 0.4, step: 0.05 },
  ] },
  { title: 'Gestures', about: 'Swipes, taps, speeding up', icon: 'forward', fields: [
    toggle('gestures.brightness', 'Swipe left side for brightness', 'Swipes'),
    toggle('gestures.volume', 'Swipe right side for volume'),
    toggle('gestures.doubleTapSeek', 'Double-tap sides to skip', 'Taps'),
    { path: 'gestures.longPressRate', label: 'Hold to speed up', type: 'select', options: [['Off', 0], ['1.5×', 1.5], ['2×', 2], ['3×', 3]] },
  ] },
  { title: 'Buttons', about: 'Top, bottom or hidden, names, skipping', icon: 'sliders', fields: [
    toggle('layout.buttonLabels', 'Names under the icons', 'Look'),
    { path: 'layout.seekButtons', label: 'Skip and play buttons', type: 'select', chips: true, options: [['Bottom', 'bottom'], ['Middle', 'center']] },
    place('subtitles', 'Subtitles', 'subtitles', { part: 'Where each button goes' }), place('audio', 'Audio', 'audio'), place('speed', 'Speed', 'speed'), place('fit', 'Picture size', 'fitCover'),
    place('bookmarks', 'Bookmarks', 'bookmark'), place('episodes', 'Episodes', 'list'), place('cast', 'Cast to a TV', 'cast'), place('sleep', 'Sleep timer', 'moon'),
    place('snapshot', 'Save a picture', 'camera'), place('pip', 'Picture in picture', 'pip'), place('lock', 'Lock', 'lock', { on: 'native' }), place('fullscreen', 'Full screen', 'fullscreen'),
    { path: 'layout.buttons.settings', label: 'Settings', icon: 'settings', type: 'select', chips: true, options: [['Top', 'top'], ['Bottom', 'bottom']] },
    toggle('controls.title', 'Title', 'What else is shown'), toggle('controls.time', 'Time'), toggle('controls.seekButtons', 'Skip back and forward'), toggle('controls.playButton', 'Play and pause at the bottom'),
    toggle('controls.sideSliders', 'Brightness and volume sliders'), toggle('controls.part', 'Repeat a part'), toggle('controls.preview', 'Picture while dragging the timeline'), { ...toggle('controls.volume', 'Volume'), on: 'web' },
  ] },
  { title: 'Battery', about: 'Saving power, highest quality', icon: 'battery', fields: [
    { path: 'power.saver', label: 'Battery saver', type: 'select', options: [['Automatic', 'auto'], ['On', 'on'], ['Off', 'off']] },
    { path: 'power.maxHeight', label: 'Highest quality', type: 'select', options: [['No limit', null], ['1080p', 1080], ['720p', 720], ['480p', 480]] },
  ] },
  { title: 'Privacy', about: 'Incognito, watch history', icon: 'lock', fields: [toggle('incognito', 'Incognito mode', 'History'), toggle('remember.history', 'Keep a watch history'), { path: 'remember.plays', part: 'Music', label: 'Count songs for my year in music', type: 'toggle', on: 'native' }] },
];

export type Where = 'web' | 'ios' | 'android';
/** Whether a setting does something on this kind of device. */
export const offered = (f: SettingField, where: Where) => !f.on || f.on === where || (f.on === 'native' && where !== 'web');

/** Whether changing a setting makes a difference now. */
export const matters = (config: PlayerConfig, f: SettingField) => !f.unless || getSetting(config, f.unless[0]) !== f.unless[1];

/** The fields of one page under their headings, or under the page's own name. */
export function settingParts(group: SettingGroup): { title: string; fields: SettingField[] }[] {
  const parts: { title: string; fields: SettingField[] }[] = [];
  for (const f of group.fields) {
    if (f.part || !parts.length) parts.push({ title: f.part ?? group.title, fields: [] });
    parts.at(-1)!.fields.push(f);
  }
  return parts;
}
/** What someone may be looking for: every word has to be in a setting's name, its choices, or its place. */
export function findSettings(query: string, where: Where = 'web'): SettingGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return settingGroups.map((g) => ({ ...g, fields: settingParts(g).flatMap(({ title, fields }) => fields.filter((f) => {
    // Languages are choices of two settings, which their names say already.
    const choices = f.type === 'select' && f.options.length < 20 ? f.options.map(([name]) => name).join(' ') : '';
    const text = `${g.title} ${title} ${f.label} ${choices}`.toLowerCase();
    return offered(f, where) && words.every((w) => text.includes(w));
  })) })).filter((g) => g.fields.length);
}

export const getSetting = (config: object, path: string) =>
  path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], config);

/** A copy of `options` with one value changed, ready to save and to pass to `player.configure()`. */
export function withSetting<T extends object>(options: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split('.');
  const inner = (options as Record<string, unknown>)[head];
  return { ...options, [head]: rest.length ? withSetting((inner ?? {}) as object, rest.join('.'), value) : value };
}
