// Drives the built web app in Chromium against real generated streams.
import { createRequire } from 'node:module';
import { mkdirSync, copyFileSync } from 'node:fs';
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
const only = process.argv[2];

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
    console.log(`FAIL  ${name}\n      ${String(e.stack).split('\n').slice(0, 6).join('\n      ')}\n      ${problems.join('\n      ')}`);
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
  await page.locator('lumen-player').locator('button[aria-label="Customise"]').click();
  await page.getByLabel('Accent').fill('#6fd3ff');
  await page.getByRole('checkbox', { name: 'Volume' }).uncheck();
  await page.getByLabel('Skip by').selectOption({ label: '30 seconds' });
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

const total = queue.length;
await Promise.all([1, 2, 3].map(async () => { for (let job; (job = queue.shift());) await run(...job); }));
await browser.close();
web.close();
other.close();
console.log(failed ? `\n${failed} failed` : `\nAll ${total} passed`);
process.exit(failed ? 1 : 0);
