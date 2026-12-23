// Prints what CHANGELOG.md says about a version: node tools/notes.mjs 1.2.0
// Without a version, writes all of it to where the app shows it: node tools/notes.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const parts = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).slice(1).map((p) => { const [version, ...rest] = p.split('\n'); return { version: version.trim(), text: rest.join('\n').trim() }; });
if (process.argv[2]) {
  const part = parts.find((p) => p.version === process.argv[2]);
  if (!part) throw new Error(`CHANGELOG.md says nothing about ${process.argv[2]}`);
  console.log(part.text);
} else {
  const notes = parts.map(({ version, text }) => ({ version, lines: text.split('\n').map((l) => l.replace(/^- /, '')).filter(Boolean) }));
  writeFileSync('apps/mobile/src/notes.json', `${JSON.stringify(notes, null, 2)}\n`);
}
