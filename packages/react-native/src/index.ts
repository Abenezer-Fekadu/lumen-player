import { Player, type PlayerOptions } from '@lumen-player/core';
import * as Battery from 'expo-battery';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { ExpoVideoEngine } from './engine';

export * from '@lumen-player/core';
export { ExpoVideoEngine } from './engine';
export { VideoPlayer, usePlayerState, type VideoPlayerProps } from './VideoPlayer';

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
  return player;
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
