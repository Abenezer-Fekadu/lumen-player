import { createPlayer, icons, openFiles, type PlayerOptions, type PlayerPlugin } from '@lumen-player/web';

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
    player.addControl({ id: 'customise', slot: 'top', label: 'Customise', icon: 'M4 20a1 1 0 0 0 1 1h3.2a2 2 0 0 0 1.4-.6L20.300 9.700a2.400 2.400 0 0 0 0-3.400l-2.600-2.600a2.400 2.400 0 0 0-3.400 0L3.600 14.400A2 2 0 0 0 3 15.800V20zm11-13.600 2.600 2.600-9.600 9.600H5v-2.600z', onPress: () => showPanel(!!panel.hidden) });
    player.addControl({ id: 'close', slot: 'top', label: 'Close video', icon: icons.close, onPress: () => player.unload() });
  },
};

let custom = read<PlayerOptions>('lumen:custom', {});
const player = createPlayer('#stage', { ...custom, autoplay: true, plugins: [appButtons] });
player.on('itemchange', (item) => {
  start.hidden = !!item;
  document.title = item?.title ? `${item.title} – Lumen` : 'Lumen Player';
  if (item) document.querySelector('lumen-player')?.focus({ preventScroll: true });
  else { showPanel(false); renderRecent(); }
});

/** Keeps the controls on screen while they are being changed. */
function showPanel(on: boolean) {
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
  write('lumen:recent', [url.href, ...read<string[]>('lumen:recent', []).filter((u) => u !== url.href)].slice(0, 6));
  const name = decodeURIComponent(url.pathname.split('/').pop() || '').replace(/\.[^.]+$/, '');
  void player.load({ src: url.href, title: /^(|index|main|master|manifest|playlist|video|stream)$/i.test(name) ? url.hostname : name });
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

function renderRecent() {
  const recent = read<string[]>('lumen:recent', []);
  $('recent').hidden = !recent.length;
  $('recent').querySelector('ul')!.replaceChildren(...recent.map((url) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button';
    b.textContent = b.title = url.replace(/^https?:\/\//, '');
    b.addEventListener('click', () => openLink(url));
    li.append(b);
    return li;
  }));
}
$('clear').addEventListener('click', () => { write('lumen:recent', []); renderRecent(); });
renderRecent();

// ---- customise ----
type Field = { path: string; label: string } & ({ type: 'color' | 'check' } | { type: 'range'; min: number; max: number; step: number } | { type: 'select'; options: [string, unknown][] });
const groups: [string, Field[]][] = [
  ['Look', [
    { path: 'theme.accent', label: 'Accent', type: 'color' },
    { path: 'theme.surface', label: 'Menus', type: 'color' },
    { path: 'theme.radius', label: 'Corners', type: 'range', min: 0, max: 28, step: 2 },
    { path: 'theme.scale', label: 'Control size', type: 'range', min: 0.8, max: 1.4, step: 0.1 },
    { path: 'theme.fontFamily', label: 'Font', type: 'select', options: [['System', null], ['Serif', 'Georgia, serif'], ['Mono', 'ui-monospace, monospace'], ['Rounded', 'ui-rounded, "SF Pro Rounded", system-ui']] },
    { path: 'subtitles.color', label: 'Subtitle colour', type: 'color' },
  ]],
  ['Behaviour', [
    { path: 'seekStep', label: 'Skip by', type: 'select', options: [5, 10, 15, 30].map((n) => [`${n} seconds`, n]) },
    { path: 'hideDelay', label: 'Hide controls after', type: 'select', options: [2, 3, 5, 8].map((n) => [`${n} seconds`, n * 1000]) },
    { path: 'remember.position', label: 'Resume where I stopped', type: 'check' },
    { path: 'autoNext', label: 'Play next automatically', type: 'check' },
  ]],
  ['Battery', [
    { path: 'power.saver', label: 'Battery saver', type: 'select', options: [['Automatic', 'auto'], ['On', 'on'], ['Off', 'off']] },
    { path: 'power.maxHeight', label: 'Highest quality', type: 'select', options: [['No limit', null], ['1080p', 1080], ['720p', 720], ['480p', 480]] },
  ]],
  ['Buttons', [
    { path: 'controls.seekButtons', label: 'Skip back and forward', type: 'check' }, { path: 'controls.volume', label: 'Volume', type: 'check' },
    { path: 'controls.time', label: 'Time', type: 'check' }, { path: 'controls.subtitles', label: 'Subtitles', type: 'check' },
    { path: 'controls.fit', label: 'Fill screen', type: 'check' }, { path: 'controls.pip', label: 'Picture in picture', type: 'check' },
    { path: 'controls.title', label: 'Title', type: 'check' },
  ]],
];

const at = (path: string) => path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], player.config);
function change(path: string, value: unknown) {
  const patch = path.split('.').reduceRight<unknown>((v, k) => ({ [k]: v }), value) as PlayerOptions;
  player.configure(patch);
  const [group, key] = path.split('.') as [keyof PlayerOptions, string | undefined];
  custom = { ...custom, [group]: key ? { ...(custom[group] as object | undefined), [key]: value } : value };
  write('lumen:custom', custom);
  showConfig();
}
const showConfig = () => { $('config').textContent = Object.keys(custom).length ? JSON.stringify(custom, null, 2) : '{}'; };

$('custom').append(...groups.map(([name, fields]) => {
  const set = document.createElement('fieldset'), legend = document.createElement('legend');
  legend.textContent = name;
  set.append(legend, ...fields.map((f) => {
    const label = document.createElement('label');
    label.append(f.label);
    if (f.type === 'select') {
      const s = document.createElement('select');
      f.options.forEach(([text, value], i) => s.add(new Option(text, String(i), false, value === at(f.path))));
      s.addEventListener('change', () => change(f.path, f.options[Number(s.value)][1]));
      label.append(s);
    } else {
      const i = document.createElement('input');
      if (f.type === 'check') { i.type = 'checkbox'; i.checked = at(f.path) as boolean; }
      else {
        i.type = f.type;
        if (f.type === 'range') Object.assign(i, { min: f.min, max: f.max, step: f.step });
        i.value = String(at(f.path));
      }
      i.addEventListener(f.type === 'check' ? 'change' : 'input', () =>
        change(f.path, f.type === 'check' ? i.checked : f.type === 'range' ? Number(i.value) : i.value));
      label.append(i);
    }
    return label;
  }));
  return set;
}));
showConfig();
$('closePanel').addEventListener('click', () => showPanel(false));
$('copy').addEventListener('click', async (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  try { await navigator.clipboard.writeText($('config').textContent!); b.textContent = 'Copied'; } catch { b.textContent = 'Select and copy'; }
  setTimeout(() => { b.textContent = 'Copy'; }, 1500);
});
