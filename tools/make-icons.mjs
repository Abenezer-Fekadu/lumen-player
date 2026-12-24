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
const inked = (ink, faint = '.35') => `
  <circle cx="256" cy="256" r="${R}" fill="none" stroke="${ink}" stroke-opacity="${faint}" stroke-width="6"/>
  <path d="${stroke}" fill="${ink}"/>
  <circle cx="${kx}" cy="${ky}" r="28" fill="${ink}"/>
  <path d="M214 186C207 232 207 280 214 326C216 339 229 344 240 337C274 318 308 296 342 270C352 262 352 250 342 242C308 216 274 194 240 175C229 168 216 173 214 186z" fill="${ink}"/>`;
const mark = inked('#fff');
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
// The other looks to choose from in the settings of the app: metal, northern lights and porcelain.
const looks = {
  gold: {
    defs: `<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".3" stop-color="#e9bd5c"/><stop offset=".52" stop-color="#a8752a"/><stop offset=".72" stop-color="#f4d58a"/><stop offset="1" stop-color="#b98432"/></linearGradient>
      <radialGradient id="satin" cx=".32" cy=".22" r=".95"><stop offset="0" stop-color="#37322a"/><stop offset=".55" stop-color="#15130f"/><stop offset="1" stop-color="#050504"/></radialGradient>`,
    back: '<rect width="512" height="512" fill="url(#satin)"/>', front: inked('url(#gold)', '.45'),
  },
  aurora: {
    defs: `<linearGradient id="night" x1="0" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#2a1a6b"/><stop offset=".55" stop-color="#143a72"/><stop offset="1" stop-color="#06222f"/></linearGradient>
      <linearGradient id="glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#c9f7ee"/></linearGradient><filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="38"/></filter>`,
    back: `<rect width="512" height="512" fill="url(#night)"/><g filter="url(#soft)"><path d="M-60 360C80 210 190 330 300 190S480 70 600 40v90C470 180 420 260 330 320S90 340-60 470z" fill="#2ee6b8" opacity=".75"/><path d="M-40 200C90 90 210 190 330 80S520-30 600-40v70C470 60 400 160 300 200S80 190-40 290z" fill="#a45bff" opacity=".7"/><circle cx="430" cy="430" r="90" fill="#ff5fa8" opacity=".4"/></g>`,
    front: inked('url(#glass)', '.4'),
  },
  pearl: {
    defs: `<linearGradient id="pearl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#f3eee9"/><stop offset=".75" stop-color="#e6e4f0"/><stop offset="1" stop-color="#f6e6dd"/></linearGradient>
      <linearGradient id="ink" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b3f4d"/><stop offset="1" stop-color="#101218"/></linearGradient>`,
    back: '<rect width="512" height="512" fill="url(#pearl)"/>',
    front: `<g transform="translate(0 7)" opacity=".16">${inked('#5a4a63', '.2')}</g>${inked('url(#ink)', '.22')}`,
  },
};
const drawn = (look, body) => svg(`<defs>${look.defs}</defs>${body}`);
mkdirSync('apps/mobile/assets/icons', { recursive: true });
await png('apps/mobile/assets/icons/black.png', 256, round);
for (const [name, look] of Object.entries(looks)) {
  const at = `apps/mobile/assets/icons/${name}`;
  await png(`${at}.png`, 256, drawn(look, `<clipPath id="tile"><rect width="512" height="512" rx="116"/></clipPath><g clip-path="url(#tile)">${look.back}${look.front}</g>`));
  await png(`${at}-back.png`, 432, drawn(look, look.back));
  await png(`${at}-front.png`, 432, drawn(look, `<g transform="translate(256 256) scale(.78) translate(-256 -256)">${look.front}</g>`));
}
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
