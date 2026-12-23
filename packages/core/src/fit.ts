import type { IconName } from './icons';
import type { Fit } from './types';

/** Ways to put the picture on the screen, in the order the button goes through them. */
export const fits: Fit[] = ['contain', 'cover', 'fill', '16:9', '4:3', '21:9', 'original'];
export const nextFit = (fit: Fit): Fit => fits[(fits.indexOf(fit) + 1) % fits.length];
/** The button shows what is chosen now. Shapes such as 16:9 are drawn as an empty frame with `fitBadge` inside. */
export const fitIcon = (fit: Fit): IconName => (({ contain: 'fitContain', cover: 'fitCover', fill: 'fitFill', original: 'fitOriginal' } as Partial<Record<Fit, IconName>>)[fit] ?? 'fitFrame');
export const fitBadge = (fit: Fit): string | undefined => (fit.includes(':') ? fit : undefined);

export interface Size { width: number; height: number }
/** How to draw the picture: how it fills its box, and the size of that box when it is not the whole player. */
export function fitBox(fit: Fit, player: Size, video: Size, density = 1): { mode: 'contain' | 'cover' | 'fill'; size: Size | null } {
  if (fit === 'contain' || fit === 'cover' || fit === 'fill') return { mode: fit, size: null };
  if (!(player.width > 0) || !(player.height > 0)) return { mode: 'contain', size: null };
  if (fit === 'original') {
    if (!(video.width > 0) || !(video.height > 0)) return { mode: 'contain', size: null };
    const width = video.width / density, height = video.height / density;
    // Larger than the player would only cut it off.
    return width > player.width || height > player.height ? { mode: 'contain', size: null } : { mode: 'contain', size: { width, height } };
  }
  const [w, h] = fit.split(':').map(Number), ratio = w / h, wide = player.width / player.height > ratio;
  return { mode: 'fill', size: wide ? { width: player.height * ratio, height: player.height } : { width: player.width, height: player.width / ratio } };
}
