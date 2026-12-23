// Gathers what the app is made of in out/: the shell in one file, and the built web player. With --pack, also makes the packages.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('out', { recursive: true, force: true });
mkdirSync('out');
await build({ entryPoints: ['main.cjs'], outfile: 'out/main.cjs', bundle: true, platform: 'node', target: 'node22', external: ['electron'], minify: true });
cpSync('preload.cjs', 'out/preload.cjs');
cpSync('../mobile/assets/icon.png', 'out/icon.png');
cpSync('../web/dist', 'out/page', { recursive: true, filter: (f) => !f.endsWith('lumen-player.html') });
if (process.argv.includes('--pack')) {
  // One version for every app, so that a release fits them all.
  const { version } = JSON.parse(readFileSync('../mobile/app.json', 'utf8')).expo;
  execFileSync('electron-builder', ['--linux', '--x64', '--publish', 'never', `-c.extraMetadata.version=${version}`], { stdio: 'inherit' });
}
