// Drives the built web app in Chromium against real generated streams.
import { createRequire } from 'node:module';
import { mkdirSync, copyFileSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { serve } from './server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = fileURLToPath(new URL('.', import.meta.url));
const media = `${here}media`, shots = `${here}shots`, dist = `${here}../apps/web/dist`, embed = `${here}../packages/web/dist`;
mkdirSync(shots, { recursive: true });
const web = await serve({ '/media/': media, '/embed/': embed, '/': dist });
const other = await serve({ '/': media });
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
let failed = 0;
const only = process.argv[2]?.startsWith('shard=') ? undefined : process.argv[2];
/** `shard=1/3` runs every third test, for running parts side by side. */
const [part, parts] = /^shard=(\d)\/(\d)$/.exec(process.argv[2] ?? '')?.slice(1).map(Number) ?? [1, 1];

const queue = [];
const test = (name, fn, options) => { if (!only || name.includes(only)) queue.push([name, fn, options]); };
const within = (ms, job) => Promise.race([job, new Promise((_, no) => setTimeout(() => no(new Error(`took over ${ms / 1000}s`)), ms).unref())]);

async function run(name, fn, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, ...options });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  try {
    await page.goto(`${web.url}/`);
    await within(40000, fn(page, tools(page)));
    assert.deepEqual(problems, []);
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${String(e.stack).split('\n').slice(0, 30).join('\n      ')}\n      ${problems.join('\n      ')}`);
    await page.screenshot({ path: `${shots}/fail-${name.replace(/\W+/g, '-')}.png` }).catch(() => {});
  } finally { await context.close(); }
}
const tools = (page) => ({
  state: () => page.evaluate(() => { const { customControls, ...s } = document.querySelector('lumen-player').player.getState(); return JSON.parse(JSON.stringify(s)); }),
  do: (fn, arg) => page.evaluate(`(${fn})(document.querySelector('lumen-player').player, ${JSON.stringify(arg ?? null)})`),
  until: (fn, arg) => page.waitForFunction(`(${fn})(document.querySelector('lumen-player').player.getState(), ${JSON.stringify(arg ?? null)})`, null, { timeout: 15000 }),
  link: async (path, base = web.url) => { await page.fill('#link', base + path); await page.click('#open button'); },
  shot: (name) => page.screenshot({ path: `${shots}/${name}.png` }),
});
const playing = (s) => !s.paused && s.currentTime > 0.3;

test('start screen', async (page, t) => {
  await t.shot('start');
  await page.fill('#link', 'nonsense');
  await page.click('#open button');
  assert.match(await page.textContent('#problem'), /http/);
});

test('mp4 link: play, seek, pause, resume after reload', async (page, t) => {
  await t.link('/media/clip.mp4');
  await t.until(playing);
  await t.do((p) => p.seek(20));
  await t.until((s) => s.currentTime > 20.3 && !s.waiting);
  await page.keyboard.press('k');
  await t.until((s) => s.paused);
  await page.reload();
  await t.link('/media/clip.mp4');
  await t.until((s) => !s.paused && s.currentTime >= 20 && s.currentTime < 25);
});

test('music: covers, waves, rest, shuffle', async (page, t) => {
  await t.do((p) => p.load([1, 2, 3].map((n) => ({ src: `/media/Someone%20-%20Hello.mp3?${n}`, title: `Song ${n}`, subtitle: 'Someone', ...(n === 2 && { poster: '/media/thumb3.jpg' }) })), { autoplay: true }));
  await t.until(playing);
  const at = (what) => page.locator(what).evaluate((e) => getComputedStyle(e).transform);
  const look = async (name) => { await page.getByRole('radio', { name, exact: true }).click(); };
  assert.deepEqual(await Promise.all(['Save this picture', 'Sleep timer', 'Shuffle', 'Repeat'].map((x) => page.getByLabel(x, { exact: true }).isVisible())), [false, false, true, true]);
  await look('Disc');
  await page.waitForTimeout(900);
  await t.shot('music-disc');
  const first = await at('.turn');
  await page.waitForTimeout(300);
  assert.notEqual(await at('.turn'), first);
  await t.do((p) => p.goTo(1));
  await t.until(playing);
  await look('Flower');
  await page.waitForTimeout(900);
  await t.shot('music-flower');
  await t.do((p) => p.pause());
  await page.waitForTimeout(1000);
  const drawn = () => page.locator('.waves').evaluate((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((x) => x));
  const rest = await at('.turn');
  await page.waitForTimeout(300);
  assert.deepEqual([await at('.turn'), await drawn()], [rest, false]);
  await t.do((p) => p.play());
  await page.getByLabel('Shuffle').click();
  let s = await t.state();
  assert.deepEqual([s.index, s.item.title, s.shuffled, s.playlist.length], [0, 'Song 2', true, 3]);
  await t.do((p) => p.next());
  assert.equal((await t.state()).shuffled, true);
  await t.do((p) => p.previous());
  await page.getByLabel('Shuffle').click();
  s = await t.state();
  assert.deepEqual([s.index, s.playlist.map((x) => x.title)], [1, ['Song 1', 'Song 2', 'Song 3']]);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByText('Sound waves', { exact: true }).waitFor();
  await t.shot('music-menu');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await t.shot('music-phone');
  await t.do((p) => p.load('/media/clip.mp4', { autoplay: true }));
  await t.until(playing);
  assert.equal(await page.locator('.music').isVisible(), false);
});

test('hls: qualities, audio, subtitles', async (page, t) => {
  await t.link('/media/hls/main.m3u8');
  await t.until(playing);
  let s = await t.state();
  assert.deepEqual(s.qualities.map((q) => q.height), [1080, 720, 360]);
  assert.deepEqual(s.audioTracks.map((a) => a.label), ['English', 'French']);
  assert.deepEqual(s.textTracks.map((a) => a.label), ['English']);
  await t.do((p) => p.setTextTrack('eng:0'));
  await t.until((s) => s.cues[0] === 'Stream subtitle');
  await t.do((p) => p.setQuality(p.getState().qualities[2].id));
  await t.until((s) => s.activeHeight === 360);
  await t.do((p) => p.setAudioTrack('1'));
  await t.until((s) => s.audioTrackId === '1' && !s.waiting && !s.paused);
  await page.mouse.move(600, 300);
  await page.locator('lumen-player').locator('button[aria-label="Settings"]').click();
  await page.waitForTimeout(300);
  await t.shot('hls-menu');
  await page.locator('lumen-player').getByText('Quality').click();
  await page.locator('lumen-player').getByText('720p').click();
  await t.until((s) => s.activeHeight === 720);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('lumen-player').locator('.menu').isVisible(), false);
});

test('battery saver caps automatic quality', async (page, t) => {
  await t.do((p) => p.configure({ power: { saver: 'on', saverMaxHeight: 480 } }));
  const own = await serve({ '/media/': media });
  await t.link('/media/hls/main.m3u8', own.url);
  await t.until((s) => s.currentTime > 6);
  own.close();
  assert.equal((await t.state()).activeHeight, 360);
  assert.equal(own.log.filter((r) => /\/[01]_\d+\.m4s/.test(r.path)).length, 0, 'fetched a rendition above the cap');
});

test('small player does not fetch oversized video', async (page, t) => {
  await t.link('/media/hls/main.m3u8');
  await t.until((s) => s.currentTime > 6);
  assert.ok((await t.state()).activeHeight <= 360, `played ${(await t.state()).activeHeight}p`);
}, { viewport: { width: 480, height: 320 } });

test('dash: qualities and audio', async (page, t) => {
  await t.link('/media/dash/main.mpd');
  await t.until(playing);
  const s = await t.state();
  assert.deepEqual(s.qualities.map((q) => q.height), [1080, 360]);
  await t.do((p) => p.setQuality(p.getState().qualities[1].id));
  await t.until((s) => s.activeHeight === 360);
  await t.do((p) => p.setQuality(p.getState().qualities[0].id));
  await t.until((s) => s.activeHeight === 1080);
});

test('custom headers reach hls and dash requests', async (page, t) => {
  for (const src of ['/media/hls/main.m3u8', '/media/dash/main.mpd']) {
    const requests = [];
    page.on('request', (r) => requests.push(r));
    await t.do((p, src) => p.load({ src, headers: { 'x-token': 'abc' } }), src);
    await t.until(playing);
    const media = requests.filter((r) => /\.(m3u8|mpd|m4s|mp4)$/.test(r.url())).map((r) => ({ headers: r.headers() }));
    page.removeAllListeners('request');
    assert.ok(media.length > 2 && media.every((r) => r.headers['x-token'] === 'abc'), `missing header for ${src}`);
  }
});

test('local file with a subtitle file', async (page, t) => {
  await page.setInputFiles('#files', [`${media}/clip.mp4`, `${media}/clip.en.srt`]);
  await t.until((s) => !s.paused && s.cues[0] === 'Local subtitle');
  const s = await t.state();
  assert.deepEqual([s.item.title, s.textTracks[0].language], ['clip', 'en']);
});

test('two subtitles at once', async (page, t) => {
  const lp = page.locator('lumen-player'), line = (text) => `1\n00:00:00,000 --> 00:00:39,000\n${text}\n`;
  await t.do((p, tracks) => p.load({ src: '/media/clip.mp4', title: 'Lalibela', textTracks: tracks }, { autoplay: true }),
    [{ label: 'አማርኛ', language: 'am', default: true, content: line('ከተማው ከተራራው በታች ነው።') }, { label: 'English', language: 'en', content: line('The town lies below the mountain.') }]);
  await t.until((s) => s.cues.length === 1 && s.currentTime > 0.2);
  await t.do((p) => { p.pause(); p.poke(); });
  await lp.locator('button[aria-label="Subtitles"]').click();
  await lp.getByText('Second subtitles').click();
  await lp.getByText('English', { exact: true }).click();
  await t.until((s) => s.secondCues[0] === 'The town lies below the mountain.');
  await lp.getByText('Delay').waitFor();
  await t.shot('second-subtitles-menu');
  await page.keyboard.press('Escape');
  assert.equal(await lp.locator('.cues .second').evaluate((e) => getComputedStyle(e).color), 'rgb(255, 224, 102)');
  await t.shot('second-subtitles');
});

test('repeat a part', async (page, t) => {
  const lp = page.locator('lumen-player');
  await t.link('/media/clip.mp4');
  await t.until(playing);
  await t.do((p) => p.seek(10));
  await lp.locator('button[aria-label="Settings"]').click();
  await lp.getByText('Repeat a part').click();
  await t.shot('part-menu');
  await lp.getByText('Start here').click();
  await lp.locator('.part-note').getByText(/From 0:1/).waitFor();
  await page.waitForTimeout(900);
  await lp.locator('.part-note').getByText('End here').click();
  await lp.locator('.part-note').getByText(/0:1\d – 0:1\d/).waitFor();
  const { part } = await t.state(), seen = [];
  for (let i = 0; i < 25; i++) { seen.push(await t.do(() => document.querySelector('lumen-player').shadowRoot.querySelector('video').currentTime)); await page.waitForTimeout(100); }
  assert.ok(seen.every((x) => x > part.start - 0.3 && x < part.end + 0.3), `left the part ${JSON.stringify(part)}: ${seen}`);
  assert.ok(seen.some((x, i) => i && x < seen[i - 1]), 'never went back');
  await t.do((p) => { p.setPartRate(0.5); p.poke(); });
  await t.shot('part');
  await lp.getByLabel('Stop repeating').click();
  await t.until((s, end) => s.part === null && s.currentTime > end + 0.3, part.end);
});

test('error screen, then recovery', async (page, t) => {
  await t.link('/media/broken.mp4');
  await t.until((s) => s.error?.code === 'unsupported');
  await t.shot('error');
  await t.do((p) => p.load('/media/missing.m3u8'));
  await t.until((s) => s.error?.code === 'network');
  await t.do((p) => p.load('/media/missing.mp4'));
  await t.until((s) => s.error?.code === 'network');
  await t.do((p) => p.load('/media/clip.webm'));
  await t.until(playing);
});

test('playlist, chapters, previews, markers', async (page, t) => {
  await t.do((p) => p.load([
    { src: '/media/clip.mp4', title: 'The Long Way North', subtitle: 'Episode 1', thumbnails: '/media/thumbs.vtt',
      chapters: [{ start: 0, title: 'Opening' }, { start: 12, title: 'The harbour' }, { start: 27, title: 'Storm' }],
      markers: [{ kind: 'intro', start: 1, end: 10 }, { kind: 'credits', start: 30, end: 40 }] },
    { src: '/media/clip.webm', title: 'Second' }]));
  const lp = page.locator('lumen-player');
  await t.until((s) => s.marker?.kind === 'intro');
  const box = await lp.locator('.seek').boundingBox();
  await page.mouse.move(box.x + box.width * 0.45, box.y + 12);
  await page.waitForTimeout(400);
  assert.match(await lp.locator('.tip b').textContent(), /The harbour · 0:1/);
  await t.shot('player');
  await lp.getByText('Skip intro').click();
  await t.until((s) => s.currentTime >= 10);
  await page.mouse.move(box.x + box.width * 0.2, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + 12, { steps: 4 });
  await page.mouse.up();
  await t.until((s) => s.marker?.kind === 'credits');
  await lp.getByText('Next episode').click();
  await t.until((s) => s.index === 1 && !s.paused);
});

test('no page work while controls are hidden', async (page, t) => {
  await t.link('/media/clip.mp4');
  await t.until((s) => !s.controlsVisible);
  await page.waitForTimeout(600);
  const changes = await page.evaluate(() => new Promise((ok) => {
    const root = document.querySelector('lumen-player').shadowRoot;
    let n = 0;
    const o = new MutationObserver((m) => { n += m.length; });
    o.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    setTimeout(() => ok(n), 3000);
  }));
  assert.equal(changes, 0);
  await t.shot('idle');
  await page.mouse.move(400, 300);
  await page.mouse.move(420, 300);
  await t.until((s) => s.controlsVisible);
});

test('keyboard', async (page, t) => {
  await t.link('/media/clip.mp4');
  await t.until(playing);
  await page.locator('lumen-player').locator('.surface').click();
  await t.until((s) => s.paused);
  await page.keyboard.press('5');
  await t.until((s) => Math.abs(s.currentTime - 20) < 0.1);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('m');
  await page.keyboard.press('Shift+>');
  const s = await t.state();
  assert.ok(Math.abs(s.currentTime - 30) < 0.1);
  assert.deepEqual([s.muted, s.rate], [true, 1.25]);
  await page.keyboard.press('f');
  await t.until((s) => s.fullscreen);
  await page.keyboard.press('f');
  await t.until((s) => !s.fullscreen);
});

test('customise panel changes the player live', async (page, t) => {
  await t.link('/media/clip.mp4');
  await t.until(playing);
  await page.mouse.move(500, 300);
  await page.locator('lumen-player').locator('button[aria-label="App settings"]').click();
  const open = (name) => page.locator('#custom summary', { hasText: name }).click();
  await open('Appearance');
  await page.getByLabel('Accent').fill('#6fd3ff');
  await open('Top, bottom or hidden');
  await page.getByRole('checkbox', { name: 'Volume', exact: true }).uncheck();
  await open('Skipping, resuming');
  await page.getByLabel('Skip forward by').selectOption({ label: '30 seconds' });
  await page.waitForTimeout(3500);
  assert.ok((await t.state()).controlsVisible, 'controls hid while being customised');
  await t.shot('customise');
  assert.deepEqual(JSON.parse(await page.textContent('#config')), { theme: { accent: '#6fd3ff' }, controls: { volume: false }, seekStep: 30 });
  assert.equal(await page.locator('lumen-player').locator('.vol').count(), 0);
  assert.ok(!(await t.state()).paused, 'changing the look interrupted playback');
});

test('phone: tap, double-tap, sheet', async (page, t) => {
  await t.link('/media/hls/main.m3u8');
  await t.until(playing);
  await page.waitForTimeout(300);
  await t.shot('phone-landscape');
  await t.until((s) => !s.controlsVisible);
  await page.touchscreen.tap(760, 150);
  await t.until((s) => s.controlsVisible);
  const from = (await t.state()).currentTime;
  await page.waitForTimeout(400);
  await page.touchscreen.tap(760, 150);
  await page.touchscreen.tap(760, 150);
  await t.until((s, from) => s.currentTime >= from + 10, from);
}, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

test('phone portrait inline', async (page, t) => {
  await t.shot('phone-start');
  await page.evaluate(() => { document.querySelector('#stage').style.cssText = 'flex:none;width:100%;height:220px'; });
  await t.do((p) => p.load({ src: '/media/hls/main.m3u8', title: 'The Long Way North' }));
  await t.until(playing);
  await page.waitForTimeout(300);
  await t.shot('phone-inline');
}, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

/** Drags a finger, which is not the same as a mouse. */
async function drag(page, x, from, to) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x, y }] });
  await send('touchStart', from);
  for (let i = 1; i <= 10; i++) { await send('touchMove', from + ((to - from) * i) / 10); await page.waitForTimeout(16); }
  return () => send('touchEnd');
}
const phone = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true };

test('swipe for brightness and volume', async (page, t) => {
  await t.link('/media/clip.mp4');
  await t.until((s) => s.started && !s.controlsVisible);
  const lp = page.locator('lumen-player');
  let lift = await drag(page, 200, 120, 300);
  assert.equal(await lp.locator('.rail.left').evaluate((e) => getComputedStyle(e).visibility), 'visible');
  await t.shot('swipe-brightness');
  await lift();
  let s = await t.state();
  assert.ok(s.brightness > 0.2 && s.brightness < 0.6, `brightness ${s.brightness}`);
  assert.ok(Number(await lp.locator('.shade').evaluate((e) => e.style.opacity)) > 0.3);
  assert.equal(s.controlsVisible, false, 'a swipe should not count as a tap');
  await (await drag(page, 650, 120, 250))();
  s = await t.state();
  assert.ok(s.volume < 0.8 && s.volume > 0.3, `volume ${s.volume}`);
  await (await drag(page, 200, 300, 60))();
  assert.equal((await t.state()).brightness, 1);
  assert.equal(await lp.locator('.shade').isVisible(), false);
}, phone);

test('swipes in a small player are left to the page', async (page, t) => {
  await page.evaluate(() => { document.querySelector('#stage').style.cssText = 'flex:none;width:100%;height:220px'; });
  await t.do((p) => p.load('/media/clip.mp4'));
  await t.until(playing);
  await (await drag(page, 80, 60, 180))();
  assert.equal((await t.state()).brightness, 1);
}, { ...phone, viewport: { width: 390, height: 844 } });

test('buttons at the bottom, sliders at the sides', async (page, t) => {
  await t.link('/media/clip.mp4');
  await t.until(playing);
  const lp = page.locator('lumen-player');
  await page.mouse.move(600, 300);
  assert.equal(await lp.locator('.bar .step').count(), 2);
  await lp.locator('.bar button[aria-label="Forward 10 seconds"]').click();
  await t.until((s) => s.currentTime >= 10);
  const left = await lp.locator('.rail.left .groove').boundingBox(), right = await lp.locator('.rail.right .groove').boundingBox();
  assert.ok(left.x < 100 && right.x > 1180);
  await page.mouse.click(left.x + 2, left.y + left.height / 2);
  await page.mouse.click(right.x + 2, right.y + right.height * 0.75);
  const s = await t.state();
  assert.ok(Math.abs(s.brightness - 0.5) < 0.05 && Math.abs(s.volume - 0.25) < 0.05, `${s.brightness} ${s.volume}`);
  assert.ok(!s.paused, 'using a slider paused the video');
  await t.shot('sliders');
});

test('mark an intro, skip it next time', async (page, t) => {
  await t.link('/media/clip.mp4');
  await t.until(playing);
  const lp = page.locator('lumen-player');
  await t.do((p) => { p.pause(); p.seek(15); });
  await page.mouse.move(600, 300);
  await lp.locator('button[aria-label="Settings"]').click();
  await lp.getByText('Intro and outro').click();
  await lp.getByText('Intro ends here').click();
  await t.do((p) => p.seek(35));
  await lp.getByText('Outro starts here').click();
  await t.shot('markers');
  await lp.getByText('Skip automatically').click();
  assert.ok(await lp.locator('.menu').isVisible(), 'changing an option closed the menu');
  await page.keyboard.press('Escape');
  await page.reload();
  await t.link('/media/clip.mp4');
  await t.until((s) => !s.paused && s.currentTime >= 15); // skipped by itself, and only once
  await t.do((p) => p.seek(0));
  assert.deepEqual((await t.state()).markers.map((m) => [m.kind, Math.round(m.start), Math.round(m.end)]), [['intro', 0, 15], ['credits', 35, 40]]);
  await t.do((p) => p.configure({ autoSkip: false }));
  await lp.getByText('Skip intro').click();
  await t.until((s) => s.currentTime >= 15);
});

test('library: folders, order, dubbed audio, where it stopped, reload', async (page, t) => {
  // The browser's own folder dialog cannot be driven, so hand it a folder from the page's private disk.
  await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('show'); });
  await page.reload();
  await page.evaluate(async () => {
    const show = await (await navigator.storage.getDirectory()).getDirectoryHandle('show', { create: true });
    const extras = await show.getDirectoryHandle('Extras', { create: true });
    const put = async (dir, name, from = name) => {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(await (await fetch(`/media/show/${from}`)).blob());
      await w.close();
    };
    for (const n of ['Episode 1.mp4', 'Episode 2.mp4', 'Episode 10.mp4', 'Episode 2.am.mp3', 'Episode 2.en.srt', 'notes.txt']) await put(show, n);
    await put(extras, 'Making.mp4', 'Extras/Making.mp4');
  });
  const rows = () => page.locator('#library .rows b').allTextContents();
  await page.click('#addFolder');
  await page.locator('#library .crumbs').waitFor();
  assert.deepEqual(await rows(), ['Extras', 'Episode 1.mp4', 'Episode 2.mp4', 'Episode 10.mp4']);
  await page.getByText('Episode 2.mp4').click();
  await t.until((s) => !s.paused && s.audioTracks.length === 2);
  let s = await t.state();
  assert.deepEqual([s.index, s.playlist.length, s.textTracks.map((x) => x.label), s.audioTracks.map((x) => x.label)], [1, 3, ['Episode 2.en'], ['Original audio', 'Episode 2.am']]);
  await t.do((p) => { p.setAudioTrack('ext:0'); p.seek(20); });
  await t.until((s) => s.currentTime > 21);
  assert.equal(await page.evaluate(() => document.querySelector('lumen-player').shadowRoot.querySelector('video').muted), true);
  await t.do((p) => p.unload());
  await page.locator('#library .seen').waitFor();
  assert.match(await page.locator('#library .seen').textContent(), /Stopped at 0:2\d of 0:40, just now/);
  await page.locator('#library').scrollIntoViewIfNeeded();
  await t.shot('library');
  await page.reload();
  assert.match(await page.locator('#recent .seen').textContent(), /Stopped at 0:2\d/);
  await page.locator('#recent .rows button').first().click();
  await t.until((s) => !s.paused && s.currentTime >= 20 && s.index === 1);
  await t.do((p) => p.unload());
  await page.locator('#recent .x').click();
  await page.locator('#recent').waitFor({ state: 'hidden' });
  await page.getByText('Library', { exact: true }).click();
  assert.deepEqual(await rows(), ['show']);
});

test('library in browsers without a folder dialog', async (page, t) => {
  await page.setInputFiles('#folder', `${media}/show`);
  await page.getByText('Extras').click();
  await page.getByText('Making.mp4').click();
  await t.until(playing);
});

test('audio file picked together with a video', async (page, t) => {
  await page.setInputFiles('#files', [`${media}/clip.mp4`, `${media}/show/Episode 2.am.mp3`]);
  await t.until((s) => !s.paused && s.audioTracks.length === 2);
  await page.mouse.move(600, 300);
  const lp = page.locator('lumen-player');
  await lp.locator('button[aria-label="Audio"]').click();
  assert.deepEqual((await lp.locator('.menu .part').allTextContents()).slice(-2), ['Adjust', 'Add']);
  await page.waitForTimeout(250); await t.shot('menu-audio');
  await lp.getByText('Episode 2.am').click();
  await t.until((s) => s.audioTrackId === 'ext:0');
  await page.waitForTimeout(1500);
  await t.shot('audio');
  // Listen to what really comes out: only the added file is audible, and it runs along with the picture.
  const drift = await page.evaluate(() => new Promise((ok) => {
    const p = document.querySelector('lumen-player').player, c = p.companion, v = document.querySelector('lumen-player').shadowRoot.querySelector('video');
    setTimeout(() => ok({ off: Math.abs(c.time() - v.currentTime), at: c.time(), muted: v.muted }), 1500);
  }));
  assert.ok(drift.off < 0.3 && drift.at > 2 && drift.muted, JSON.stringify(drift));
});

test('music: goes on in a small bar, films do not', async (page, t) => {
  await t.do((p) => p.load([1, 2].map((n) => ({ src: `/media/Someone%20-%20Hello.mp3?${n}`, title: `Song ${n}`, subtitle: 'Someone', sound: true })), { autoplay: true }));
  await t.until(playing);
  const mini = page.locator('#mini');
  await page.getByLabel('Close video').click();
  await mini.getByText('Song 1').waitFor();
  assert.deepEqual([await page.getByText('What are you watching?').isVisible(), await page.locator('lumen-player').isVisible()], [true, false]);
  const at = (await t.state()).currentTime;
  await page.waitForTimeout(400);
  assert.ok((await t.state()).currentTime > at, 'it stopped');
  await t.shot('mini');
  await mini.getByLabel('Next').click();
  await mini.getByText('Song 2').waitFor();
  assert.equal(await mini.isVisible(), true, 'the next song opened the player');
  await mini.getByLabel('Pause').click();
  assert.equal((await t.state()).wantsPlay, false);
  await mini.getByLabel('Play', { exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await t.shot('mini-phone');
  await mini.getByText('Song 2').click();
  assert.deepEqual([await mini.isVisible(), await page.locator('lumen-player').isVisible(), (await t.state()).index], [false, true, 1]);
  await page.getByLabel('Close video').click();
  // Something else that is opened shows itself.
  await t.do((p) => p.load('/media/clip.mp4', { autoplay: true }));
  await t.until(playing);
  assert.deepEqual([await mini.isVisible(), await page.locator('lumen-player').isVisible()], [false, true]);
  await page.mouse.move(190, 300);
  await page.getByLabel('Close video').click();
  assert.deepEqual([(await t.state()).status, await mini.isVisible()], ['idle', false]);
  await t.do((p) => p.load({ src: '/media/Someone%20-%20Hello.mp3', title: 'Song', sound: true }, { autoplay: true }));
  await t.until(playing);
  await page.getByLabel('Close video').click();
  await mini.getByLabel('Stop the music').click();
  assert.deepEqual([(await t.state()).status, await mini.isVisible(), await page.getByText('What are you watching?').isVisible()], ['idle', false, true]);
});

test('find, use and save subtitles, without a key', async (page, t) => {
  const asked = [], headers = { 'access-control-allow-origin': '*' };
  await page.route('https://v3-cinemeta.strem.io/**', (r) => { asked.push(decodeURIComponent(r.request().url())); return r.fulfill({ headers, json: { metas: [{ id: 'tt7', name: /Another/.test(r.request().url()) ? 'Another film' : 'The Clip', releaseInfo: '2010' }] } }); });
  await page.route('https://opensubtitles-v3.strem.io/**', (r) => { asked.push(r.request().url()); return r.fulfill({ headers, json: { subtitles: [{ id: 5, url: 'https://subs5.strem.io/file/5', lang: 'amh', subtitleFileName: 'The.Clip.2010.1080p.WEB-DL.srt' }, { id: 6, url: 'https://subs5.strem.io/file/6', lang: 'eng' }] } }); });
  await page.route('https://subs5.strem.io/**', (r) => r.fulfill({ headers, body: '1\n00:00:00,500 --> 00:00:39,000\nFound subtitle\n' }));
  await t.link('/media/clip.mp4');
  await t.until(playing);
  const lp = page.locator('lumen-player');
  await page.mouse.move(600, 300);
  await lp.locator('button[aria-label="Subtitles"]').click();
  await lp.getByText('Find subtitles online').click();
  await lp.getByText('The Clip (2010)').waitFor(); // straight to the results
  assert.equal(await lp.locator('.menu').getByText(/key/i).count(), 0);
  await lp.locator('.menu').getByText('Language').click();
  await lp.getByText('አማርኛ').click();
  await lp.getByText('The Clip (2010)').waitFor();
  await lp.getByRole('textbox', { name: 'Title' }).fill('Another film 2010');
  await page.waitForTimeout(1200); // playback goes on; what is being typed must stay
  assert.equal(await lp.getByRole('textbox', { name: 'Title' }).inputValue(), 'Another film 2010');
  await lp.getByText('Search', { exact: true }).click();
  await lp.getByText('Another film (2010)').waitFor();
  assert.deepEqual(asked.slice(-2), ['https://v3-cinemeta.strem.io/catalog/movie/top/search=Another film.json', 'https://opensubtitles-v3.strem.io/subtitles/movie/tt7.json']);
  await t.shot('subtitle-search');
  await lp.getByText('The.Clip.2010.1080p').click();
  await t.until((s) => s.cues[0] === 'Found subtitle');
  await lp.locator('button[aria-label="Back"]').click();
  const [download] = await Promise.all([page.waitForEvent('download'), lp.getByText('Save subtitle file').click()]);
  assert.equal(download.suggestedFilename(), 'clip.am.srt');
  await page.reload();
  await t.link('/media/clip.mp4');
  await t.until((s) => s.cues[0] === 'Found subtitle');
});

test('themes colour the page and the player, and are kept', async (page, t) => {
  await page.click('#settings');
  await page.locator('#custom summary', { hasText: 'Appearance' }).click();
  await page.getByRole('radio', { name: 'Daylight theme' }).click();
  const seen = () => page.evaluate(() => [getComputedStyle(document.body).backgroundColor, document.querySelector('lumen-player').style.getPropertyValue('--lp-accent')]);
  assert.deepEqual(await seen(), ['rgb(244, 246, 250)', '#9db8ff']);
  await t.shot('theme-light');
  await page.getByLabel('Accent').fill('#ab441c');
  await page.getByRole('radio', { name: 'Ocean theme' }).click();
  assert.deepEqual(await seen(), ['rgb(7, 17, 26)', '#3fc9ee']);
  await t.shot('theme-ocean');
  await page.reload();
  assert.deepEqual(await seen(), ['rgb(7, 17, 26)', '#3fc9ee']);
});

test('ambient light, and the list of episodes while playing', async (page, t) => {
  await t.link('/media/clip.mp4');
  await t.until(playing);
  await t.do((p) => { const src = p.getState().item.src; return p.load([1, 2, 3].map((n) => ({ src, id: `e${n}`, title: `Show S01E0${n}`, picture: n === 2 ? '/media/thumb1.jpg' : undefined }))); });
  await t.until(playing);
  const lp = page.locator('lumen-player'), glow = lp.locator('.glow');
  const bright = () => glow.evaluate((c) => c.getContext('2d').getImageData(0, 0, 24, 14).data.some((v, i) => i % 4 < 3 && v > 20));
  await page.setViewportSize({ width: 900, height: 900 });
  await glow.waitFor();
  await page.waitForTimeout(300);
  assert.ok(await bright(), 'the light is dark');
  await t.shot('ambient');
  await page.setViewportSize({ width: 1280, height: 720 }); // no bars, no work
  await glow.waitFor({ state: 'hidden' });
  await page.mouse.move(500, 300);
  await lp.locator('button[aria-label="Episodes"]').click();
  await page.waitForTimeout(300);
  await t.shot('episodes');
  assert.equal(await lp.getByRole('menuitemradio').count(), 3);
  await lp.getByRole('menuitemradio', { name: /S01E03/ }).click();
  await t.until((s) => s.index === 2);
  assert.ok(await lp.locator('.menu').isHidden());
  await t.do((p) => p.configure({ ambient: false }));
  await page.setViewportSize({ width: 900, height: 900 });
  await page.waitForTimeout(200);
  assert.ok(await glow.isHidden());
});

test('comes back by itself after the connection drops', async (page, t) => {
  await t.link('/media/hls/main.m3u8');
  await t.until((s) => s.currentTime > 1);
  await t.do((p) => p.configure({ power: { bufferSeconds: 4 } }));
  await t.do((p) => p.engine.sink.error({ code: 'network' }));
  assert.equal((await t.state()).reconnecting, true);
  await page.context().setOffline(true);
  await page.waitForTimeout(1800);
  assert.equal((await t.state()).status, 'loading');
  await page.context().setOffline(false);
  await t.until((s) => s.status === 'ready' && !s.paused && !s.reconnecting && s.currentTime > 1.5);
});

test('picture sizes, subtitle style, sleep button', async (page, t) => {
  const lp = page.locator('lumen-player');
  await t.link('/media/clip.mp4');
  await t.until((s) => s.status === 'ready' && !s.paused);
  const shape = () => page.evaluate(() => { const r = document.querySelector('lumen-player').shadowRoot.querySelector('video').getBoundingClientRect(); return [r.width / r.height, r.width]; });
  const button = lp.locator('button[aria-label^="Picture size"]');
  const names = [];
  for (let i = 0; i < 7; i++) {
    await page.mouse.move(600 + i, 300);
    await button.click();
    names.push(await button.getAttribute('aria-label'));
    const [ratio] = await shape(), want = { 3: 16 / 9, 4: 4 / 3, 5: 21 / 9 }[i + 1];
    if (want) assert.ok(Math.abs(ratio - want) < 0.03, `${names.at(-1)}: ${ratio}`);
    if (i === 3) await t.shot('fit-4-3');
  }
  assert.deepEqual(names.map((n) => n.slice(14)), ['Crop to fill', 'Stretch', '16:9', '4:3', '21:9', 'Original size', 'Best fit']);
  await page.mouse.move(500, 300);
  await lp.locator('button[aria-label="Sleep timer"]').click();
  await lp.getByText('15 minutes').click();
  await page.keyboard.press('Escape');
  await page.mouse.move(520, 300);
  await lp.locator('button[aria-label="Sleep timer, 15 min left"]').waitFor();
  await t.do((p) => { p.addTextTrack({ label: 'x', content: '1\n00:00:00,000 --> 00:01:00,000\nHello there' }); p.configure({ subtitles: { edge: 'outline', background: 'rgba(0,0,0,0)', color: '#ffe066', font: 'serif', bold: true, position: 0.2 } }); });
  await lp.getByText('Hello there').waitFor();
  const look = await lp.getByText('Hello there').evaluate((e) => { const s = getComputedStyle(e); return [s.color, s.fontWeight, s.textShadow !== 'none', s.fontFamily.includes('Georgia')]; });
  assert.deepEqual(look, ['rgb(255, 224, 102)', '700', true, true]);
  await t.shot('subtitle-style');
  // Colours are picked by their colour, and what is done to subtitles stands apart from the subtitles.
  await page.mouse.move(500, 310);
  await lp.locator('.bar button[aria-label="Subtitles"]').click();
  assert.deepEqual(await lp.locator('.menu .part').allTextContents(), ['Choose', 'Adjust', 'Add and save']);
  await page.waitForTimeout(250); await t.shot('menu-subtitles');
  await lp.getByText('Colours and style').click();
  await lp.locator('button[aria-label="Background colour: Navy"]').click();
  await lp.locator('button[aria-label="Edge colour: White"]').click();
  assert.equal(await lp.locator('.cues').evaluate((e) => getComputedStyle(e.querySelector('span')).backgroundColor), 'rgba(32, 48, 79, 0.6)');
  assert.equal(await lp.locator('button[aria-label="Background colour: Navy"]').getAttribute('aria-checked'), 'true');
  await page.waitForTimeout(250); await t.shot('menu-style');
  await page.keyboard.press('Escape');
  await t.do((p) => { p.seek(20); p.configure({ seekStep: 15, seekBackStep: 5 }); });
  await page.mouse.move(510, 310);
  await lp.locator('.bar button[aria-label="Back 5 seconds"]').click();
  assert.equal(Math.round(await t.do((p) => p.getState().currentTime)) <= 16, true);
});

test('a picture of the moment under the pointer', async (page, t) => {
  await t.link('/media/clip.mp4');
  await t.until((s) => s.status === 'ready' && !s.paused);
  await t.do((p) => p.pause());
  await page.mouse.move(600, 300);
  const line = await page.locator('lumen-player').locator('.seek').boundingBox();
  const y = line.y + line.height / 2;
  await page.mouse.move(line.x + line.width / 4, y);
  await page.mouse.down();
  await page.mouse.move(line.x + line.width / 2, y, { steps: 6 });
  await page.waitForFunction(() => { const v = document.querySelector('lumen-player').shadowRoot.querySelector('.peek.seen'); return v && !v.seeking && Math.abs(v.currentTime - 20) < 1; });
  assert.ok((await t.state()).currentTime < 10, 'the film itself moved while dragging');
  await t.shot('preview');
  await page.mouse.up();
  await t.until((s) => Math.abs(s.currentTime - 20) < 1);
  await t.do((p) => p.unload());
  await page.waitForFunction(() => !document.querySelector('lumen-player').shadowRoot.querySelector('.peek'));
});

test('the camera button saves the picture', async (page, t) => {
  await t.link('/media/hls/main.m3u8');
  await t.until((s) => s.status === 'ready' && !s.paused);
  await page.mouse.move(600, 300);
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('lumen-player').locator('button[aria-label="Save this picture"]').click()]);
  assert.match(file.suggestedFilename(), / 0\.\d\d\.png$/);
  const png = readFileSync(await file.path());
  assert.deepEqual([png.toString('latin1', 1, 4), png.readUInt32BE(16) / png.readUInt32BE(20) > 1.7, png.length > 5000], ['PNG', true, true]);
  await page.locator('lumen-player').getByText('Picture saved').waitFor();
});

test('incognito leaves nothing behind', async (page, t) => {
  await page.click('#settings');
  await page.locator('#custom summary', { hasText: 'Privacy' }).click();
  await page.getByLabel('Incognito mode').check();
  assert.equal(await page.locator('#custom').getByText('When I leave the app').count(), 0); // only on phones
  assert.equal(await page.locator('#custom').getByRole('link', { name: 'Privacy policy' }).getAttribute('href'), 'https://lumen-hoshi-web.vercel.app/lumen/privacy/');
  const before = await page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k !== 'lumen:custom')));
  await t.link('/media/clip.mp4');
  await t.until((s) => s.status === 'ready' && !s.paused);
  await t.do((p) => p.seek(20));
  await t.until((s) => s.currentTime > 21);
  await t.do((p) => { p.setVolume(0.4); p.unload(); });
  assert.equal(await page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k !== 'lumen:custom'))), before);
  await page.locator('#private').waitFor();
});

test('bookmarks, and buttons where the viewer wants them', async (page, t) => {
  await t.link('/media/clip.mp4');
  await t.until(playing);
  const lp = page.locator('lumen-player');
  await t.do((p) => { p.pause(); p.seek(20); });
  await page.keyboard.press('b');
  await page.mouse.move(600, 300);
  await lp.locator('.top button[aria-label="Bookmarks"]').click();
  await lp.locator('button[aria-label="Rename: 0:20"]').click();
  await lp.locator('.ask input').fill('The harbour');
  await lp.getByText('Save', { exact: true }).click();
  await t.do((p) => p.seek(5));
  await page.waitForTimeout(250); await t.shot('bookmarks');
  await lp.getByText('The harbour').click();
  await t.until((s) => Math.round(s.currentTime) === 20);
  assert.equal(await lp.locator('.pin').count(), 1);
  await page.mouse.move(500, 310);
  await lp.locator('button[aria-label="Settings"]').click();
  await page.waitForTimeout(250); await t.shot('menu-root');
  await lp.getByText('Buttons', { exact: true }).click();
  await lp.locator('button[aria-label="Bookmarks: Bottom"]').click();
  await lp.locator('button[aria-label="Speed: Top"]').click();
  await lp.getByText('Names under the icons').click();
  await page.waitForTimeout(250); await t.shot('menu-buttons');
  await page.keyboard.press('Escape');
  await page.mouse.move(520, 310);
  await page.waitForTimeout(250); await t.shot('names');
  assert.equal(await lp.locator('.bar button[aria-label="Bookmarks"]').count(), 1);
  assert.equal(await lp.locator('.top button[aria-label="Speed"]').count(), 1);
  await page.reload();
  await t.link('/media/clip.mp4');
  await t.until(playing);
  assert.deepEqual((await t.state()).bookmarks, [{ time: 20, name: 'The harbour' }]);
  assert.equal(await lp.locator('.bar button[aria-label="Bookmarks"]').count(), 1);
});

test('settings are kept, and reset', async (page, t) => {
  page.on('dialog', (d) => d.accept());
  await page.click('#settings');
  await page.locator('#custom summary', { hasText: 'Buttons' }).click();
  await page.getByLabel('Skip and play buttons').selectOption({ label: 'Middle' });
  await page.locator('#custom summary', { hasText: 'Playback' }).click();
  await page.getByLabel('Skip intros and outros automatically').check();
  await t.shot('settings');
  await page.reload();
  assert.deepEqual(await t.do((p) => [p.config.layout.seekButtons, p.config.autoSkip]), ['center', true]);
  await page.click('#settings');
  await Promise.all([page.waitForEvent('load'), page.click('#reset')]);
  assert.deepEqual(await t.do((p) => [p.config.layout.seekButtons, p.config.autoSkip]), ['bottom', false]);
});

test('embed: iframe control, and foreign pages refused', async (page) => {
  const host = (origin, src) => page.evaluate(([origin, src]) => new Promise((ok) => {
    const f = document.createElement('iframe'), seen = [];
    f.allow = 'autoplay';
    f.src = `${origin}/embed/lumen-embed.html`;
    addEventListener('message', (e) => {
      if (e.data?.lumen !== 1) return;
      seen.push(e.data.event);
      if (e.data.event === 'ready') f.contentWindow.postMessage({ lumen: 1, call: 'load', args: [{ src }, { autoplay: true }] }, '*');
      if (e.data.event === 'time' && e.data.data >= 1) ok(seen);
    });
    document.body.append(f);
    setTimeout(() => ok(seen), 6000);
  }), [origin, src]);
  assert.ok((await host(web.url, '/media/clip.mp4')).includes('time'));
  await page.goto(`${web.url}/`);
  assert.deepEqual(await host(web.url.replace('127.0.0.1', 'localhost'), '/media/clip.mp4'), []);
});

test('embed: single file from disk with a native bridge', async (page) => {
  copyFileSync(`${embed}/lumen-embed.html`, `${media}/embed.html`);
  await page.addInitScript(() => {
    window.got = [];
    window.LumenHost = { postMessage: (m) => window.got.push(JSON.parse(m)) };
    window.LumenOptions = { theme: { accent: '#ff0000' } };
  });
  await page.goto(pathToFileURL(`${media}/embed.html`).href);
  await page.evaluate((src) => window.LumenEmbed.receive(JSON.stringify({ lumen: 1, call: 'load', args: [{ src }, { autoplay: true }] })), `${other.url}/hls/main.m3u8`);
  await page.waitForFunction(() => window.got.some((m) => m.event === 'time' && m.data >= 1), null, { timeout: 15000 });
  assert.ok(await page.evaluate(() => window.got.some((m) => m.event === 'tracks' && m.data.qualities.length === 3)));
});

test('removing the player releases everything', async (page, t) => {
  await t.link('/media/hls/main.m3u8');
  await t.until(playing);
  const r = await page.evaluate(async () => {
    const el = document.querySelector('lumen-player'), video = el.shadowRoot.querySelector('video');
    el.remove();
    await new Promise((r) => setTimeout(r, 200));
    return { paused: video.paused, src: video.getAttribute('src') };
  });
  assert.deepEqual(r, { paused: true, src: null });
});

queue.splice(0, queue.length, ...queue.filter((_, i) => i % parts === part - 1));
const total = queue.length;
await Promise.all([1, 2, 3].map(async () => { for (let job; (job = queue.shift());) await run(...job); }));
await browser.close();
web.close();
other.close();
console.log(failed ? `\n${failed} failed` : `\nAll ${total} passed`);
process.exit(failed ? 1 : 0);
