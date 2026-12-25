// Checks how the app updates itself, through its web build with a pretended GitHub and Android: node tests/rn-update.mjs <export dir>
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from './server.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const here = fileURLToPath(new URL('.', import.meta.url));
const mine = JSON.parse(readFileSync(`${here}../apps/mobile/app.json`)).expo.version, next = `${+mine.split('.')[0] + 1}.0.0`;
const web = await serve({ '/': process.argv[2] });
const browser = await chromium.launch();
let ok = true;
const need = (yes, text) => { if (!yes) throw new Error(text); };

async function open(kept, github = 'ok') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true }), page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => { ok = false; console.log('PAGE ERROR', e.message); });
  let asked = 0;
  const state = { github };
  await page.route('https://api.github.com/**', (r) => {
    asked++;
    if (state.github !== 'ok') return r.fulfill({ status: 403, body: '{}' });
    const file = { name: 'lumen-player.apk', browser_download_url: 'https://github.com/a/b/app.apk', size: 29e6, digest: `sha256:${'a'.repeat(64)}` };
    return r.fulfill({ json: [{ tag_name: `v${next}`, published_at: '2027-01-05T10:00:00Z', body: '- **Something new:** with **bold** words.\n- **More:** of it.', assets: [file] }, { tag_name: `v${mine}`, published_at: '2026-12-25T10:00:00Z', body: '- x', assets: [file] }] });
  });
  await page.addInitScript((k) => {
    if (!sessionStorage.getItem('begun')) { for (const [key, value] of Object.entries(k)) localStorage.setItem(key, JSON.stringify(value)); sessionStorage.setItem('begun', '1'); }
    window.calls = []; let tell = () => {};
    window.lumenUpdater = {
      addListener: (_n, run) => { tell = run; return { remove() {} }; },
      download: (url) => { window.calls.push('download'); tell({ part: 0.43 }); return new Promise((done, fail) => { window.done = () => { tell({ part: 1 }); done('/x.apk'); }; window.fail = () => fail(new Error('gone')); }); },
      install: async () => { window.calls.push('install'); return false; },
    };
  }, kept);
  await page.goto(web.url);
  return { page, state, asked: () => asked, shot: (n) => page.screenshot({ path: `${here}shots/rn-update-${n}.png` }), calls: () => page.evaluate(() => window.calls.join()) };
}
const here_ = (page) => page.getByText(`Lumen ${next} is here`);
const about = async (page) => { await page.getByLabel(/^Settings/).filter({ visible: true }).click(); await page.getByRole('button', { name: 'About' }).click(); };

const tests = {
  async 'tells of a new version once, and goes on when closed'() {
    const { page, shot, calls } = await open({ 'lumen:updates': { last: mine } });
    await here_(page).waitFor(); await page.getByText(`You have ${mine}`).waitFor(); await page.waitForTimeout(900);
    await shot('new');
    await page.getByRole('button', { name: 'Update (29 MB)' }).click();
    await page.getByText('12.5 of 29.0 MB').waitFor(); await shot('loading');
    await page.getByLabel('Close').last().click();
    await about(page);
    await page.getByText(`Downloading ${next}, 43%`).waitFor(); await page.waitForTimeout(300); await shot('about');
    need(await calls() === 'download', 'it is downloaded once');
    await page.evaluate(() => window.done());
    // Nothing is installed behind the back of the viewer: the sheet asks.
    await page.getByRole('button', { name: 'Install', exact: true }).last().waitFor();
    need(await calls() === 'download', 'it installs without being asked');
    await page.waitForTimeout(500); await shot('ready');
    await page.getByRole('button', { name: 'Install', exact: true }).last().click();
    await page.waitForFunction(() => window.calls.join() === 'download,install');
    await page.reload();
    await page.getByLabel('Settings, a new version is available').filter({ visible: true }).waitFor(); await page.waitForTimeout(600);
    need(!(await here_(page).count()), 'it tells of the same version again');
    await shot('dot');
  },
  async 'installs at once while the sheet is open, and says what went wrong'() {
    const { page, calls } = await open({ 'lumen:updates': { last: mine } });
    await page.getByRole('button', { name: 'Update (29 MB)' }).click();
    await page.evaluate(() => window.fail());
    await page.getByText('The download was interrupted.').waitFor();
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.getByText('12.5 of 29.0 MB').waitFor();
    await page.evaluate(() => window.done());
    await page.waitForFunction(() => window.calls.join() === 'download,download,install');
    need(await calls() === 'download,download,install', 'wrong steps');
  },
  async 'says what changed after an update'() {
    const { page, shot } = await open({ 'lumen:updates': { last: '0.10.0' } });
    await page.getByText(`Lumen is now ${mine}`).waitFor(); await page.getByText('0.11.0', { exact: true }).waitFor(); await page.waitForTimeout(900);
    need(!(await page.getByText('0.10.0', { exact: true }).count()), 'it shows what was there before');
    await shot('changed');
    await page.getByRole('button', { name: 'Got it' }).click();
    await page.getByLabel('Settings, a new version is available').filter({ visible: true }).waitFor();
    need(!(await here_(page).count()), 'one sheet after the other');
    await page.reload(); await page.getByLabel(/^Settings/).filter({ visible: true }).waitFor(); await page.waitForTimeout(600);
    need(!(await page.getByText(`Lumen is now ${mine}`).count()), 'it says so twice');
  },
  async 'says it too when the version before did not keep which it was'() {
    const { page } = await open({ 'lumen:history': [] });
    await page.getByText(`Lumen is now ${mine}`).waitFor();
  },
  async 'greets nobody new with it, and leaves alone who wants no checks'() {
    const fresh = await open({}); await here_(fresh.page).waitFor();
    const off = await open({ 'lumen:updates': { auto: false, last: '0.10.0' } });
    await about(off.page); await off.page.waitForTimeout(500);
    need(off.asked() === 0 && !(await off.page.getByText('Lumen is now').count()), 'it asks although it should not');
    await off.page.getByRole('button', { name: 'Check', exact: true }).click();
    await off.page.getByText(`${next} is available`).waitFor();
    need(!(await here_(off.page).count()), 'the button is enough here');
    await off.page.getByRole('button', { name: 'Update', exact: true }).click(); await here_(off.page).waitFor(); await off.page.getByLabel('Close').last().click();
    await off.page.getByRole('button', { name: 'Release notes' }).click();
    await off.page.getByText('New', { exact: true }).last().waitFor(); await off.page.getByText(/2027/).last().waitFor();
    await off.page.getByRole('button', { name: 'Update (29 MB)' }).waitFor(); await off.page.waitForTimeout(300); await off.shot('notes');
  },
  async 'is quiet when GitHub does not answer, unless it was asked'() {
    const { page, state } = await open({ 'lumen:updates': { last: mine } }, 'busy');
    await about(page); await page.waitForTimeout(400);
    need(!(await page.getByText('GitHub is limiting').count()), 'it complains by itself');
    await page.getByRole('button', { name: 'Check', exact: true }).click();
    await page.getByText('GitHub is limiting requests').waitFor();
    state.github = 'ok';
    await page.getByRole('button', { name: 'Check', exact: true }).click();
    await page.getByText(`${next} is available`).waitFor();
  },
};
await Promise.all(Object.entries(tests).map(async ([name, run]) => {
  try { await run(); console.log('ok   ', name); } catch (e) { ok = false; console.log('FAIL ', name, '\n     ', e.message.split('\n').slice(0, 6).join('\n      ')); }
}));
await browser.close(); web.close?.();
process.exit(ok ? 0 : 1);
