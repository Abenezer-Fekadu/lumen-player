// Prints what CHANGELOG.md says about a version: node tools/notes.mjs 1.2.0
import { readFileSync } from 'node:fs';

const part = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).find((p) => p.split('\n')[0].trim() === process.argv[2]);
if (!part) throw new Error(`CHANGELOG.md says nothing about ${process.argv[2]}`);
console.log(part.split('\n').slice(1).join('\n').trim());
