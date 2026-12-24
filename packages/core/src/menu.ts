import { factTexts, type FactName } from './facts';
import { speakerIcon } from './speakers';
import type { ButtonName, ButtonPlace } from './config';
import type { Player } from './player';
import type { MediaItem, PlayerState, Speaker } from './types';
import { episodesOf } from './episodes';
import { languageName, subtitleLanguages } from './languages';
import { fitBadge, fitIcon, fits } from './fit';
import type { IconName } from './icons';
import { getSetting, matters, offered, settingGroups, settingParts, withSetting, type SettingField } from './settings';
import { fill, formatTime } from './util';

/** Menus are described here once; each interface only decides how rows look. */
export type MenuPage = 'root' | 'quality' | 'speed' | 'subtitles' | 'audio' | 'markers' | 'sleep' | 'fit' | 'cast' | 'rotation' | 'subtitleStyle' | 'episodes' | 'subtitleSearch' | 'subtitleLanguage' | 'customise' | 'buttons' | 'bookmarks' | 'song' | 'details' | 'speakers' | 'second' | 'part';
/** A large button at the top of a menu. `on` makes it a switch. */
export interface MenuTile { id: string; label: string; icon: IconName; on?: boolean; closes?: boolean; run(): void }
export type MenuRow =
  | { kind: 'tiles'; id: string; tiles: MenuTile[] }
  /** A few answers, all in sight. */
  | { kind: 'options'; id: string; label: string; icon?: IconName; options: { label: string; selected: boolean }[]; pick(index: number): void }
  | { kind: 'link'; id: string; label: string; value: string; page: MenuPage; icon?: IconName }
  | { kind: 'choice'; id: string; label: string; detail?: string; selected: boolean; busy?: boolean; icon?: IconName; badge?: string; /** A small picture, empty when there is none. Rows without this field have no place for one. */ picture?: string; /** What stands there without one. */ blank?: IconName; /** The menu is done after this. */ closes?: boolean; select(): void; /** Where to go after choosing. */ page?: MenuPage; /** Small buttons at the end of the row. */ extras?: { icon: IconName; label: string; run(): void }[] }
  | { kind: 'action'; id: string; label: string; value?: string; icon?: IconName; closes?: boolean; run(): void }
  | { kind: 'note'; id: string; text: string }
  /** Something to read, and to copy. */
  | { kind: 'fact'; id: string; label: string; value: string }
  /** The name of the rows that follow. */
  | { kind: 'heading'; id: string; text: string }
  /** A line of subtitles as it looks now. */
  | { kind: 'sample'; id: string; text: string }
  | { kind: 'colours'; id: string; label: string; colours: { value: string; name: string; selected: boolean }[]; pick(value: string): void }
  | { kind: 'input'; id: string; label: string; value: string; button: string; /** Nothing is an answer too. */ empty?: boolean; submit(value: string): void }
  | { kind: 'toggle'; id: string; label: string; icon?: IconName; on: boolean; toggle(): void }
  | { kind: 'stepper'; id: string; label: string; value: string; icon?: IconName; decrease(): void; increase(): void };

export function menuTitle(player: Player, page: MenuPage): string {
  const l = player.labels;
  return { root: l.settings, quality: l.quality, speed: l.speed, subtitles: l.subtitles, audio: l.audio,
    markers: l.markers, sleep: l.sleep, fit: l.fit, cast: l.cast, rotation: l.rotation, subtitleStyle: l.subtitleStyle, episodes: isSeries(player.getState().playlist) ? l.episodes : l.upNext, customise: l.customise, buttons: l.buttons, bookmarks: l.bookmarks, song: l.more, details: l.details, speakers: l.speakers, subtitleSearch: l.findSubtitles, subtitleLanguage: l.language, second: l.secondSubtitles, part: l.part }[page];
}
/** Where "back" goes from a page. A song has a menu of its own, which its pages go back to when it was opened first. */
export const menuParent = (page: MenuPage, opener: MenuPage = 'root'): MenuPage => {
  const up: MenuPage = page === 'subtitleLanguage' ? 'subtitleSearch' : page === 'subtitleSearch' || page === 'subtitleStyle' || page === 'second' ? 'subtitles' : 'root';
  return opener === 'song' && up === 'root' && ['root', 'episodes', 'cast', 'audio', 'sleep', 'details', 'speakers', 'part'].includes(page) ? 'song' : up;
};

const series = new WeakMap<MediaItem[], boolean>();
/** Whether a playlist is one show, rather than any videos. */
function isSeries(list: MediaItem[]): boolean {
  let known = series.get(list);
  if (known === undefined) series.set(list, (known = list.length > 1 && episodesOf(list, list[0], (i) => i.title ?? '')?.length === list.length));
  return known;
}
export const offersEpisodes = (player: Player) => player.config.controls.episodes && player.getState().playlist.length > 1;

/** Whether there is anything to show for subtitles: tracks, or ways to add them. */
export const offersSubtitles = (player: Player) =>
  player.config.controls.subtitles && (player.getState().textTracks.length > 0 || !!player.config.files?.pick || !!player.config.subtitleProvider);
export const offersAudio = (player: Player) => player.config.controls.audio && (player.getState().audioTracks.length > 1 || player.canAddAudio || !!player.engine.tunes);
export const offersBookmarks = (player: Player) => player.config.controls.bookmarks && !player.getState().isLive;

export const offersCast = (player: Player) => player.config.controls.cast && !!player.engine.cast && player.getState().cast.available;
/** Whether there is a picture here that can be saved. */
export const offersSnapshot = (player: Player) => player.config.controls.snapshot && !!player.engine.snapshot && !player.getState().audioOnly && player.getState().cast.status !== 'on';
/** The engine can turn a player that fills the screen. */
const turns = (player: Player) => player.engine.name === 'expo-video';

const signs: Record<string, IconName> = {
  'audio.equaliser': 'bars', 'audio.channels': 'headphones', 'audio.boost': 'volume', 'audio.level': 'sliders', 'audio.motion': 'coverDisc', 'audio.skipSilence': 'next',
  seekStep: 'forward', seekBackStep: 'back', 'gestures.longPressRate': 'speed', 'gestures.doubleTapSeek': 'next', 'layout.sliderShade': 'sun', hideDelay: 'clock', 'layout.buttonLabels': 'letters', 'layout.seekButtons': 'play',
};
/** A row that changes one of the settings. */
function settingRow(player: Player, f: SettingField): MenuRow {
  const now = getSetting(player.config, f.path), set = (v: unknown) => player.configure(withSetting({}, f.path, v)), id = f.path, { label } = f, icon = f.icon ?? signs[f.path];
  if (f.type === 'toggle') return { kind: 'toggle', id, icon, label, on: now === true, toggle: () => set(!now) };
  if (f.type === 'color') return { kind: 'colours', id, label, colours: f.presets.map((value, i) => ({ value, name: f.names?.[i] ?? value, selected: value === now })), pick: set };
  if (f.type === 'range') {
    const step = (d: number) => set(Math.min(f.max, Math.max(f.min, Math.round((Number(now) + d * f.step) * 100) / 100)));
    return { kind: 'stepper', id, icon, label, value: `${Math.round(Number(now) * 100)}%`, decrease: () => step(-1), increase: () => step(1) };
  }
  // A value of the app's own is shown too, next to the usual ones.
  const options = f.options.some(([, v]) => v === now) ? f.options : [...f.options, [String(now), now] as [string, unknown]];
  return { kind: 'options', id, icon, label, options: options.map(([name, v]) => ({ label: name, selected: v === now })), pick: (i) => set(options[i][1]) };
}
/** Rows under a heading, or nothing when there are none. */
const section = (id: string, text: string, rows: MenuRow[]): MenuRow[] => (rows.length ? [{ kind: 'heading', id, text }, ...rows] : []);
/** What viewers want to change without leaving the video. */
const handy = ['seekStep', 'seekBackStep', 'gestures.longPressRate', 'gestures.doubleTapSeek', 'layout.sliderShade', 'hideDelay'];

/** For the ears, in the menu for audio. */
const speakerName = (player: Player, x: Speaker) => x.name || player.labels.speakerKinds[x.kind];
/** With the sign of what the sound comes out of. */
function speakerLink(player: Player): MenuRow[] {
  const { speakers, speakerId, cast } = player.getState(), now = speakers.find((x) => x.id === speakerId) ?? speakers.find((x) => x.on);
  if (!speakers.length || cast.status === 'on') return [];
  return [{ kind: 'link', id: 'speakers', icon: now ? speakerIcon(now) : 'speaker', page: 'speakers', label: player.labels.speakers, value: now ? speakerName(player, now) : '' }];
}
function heartRow(player: Player): MenuRow[] {
  const { favourite } = player.getState(), l = player.labels;
  return player.canFavourite ? [{ kind: 'action', id: 'favourite', icon: favourite ? 'heart' : 'heartEmpty', label: favourite ? l.unfavourite : l.favourite, run: () => player.toggleFavourite() }] : [];
}
const sounds = ['audio.normalise', 'audio.crossfade', 'audio.channels', 'audio.equaliser', 'audio.boost', 'audio.level', 'audio.skipSilence'];

const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)} s`;

const speedLabel = (player: Player, rate: number) => (rate === 1 ? player.labels.normal : `${rate}×`);

export function menuRows(player: Player, page: MenuPage): MenuRow[] {
  const s = player.getState();
  const { labels: l, controls: c, rates } = player.config;
  /** Native engines can only cap the quality, so say so. */
  const height = (h: number) => (player.engine.name === 'expo-video' ? fill(l.upTo, `${h}p`) : `${h}p`);

  switch (page) {
    case 'root': {
      const quality = s.qualities.find((q) => q.id === s.qualityId), tiles: MenuTile[] = [], hear: MenuRow[] = [], see: MenuRow[] = [], play: MenuRow[] = [];
      if (player.engine.setPicture) tiles.push({ id: 'audioOnly', icon: 'headphones', label: l.audioOnly, on: s.audioOnly, run: () => player.setAudioOnly(!s.audioOnly) });
      if (!s.audioOnly) tiles.push({ id: 'ambient', icon: 'bulb', label: l.ambient, on: player.config.ambient, run: () => player.configure({ ambient: !player.config.ambient }) });
      tiles.push({ id: 'saver', icon: 'battery', label: l.batterySaver, on: s.powerSave, run: () => player.configure({ power: { saver: s.powerSave ? 'off' : 'on' } }) });
      if (c.pip && player.engine.features.pip && !s.audioOnly) tiles.push({ id: 'pip', icon: 'pip', label: l.pip, closes: true, run: () => void Promise.resolve(player.setPip(true)).catch(() => {}) });

      play.push(...heartRow(player));
      if (offersBookmarks(player)) play.push({ kind: 'link', id: 'bookmarks', icon: 'bookmark', page: 'bookmarks', label: l.bookmarks, value: s.bookmarks.length ? String(s.bookmarks.length) : '' });
      if (c.speed) play.push({ kind: 'link', id: 'speed', icon: 'speed', page: 'speed', label: l.speed, value: speedLabel(player, s.rate) });
      play.push(...partLink(player));
      if (c.sleep) play.push({
        kind: 'link', id: 'sleep', icon: 'moon', page: 'sleep', label: l.sleep,
        value: s.sleep === null ? l.off : s.sleep === 'end' ? l.endOfVideo : fill(l.sleepLeft, player.sleepLeft ?? 0),
      });
      if (c.skipMarkers && c.editMarkers && s.duration > 0 && !s.isLive) play.push({ kind: 'link', id: 'markers', icon: 'next', page: 'markers', label: l.markers, value: player.config.autoSkip ? l.auto : '' });

      hear.push(...speakerLink(player));
      if (offersAudio(player)) hear.push({ kind: 'link', id: 'audio', icon: 'audio', page: 'audio', label: l.audio, value: s.audioTracks.find((t) => t.id === s.audioTrackId)?.label ?? '' });
      if (offersSubtitles(player)) hear.push({ kind: 'link', id: 'subtitles', icon: 'subtitles', page: 'subtitles', label: l.subtitles, value: s.textTracks.find((t) => t.id === s.textTrackId)?.label ?? l.off });

      if (c.quality && s.qualities.length > 1) see.push({
        kind: 'link', id: 'quality', icon: 'quality', page: 'quality', label: l.quality,
        value: quality ? height(quality.height) : s.activeHeight ? `${l.auto} · ${s.activeHeight}p` : l.auto,
      });
      if (c.fit && !s.audioOnly) see.push({ kind: 'link', id: 'fit', icon: fitIcon(s.fit), page: 'fit', label: l.fit, value: l.fits[s.fit] });
      if (turns(player)) see.push({ kind: 'link', id: 'rotation', icon: 'rotate', page: 'rotation', label: l.rotation, value: l.rotations[player.config.rotation] });
      if (player.engine.features.brightness && c.brightness) see.push({
        kind: 'stepper', id: 'brightness', icon: 'sun', label: l.brightness, value: `${Math.round(s.brightness * 100)}%`,
        decrease: () => player.setBrightness(player.getState().brightness - 0.1), increase: () => player.setBrightness(player.getState().brightness + 0.1),
      });
      if (offersCast(player)) see.push({ kind: 'link', id: 'cast', icon: 'cast', page: 'cast', label: l.cast, value: s.cast.device ?? '' });
      return [
        { kind: 'tiles', id: 'tiles', tiles },
        ...section('#play', l.watching, play), ...section('#hear', `${l.audio} · ${l.subtitles}`, hear), ...section('#see', l.picture, see),
        ...section('#player', l.player, [
          ...(s.item ? [{ kind: 'link', id: 'details', icon: 'info', page: 'details', label: l.details, value: '' } as MenuRow] : []),
          { kind: 'link', id: 'buttons', icon: 'sliders', page: 'buttons', label: l.buttons, value: '' },
          { kind: 'link', id: 'customise', icon: 'settings', page: 'customise', label: l.customise, value: '' },
        ]),
      ];
    }
    case 'buttons': {
      const [look, places] = settingParts(settingGroups.find((g) => g.title === 'Buttons')!);
      const here = (f: SettingField) => offered(f, player.engine.name === 'expo-video' ? 'android' : 'web');
      return [look, places].flatMap((part) => section(`#${part.title}`, part.title, part.fields.filter(here).map((f) => settingRow(player, f))));
    }
    case 'bookmarks': {
      const long = s.duration >= 3600;
      return [
        ...(s.isLive || !(s.duration > 0) ? [] : [{ kind: 'action', id: 'addBookmark', icon: 'bookmarkAdd', label: l.addBookmark, run: () => player.addBookmark() } satisfies MenuRow]),
        ...(s.bookmarks.length ? section('#saved', l.saved, s.bookmarks.map((b): MenuRow => (b.time === s.renaming
          ? { kind: 'input', id: `name:${b.time}`, label: l.bookmarkName, value: b.name ?? '', button: l.save, empty: true, submit: (name) => player.nameBookmark(b.time, name) }
          : {
            kind: 'choice', id: `at:${b.time}`, icon: 'bookmark', label: b.name ?? formatTime(b.time, long), detail: b.name ? formatTime(b.time, long) : undefined, selected: false, closes: true, select: () => player.seek(b.time),
            extras: [{ icon: 'edit', label: l.rename, run: () => player.renameBookmark(b.time) }, { icon: 'trash', label: l.remove, run: () => player.removeBookmark(b.time) }],
          }))) : [{ kind: 'note', id: 'hint', text: l.noBookmarks } satisfies MenuRow]),
      ];
    }
    case 'song': {
      const { waves } = player.config.audio, tones = { ringtone: 'phone', notification: 'bell', alarm: 'clock' } as const;
      return [
        { kind: 'toggle', id: 'waves', icon: 'bars', label: l.waves, on: waves, toggle: () => player.configure({ audio: { waves: !waves } }) },
        settingRow(player, settingGroups.flatMap((g) => g.fields).find((f) => f.path === 'audio.motion')!),
        ...section('#useAs', l.useAs, player.canUseAsTone ? (['ringtone', 'notification', 'alarm'] as const).map((x): MenuRow => ({ kind: 'action', id: x, icon: tones[x], label: l.tones[x], closes: true, run: () => void player.useAs(x) })) : []),
        ...section('#play', l.watching, [
          ...heartRow(player),
          ...partLink(player),
          ...(offersEpisodes(player) ? [{ kind: 'link', id: 'episodes', icon: 'list', page: 'episodes', label: l.upNext, value: `${s.index + 1} / ${s.playlist.length}` } as MenuRow] : []),
          ...(offersCast(player) ? [{ kind: 'link', id: 'cast', icon: 'cast', page: 'cast', label: l.cast, value: s.cast.device ?? '' } as MenuRow] : []),
          ...speakerLink(player),
          // With several songs it has a button beside the others.
          ...(s.playlist.length < 2 ? [{ kind: 'toggle', id: 'repeat', icon: 'repeat', label: l.repeat, on: player.config.loop, toggle: () => player.configure({ loop: !player.config.loop }) } as MenuRow] : []),
          ...(c.sleep ? [{ kind: 'link', id: 'sleep', icon: 'moon', page: 'sleep', label: l.sleep, value: s.sleep === null ? l.off : s.sleep === 'end' ? l.endOfVideo : fill(l.sleepLeft, player.sleepLeft ?? 0) } as MenuRow] : []),
          ...(offersAudio(player) ? [{ kind: 'link', id: 'audio', icon: 'sliders', page: 'audio', label: l.sound, value: '' } as MenuRow] : []),
          { kind: 'link', id: 'details', icon: 'info', page: 'details', label: l.details, value: '' },
          { kind: 'link', id: 'root', icon: 'settings', page: 'root', label: l.settings, value: '' },
        ]),
      ];
    }
    case 'speakers': {
      const { speakers } = player.engine, now = s.speakers.find((x) => x.on);
      return [
        { kind: 'choice', id: 'auto', icon: 'headphones', label: l.speakerAuto, detail: s.speakerId === null && now ? speakerName(player, now) : undefined, selected: s.speakerId === null, select: () => player.chooseSpeaker(null) },
        ...s.speakers.map((x): MenuRow => ({ kind: 'choice', id: x.id, icon: speakerIcon(x), label: speakerName(player, x), selected: x.id === s.speakerId, select: () => player.chooseSpeaker(x.id) })),
        ...(speakers?.more ? [{ kind: 'action', id: 'more', icon: 'bluetooth', label: l.speakerMore, run: () => speakers.more!() } as MenuRow] : []),
      ];
    }
    case 'details': {
      const { item, facts } = s;
      if (!item) return [];
      player.readFacts();
      const told = factTexts(facts ?? {}), bare = item.src.split(/[?#]/)[0], all: Partial<Record<FactName, string>> = {
        ...told, title: told.title ?? item.title, artist: told.artist ?? item.subtitle,
        length: s.isLive ? l.live : s.duration > 0 ? formatTime(s.duration) : undefined,
        format: /\.(\w{2,4})$/.exec(facts?.path ?? bare)?.[1].toUpperCase(),
        picture: told.picture ?? (s.videoWidth > 0 ? `${s.videoWidth} × ${s.videoHeight}` : undefined),
        // Addresses can hold keys after the question mark, which are nobody's business.
        location: told.location ?? (/^https?:/.test(bare) ? bare : undefined),
      };
      return (Object.keys(l.facts) as FactName[]).flatMap((k): MenuRow[] => (all[k] ? [{ kind: 'fact', id: k, label: l.facts[k], value: all[k]! }] : []));
    }
    case 'episodes':
      return s.playlist.map((item, i): MenuRow => ({
        kind: 'choice', id: String(i), label: item.title ?? `${i + 1}`, selected: i === s.index, detail: i === s.index ? l.nowPlaying : item.subtitle,
        picture: item.picture ?? item.poster ?? '', blank: item.sound ? 'audio' : 'file', closes: true, select: () => { if (i !== player.getState().index) player.goTo(i); },
      }));
    case 'quality':
      return [
        { kind: 'choice', id: 'auto', label: l.auto, selected: s.qualityId === null, select: () => player.setQuality(null) },
        ...s.qualities.map((q): MenuRow => ({
          kind: 'choice', id: q.id, label: height(q.height), selected: q.id === s.qualityId,
          detail: q.bitrate ? `${(q.bitrate / 1e6).toFixed(1)} Mbps` : undefined, select: () => player.setQuality(q.id),
        })),
      ];
    case 'speed':
      return rates.map((r): MenuRow => ({
        kind: 'choice', id: String(r), label: speedLabel(player, r), selected: r === s.rate, select: () => player.setRate(r),
      }));
    case 'audio': {
      const adjust: MenuRow[] = [{
        kind: 'stepper', id: 'volume', icon: 'volume', label: l.volume, value: `${Math.round((s.muted ? 0 : s.volume) * 100)}%`,
        decrease: () => player.setVolume(Math.round((player.getState().volume - 0.1) * 10) / 10), increase: () => player.setVolume(Math.round((player.getState().volume + 0.1) * 10) / 10),
      }];
      if (s.audioTrackId?.startsWith('ext:')) adjust.push({
        kind: 'stepper', id: 'audioDelay', icon: 'clock', label: l.audioDelay, value: signed(s.audioOffset),
        decrease: () => player.setAudioOffset(player.getState().audioOffset - 0.1), increase: () => player.setAudioOffset(player.getState().audioOffset + 0.1),
      });
      return [
        ...section('#choose', l.choose, s.audioTracks.map((t) => ({ kind: 'choice', id: t.id, label: t.label, selected: t.id === s.audioTrackId, select: () => player.setAudioTrack(t.id) }))),
        ...section('#adjust', l.adjust, adjust),
        ...section('#sound', l.sound, player.engine.tunes ? settingGroups.flatMap((g) => g.fields).filter((f) => sounds.includes(f.path)).map((f) => settingRow(player, f)) : []),
        ...section('#get', l.getAudio, player.canAddAudio ? [{ kind: 'action', id: 'addAudio', icon: 'folder', label: l.addAudio, run: () => void player.pickTracks('audio') }] : []),
      ];
    }
    case 'fit':
      return fits.map((f): MenuRow => ({ kind: 'choice', id: f, label: l.fits[f], icon: fitIcon(f), badge: fitBadge(f), selected: f === s.fit, select: () => player.setFit(f) }));
    case 'rotation':
      return (Object.keys(l.rotations) as (keyof typeof l.rotations)[]).map((r): MenuRow => ({
        kind: 'choice', id: r, label: l.rotations[r], selected: r === player.config.rotation, select: () => player.configure({ rotation: r }),
      }));
    case 'cast': {
      const { cast } = player.engine, { status, device, devices } = s.cast, rows: MenuRow[] = [];
      if (status !== 'off') rows.push(
        { kind: 'note', id: 'now', text: fill(status === 'on' ? l.casting : l.connecting, device ?? '') },
        { kind: 'action', id: 'stop', label: l.stopCasting, run: () => cast?.disconnect() });
      else if (cast?.connect) rows.push(
        ...devices.map((d): MenuRow => ({ kind: 'choice', id: d.id, label: d.name, detail: d.about, icon: 'cast', selected: false, select: () => void cast.connect!(d.id) })),
        { kind: 'note', id: 'hint', text: devices.length ? l.castHint : `${l.searchingDevices} ${l.castHint}` });
      if (cast?.prompt && status === 'off') rows.push({ kind: 'action', id: 'prompt', label: l.cast, run: () => void cast.prompt!() });
      if (cast?.mirror) rows.push({ kind: 'action', id: 'mirror', label: l.mirror, run: () => cast.mirror!() });
      return rows;
    }
    case 'subtitleStyle': {
      const group = settingGroups.find((g) => g.title === 'Subtitles')!;
      return [{ kind: 'sample', id: 'sample', text: l.subtitleSample }, ...settingParts(group).flatMap((part): MenuRow[] => [
        { kind: 'heading', id: `#${part.title}`, text: part.title },
        // The size is one step up, next to the subtitles themselves.
        ...part.fields.filter((f) => f.path !== 'subtitles.scale' && matters(player.config, f)).map((f) => settingRow(player, f)),
      ])];
    }
    case 'customise': {
      const all = settingGroups.flatMap((g) => g.fields);
      return handy.map((path) => settingRow(player, all.find((f) => f.path === path)!));
    }
    case 'sleep':
      return [
        ...(s.sleepAt ? [
          { kind: 'note', id: 'left', text: fill(l.sleepLeft, player.sleepLeft ?? 0) } satisfies MenuRow,
          { kind: 'action', id: 'more', label: l.moreTime, run: () => player.setSleep((player.sleepLeft ?? 0) + 10) } satisfies MenuRow] : []),
        ...([null, 5, 10, 15, 30, 45, 60, 90, 'end'] as const).map((v): MenuRow => ({
        kind: 'choice', id: String(v), label: v === null ? l.off : v === 'end' ? l.endOfVideo : fill(l.minutes, v), selected: s.sleep === v,
          select: () => player.setSleep(v),
        }))];
    case 'markers': {
      const intro = s.markers.find((m) => m.kind === 'intro'), outro = s.markers.find((m) => m.kind === 'credits');
      const long = s.duration >= 3600, show = (n?: number) => (n === undefined ? '' : formatTime(n, long));
      return [
        { kind: 'toggle', id: 'autoSkip', icon: 'forward', label: l.autoSkip, on: player.config.autoSkip, toggle: () => player.configure({ autoSkip: !player.config.autoSkip }) },
        { kind: 'action', id: 'introStart', icon: 'play', label: l.introStart, value: show(intro?.start), run: () => player.setMark('introStart') },
        { kind: 'action', id: 'introEnd', icon: 'next', label: l.introEnd, value: show(intro?.end), run: () => player.setMark('introEnd') },
        { kind: 'action', id: 'outro', icon: 'replay', label: l.outroStart, value: show(outro?.start), run: () => player.setMark('outro') },
        ...(player.hasMarks ? [{ kind: 'action', id: 'clear', icon: 'trash', label: l.clearMarkers, run: () => player.setMark(null) } satisfies MenuRow] : []),
        { kind: 'note', id: 'hint', text: l.markersHint },
      ];
    }
    case 'subtitleSearch': {
      const provider = player.config.subtitleProvider, search = s.subtitleSearch, setup = provider?.setup;
      const rows: MenuRow[] = [];
      if (setup && (!setup.ready() || search.error === 'key')) {
        if (search.error) rows.push({ kind: 'note', id: 'error', text: l.subtitleErrors[search.error] });
        rows.push(
          { kind: 'note', id: 'setup', text: setup.hint },
          { kind: 'input', id: 'key', label: setup.label, value: '', button: l.saveKey, submit: (v) => void Promise.resolve(setup.save(v)).then(() => player.searchSubtitles()) },
        );
        return rows;
      }
      rows.push(
        { kind: 'input', id: 'query', label: l.title, value: search.query || (s.item?.title ?? ''), button: l.search, submit: (query) => void player.searchSubtitles({ query }) },
        { kind: 'link', id: 'language', page: 'subtitleLanguage', label: l.language, value: languageName(search.language) },
      );
      if (search.error) rows.push({ kind: 'note', id: 'error', text: l.subtitleErrors[search.error] });
      if (search.status === 'loading') rows.push({ kind: 'note', id: 'busy', text: l.searching });
      if (search.status === 'ready' && !search.results.length) {
        rows.push({ kind: 'note', id: 'none', text: l.noSubtitles });
        if (search.language !== 'en') rows.push({ kind: 'action', id: 'english', label: fill(l.searchIn, languageName('en')), run: () => void player.searchSubtitles({ language: 'en' }) });
      }
      return [...rows, ...search.results.map((r): MenuRow => ({
        kind: 'choice', id: r.id, label: r.label, detail: r.detail, selected: false, busy: search.busyId === r.id, select: () => void player.downloadSubtitle(r.id),
      }))];
    }
    case 'subtitleLanguage':
      return subtitleLanguages.map(([code, name]): MenuRow => ({
        kind: 'choice', id: code, label: name, selected: name === languageName(s.subtitleSearch.language), page: 'subtitleSearch',
        select: () => void player.searchSubtitles({ language: code }),
      }));
    case 'part': {
      const { part } = s, long = s.duration >= 3600, mark = (x: 'start' | 'end'): MenuRow => {
        const at = part?.[x] ?? null, [here, name] = x === 'start' ? [l.startHere, l.partStart] : [l.endHere, l.partEnd];
        return at === null ? { kind: 'action', id: x, icon: x === 'start' ? 'play' : 'pause', label: here, closes: true, run: () => player.markPart(x) } : {
          kind: 'stepper', id: x, icon: x === 'start' ? 'play' : 'pause', label: name, value: `${formatTime(at, long)}.${Math.floor((at % 1) * 10 + 1e-6)}`,
          decrease: () => player.movePart(x, -0.5), increase: () => player.movePart(x, 0.5),
        };
      };
      return [
        ...(player.repeats ? [] : [{ kind: 'note', id: 'hint', text: l.partHint } satisfies MenuRow]),
        mark('start'), mark('end'),
        ...(player.repeats ? [{
          kind: 'options', id: 'partSpeed', icon: 'speed', label: l.partSpeed, options: partRates.map((x) => ({ label: x === 1 ? l.normal : `${x}×`, selected: x === s.partRate })), pick: (i) => player.setPartRate(partRates[i]),
        } satisfies MenuRow] : []),
        ...(player.canClip ? [{ kind: 'action', id: 'clip', icon: 'share', label: l.clip, closes: true, run: () => void player.shareClip() } satisfies MenuRow] : []),
        ...(part ? [{ kind: 'action', id: 'stop', icon: 'close', label: l.partStop, closes: true, run: () => player.clearPart() } satisfies MenuRow] : []),
      ];
    }
    case 'second': {
      const others = player.secondTracks;
      if (!others.length) return [
        { kind: 'note', id: 'hint', text: l.secondHint },
        ...(player.config.subtitleProvider ? [{ kind: 'link', id: 'find', icon: 'search', page: 'subtitleSearch', label: l.findSubtitles, value: '' } satisfies MenuRow] : []),
        ...(player.config.files?.pick ? [{ kind: 'action', id: 'add', icon: 'folder', label: l.addSubtitles, run: () => void player.pickTracks('subtitles') } satisfies MenuRow] : []),
      ];
      return [
        ...section('#choose', l.choose, [
          { kind: 'choice', id: 'off', label: l.off, selected: s.secondTrackId === null, select: () => player.setSecondTrack(null) },
          ...others.map((t): MenuRow => ({ kind: 'choice', id: t.id, label: t.label, selected: t.id === s.secondTrackId, select: () => player.setSecondTrack(t.id) })),
        ]),
        ...section('#adjust', l.adjust, s.secondTrackId ? [{
          kind: 'stepper', id: 'delay', icon: 'clock', label: l.subtitleDelay, value: signed(s.secondOffset),
          decrease: () => player.setSecondOffset(player.getState().secondOffset - 0.25),
          increase: () => player.setSecondOffset(player.getState().secondOffset + 0.25),
        }] : []),
      ];
    }
    case 'subtitles': {
      const adjust: MenuRow[] = [], get: MenuRow[] = [], own = !!s.textTrackId?.startsWith('ext:');
      if (s.textTrackId)
        adjust.push({
          kind: 'stepper', id: 'size', icon: 'letters', label: l.subtitleSize, value: `${Math.round(s.textScale * 100)}%`,
          decrease: () => player.setTextScale(player.getState().textScale - 0.25),
          increase: () => player.setTextScale(player.getState().textScale + 0.25),
        });
      if (own)
        adjust.push({
          kind: 'stepper', id: 'delay', icon: 'clock', label: l.subtitleDelay, value: signed(s.textOffset),
          decrease: () => player.setTextOffset(player.getState().textOffset - 0.25),
          increase: () => player.setTextOffset(player.getState().textOffset + 0.25),
        });
      if (s.textTrackId) adjust.push({ kind: 'link', id: 'second', icon: 'subtitles', page: 'second', label: l.secondSubtitles, value: s.textTracks.find((t) => t.id === s.secondTrackId)?.label ?? l.off });
      if (s.textTrackId) adjust.push({ kind: 'link', id: 'style', icon: 'palette', page: 'subtitleStyle', label: l.subtitleStyle, value: '' });
      if (player.config.subtitleProvider) get.push({ kind: 'link', id: 'find', icon: 'search', page: 'subtitleSearch', label: l.findSubtitles, value: '' });
      if (player.config.files?.pick) get.push({ kind: 'action', id: 'add', icon: 'folder', label: l.addSubtitles, run: () => void player.pickTracks('subtitles') });
      if (player.config.files?.save && own) get.push({ kind: 'action', id: 'save', icon: 'download', label: l.saveSubtitles, run: () => void player.saveSubtitle() });
      return [
        ...section('#choose', l.choose, [
          { kind: 'choice', id: 'off', label: l.off, selected: s.textTrackId === null, select: () => player.setTextTrack(null) },
          ...s.textTracks.map((t): MenuRow => ({
            kind: 'choice', id: t.id, label: t.label, selected: t.id === s.textTrackId, select: () => player.setTextTrack(t.id),
          })),
        ]),
        ...section('#adjust', l.adjust, adjust), ...section('#get', l.getSubtitles, get),
      ];
    }
  }
}

const partRates = [0.5, 0.75, 1];
const partLink = (player: Player): MenuRow[] => {
  const { part, duration, isLive } = player.getState(), note = partNote(player);
  return player.config.controls.part && duration > 0 && !isLive ? [{ kind: 'link', id: 'part', icon: 'repeat', page: 'part', label: player.labels.part, value: part && note ? note.text : '' }] : [];
};
/** What stands over the player while a part is marked: its times, the mark that is missing, and a way out. */
export function partNote(player: Player): { text: string; next: { label: string; run(): void } | null; share: { label: string; run(): void } | null; stop: { label: string; run(): void } } | null {
  const { part, duration, partRate, clipping } = player.getState(), l = player.labels;
  if (!part || !player.config.controls.part) return null;
  const at = (x: number) => formatTime(x, duration >= 3600), { start, end } = part;
  const text = start !== null && end !== null ? `${at(start)} – ${at(end)}${partRate === 1 ? '' : ` · ${partRate}×`}` : start !== null ? fill(l.partFrom, at(start)) : fill(l.partUntil, at(end ?? 0));
  if (clipping !== null) return { text: fill(l.clipping, Math.round(clipping * 100)), next: null, share: null, stop: { label: l.clipStop, run: () => player.stopClip() } };
  const missing = start === null ? 'start' : end === null ? 'end' : null;
  return {
    text, next: missing && { label: missing === 'start' ? l.startHere : l.endHere, run: () => player.markPart(missing) },
    share: player.canClip ? { label: l.clip, run: () => void player.shareClip() } : null,
    stop: { label: l.partStop, run: () => player.clearPart() },
  };
}

/** The button to offer for the current marker, if any. */
export function markerAction(player: Player): { label: string; run(): void } | null {
  const { marker } = player.getState();
  if (!marker || !player.config.controls.skipMarkers) return null;
  const l = player.labels;
  if (marker.kind === 'credits' && player.hasNext) return { label: l.nextEpisode, run: () => player.skipMarker() };
  const label = { intro: l.skipIntro, recap: l.skipRecap, credits: l.skipCredits }[marker.kind];
  return { label, run: () => player.skipMarker() };
}

/** What a menu depends on; interfaces redraw an open menu when it changes. */
export const menuState = (s: PlayerState) => [
  s.qualities, s.qualityId, s.activeHeight, s.rate, s.audioTracks, s.audioTrackId, s.audioOffset, s.textTracks, s.textTrackId, s.textOffset, s.textScale, s.secondTrackId, s.secondOffset, s.part, s.partRate, s.clipping,
  s.powerSave, s.volume, s.muted, s.markers, s.brightness, s.sleep, s.subtitleSearch, s.duration > 0, s.playlist, s.index, s.fit, s.bookmarks, s.favourite, s.facts, s.speakers, s.speakerId, s.item, s.duration, s.videoHeight, s.renaming, s.cast, s.audioOnly, s.sleepAt && Math.ceil((s.sleepAt - Date.now()) / 60_000),
];

/** One of the buttons whose place the viewer can choose. `page` opens a menu; the rest is up to the interface. */
export interface PlayerButton { name: ButtonName; icon: IconName; label: string; short: string; badge?: string; active?: boolean; page?: MenuPage }
export const buttonOrder: ButtonName[] = ['cast', 'sleep', 'snapshot', 'bookmarks', 'pip', 'speed', 'subtitles', 'audio', 'lock', 'fit', 'episodes', 'settings', 'fullscreen'];

/** The buttons for one row of the player, in order. */
export function playerButtons(player: Player, place: ButtonPlace): PlayerButton[] {
  const s = player.getState(), { labels: l, config } = player, c = config.controls, left = player.sleepLeft;
  const all: Record<ButtonName, Omit<PlayerButton, 'name' | 'short'> | false> = {
    cast: offersCast(player) && { icon: 'cast', label: s.cast.device ? fill(l.casting, s.cast.device) : s.cast.status === 'on' ? l.castingHere : l.cast, active: s.cast.status === 'on', page: 'cast' },
    sleep: c.sleep && { icon: 'moon', label: left === null ? l.sleep : `${l.sleep}, ${fill(l.sleepLeft, left)}`, active: s.sleep !== null, page: 'sleep' },
    snapshot: offersSnapshot(player) && { icon: 'camera', label: l.snapshot },
    bookmarks: offersBookmarks(player) && { icon: 'bookmark', label: l.bookmarks, page: 'bookmarks' },
    pip: c.pip && player.engine.features.pip && !s.audioOnly && { icon: 'pip', label: l.pip, active: s.pip },
    speed: c.speed && { icon: 'speed', label: `${l.speed}: ${speedLabel(player, s.rate)}`, active: s.rate !== 1, page: 'speed' },
    subtitles: offersSubtitles(player) && { icon: 'subtitles', label: l.subtitles, active: s.textTrackId !== null, page: 'subtitles' },
    audio: offersAudio(player) && { icon: 'audio', label: l.audio, page: 'audio' },
    lock: c.lock && { icon: 'lock', label: l.lock },
    fit: c.fit && !s.audioOnly && { icon: fitIcon(s.fit), badge: fitBadge(s.fit), label: `${l.fit}: ${l.fits[s.fit]}`, active: s.fit !== 'contain' },
    episodes: offersEpisodes(player) && { icon: 'list', label: l.episodes, page: 'episodes' },
    settings: c.settings && { icon: 'settings', label: l.settings, page: 'root' },
    fullscreen: c.fullscreen && { icon: s.fullscreen ? 'exitFullscreen' : 'fullscreen', label: s.fullscreen ? l.exitFullscreen : l.fullscreen },
  };
  return buttonOrder.flatMap((name) => { const b = all[name]; return b && config.layout.buttons[name] === place ? [{ ...b, name, short: l.short[name] }] : []; });
}
