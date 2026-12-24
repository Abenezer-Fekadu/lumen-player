/** How the cover of a song is drawn, the same in every interface. */
export type Shape = 'square' | 'disc' | 'flower';

const PETALS = 8, NOTCH = 8, ROUND = 3.2;
// How far out the middle of a petal lies, and its tip.
const OUT = NOTCH * Math.cos(Math.PI / PETALS) - Math.sqrt(ROUND ** 2 - (NOTCH * Math.sin(Math.PI / PETALS)) ** 2), TIP = OUT + ROUND;
/** Eight round petals in a box of 100. */
export const flowerPath = (() => {
  const k = 50 / TIP, r = (ROUND * k).toFixed(2), at = (i: number) => { const a = (2 * Math.PI * i) / PETALS - Math.PI / 2; return `${(50 + NOTCH * k * Math.cos(a)).toFixed(2)} ${(50 + NOTCH * k * Math.sin(a)).toFixed(2)}`; };
  return `M${at(0)}${Array.from({ length: PETALS }, (_, i) => `A${r} ${r} 0 0 1 ${at(i + 1)}`).join('')}z`;
})();
/** The corners of the square, as a part of its side. */
export const coverCorner = 0.13;

/** Points along the edge of a shape of size 1 around its middle, each with the way out as an angle. */
export function coverEdge(shape: Shape, count: number): { x: number; y: number; angle: number }[] {
  if (shape !== 'square') return Array.from({ length: count }, (_, i) => {
    const a = (2 * Math.PI * i) / count, part = (2 * Math.PI) / PETALS, off = (a % part) - part / 2;
    const r = shape === 'disc' ? 0.5 : ((OUT * Math.cos(off) + Math.sqrt(ROUND ** 2 - (OUT * Math.sin(off)) ** 2)) / TIP) * 0.5;
    return { x: r * Math.sin(a), y: -r * Math.cos(a), angle: a };
  });
  const corner = coverCorner, side = 1 - 2 * corner, arc = (Math.PI / 2) * corner, around = 4 * (side + arc);
  return Array.from({ length: count }, (_, i) => {
    // Along the top from its middle, then the same again for each quarter turn.
    const at = ((i / count) * around + side / 2) % around, quarter = Math.floor(at / (side + arc)), along = at % (side + arc);
    let x: number, y: number, angle: number;
    if (along <= side) { x = along - side / 2; y = -0.5; angle = 0; } else { angle = (along - side) / corner; x = side / 2 + corner * Math.sin(angle); y = -side / 2 - corner * Math.cos(angle); }
    const turn = (quarter * Math.PI) / 2, c = Math.cos(turn), s = Math.sin(turn);
    return { x: x * c - y * s, y: x * s + y * c, angle: angle + turn };
  });
}

/** Six bands from low to high for where the sound itself cannot be watched: a calm movement. */
export const calmLevels = (t: number) => Array.from({ length: 6 }, (_, b) => 0.36 + 0.2 * Math.sin(t * (1.9 + b * 0.55) + b * 2) + 0.14 * Math.sin(t * (4.1 - b * 0.4) + b));
/** Low notes at four places of the way around, high ones between them. */
export function waveBand(part: number): number { const fold = (((part * 4) % 1) + 1) % 1; return (fold < 0.5 ? fold : 1 - fold) * 2; }
/**
 * How high the line at `part` (0 to 1) of the way around stands. Four crests chase each other along the edge, as high as
 * the notes there are loud, and all of them jump with the beat. The same in every quarter of the way.
 */
export function waveHeight(bands: readonly number[], part: number, t: number): number {
  const band = waveBand(part), at = band * (bands.length - 1), low = Math.floor(at), own = (bands[low] ?? 0) * (1 - at + low) + (bands[low + 1] ?? 0) * (at - low);
  const loud = Math.max(0.34, own * 0.55 + (bands[0] ?? 0) * 0.45), crest = (0.5 + 0.5 * Math.cos(2 * Math.PI * (part * 4 - t * 0.7))) ** 2;
  // Neighbours differ a little, or it would look like a wheel.
  return Math.min(1, 0.14 + loud * (0.16 + 0.92 * crest) * (0.9 + 0.16 * Math.sin(t * 7 + band * 26)));
}
/** The lines rise and lie down one after the other along the edge, over this many seconds. */
export const waveSweep = 0.8;

const moods: [RegExp, [string, string, string]][] = [
  [/jazz|blues|soul|swing/i, ['#2f4a8c', '#b9772f', '#5a2f63']], [/class|orchest|opera|piano/i, ['#7a5a34', '#4d3a63', '#a58a5a']],
  [/rock|metal|punk|grunge/i, ['#8a2f2a', '#3a3440', '#b5562f']], [/electro|techno|house|trance|dance|edm/i, ['#5a35b0', '#1f7fa8', '#a83a9a']],
  [/hip.?hop|rap|trap|drill/i, ['#a8562a', '#4b2f7a', '#7a2f4a']], [/pop|disco/i, ['#b0457f', '#4566b8', '#c77a5a']],
  [/reggae|afro|ethio|world|latin|salsa/i, ['#2f7a4a', '#b58a2a', '#8a3a2f']], [/folk|country|acoustic/i, ['#6a6a3a', '#94623a', '#3f5f55']],
  [/ambient|chill|lo.?fi|sleep|new age/i, ['#2a6a74', '#3f4a8a', '#5f7f8a']], [/gospel|worship|christian|spiritual|mezmur/i, ['#8a6a2f', '#3f5a94', '#a5794f']],
];
/** Colours that go with the kind of music, or else always the same ones for the same song. */
export function moodOf(genre: string, title: string): [string, string, string] {
  const known = moods.find(([kind]) => kind.test(genre))?.[1];
  if (known) return known;
  let n = 7;
  for (const x of title) n = (n * 31 + x.codePointAt(0)!) >>> 0;
  const hue = n % 360;
  return [`hsl(${hue},42%,38%)`, `hsl(${(hue + 28) % 360},46%,46%)`, `hsl(${(hue + 325) % 360},36%,30%)`];
}
