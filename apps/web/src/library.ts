import { belongs, icons, isAudio, isSubtitle, isVideo, formatTime, readSubtitle, type HistoryEntry, type IconName, type MediaItem, type Player, type PlayerPlugin } from '@lumen-player/web';

// ---- small helpers ----
type Child = Node | string | null | false | undefined;
export function el(tag: string, props: Record<string, string | boolean | EventListener> = {}, ...children: Child[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...children.filter((c): c is Node | string => !!c));
  return e;
}
export const glyph = (name: IconName) => {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
  return t.content.firstChild!;
};
const base = (name: string) => name.replace(/\.[^.]+$/, '');
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
export function ago(at: number) {
  const s = (at - Date.now()) / 1000;
  const [n, unit]: [number, Intl.RelativeTimeFormatUnit] = s > -60 ? [0, 'second'] : s > -3600 ? [s / 60, 'minute'] : s > -86400 ? [s / 3600, 'hour'] : s > -30 * 86400 ? [s / 86400, 'day'] : [s / (30 * 86400), 'month'];
  return relative.format(Math.round(n), unit);
}
const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
export const stopped = (e: HistoryEntry) =>
  e.finished ? `Watched ${ago(e.at)}` : `Stopped at ${formatTime(e.time, e.duration >= 3600)} of ${formatTime(e.duration)}, ${ago(e.at)}`;
export const progress = (e: HistoryEntry) =>
  el('span', { class: 'progress', 'aria-hidden': 'true' }, el('i', { style: `width:${e.finished ? 100 : Math.min(100, (e.time / Math.max(1, e.duration)) * 100)}%` }));

// ---- folders ----
interface FileRef { name: string; get(): Promise<File> }
interface Folder { name: string; list(): Promise<{ folders: Folder[]; files: FileRef[] }> }
interface Root { id: string; folder: Folder; handle?: DirHandle }
type DirHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  queryPermission?(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'read' }): Promise<PermissionState>;
};

const fromHandle = (handle: DirHandle): Folder => ({
  name: handle.name,
  async list() {
    const folders: Folder[] = [], files: FileRef[] = [];
    for await (const h of handle.values()) {
      if (h.name.startsWith('.')) continue;
      if (h.kind === 'directory') folders.push(fromHandle(h as DirHandle));
      else files.push({ name: h.name, get: () => (h as FileSystemFileHandle).getFile() });
    }
    return { folders, files };
  },
});

/** For browsers that hand over a whole folder as a flat list. */
function fromList(list: File[], prefix: string, name: string): Folder {
  return {
    name,
    async list() {
      const inside = list.filter((f) => f.webkitRelativePath.startsWith(prefix));
      const names = new Set(inside.map((f) => f.webkitRelativePath.slice(prefix.length)).filter((p) => p.includes('/')).map((p) => p.split('/')[0]));
      return {
        folders: [...names].map((n) => fromList(inside, `${prefix}${n}/`, n)),
        files: inside.filter((f) => !f.webkitRelativePath.slice(prefix.length).includes('/')).map((f) => ({ name: f.name, get: async () => f })),
      };
    },
  };
}

/** Folder handles can only be kept in IndexedDB. */
function db<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((ok, no) => {
    const open = indexedDB.open('lumen', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('folders');
    open.onerror = () => no(open.error);
    open.onsuccess = () => {
      const request = run(open.result.transaction('folders', mode).objectStore('folders'));
      request.onsuccess = () => { ok(request.result); open.result.close(); };
      request.onerror = () => { no(request.error); open.result.close(); };
    };
  });
}

interface Row { ref: FileRef; id: string; size: number; modified: number }
type Sort = 'name' | 'modified' | 'size' | 'watched';

export interface Library {
  /** Resolves the placeholders below to real files just before they play. */
  plugin: PlayerPlugin;
  refresh(): Promise<void>;
  /** Opens an item from the history. False when its folder is not available. */
  openRef(ref: string): Promise<boolean>;
  add(): void;
}

/** Browses folders and shows where each video last stopped. */
export function createLibrary(box: HTMLElement, getPlayer: () => Player, say: (text: string) => void): Library {
  const picker = el('input', { type: 'file', hidden: true, webkitdirectory: true, multiple: true, id: 'folder' }) as HTMLInputElement;
  let roots: Root[] = [], path: Folder[] = [], root: Root | null = null, rows: Row[] = [], folders: Folder[] = [], others: FileRef[] = [];
  let sort: Sort = 'name', filter = '', opening = 0;

  // Files are opened one at a time, when they play.
  const waiting = new Map<string, { ref: FileRef; beside: FileRef[]; only: boolean }>();
  let urls: string[] = [];
  const release = () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; };
  const plugin: PlayerPlugin = {
    name: 'library-files',
    setup({ player, transformItem }) {
      transformItem(async (item) => {
        release();
        const found = waiting.get(item.src);
        if (!found) return item;
        const url = (f: File) => { const u = URL.createObjectURL(f); urls.push(u); return u; };
        const near = found.beside.filter((f) => belongs(found.ref.name, f.name, found.only));
        const language = (n: string) => /\.([a-z]{2,3})$/i.exec(base(n))?.[1]?.toLowerCase();
        return {
          ...item, src: url(await found.ref.get()), type: 'file',
          textTracks: await Promise.all(near.filter((f) => isSubtitle(f.name)).map(async (f) => readSubtitle(await f.get()))),
          audioTracks: await Promise.all(near.filter((f) => isAudio(f.name)).map(async (f) => ({ label: base(f.name), language: language(f.name), src: url(await f.get()) }))),
        };
      });
      return player.on('itemchange', (item) => { if (!item) release(); });
    },
  };

  const pathName = () => [root!.id, ...path.slice(1).map((f) => f.name)].join('/');
  function play(id: string, list = sorted(rows, new Map())) {
    const beside = others, only = rows.length === 1, series = `dir:${pathName()}`;
    waiting.clear();
    const items = list.map((r): MediaItem => {
      const src = `lumen-file:${series}/${r.ref.name}`;
      waiting.set(src, { ref: r.ref, beside, only });
      return { src, id: r.id, title: base(r.ref.name), series, ref: `${series}/${r.ref.name}` };
    });
    void getPlayer().load(items, { index: Math.max(0, items.findIndex((i) => i.id === id)), autoplay: true });
  }

  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  function sorted(list: Row[], seen: Map<string, HistoryEntry>) {
    const by: Record<Sort, (a: Row, b: Row) => number> = {
      name: (a, b) => byName(a.ref, b.ref), modified: (a, b) => b.modified - a.modified, size: (a, b) => b.size - a.size,
      watched: (a, b) => (seen.get(b.id)?.at ?? 0) - (seen.get(a.id)?.at ?? 0) || byName(a.ref, b.ref),
    };
    return [...list].sort(by[sort]);
  }

  async function show(next: Folder[]) {
    const turn = ++opening;
    path = next;
    box.setAttribute('aria-busy', 'true');
    try {
      const inside = await path[path.length - 1].list();
      // Music gets its own rows only where there are no videos for it to go with.
      const videos = inside.files.filter((f) => isVideo(f.name)), music = inside.files.filter((f) => isAudio(f.name));
      const playable = videos.length ? videos : music;
      const read = await Promise.all(playable.map(async (ref): Promise<Row | null> => {
        try {
          const f = await ref.get();
          return { ref, id: `file:${f.name}:${f.size}:${f.lastModified}`, size: f.size, modified: f.lastModified };
        } catch { return null; } // moved or not readable
      }));
      if (turn !== opening) return;
      folders = inside.folders.sort(byName);
      others = inside.files.filter((f) => !playable.includes(f));
      rows = read.filter((r) => r !== null);
      filter = '';
    } catch {
      if (turn !== opening) return;
      say('That folder could not be opened. It may have been moved.');
      root = null; path = []; rows = []; folders = [];
    }
    box.removeAttribute('aria-busy');
    await draw();
  }

  async function enter(r: Root): Promise<boolean> {
    try {
      if (r.handle?.queryPermission && (await r.handle.queryPermission({ mode: 'read' })) !== 'granted' &&
        (await r.handle.requestPermission?.({ mode: 'read' })) !== 'granted') return false;
    } catch { return false; }
    root = r;
    await show([r.folder]);
    return root === r;
  }

  async function addRoot(folder: Folder, handle?: DirHandle) {
    let id = folder.name || 'Folder';
    if (handle) for (const r of roots) if (r.handle && (await r.handle.isSameEntry(handle))) return void enter(r);
    for (let n = 2; roots.some((r) => r.id === id); n++) id = `${folder.name} ${n}`;
    const r: Root = { id, folder, handle };
    roots = [...roots, r];
    if (handle) await db('readwrite', (s) => s.put(handle, id)).catch(() => {});
    void navigator.storage?.persist?.().catch(() => {});
    await enter(r);
  }
  const add = () => {
    const pick = (window as { showDirectoryPicker?: () => Promise<DirHandle> }).showDirectoryPicker;
    if (!pick) return picker.click();
    pick.call(window).then((h) => addRoot(fromHandle(h), h), (e: DOMException) => { if (e.name !== 'AbortError') picker.click(); });
  };
  picker.addEventListener('change', () => {
    const list = [...(picker.files ?? [])];
    picker.value = '';
    if (!list.length) return;
    const name = list[0].webkitRelativePath.split('/')[0];
    void addRoot(fromList(list, `${name}/`, name));
  });

  const list = el('ul', { class: 'rows' });
  async function drawRows(focus = false) {
    const seen = new Map((await getPlayer().history()).map((e) => [e.key, e]));
    const match = (n: string) => n.toLowerCase().includes(filter.toLowerCase());
    const row = (kind: 'folder' | 'file', name: string, meta: string, press: () => void, entry?: HistoryEntry, extra?: Node) =>
      el('li', { class: kind }, el('button', { type: 'button', onclick: press, title: name }, glyph(kind),
        el('span', { class: 'what' }, el('b', {}, name), meta && el('small', { class: entry ? 'seen' : '' }, meta), entry && progress(entry))), extra);
    const removeButton = (r: Root) => el('button', { type: 'button', class: 'x', 'aria-label': `Remove ${r.id} from this list`, title: 'Remove from this list', onclick: async () => {
      roots = roots.filter((x) => x !== r);
      await db('readwrite', (s) => s.delete(r.id)).catch(() => {});
      void draw();
    } }, glyph('close'));
    const items = !root
      ? roots.map((r) => row('folder', r.id, '', () => void enter(r).then((ok) => { if (!ok) say('Lumen needs your permission to read that folder.'); }), undefined, removeButton(r)))
      : [
        ...folders.filter((f) => match(f.name)).map((f) => row('folder', f.name, '', () => void show([...path, f]))),
        ...sorted(rows.filter((r) => match(r.ref.name)), seen).map((r) => {
          const e = seen.get(r.id);
          return row('file', r.ref.name, e ? stopped(e) : `${size(r.size)}, ${new Date(r.modified).toLocaleDateString()}`, () => play(r.id), e);
        }),
      ];
    list.replaceChildren(...items);
    if (root && !items.length) list.append(el('li', { class: 'none' }, filter ? 'Nothing here matches.' : 'No videos in this folder.'));
    if (focus) list.querySelector('button')?.focus();
  }

  async function draw() {
    const crumbs = el('nav', { class: 'crumbs', 'aria-label': 'Folder' },
      ...(root ? [el('button', { type: 'button', onclick: () => { root = null; path = []; void draw(); } }, 'Library'),
        ...path.map((f, i) => (i === path.length - 1 ? el('span', { 'aria-current': 'page' }, i ? f.name : root!.id) : el('button', { type: 'button', onclick: () => void show(path.slice(0, i + 1)) }, i ? f.name : root!.id)))] : []));
    const sorter = el('select', { 'aria-label': 'Sort by', onchange: (e) => { sort = (e.target as HTMLSelectElement).value as Sort; void drawRows(); } },
      ...([['name', 'Name'], ['watched', 'Last watched'], ['modified', 'Newest'], ['size', 'Largest']] as [Sort, string][]).map(([v, t]) => el('option', { value: v, selected: v === sort }, t)));
    const search = el('input', { type: 'search', placeholder: 'Filter', 'aria-label': 'Filter files', oninput: (e) => { filter = (e.target as HTMLInputElement).value; void drawRows(); } });
    box.replaceChildren(
      el('div', { class: 'between' }, root ? crumbs : el('h2', {}, 'Library'), el('button', { type: 'button', class: 'text', id: 'addFolder', onclick: add }, 'Add folder')),
      root ? el('div', { class: 'tools' }, search, sorter) : '', list,
      !root && !roots.length ? el('p', { class: 'hint' }, 'Add a folder to browse its videos here and see where you stopped in each one. Nothing is uploaded.') : '', picker);
    await drawRows();
  }

  const ready = db('readonly', (s) => s.getAll() as IDBRequest<DirHandle[]>)
    .then(async (handles) => {
      const ids = await db('readonly', (s) => s.getAllKeys());
      roots = handles.map((handle, i) => ({ id: String(ids[i]), handle, folder: fromHandle(handle) }));
    }, () => {}).then(draw);

  return {
    plugin, add,
    refresh: async () => { await ready; await drawRows(); },
    async openRef(ref) {
      await ready;
      const parts = ref.slice(4), r = roots.filter((x) => parts.startsWith(`${x.id}/`)).sort((a, b) => b.id.length - a.id.length)[0];
      if (!r || !(await enter(r))) return false;
      const names = parts.slice(r.id.length + 1).split('/'), file = names.pop();
      for (const n of names) {
        const next = folders.find((f) => f.name === n);
        if (!next) return false;
        await show([...path, next]);
      }
      const row = rows.find((x) => x.ref.name === file);
      if (row) play(row.id);
      return !!row;
    },
  };
}
