import type { Player } from './player';
import type { MediaItem, PlayerState } from './types';
import { episodesOf } from './episodes';
import { languageName, subtitleLanguages } from './languages';
import { fitBadge, fitIcon, fits } from './fit';
import type { IconName } from './icons';
import { getSetting, matters, settingGroups, settingParts, withSetting, type SettingField } from './settings';
import { fill, formatTime } from './util';

/** Menus are described here once; each interface only decides how rows look. */
export type MenuPage = 'root' | 'quality' | 'speed' | 'subtitles' | 'audio' | 'markers' | 'sleep' | 'fit' | 'cast' | 'rotation' | 'subtitleStyle' | 'episodes' | 'subtitleSearch' | 'subtitleLanguage' | 'customise';
export type MenuRow =
  | { kind: 'link'; id: string; label: string; value: string; page: MenuPage; icon?: IconName }
  | { kind: 'choice'; id: string; label: string; detail?: string; selected: boolean; busy?: boolean; icon?: IconName; badge?: string; /** A small picture, empty when there is none. Rows without this field have no place for one. */ picture?: string; /** The menu is done after this. */ closes?: boolean; select(): void; /** Where to go after choosing. */ page?: MenuPage }
  | { kind: 'action'; id: string; label: string; value?: string; icon?: IconName; closes?: boolean; run(): void }
  | { kind: 'note'; id: string; text: string }
  /** The name of the rows that follow. */
  | { kind: 'heading'; id: string; text: string }
  /** A line of subtitles as it looks now. */
  | { kind: 'sample'; id: string; text: string }
  | { kind: 'colours'; id: string; label: string; colours: { value: string; name: string; selected: boolean }[]; pick(value: string): void }
  | { kind: 'input'; id: string; label: string; value: string; button: string; submit(value: string): void }
  | { kind: 'toggle'; id: string; label: string; on: boolean; toggle(): void }
  | { kind: 'stepper'; id: string; label: string; value: string; icon?: IconName; decrease(): void; increase(): void };

export function menuTitle(player: Player, page: MenuPage): string {
  const l = player.labels;
  return { root: l.settings, quality: l.quality, speed: l.speed, subtitles: l.subtitles, audio: l.audio,
    markers: l.markers, sleep: l.sleep, fit: l.fit, cast: l.cast, rotation: l.rotation, subtitleStyle: l.subtitleStyle, episodes: isSeries(player.getState().playlist) ? l.episodes : l.upNext, customise: l.customise, subtitleSearch: l.findSubtitles, subtitleLanguage: l.language }[page];
}
/** Where "back" goes from a page. */
export const menuParent = (page: MenuPage): MenuPage =>
  page === 'subtitleLanguage' ? 'subtitleSearch' : page === 'subtitleSearch' || page === 'subtitleStyle' ? 'subtitles' : 'root';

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
export const offersAudio = (player: Player) => player.config.controls.audio && (player.getState().audioTracks.length > 1 || player.canAddAudio);

export const offersCast = (player: Player) => player.config.controls.cast && !!player.engine.cast && player.getState().cast.available;
/** Whether there is a picture here that can be saved. */
export const offersSnapshot = (player: Player) => player.config.controls.snapshot && !!player.engine.snapshot && !player.getState().audioOnly && player.getState().cast.status !== 'on';
/** The engine can turn a player that fills the screen. */
const turns = (player: Player) => player.engine.name === 'expo-video';

/** A row that changes one of the settings. */
function settingRow(player: Player, f: SettingField): MenuRow {
  const now = getSetting(player.config, f.path), set = (v: unknown) => player.configure(withSetting({}, f.path, v)), id = f.path, { label } = f;
  if (f.type === 'toggle') return { kind: 'toggle', id, label, on: now === true, toggle: () => set(!now) };
  if (f.type === 'color') return { kind: 'colours', id, label, colours: f.presets.map((value, i) => ({ value, name: f.names?.[i] ?? value, selected: value === now })), pick: set };
  if (f.type === 'range') {
    const step = (d: number) => set(Math.min(f.max, Math.max(f.min, Math.round((Number(now) + d * f.step) * 100) / 100)));
    return { kind: 'stepper', id, label, value: `${Math.round(Number(now) * 100)}%`, decrease: () => step(-1), increase: () => step(1) };
  }
  const { options } = f, at = options.findIndex(([, v]) => v === now), go = (d: number) => set(options[(Math.max(0, at) + d + options.length) % options.length][1]);
  return { kind: 'stepper', id, label, value: options[at]?.[0] ?? String(now), decrease: () => go(-1), increase: () => go(1) };
}
/** Rows under a heading, or nothing when there are none. */
const section = (id: string, text: string, rows: MenuRow[]): MenuRow[] => (rows.length ? [{ kind: 'heading', id, text }, ...rows] : []);
/** What viewers want to change without leaving the video. */
const handy = ['seekStep', 'seekBackStep', 'gestures.longPressRate', 'gestures.doubleTapSeek', 'layout.seekButtons', 'layout.sliderShade', 'hideDelay'];

/** For the ears, in the menu for audio. */
const sounds = ['audio.equaliser', 'audio.boost', 'audio.level', 'audio.skipSilence'];

const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)} s`;

const speedLabel = (player: Player, rate: number) => (rate === 1 ? player.labels.normal : `${rate}×`);

export function menuRows(player: Player, page: MenuPage): MenuRow[] {
  const s = player.getState();
  const { labels: l, controls: c, rates } = player.config;
  /** Native engines can only cap the quality, so say so. */
  const height = (h: number) => (player.engine.name === 'expo-video' ? fill(l.upTo, `${h}p`) : `${h}p`);

  switch (page) {
    case 'root': {
      const rows: MenuRow[] = [];
      const quality = s.qualities.find((q) => q.id === s.qualityId);
      if (c.quality && s.qualities.length > 1)
        rows.push({
          kind: 'link', id: 'quality', page: 'quality', label: l.quality,
          value: quality ? height(quality.height) : s.activeHeight ? `${l.auto} · ${s.activeHeight}p` : l.auto,
        });
      if (c.speed) rows.push({ kind: 'link', id: 'speed', page: 'speed', label: l.speed, value: speedLabel(player, s.rate) });
      if (offersAudio(player))
        rows.push({
          kind: 'link', id: 'audio', page: 'audio', label: l.audio,
          value: s.audioTracks.find((t) => t.id === s.audioTrackId)?.label ?? '',
        });
      if (offersSubtitles(player))
        rows.push({
          kind: 'link', id: 'subtitles', page: 'subtitles', label: l.subtitles,
          value: s.textTracks.find((t) => t.id === s.textTrackId)?.label ?? l.off,
        });
      if (c.fit && !s.audioOnly) rows.push({ kind: 'link', id: 'fit', page: 'fit', label: l.fit, value: l.fits[s.fit] });
      if (offersCast(player)) rows.push({ kind: 'link', id: 'cast', page: 'cast', label: l.cast, value: s.cast.device ?? '' });
      if (c.skipMarkers && c.editMarkers && s.duration > 0 && !s.isLive)
        rows.push({ kind: 'link', id: 'markers', page: 'markers', label: l.markers, value: player.config.autoSkip ? l.auto : '' });
      if (player.engine.features.brightness && c.brightness)
        rows.push({
          kind: 'stepper', id: 'brightness', label: l.brightness, value: `${Math.round(s.brightness * 100)}%`,
          decrease: () => player.setBrightness(player.getState().brightness - 0.1), increase: () => player.setBrightness(player.getState().brightness + 0.1),
        });
      if (c.sleep)
        rows.push({
          kind: 'link', id: 'sleep', page: 'sleep', label: l.sleep,
          value: s.sleep === null ? l.off : s.sleep === 'end' ? l.endOfVideo : fill(l.sleepLeft, player.sleepLeft ?? 0),
        });
      if (turns(player)) rows.push({ kind: 'link', id: 'rotation', page: 'rotation', label: l.rotation, value: l.rotations[player.config.rotation] });
      if (player.engine.setPicture) rows.push({ kind: 'toggle', id: 'audioOnly', label: l.audioOnly, on: s.audioOnly, toggle: () => player.setAudioOnly(!s.audioOnly) });
      if (c.pip && player.engine.features.pip && !s.audioOnly) rows.push({ kind: 'action', id: 'pip', label: l.pip, closes: true, run: () => void Promise.resolve(player.setPip(true)).catch(() => {}) });
      if (!s.audioOnly) rows.push({ kind: 'toggle', id: 'ambient', label: l.ambient, on: player.config.ambient, toggle: () => player.configure({ ambient: !player.config.ambient }) });
      rows.push({ kind: 'link', id: 'customise', page: 'customise', label: l.customise, value: '' });
      rows.push({
        kind: 'toggle', id: 'saver', label: l.batterySaver, on: s.powerSave,
        toggle: () => player.configure({ power: { saver: s.powerSave ? 'off' : 'on' } }),
      });
      return rows;
    }
    case 'episodes':
      return s.playlist.map((item, i): MenuRow => ({
        kind: 'choice', id: String(i), label: item.title ?? `${i + 1}`, selected: i === s.index, detail: i === s.index ? l.nowPlaying : item.subtitle,
        picture: item.picture ?? item.poster ?? '', closes: true, select: () => { if (i !== player.getState().index) player.goTo(i); },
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
        { kind: 'toggle', id: 'autoSkip', label: l.autoSkip, on: player.config.autoSkip, toggle: () => player.configure({ autoSkip: !player.config.autoSkip }) },
        { kind: 'action', id: 'introStart', label: l.introStart, value: show(intro?.start), run: () => player.setMark('introStart') },
        { kind: 'action', id: 'introEnd', label: l.introEnd, value: show(intro?.end), run: () => player.setMark('introEnd') },
        { kind: 'action', id: 'outro', label: l.outroStart, value: show(outro?.start), run: () => player.setMark('outro') },
        ...(player.hasMarks ? [{ kind: 'action', id: 'clear', label: l.clearMarkers, run: () => player.setMark(null) } satisfies MenuRow] : []),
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
  s.qualities, s.qualityId, s.activeHeight, s.rate, s.audioTracks, s.audioTrackId, s.audioOffset, s.textTracks, s.textTrackId, s.textOffset, s.textScale,
  s.powerSave, s.volume, s.muted, s.markers, s.brightness, s.sleep, s.subtitleSearch, s.duration > 0, s.playlist, s.index, s.fit, s.cast, s.audioOnly, s.sleepAt && Math.ceil((s.sleepAt - Date.now()) / 60_000),
];
