import {
  browserFiles, createPlayer, defaultConfig, getSetting, getTheme, historyLabel, icons, offered, openFiles, playerColours, publicSubtitles, settingGroups, themes, upgradeOptions, withSetting,
  readSubtitle, type HistoryEntry, type MediaItem, type PlayerOptions, type PlayerPlugin,
} from '@lumen-player/web';
import { createLibrary, el, glyph, progress } from './library';
import { samples } from './samples';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const read = <T>(key: string, fallback: T): T => {
  try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback; } catch { return fallback; }
};
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

const start = $('start'), panel = $('panel'), link = $<HTMLInputElement>('link'), problem = $('problem'), files = $<HTMLInputElement>('files');

/** Two extra buttons, added the same way any app would. */
const appButtons: PlayerPlugin = {
  name: 'app-buttons',
  setup({ player }) {
    player.addControl({ id: 'customise', slot: 'top', label: 'App settings', icon: 'M4 20a1 1 0 0 0 1 1h3.2a2 2 0 0 0 1.4-.6L20.300 9.700a2.400 2.400 0 0 0 0-3.400l-2.600-2.600a2.400 2.400 0 0 0-3.400 0L3.600 14.400A2 2 0 0 0 3 15.800V20zm11-13.600 2.600 2.600-9.600 9.600H5v-2.600z', onPress: () => showPanel(!!panel.hidden) });
    player.addControl({ id: 'close', slot: 'top', label: 'Close video', icon: icons.close, onPress: () => leave() });
  },
};

let custom = upgradeOptions(read<PlayerOptions>('lumen:custom', {}));
// ---- themes: the page and the player together ----
interface Look { id: string; accent?: string }
let look = read<Look>('lumen:look', { id: 'ember', accent: custom.theme?.accent });
function paint() {
  const t = getTheme(look.id, look.accent), page = document.documentElement.style;
  for (const k of ['bg', 'panel', 'raised', 'line', 'ink', 'dim', 'bad', 'accent', 'second'] as const) page.setProperty(`--${k}`, t[k]);
  page.setProperty('--on-accent', t.onAccent);
  page.colorScheme = t.light ? 'light' : 'dark';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t.bg);
  return playerColours(t);
}
function wear(next: Look) {
  look = next;
  write('lumen:look', look);
  player.configure({ theme: paint() });
}
const library = createLibrary($('library'), () => player, (text) => say(text));
const player = createPlayer('#stage', { ...custom, theme: { ...custom.theme, ...paint() }, autoplay: true, plugins: [appButtons, library.plugin], files: browserFiles, subtitleProvider: publicSubtitles() });
// The player's own menu can change these too.
player.on('configchange', (c) => {
  let next = custom;
  for (const { path } of settingGroups.flatMap((g) => g.fields)) {
    const now = getSetting(c, path);
    if (!path.startsWith('theme.') && now !== (getSetting(custom, path) ?? getSetting(defaultConfig, path))) next = withSetting(next, path, now);
  }
  if (next !== custom) keep(next);
});
player.on('itemchange', (item) => {
  if (!item) shrink(false);
  start.hidden = !!item && !small;
  document.title = item?.title ? `${item.title} – Lumen` : 'Lumen Player';
  if (item && !small) document.querySelector('lumen-player')?.focus({ preventScroll: true });
  else if (!item) { showPanel(false); void renderHome(); }
});

// ---- music goes on in a small bar while the viewer looks around ----
let small = false;
const mini = $('mini'), cover = $('miniCover');
$('miniBack').append(glyph('previous'));
$('miniNext').append(glyph('next'));
$('miniClose').append(glyph('close'));
function shrink(on: boolean) {
  if (on === small) return;
  small = on;
  document.body.classList.toggle('small', on);
  mini.hidden = !on;
  start.hidden = !on && !!player.getState().item;
  if (on) { drawMini(); void renderHome(); $('miniOpen').focus({ preventScroll: true }); } else if (player.getState().item) document.querySelector('lumen-player')?.focus({ preventScroll: true });
}
/** Closing a film ends it; music shrinks. */
function leave() {
  const s = player.getState();
  if (!s.item || s.status === 'error' || s.item.private || s.videoWidth > 0 || !(s.item.sound || s.status === 'ready')) return player.unload();
  showPanel(false);
  shrink(true);
}
function drawMini() {
  const { item, wantsPlay, ended, status, error, playlist } = player.getState(), l = player.labels, art = item?.poster ?? item?.picture, broken = status === 'error';
  mini.querySelector('b')!.textContent = item?.title ?? '';
  mini.querySelector('small')!.textContent = error ? l.errors[error.code] : item?.subtitle ?? '';
  cover.style.backgroundImage = art ? `url(${JSON.stringify(art)})` : '';
  cover.replaceChildren(...(art ? [] : [glyph('audio')]));
  $('miniOpen').setAttribute('aria-label', `${l.nowPlaying}: ${item?.title ?? ''}`);
  $('miniPlay').replaceChildren(glyph(broken ? 'play' : ended ? 'replay' : wantsPlay ? 'pause' : 'play'));
  $('miniPlay').setAttribute('aria-label', broken ? l.retry : ended ? l.replay : wantsPlay ? l.pause : l.play);
  $('miniBack').hidden = $('miniNext').hidden = playlist.length < 2;
  $<HTMLButtonElement>('miniBack').disabled = !player.hasPrevious;
  $<HTMLButtonElement>('miniNext').disabled = !player.hasNext;
}
$('miniOpen').addEventListener('click', () => shrink(false));
$('miniClose').addEventListener('click', () => player.unload());
$('miniBack').addEventListener('click', () => player.previous());
$('miniNext').addEventListener('click', () => player.next());
$('miniPlay').addEventListener('click', () => { if (player.getState().status === 'error') player.retry(); else player.toggle(); });
player.select((s) => [s.item, s.wantsPlay, s.ended, s.status, s.index, s.playlist], () => { if (small) drawMini(); });
player.select((s) => [s.currentTime, s.duration], () => { const s = player.getState(); if (small) mini.querySelector('i')!.style.transform = `scaleX(${s.duration > 0 ? Math.min(1, s.currentTime / s.duration) : 0})`; });
// Whatever is opened from the page, by any of its parts, shows itself. The next one in the list does not.
const load = player.load.bind(player);
player.load = (...what) => { const next = what[0] === player.getState().playlist, done = load(...what); if (!next) shrink(false); return done; };

/** Keeps the controls on screen while they are being changed. */
function showPanel(on: boolean) {
  if (on) drawSettings();
  panel.hidden = !on;
  player.hold('customise', on);
}

// ---- opening ----
function openLink(input: string) {
  let url: URL;
  try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(input) ? input : `https://${input}`); } catch { return say('That does not look like a link.'); }
  if (!/^https?:$/.test(url.protocol) || (!url.hostname.includes('.') && url.hostname !== 'localhost'))
    return say('Use a link that starts with http:// or https://');
  if (/(^|\.)(youtube\.com|youtu\.be|netflix\.com|vimeo\.com)$/.test(url.hostname))
    return say('That is a web page, not a video file. Use a direct link such as .mp4, .m3u8 or .mpd.');
  say('');
  const name = decodeURIComponent(url.pathname.split('/').pop() || '').replace(/\.[^.]+$/, '');
  void player.load({ src: url.href, ref: url.href, title: /^(|index|main|master|manifest|playlist|video|stream)$/i.test(name) ? url.hostname : name });
}
const say = (text: string) => { problem.textContent = text; };
async function open(list: Iterable<File>) {
  if (!(await openFiles(player, list))) say('Choose a video file, or add subtitles while a video is open.');
}

$('open').addEventListener('submit', (e) => { e.preventDefault(); if (link.value.trim()) openLink(link.value.trim()); else link.focus(); });
$('pick').addEventListener('click', () => files.click());
files.addEventListener('change', () => { const picked = [...(files.files ?? [])]; files.value = ''; if (picked.length) void open(picked); });

let depth = 0;
const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; $('drop').hidden = false; } });
addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0;
  $('drop').hidden = true;
  void open([...(e.dataTransfer?.files ?? [])]);
});

// Files opened with the Linux app. The app hands out an address for each, and for the subtitles next to it.
interface DesktopFile { name: string; size: number; modified: number; url: string; subtitles: { name: string; url: string }[] }
(window as Window & { lumenDesktop?: { onOpen(run: (list: DesktopFile[]) => void): void } }).lumenDesktop?.onOpen(async (list) => {
  const items = await Promise.all(list.map(async ({ name, size, modified, url, subtitles }): Promise<MediaItem> => ({
    src: url, type: 'file', title: name.replace(/\.[^.]+$/, ''), id: `file:${name}:${size}:${modified}`,
    textTracks: await Promise.all(subtitles.map(async (s) => readSubtitle(new File([await (await fetch(s.url)).blob()], s.name)))),
  })));
  say('');
  void player.load(items);
});
// Files opened from the desktop when Lumen is installed as an app.
interface LaunchQueue { setConsumer(fn: (p: { files: FileSystemFileHandle[] }) => void): void }
(window as Window & { launchQueue?: LaunchQueue }).launchQueue?.setConsumer(async ({ files: handles }) => {
  if (handles.length) void open(await Promise.all(handles.map((x) => x.getFile())));
});

$('settings').addEventListener('click', () => showPanel(!!panel.hidden));

// ---- history ----
async function reopen(e: HistoryEntry) {
  say('');
  const sample = samples.find((s) => s.item.src === e.ref);
  if (sample) return void player.load({ ...sample.item, ref: e.ref });
  if (e.ref && /^https?:/.test(e.ref)) return void player.load({ src: e.ref, ref: e.ref, title: e.title });
  if (e.ref && (await library.openRef(e.ref))) return;
  say(e.ref ? `The folder with "${e.title}" is not available. Add it again to continue.` : `Choose "${e.title}" again to continue where you stopped.`);
  if (!e.ref) files.click();
}
let allHistory = false;
async function renderHome(quick = false) {
  const list = await player.history(), short = 5;
  $('recent').hidden = !list.length;
  $('recent').querySelector('ul')!.replaceChildren(...list.slice(0, allHistory ? undefined : short).map((e) => el('li', { class: 'file' },
    el('button', { type: 'button', title: e.title ?? '', onclick: () => void reopen(e) }, glyph(e.finished ? 'check' : 'play'),
      el('span', { class: 'what' }, el('b', {}, e.title ?? 'Video'), el('small', { class: 'seen' }, historyLabel(e)), progress(e))),
    el('button', { type: 'button', class: 'x', 'aria-label': `Forget ${e.title ?? 'this video'}`, title: 'Forget', onclick: () => void player.clearHistory(e.key) }, glyph('close')))));
  $('more').hidden = list.length <= short;
  $('more').textContent = allHistory ? 'Show fewer' : `Show all ${list.length}`;
  $('private').hidden = !player.config.incognito;
  // The folders do not change because a song goes on.
  if (!quick) await library.refresh();
}
$('more').addEventListener('click', () => { allHistory = !allHistory; void renderHome(); });
$('clear').addEventListener('click', () => { if (confirm('Forget everything you watched and where you stopped?')) void player.clearHistory(); });
player.on('historychange', () => { if (!start.hidden) void renderHome(small); });
$('samples').append(...samples.map(({ note, item }) => el('li', { class: 'file' },
  el('button', { type: 'button', onclick: () => { say(''); void player.load({ ...item, ref: item.src }); } }, glyph('play'),
    el('span', { class: 'what' }, el('b', {}, item.title!), el('small', {}, note))))));
void renderHome();

// ---- settings ----
function keep(next: PlayerOptions) {
  custom = next;
  write('lumen:custom', custom);
  $('config').textContent = JSON.stringify(custom, null, 2);
}
function change(path: string, value: unknown) {
  if (path === 'theme.accent') wear({ ...look, accent: String(value) });
  keep(withSetting(custom, path, value));
  player.configure(withSetting({}, path, value));
}

function drawSettings() {
  $('custom').replaceChildren(...settingGroups.filter((g) => g.fields.some((f) => offered(f, 'web'))).map(({ title, about, icon, fields }) => el('details', { name: 'settings' }, el('summary', {}, glyph(icon), el('span', {}, el('b', {}, title), el('small', {}, about))), title === 'Appearance' && themeCards(), ...fields.filter((f) => offered(f, 'web')).map((f) => {
    const now = f.path === 'theme.accent' ? getTheme(look.id, look.accent).accent : getSetting(player.config, f.path);
    let input: HTMLElement;
    if (f.type === 'select') {
      input = el('select', { onchange: (e) => change(f.path, f.options[Number((e.target as HTMLSelectElement).value)][1]) },
        ...f.options.map(([text, value], i) => el('option', { value: String(i), selected: value === now }, text)));
    } else if (f.type === 'toggle') {
      input = el('input', { type: 'checkbox', checked: now === true, onchange: (e) => change(f.path, (e.target as HTMLInputElement).checked) });
    } else {
      const range = f.type === 'range';
      input = el('input', {
        type: f.type, ...(range ? { min: String(f.min), max: String(f.max), step: String(f.step) } : {}), value: String(now),
        oninput: (e) => { const v = (e.target as HTMLInputElement).value; change(f.path, range ? Number(v) : v); },
      });
    }
    const row = el('label', {}, f.label, input);
    return f.part ? el('div', { class: 'part' }, el('h3', {}, f.part), row) : row;
  }), title === 'Subtitles' && el('p', { class: 'hint' }, 'Subtitles are searched on OpenSubtitles through its public service, without an account or key. The title of the video is sent there when you search.'), title === 'Privacy' && el('p', { class: 'hint' }, 'History and settings are stored only in this browser. ', el('a', { href: 'https://lumen-hoshi-web.vercel.app/lumen/privacy/', target: '_blank', rel: 'noopener' }, 'Privacy policy')))),
  el('button', { type: 'button', class: 'text', id: 'reset', onclick: () => {
    if (!confirm('Put every setting back to how it was? Your history stays.')) return;
    write('lumen:custom', {});
    write('lumen:look', { id: 'ember' });
    player.save();
    location.reload();
  } }, 'Reset all settings'));
  keep(custom);
}
function themeCards() {
  return el('div', { class: 'themes', role: 'radiogroup', 'aria-label': 'Theme' }, ...themes.map((t) => {
    const card = el('button', { type: 'button', class: 'theme', role: 'radio', 'aria-checked': String(t.id === look.id), 'aria-label': `${t.name} theme`, onclick: () => {
      wear({ id: t.id });
      // The accent now comes from the theme.
      const { accent: _, ...rest } = custom.theme ?? {};
      keep({ ...custom, theme: rest });
      drawSettings();
      const chosen = document.querySelector<HTMLElement>('.theme[aria-checked=true]');
      chosen?.closest('details')?.setAttribute('open', '');
      chosen?.focus();
    } }, el('span', { class: 'mini' }, el('i'), el('i'), el('i')), t.name);
    for (const [k, v] of Object.entries({ bg: t.bg, panel: t.raised, ink: t.ink, accent: t.accent, second: t.second })) card.style.setProperty(`--t-${k}`, v);
    return card;
  }));
}
$('closePanel').addEventListener('click', () => showPanel(false));
$('copy').addEventListener('click', async (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  try { await navigator.clipboard.writeText($('config').textContent!); b.textContent = 'Copied'; } catch { b.textContent = 'Select and copy'; }
  setTimeout(() => { b.textContent = 'Copy'; }, 1500);
});
