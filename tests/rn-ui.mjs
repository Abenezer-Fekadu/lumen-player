// Checks the React Native interface through its web build: node tests/rn-ui.mjs <export dir>
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { serve } from './server.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const here = fileURLToPath(new URL('.', import.meta.url));
const web = await serve({ '/media/': `${here}media`, '/': process.argv[2] });
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
page.setDefaultTimeout(8000);
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)); });
const shot = (n) => page.screenshot({ path: `${here}shots/rn-${n}.png` });
let ok = true;
try {
  await page.goto(web.url);
  await page.getByText('Play link').waitFor();
  await shot('home');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByLabel('Video link').fill(`${web.url}/media/clip.mp4`);
  await page.getByText('Play link').click();
  // expo-video's browser shim loses play() calls made before its view exists; the native players do not.
  await page.waitForFunction(() => document.querySelector('video')?.readyState >= 3);
  await page.evaluate(() => document.querySelector('video').play());
  await page.getByText(/0:0[1-9]/).first().waitFor();
  await shot('player');
  await page.getByLabel('Settings').click();
  await shot('menu');
  await page.getByText('Speed').click();
  await page.getByText('1.5×').click();
  await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.5);
  await page.touchscreen.tap(20, 60);
  await page.getByText('Battery saver').waitFor({ state: 'hidden' });
  await page.getByLabel('Lock controls').waitFor({ state: 'hidden', timeout: 5000 });
  await shot('idle');
  await page.touchscreen.tap(400, 150);
  await page.getByLabel('Pause').click();
  await page.waitForFunction(() => document.querySelector('video').paused);
  await page.getByLabel('Lock controls').click();
  await page.getByText('Unlock controls').click();
  await page.getByLabel('Close').click();
  await page.getByText('Recent links').waitFor();
  console.log('ok    React Native interface');
} catch (e) { ok = false; console.log('FAIL ', e.message); await shot('fail'); }
await browser.close();
web.close();
process.exit(ok ? 0 : 1);
