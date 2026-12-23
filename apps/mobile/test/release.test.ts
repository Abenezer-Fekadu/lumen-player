import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import app from '../app.json';
import notes from '../src/notes.json';
import { linesOf, newer, read as readAll, type Answer } from '../src/release';

const read = (a: Answer, mine: string) => readAll([a], mine);
const hash = 'a'.repeat(64);
const answer = (more = {}) => ({ tag_name: 'v1.10.0', body: '## New\n**Faster** lists', assets: [{ name: 'lumen-player.html', browser_download_url: 'https://github.com/a/b/page', size: 1 }, { name: 'lumen-player.apk', browser_download_url: 'https://github.com/a/b/app', size: 40e6, digest: `sha256:${hash}` }], ...more });

describe('updates', () => {
  it('compares versions as numbers', () => {
    expect(newer('1.10.0', '1.9.9')).toBe(true);
    expect(newer('1.9.9', '1.10.0')).toBe(false);
    expect(newer('1.0.0', '1.0.0')).toBe(false);
  });
  it('reads a newer release', () => {
    expect(read(answer(), '1.9.0')).toEqual({ version: '1.10.0', news: [{ version: '1.10.0', lines: ['New', 'Faster lists'] }], url: 'https://github.com/a/b/app', size: 40e6, sha256: hash });
  });
  it('leaves out what cannot be installed', () => {
    expect(read(answer(), '1.10.0')).toBeNull();
    expect(read(answer({ prerelease: true }), '1.0.0')).toBeNull();
    expect(read(answer({ assets: [] }), '1.0.0')).toBeNull();
    expect(read(answer({ tag_name: 'nightly' }), '1.0.0')).toBeNull();
    expect(read(answer({ assets: [{ name: 'x.apk', browser_download_url: 'https://example.com/x.apk', size: 1 }] }), '1.0.0')).toBeNull();
  });
  it('tells what changed in every version since the installed one', () => {
    const list = [answer(), answer({ tag_name: 'v1.9.1', body: '- Two' }), answer({ tag_name: 'v1.9.0', body: '- One' })];
    expect(readAll(list, '1.9.0')?.news.map((n) => n.version)).toEqual(['1.10.0', '1.9.1']);
    // One without an app cannot be offered, nor what it changed.
    expect(readAll([answer({ tag_name: 'v2.0.0', assets: [] }), ...list], '1.9.0')).toMatchObject({ version: '1.10.0', news: [{ version: '1.10.0' }, { version: '1.9.1' }] });
  });
  it('carries the whole changelog, up to this version', () => {
    const parts = readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8').split(/^## /m).slice(1);
    expect(notes).toEqual(parts.map((p) => { const [version, ...rest] = p.split('\n'); return { version, lines: linesOf(rest.join('\n')) }; }));
    expect(notes[0].version).toBe(app.expo.version);
  });
});
