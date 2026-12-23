// Writes dist/lumen-player.html: the whole web app in one file that opens without a server.
import { build } from 'vite';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const out = await build({
  root, configFile: false, logLevel: 'warn', publicDir: false,
  build: { write: false, target: 'es2020', chunkSizeWarningLimit: 5000, lib: { entry: `${root}src/main.ts`, formats: ['iife'], name: 'LumenApp' } },
});
const js = [out].flat()[0].output.find((o) => o.type === 'chunk').code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const css = await readFile(`${root}src/app.css`, 'utf8');
const icon = `data:image/svg+xml;base64,${(await readFile(`${root}public/icon.svg`)).toString('base64')}`;
const html = (await readFile(`${root}index.html`, 'utf8'))
  .replace(/\s*<link rel="manifest".*?>/, '')
  .replace(/<link rel="stylesheet".*?>/, () => `<style>${css}</style>`)
  .replaceAll('./icon.svg', icon)
  .replace(/<script type="module".*?<\/script>/, () => `<script>${js}</script>`);
await writeFile(`${root}dist/lumen-player.html`, html);
