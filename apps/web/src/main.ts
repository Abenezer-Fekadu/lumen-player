import {
  browserFiles, createPlayer, getSetting, historyLabel, icons, localStorageAdapter, openFiles, openSubtitles, settingGroups, withSetting,
  type HistoryEntry, type PlayerOptions, type PlayerPlugin,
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
    player.addControl({ id: 'close', slot: 'top', label: 'Close video', icon: icons.close, onPress: () => player.unload() });
  },
};

let custom = read<PlayerOptions>('lumen:custom', {});
const subtitleService = openSubtitles({ storage: localStorageAdapter });
const library = createLibrary($('library'), () => player, (text) => say(text));
const player = createPlayer('#stage', { ...custom, autoplay: true, plugins: [appButtons, library.plugin], files: browserFiles, subtitleProvider: subtitleService });
// The player's own menu can change this one too.
player.on('configchange', (c) => { if (c.autoSkip !== !!custom.autoSkip) keep(withSetting(custom, 'autoSkip', c.autoSkip)); });
player.on('itemchange', (item) => {
  start.hidden = !!item;
  document.title = item?.title ? `${item.title} – Lumen` : 'Lumen Player';
  if (item) document.querySelector('lumen-player')?.focus({ preventScroll: true });
  else { showPanel(false); void renderHome(); }
});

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
async function renderHome() {
  const list = await player.history(), short = 5;
  $('recent').hidden = !list.length;
  $('recent').querySelector('ul')!.replaceChildren(...list.slice(0, allHistory ? undefined : short).map((e) => el('li', { class: 'file' },
    el('button', { type: 'button', title: e.title ?? '', onclick: () => void reopen(e) }, glyph(e.finished ? 'check' : 'play'),
      el('span', { class: 'what' }, el('b', {}, e.title ?? 'Video'), el('small', { class: 'seen' }, historyLabel(e)), progress(e))),
    el('button', { type: 'button', class: 'x', 'aria-label': `Forget ${e.title ?? 'this video'}`, title: 'Forget', onclick: () => void player.clearHistory(e.key) }, glyph('close')))));
  $('more').hidden = list.length <= short;
  $('more').textContent = allHistory ? 'Show fewer' : `Show all ${list.length}`;
  await library.refresh();
}
$('more').addEventListener('click', () => { allHistory = !allHistory; void renderHome(); });
$('clear').addEventListener('click', () => { if (confirm('Forget everything you watched and where you stopped?')) void player.clearHistory(); });
player.on('historychange', () => { if (!start.hidden) void renderHome(); });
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
  keep(withSetting(custom, path, value));
  player.configure(withSetting({}, path, value));
  if (path === 'theme.accent') document.documentElement.style.setProperty('--accent', String(value));
}

function drawSettings() {
  $('custom').replaceChildren(...settingGroups.map(({ title, about, icon, fields }) => el('details', { name: 'settings' }, el('summary', {}, glyph(icon), el('span', {}, el('b', {}, title), el('small', {}, about))), ...fields.map((f) => {
    const now = getSetting(player.config, f.path);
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
    return el('label', {}, f.label, input);
  }), title === 'Subtitles' && subtitleKey(), title === 'Privacy' && el('p', { class: 'hint' }, 'History, settings and your subtitle key are stored only in this browser.'))),
  el('button', { type: 'button', class: 'text', id: 'reset', onclick: () => {
    if (!confirm('Put every setting back to how it was? Your history stays.')) return;
    write('lumen:custom', {});
    player.save();
    location.reload();
  } }, 'Reset all settings'));
  keep(custom);
}
function subtitleKey() {
  const { setup } = subtitleService, box = el('div', { class: 'key' });
  if (!setup) return box;
  const input = el('input', { type: 'password', autocomplete: 'off', 'aria-label': setup.label, placeholder: setup.ready() ? 'Key saved' : 'Paste your key' }) as HTMLInputElement;
  const save = el('button', { type: 'button', onclick: async () => {
    await setup.save(input.value);
    input.value = '';
    input.placeholder = setup.ready() ? 'Key saved' : 'Paste your key';
  } }, 'Save');
  box.append(el('b', {}, setup.label), el('div', {}, input, save), el('small', {}, setup.hint));
  return box;
}
if (custom.theme?.accent) document.documentElement.style.setProperty('--accent', custom.theme.accent);
$('closePanel').addEventListener('click', () => showPanel(false));
$('copy').addEventListener('click', async (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  try { await navigator.clipboard.writeText($('config').textContent!); b.textContent = 'Copied'; } catch { b.textContent = 'Select and copy'; }
  setTimeout(() => { b.textContent = 'Copy'; }, 1500);
});
