// Draws the app icon in every size the apps need: node tools/make-icons.mjs
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const night = '<rect width="512" height="512" fill="#000"/>';
// The ring is a brush stroke: thin where the video began, full where it is now.
const R = 158, at = (deg, r) => [256 + r * Math.sin((deg * Math.PI) / 180), 256 - r * Math.cos((deg * Math.PI) / 180)].map((n) => n.toFixed(1)).join(' ');
const END = 278, steps = Array.from({ length: 70 }, (_, i) => i / 69), wide = (t) => 3 + 16 * t ** 0.7;
const stroke = `M${steps.map((t) => at(t * END, R + wide(t))).join('L')}L${[...steps].reverse().map((t) => at(t * END, R - wide(t))).join('L')}z`;
const [kx, ky] = at(END, R).split(' ');
const mark = `
  <circle cx="256" cy="256" r="${R}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="6"/>
  <path d="${stroke}" fill="#fff"/>
  <circle cx="${kx}" cy="${ky}" r="28" fill="#fff"/>
  <path d="M214 186C207 232 207 280 214 326C216 339 229 344 240 337C274 318 308 296 342 270C352 262 352 250 342 242C308 216 274 194 240 175C229 168 216 173 214 186z" fill="#fff"/>`;
const svg = (body, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"${extra}>${body}</svg>`;
// Android crops a third off its layers, in a shape of the phone's choosing.
const layer = (body) => svg(`<g transform="translate(256 256) scale(.78) translate(-256 -256)">${body}</g>`);
const round = svg(`<clipPath id="tile"><rect width="512" height="512" rx="116"/></clipPath><g clip-path="url(#tile)">${night}${mark}</g>`);

writeFileSync('apps/web/public/icon.svg', round);
const browser = await chromium.launch(), page = await browser.newPage();
const png = async (path, size, art) => {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${art}`);
  await page.screenshot({ path, omitBackground: true });
};
await png('apps/mobile/assets/icon.png', 1024, svg(night + mark));
await png('apps/mobile/assets/icon-foreground.png', 1024, layer(mark));
const res = 'packages/flutter/example/android/app/src/main/res';
for (const [name, size] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
  mkdirSync(`${res}/mipmap-${name}`, { recursive: true });
  await png(`${res}/mipmap-${name}/ic_launcher.png`, size, round);
}
const ios = 'packages/flutter/example/ios/Runner/Assets.xcassets/AppIcon.appiconset';
for (const file of readdirSync(ios)) {
  const m = /Icon-App-([\d.]+)x[\d.]+@(\d)x\.png/.exec(file);
  if (m) await png(`${ios}/${file}`, Math.round(m[1] * m[2]), svg(night + mark));
}
await browser.close();
