// Bundles the player and both streaming libraries into one HTML file that works offline from file:// in any WebView.
import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';

const root = fileURLToPath(new URL('..', import.meta.url));
const result = await build({
  root, configFile: false, logLevel: 'warn', publicDir: false,
  build: { write: false, target: 'es2020', chunkSizeWarningLimit: 5000, lib: { entry: `${root}/scripts/embed-entry.js`, formats: ['iife'], name: 'LumenEmbedPage' } },
});
const js = [result].flat()[0].output.find((o) => o.type === 'chunk').code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
await writeFile(`${root}/dist/lumen-embed.html`, `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<!-- Origins allowed to control this page from an iframe, separated by spaces. -->
<meta name="lumen-origins" content="">
<title>Player</title>
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}lumen-player{width:100%;height:100%;aspect-ratio:auto}</style>
</head><body><script>${js}</script></body></html>
`);
console.log(`dist/lumen-embed.html ${(js.length / 1024).toFixed(0)} KB`);
