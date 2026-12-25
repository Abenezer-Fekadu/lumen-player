// Checks favourites and the year in music through the web build: node tests/rn-music.mjs <export dir>
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { serve } from './server.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const here = fileURLToPath(new URL('.', import.meta.url));
const web = await serve({ '/media/': `${here}media`, '/': process.argv[2] });
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
page.setDefaultTimeout(8000);
page.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); });
await page.route(/lrclib/, (r) => r.fulfill({ json: [] }));
const shot = (n) => page.screenshot({ path: `${here}shots/rn-${n}.png` });
const tab = (name) => page.getByRole('tab', { name }).click(), seen = (what) => what.filter({ visible: true }).first();
let ok = true;
try {
  await page.goto(web.url);
  await page.getByText('Trip to Axum.mp4').waitFor();
  const year = new Date().getFullYear(), song = (n, seconds, title, artist) => [n, seconds, title, artist, ''];
  await page.evaluate(([key, kept]) => localStorage.setItem(key, kept), [`lumen:plays:${year}`, JSON.stringify({
    since: new Date(year, 0, 5).getTime(), months: [4000, 9000, 0, 0, 2000, 0, 0, 0, 0, 0, 0, 0], hours: Array.from({ length: 24 }, (_, i) => (i === 20 ? 15000 : 0)),
    songs: { 'media:song0': song(31, 6600, 'Tizita', 'Mulatu'), 'media:song3': song(12, 3600, 'Blue Nile', 'Selam'), 'media:gone': song(4, 1200, 'Lost song', '') },
  })]);
  // Settings of the viewer must not switch the counting off.
  await page.evaluate(() => localStorage.setItem('lumen:custom', JSON.stringify({ remember: { position: false } })));
  await page.reload();
  await page.getByText('Trip to Axum.mp4').waitFor();
  // A heart from the menu of a file, and one from the player.
  await page.getByLabel('Details of Trip to Axum.mp4').click();
  await page.getByText('Add to favourites').click();
  await page.getByText('Music', { exact: true }).first().click();
  await page.getByText('Tizita').first().click();
  await page.getByLabel('Add to favourites').click();
  await page.getByLabel('Remove from favourites').waitFor();
  await page.waitForTimeout(600);
  await shot('heart');
  await page.getByLabel('Close').first().click();
  await tab('Playlists');
  await page.getByText('2 with a heart').waitFor();
  await page.waitForTimeout(400);
  await shot('playlists-favourites');
  await seen(page.getByText('Favourites', { exact: true })).click();
  await page.getByText('2 favourites').waitFor();
  await shot('favourites');
  await seen(page.getByLabel('Details of Trip to Axum.mp4')).click();
  await page.getByText('Remove from favourites').click();
  await page.getByText('1 favourite', { exact: true }).waitFor();
  // The song is still known as one: it opens on the screen for music, and goes on in a bar when that is left.
  const mini = page.getByTestId('mini'), big = page.getByText('Now playing', { exact: true });
  await seen(page.getByText('Tizita', { exact: true })).click();
  await page.getByLabel('Remove from favourites').waitFor();
  await page.keyboard.press('Escape');
  await mini.getByText('Tizita').waitFor();
  await tab('Network');
  await mini.getByText('Mulatu').waitFor();
  await shot('mini');
  await mini.getByLabel(/^Now playing/).click();
  await big.waitFor();
  if (await mini.count()) throw new Error('the bar stayed');
  await page.getByLabel('Close').first().click();
  // A film that is chosen shows itself, and ends when it is left.
  await tab('Videos');
  await seen(page.getByText('Videos', { exact: true })).click();
  await seen(page.getByText('Trip to Axum.mp4')).click();
  await mini.waitFor({ state: 'detached' });
  await page.keyboard.press('Escape');
  await seen(page.getByText('Trip to Axum.mp4')).waitFor();
  if (await mini.count()) throw new Error('a film went on in the bar');
  await seen(page.getByText('Music', { exact: true })).click();
  await seen(page.getByText('Tizita', { exact: true })).click();
  await page.keyboard.press('Escape');
  await mini.getByLabel('Close').click();
  await mini.waitFor({ state: 'detached' });
  await seen(page.getByText('Music', { exact: true })).waitFor();
  await tab('Playlists');
  await page.keyboard.press('Escape');
  await page.getByText('1 with a heart').waitFor();
  // The year.
  await tab('History');
  await page.getByText(`4 hours, 3 songs in ${year}`).click();
  await page.getByText(`of music in ${year}, mostly in the evening`).waitFor();
  await page.getByText('31 times', { exact: false }).waitFor();
  await page.getByText('February was your month: 3 hours.').waitFor();
  await page.waitForTimeout(400);
  await shot('year');
  await page.getByText(`Forget ${year}`).scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await shot('year-end');
  await page.keyboard.press('Escape');
  await page.getByText('Incognito mode').waitFor();
  await page.getByText('Your year in music').click();
  await page.getByText('Play my top songs').click();
  await page.waitForFunction(() => document.querySelector('video,audio')?.readyState >= 3);
  await page.getByText('1 / 2').waitFor(); // the one that is gone is left out
  await page.getByLabel('Close').first().click();
  await page.getByText(`Forget ${year}`).click();
  await page.getByText('Forget', { exact: true }).click();
  await page.getByText('Incognito mode').waitFor();
  if (await page.getByText('Your year in music').count()) throw new Error('the year was not forgotten');
  // What is heard now is counted.
  await tab('Videos');
  await seen(page.getByText('Tizita', { exact: true })).click();
  // This stand-in for a phone may hold the sound back at first.
  await page.waitForTimeout(1500);
  if (await page.evaluate(() => [...document.querySelectorAll('video,audio')].every((v) => v.paused))) { await seen(page.getByLabel('Pause')).click(); await seen(page.getByLabel('Play', { exact: true })).click(); }
  await page.waitForFunction(() => [...document.querySelectorAll('video,audio')].some((v) => v.currentTime > 2.5));
  await page.getByLabel('Close').first().click();
  await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.months.some((s) => s >= 2), `lumen:plays:${year}`);
  console.log('ok    favourites and the year in music');
} catch (e) { ok = false; console.log('FAIL ', e.message, e.stack?.match(/rn-music\.mjs:\d+/)?.[0] ?? ''); await shot('fail-music'); }
await browser.close();
web.close();
process.exit(ok ? 0 : 1);
