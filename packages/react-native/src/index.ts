import { Player, stepOf, type PlayerOptions } from '@lumen-player/core';
import * as Battery from 'expo-battery';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { ExpoVideoEngine } from './engine';
import type { MediaFacts } from '@lumen-player/core';
import { media } from './media';
export { setTone } from './media';
/** What a file on the phone says about itself; `factTexts` puts it into words. Nothing where that is not possible. */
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

/** Tells the notification and the lock screen what plays, and follows their buttons. */
function nowPlaying(player: Player) {
  let last = '';
  const tell = () => {
    const { item, status } = player.getState(), { incognito } = player.config, { stays } = player.engine as ExpoVideoEngine;
    const casting = player.getState().cast.status === 'on';
    const shown = !item || status === 'idle' || status === 'error' || (!stays && !casting) ? null : {
      title: incognito ? player.labels.privateVideo : item.title ?? '', artist: incognito ? '' : item.subtitle ?? '',
      // A file has no poster, so a picture is taken out of it.
      artwork: incognito ? '' : item.poster ?? (/^https?:/.test(item.picture ?? '') ? item.picture! : ''), uri: incognito ? '' : item.picture || item.src,
      next: player.hasNext, previous: player.hasPrevious, step: stepOf(player.config, 1), stepBack: stepOf(player.config, -1),
    };
    const text = JSON.stringify(shown);
    if (text !== last) { last = text; media!.show(shown); }
  };
  let was = player.getState();
  const offs = [
    player.subscribe(() => {
      const s = player.getState();
      if (s.item !== was.item || s.status !== was.status || s.index !== was.index || s.playlist !== was.playlist || s.audioOnly !== was.audioOnly || s.duration !== was.duration || s.cast !== was.cast) tell();
      was = s;
    }),
    player.on('configchange', tell),
  ];
  const sub = media!.addListener('command', ({ name }) => { if (name === 'next') player.next(); else player.previous(); });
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
export { useStillness } from './Cover';
