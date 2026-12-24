// The web player in a window of its own, with files from the file manager and updates from GitHub.
const { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { randomUUID } = require('node:crypto');
const { createReadStream, promises: fs } = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');

const PAGE = path.join(__dirname, 'page'), HOME = 'app://lumen/';
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|ogv|ogg|mp3|m4a|flac|wav|opus)$/i, BESIDE = /\.(srt|vtt)$/i;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.srt': 'text/plain', '.vtt': 'text/vtt', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/ogg' };

// Its own address keeps history and settings, and lets the page use what browsers keep for secure pages.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();

/** The page can only read files that were opened, each under a random name. */
const opened = new Map();
const share = (file) => { const id = randomUUID(); opened.set(id, file); return `${HOME}file/${id}${path.extname(file)}`; };

async function serve(request) {
  const { pathname } = new URL(request.url), shared = /^\/file\/([\w-]{36})/.exec(pathname);
  const file = shared ? opened.get(shared[1]) : path.join(PAGE, path.normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname)));
  if (!file || (!shared && !file.startsWith(PAGE + path.sep))) return new Response(null, { status: 404 });
  try {
    const { size } = await fs.stat(file), headers = { 'Content-Type': types[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes' };
    const asked = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
    let from = 0, to = size - 1;
    if (asked && (asked[1] || asked[2])) {
      if (asked[1]) { from = Number(asked[1]); if (asked[2]) to = Math.min(to, Number(asked[2])); } else from = Math.max(0, size - Number(asked[2]));
      if (from > to) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      headers['Content-Range'] = `bytes ${from}-${to}/${size}`;
    }
    headers['Content-Length'] = String(size ? to - from + 1 : 0);
    const body = size ? Readable.toWeb(createReadStream(file, { start: from, end: to })) : null;
    return new Response(body, { status: headers['Content-Range'] ? 206 : 200, headers });
  } catch { return new Response(null, { status: 404 }); }
}

/** Videos named on the command line, with the subtitle files that lie next to them. */
async function describe(args, folder) {
  const list = [];
  for (const arg of args) {
    const file = path.resolve(folder, arg.startsWith('file://') ? decodeURIComponent(new URL(arg).pathname) : arg);
    if (arg.startsWith('-') || !VIDEO.test(file)) continue;
    try {
      const { size, mtimeMs } = await fs.stat(file), start = path.basename(file, path.extname(file)).toLowerCase();
      const beside = (await fs.readdir(path.dirname(file))).filter((n) => BESIDE.test(n) && n.toLowerCase().startsWith(start));
      list.push({ name: path.basename(file), size, modified: Math.trunc(mtimeMs), url: share(file), subtitles: beside.map((name) => ({ name, url: share(path.join(path.dirname(file), name)) })) });
    } catch { /* moved, or not ours to read */ }
  }
  return list;
}

let window = null, waiting = [];
const show = (list) => { if (!list.length) return; waiting = list; window?.webContents.send('open', list); };
ipcMain.handle('waiting', () => { const list = waiting; waiting = []; return list; });

function open() {
  window = new BrowserWindow({
    width: 1180, height: 760, minWidth: 380, minHeight: 420, backgroundColor: '#0c0d10', title: 'Lumen Player', icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, spellcheck: false },
  });
  // Links lead to the browser, never to another page in here.
  window.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(HOME)) { e.preventDefault(); if (/^https?:/.test(url)) void shell.openExternal(url); } });
  window.on('closed', () => { window = null; });
  void window.loadURL(HOME);
}

function update() {
  if (!app.isPackaged) return;
  autoUpdater.on('error', () => {}); // offline, or nothing released yet
  autoUpdater.on('update-downloaded', async ({ version, releaseNotes }) => {
    // GitHub sends them as a web page.
    const notes = typeof releaseNotes !== 'string' ? '' : releaseNotes.replace(/<li>\s*/g, '• ').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\n\s*\n/g, '\n').trim();
    const { response } = await dialog.showMessageBox({ type: 'info', message: `Version ${version} is ready`, detail: `${notes ? `What is new\n${notes}\n\n` : ''}Lumen restarts to finish the update.`, buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1 });
    if (response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.checkForUpdates()?.catch(() => {});
}

app.on('second-instance', async (_e, argv, folder) => { show(await describe(argv.slice(1), folder)); if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
app.on('window-all-closed', () => app.quit());
void app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', serve);
  const allowed = new Set(['fullscreen', 'fileSystem', 'clipboard-sanitized-write', 'screen-wake-lock', 'speaker-selection']);
  session.defaultSession.setPermissionRequestHandler((_w, name, answer) => answer(allowed.has(name)));
  waiting = await describe(process.argv.slice(app.isPackaged ? 1 : 2), process.cwd());
  open();
  update();
});
