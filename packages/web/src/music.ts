import { calmLevels, coverEdge, flowerPath, icons, moodOf, waveBand, waveHeight, type Player, type Shape } from '@lumen-player/core';

const BARS = 72;
const make = (cls: string, tag = 'div') => { const e = document.createElement(tag); e.className = cls; return e; };

/** Sound without a picture: the cover as a record, a rounded square or a flower, over its own colours. */
export function mountMusic(player: Player, root: HTMLElement) {
  const { audio } = player.config, shape: Shape = audio.cover;
  const box = make('music'), light = make('mood'), stage = make('stage'), turn = make(`turn ${shape}`), face = make('face'), waves = make('waves', 'canvas') as HTMLCanvasElement, words = make('song');
  box.hidden = true;
  const name = make('songname'), by = make('songby');
  words.append(name, by);
  if (shape === 'flower') face.style.clipPath = 'url(#lp-flower)';
  // A clip in parts of the box, so that the flower grows with it.
  const defs = document.createElement('span');
  defs.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><clipPath id="lp-flower" clipPathUnits="objectBoundingBox"><path transform="scale(.01)" d="${flowerPath}"/></clipPath></svg>`;
  face.innerHTML = `<div class="label"><div class="print"></div></div><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons.audio}"/></svg>`;
  turn.append(waves, face);
  stage.append(turn);
  box.append(defs, light, stage, words);

  const calm = matchMedia('(prefers-reduced-motion: reduce)'), edge = coverEdge(shape, BARS), pen = audio.waves ? waves.getContext('2d') : null;
  let on = false, up = 0, frame = 0, last = 0, clock = 0, colour = '#fff';
  const draw = (now: number) => {
    frame = 0;
    if (now - last >= 40) { // 25 pictures a second are plenty
      const step = last ? Math.min(0.1, (now - last) / 1000) : 0.04;
      last = now;
      clock += step;
      up = Math.max(0, Math.min(1, up + (on ? step : -step) / 0.6));
      const size = Math.round(waves.clientWidth * Math.min(2, devicePixelRatio));
      if (pen && size) {
        if (waves.width !== size) waves.width = waves.height = size; else pen.clearRect(0, 0, size, size);
        // The lines have a rim of their own around the cover.
        const side = size / 1.2, reach = size * 0.08, bands = calmLevels(clock);
        pen.lineCap = 'round';
        pen.strokeStyle = colour;
        pen.lineWidth = Math.max(2, side * 0.011);
        pen.beginPath();
        edge.forEach(({ x, y, angle }, i) => {
          const h = waveHeight(bands, waveBand((i + 0.5) / BARS), clock) * up * reach, px = size / 2 + x * side, py = size / 2 + y * side;
          if (h > 0.5) { pen.moveTo(px, py); pen.lineTo(px + Math.sin(angle) * h, py - Math.cos(angle) * h); }
        });
        pen.stroke();
      }
    }
    if (on || up > 0) frame = requestAnimationFrame(draw); else last = 0;
  };
  const follow = () => {
    const s = player.getState();
    on = !box.hidden && s.wantsPlay && !s.waiting && !s.ended && !s.powerSave && !calm.matches;
    root.classList.toggle('sounding', on);
    if (pen && on && !frame) { colour = getComputedStyle(root).color; frame = requestAnimationFrame(draw); }
  };
  const offs = [
    player.select((s) => [s.item, s.status, s.videoWidth], () => {
      const { item, status, videoWidth } = player.getState();
      const sound = !!item && status !== 'error' && videoWidth === 0 && (!!item.sound || status === 'ready' || /\.(mp3|m4a|aac|flac|og[ga]|opus|wav)([?#]|$)/i.test(item.src));
      box.hidden = !sound;
      root.classList.toggle('sound', sound);
      player.hold('music', sound);
      if (!sound) return follow();
      const art = item.poster ?? item.picture, [a, b, c] = moodOf('', item.title ?? ''), picture = art ? `url(${JSON.stringify(art)})` : '';
      const glow = `radial-gradient(circle at 30% 28%,${a},transparent 60%),radial-gradient(circle at 74% 62%,${b},transparent 55%),radial-gradient(circle at 30% 80%,${c},transparent 50%)`;
      // Not a cover made for it but a moment of a video, which may be dark, dull or have black bars.
      const still = !!art && !item.poster;
      light.style.backgroundImage = still ? `${glow},${picture}` : picture || glow;
      light.classList.toggle('art', !!art);
      light.classList.toggle('still', still);
      face.style.setProperty('--art', picture || 'none');
      face.style.setProperty('--mood', a);
      face.style.setProperty('--mood2', b);
      face.style.setProperty('--mood3', c);
      face.classList.toggle('bare', !art);
      face.classList.toggle('still', still);
      name.textContent = item.title ?? '';
      by.textContent = item.subtitle ?? '';
      follow();
    }),
    player.select((s) => [s.wantsPlay, s.waiting, s.ended, s.powerSave], follow),
  ];
  return { box, stop() { offs.forEach((f) => f()); cancelAnimationFrame(frame); player.hold('music', false); root.classList.remove('sound', 'sounding'); } };
}
