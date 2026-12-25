import { historyKey, Player, stepOf, type PlayerOptions } from '@lumen-player/core';
import * as Battery from 'expo-battery';
import { useEffect, useRef, useState } from 'react';
import { AppState, processColor } from 'react-native';
import { ExpoVideoEngine } from './engine';
import type { HistoryEntry, Listened, MediaFacts } from '@lumen-player/core';
import { media, type Home, type HomeFile, type WidgetLook } from './media';
export { setTone, type WidgetLook } from './media';
/** What a file on the phone says about itself; `factTexts` puts it into words. Nothing where that is not possible. */
/** Android Auto shows all songs of the phone by itself. This adds lists of the app, by the `content:` addresses of their songs, and leaves out folders by their id. */
export const car = media && {
  keep: (shelves: { id: string; title: string; songs: string[] }[], hidden: string[] = []): void => media!.keepCar(JSON.stringify({ shelves, hidden })),
  /** Music that plays without the app, from the car or the widget, then sounds as it does in the app. Crossfade needs the app. */
  follow(player: Player): () => void {
    const tell = () => {
      const { audio: a, controls, remember, storage, incognito } = player.config;
      media!.followAlone(JSON.stringify({ skipSilence: a.skipSilence, equaliser: a.equaliser, boost: a.boost, level: a.level, unplug: a.unplug, channels: a.channels, normalise: a.normalise, mix: a.others === 'mix', notes: (remember.history || remember.plays) && !incognito, hidden: incognito, hearts: controls.favourites && !!storage && !incognito, sleep: controls.sleep }));
    };
    tell();
    return player.on('configchange', tell);
  },
  /** The hearts that the widget gave or took back that way since the last time you asked, the oldest first, for `player.setFavourite`. It knows the favourites from the shelf `hearts` of `keep`. */
  async hearts(): Promise<{ uri: string; title: string; artist: string; duration: number; on: boolean }[]> { return JSON.parse(await media!.lovedAlone()); },
  /** What was heard that way since the last time you asked, for `player.addListened`. Each part is given once. */
  async heard(): Promise<(Omit<Listened, 'item'> & { uri: string; title: string; artist: string })[]> { return JSON.parse(await media!.heardAlone()); },
};
export type { Home, HomeFile } from './media';
/**
 * Videos and music from other devices in the home network: folders that a computer shares, and media servers. Android only.
 * What fails has a `code`: HOME_DENIED asks for another name or password, HOME_GONE is not there any more, HOME_AWAY did not answer.
 */
export const homeNetwork = media && {
  /** Looks for a few seconds and tells each one it finds. False without Wi-Fi. */
  async search(found: (home: Home) => void): Promise<boolean> {
    const sub = media!.addListener('home', found);
    try { return await media!.homeSearch(); } finally { sub.remove(); }
  },
  /** Who answers at this name or address. */
  look: (host: string): Promise<Home> => media!.homeLook(host),
  /** What is in a folder. '' is the top. */
  list: async (home: Home, path = ''): Promise<HomeFile[]> => JSON.parse(await media!.homeList(home, path)) as HomeFile[],
  /** What to give to a player as `src`. Only this phone can open it, and only until the app closes. */
  address: (home: Home, path: string): Promise<string> => media!.homeAddress(home, path),
  /** The words of a subtitle file on a computer. */
  text: (home: Home, path: string): Promise<string> => media!.homeText(home, path),
  /** Hangs up, after somebody else signed in or when it is no longer wanted. */
  forget: (id: string): void => media!.homeForget(id),
};
export const factsOf = async (uri: string): Promise<MediaFacts> => (await media?.details(uri).catch(() => null)) ?? {};

export * from '@lumen-player/core';
export { Still } from './Still';
export { ExpoVideoEngine } from './engine';
export { SubtitleText, VideoPlayer, usePlayerState, type VideoPlayerProps } from './VideoPlayer';

/** The name of a file behind a `content:` address, or null when it is not known. */
/** Tells of files and texts that other apps share with this one, also of what it was started with. Android only; the app needs intent filters for SEND. */
export function onShared(run: (what: { files: string[]; text: string | null }) => void): () => void {
  const take = () => { const what = media?.takeShared(); if (what) run(what); };
  take();
  const sub = media?.addListener('shared', take);
  return () => sub?.remove();
}
/**
 * The widget for the home screen: what plays, with its cover and buttons. Android only; the app declares the receiver
 * `app.lumen.media.LumenWidget` in its manifest. Without it nothing here does anything.
 */
export const widget = {
  /** Whether it can be put on the home screen from here. */
  canOffer: () => media?.canOfferWidget() ?? false,
  offer: () => media?.offerWidget() ?? false,
  paint: ({ panel, raised, ink, dim, accent, onAccent }: WidgetLook) => media?.paintWidget({ panel, raised, ink, dim, accent, onAccent }),
  /**
   * Call this with the history when it changes: the widget forgets with it, and offers the latest when nothing plays.
   * `songOf` gives the `content:` address of what is a song of the phone. With `app.lumen.media.CarService` in the manifest
   * the widget plays those without opening the app, and shows the last few when it is tall enough.
   */
  keep: (history: HistoryEntry[], songOf: (entry: HistoryEntry) => string | undefined = () => undefined) => media?.keepWidget(history.map((e) => e.key), history[0]?.title ?? '', history[0]?.subtitle ?? '', JSON.stringify(
    history.flatMap((e) => { const uri = songOf(e); return uri ? [{ key: e.key, uri, title: e.title ?? '', artist: e.subtitle ?? '', at: e.finished || e.time > e.duration - 10 ? 0 : Math.round(e.time * 1000) }] : []; }).slice(0, 5),
  )),
  /** What the widget plays without the app, to go on with when the app opens. Null when that is nothing. */
  playsAlone: async () => (await media?.playsAlone()) ?? null,
  /** Play was pressed while the app was closed, or one of the last songs while it plays. `run` gets the key of the history entry to go on with. */
  onResume(run: (key: string) => void): () => void {
    const take = () => { const key = media?.takeResume(); if (key) run(key); };
    take();
    const sub = media?.addListener('resume', take);
    return () => sub?.remove();
  },
};
/** Shares a few lines as a picture, in the colours of the cover of the song `uri`. Null where that is not possible. */
export const shareAsPicture = media && (async (what: { lines: string[]; title: string; artist?: string; uri?: string; colour: string }) => {
  const cover = what.uri ? (await media!.tags(what.uri).catch(() => null))?.cover : '';
  media!.share(await media!.lyricsCard(what.lines, what.title, what.artist ?? '', cover ?? '', processColor(what.colour) as number), 'image/png');
});
export const fileName = async (uri: string): Promise<string | null> => (await media?.nameOf(uri).catch(() => null)) ?? null;

/** Creates a player outside React, for example one shared by several screens. Call `destroy()` when done. */
export function createPlayer(options?: PlayerOptions): Player {
  const player = new Player(new ExpoVideoEngine(), options);
  const report = (on: boolean) => player.setDeviceLowPower(on);
  Battery.isLowPowerModeEnabledAsync().then(report, () => {});
  try {
    const sub = Battery.addLowPowerModeListener(({ lowPowerMode }) => report(lowPowerMode));
    player.on('destroy', () => sub.remove());
  } catch { /* not offered on every platform */ }
  // The system may end the app at any time once it is in the background.
  const app = AppState.addEventListener('change', (state) => { if (state === 'active') player.reconnectNow(); else player.save(); });
  player.on('destroy', () => app.remove());
  if (media) nowPlaying(player);
  return player;
}

/** The moon of the widget: 15 minutes, 30, 60, and off again. The same as in Hearts.kt. */
const nextSleep = (now: number | 'end' | null) => {
  if (now === 'end') return null;
  // What is left of a timer that the app took over belongs to the step it came from.
  const steps = [15, 30, 60], from = !now || Number.isInteger(now) ? now ?? 0 : steps.find((n) => n > now) ?? now;
  return steps.find((n) => n > from) ?? null;
};
/** Tells the notification and the lock screen what plays, and follows their buttons. */
function nowPlaying(player: Player) {
  let last = '';
  const tell = () => {
    const { item, status } = player.getState(), { incognito } = player, { stays } = player.engine as ExpoVideoEngine;
    const casting = player.getState().cast.status === 'on';
    const shown = !item || status === 'idle' || status === 'error' || (!stays && !casting) ? null : {
      title: incognito ? player.labels.privateVideo : item.title ?? '', artist: incognito ? '' : item.subtitle ?? '',
      // A file has no poster, so a picture is taken out of it.
      artwork: incognito ? '' : item.poster ?? (/^https?:/.test(item.picture ?? '') ? item.picture! : ''), uri: incognito ? '' : item.picture || item.src,
      next: player.hasNext, previous: player.hasPrevious, step: stepOf(player.config, 1), stepBack: stepOf(player.config, -1),
      key: incognito ? '' : historyKey(item), liked: player.canFavourite ? player.getState().favourite : null,
      sleepAt: !player.config.controls.sleep ? null : player.getState().sleep === 'end' ? -1 : player.getState().sleepAt ?? 0,
    };
    const text = JSON.stringify(shown);
    if (text !== last) { last = text; media!.show(shown); }
  };
  let was = player.getState();
  const offs = [
    player.subscribe(() => {
      const s = player.getState();
      if (s.item !== was.item || s.status !== was.status || s.index !== was.index || s.playlist !== was.playlist || s.audioOnly !== was.audioOnly || s.favourite !== was.favourite || s.sleep !== was.sleep || s.sleepAt !== was.sleepAt || s.duration !== was.duration || s.cast !== was.cast) tell();
      was = s;
    }),
    player.on('configchange', tell),
  ];
  const sub = media!.addListener('command', ({ name }) => { if (name === 'next') player.next(); else if (name === 'previous') player.previous(); else if (name === 'sleep') player.setSleep(nextSleep(player.getState().sleep)); else player.toggleFavourite(); });
  player.on('destroy', () => { offs.forEach((off) => off()); sub.remove(); });
}

/** A player that lives as long as the component. Later option changes go through `player.configure()`. */
export function usePlayer(options?: PlayerOptions): Player {
  const [player, setPlayer] = useState(() => createPlayer(options));
  const alive = useRef(player);
  useEffect(() => {
    // Strict Mode and Fast Refresh run this clean-up without unmounting, which leaves a dead player behind.
    if (!alive.current) { alive.current = createPlayer(options); setPlayer(alive.current); }
    return () => { alive.current.destroy(); alive.current = null!; };
  }, []);
  return player;
}
export { isSound, MiniPlayer, type MiniPlayerProps } from './Mini';
export { useStillness } from './Cover';
