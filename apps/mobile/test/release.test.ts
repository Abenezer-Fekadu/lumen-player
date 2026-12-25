import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import app from '../app.json';
import notes from '../src/notes.json';
import { between, datesOf, linesOf, newer, pointOf, read as readAll, type Answer } from '../src/release';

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
    expect(read(answer(), '1.9.0')).toEqual({ version: '1.10.0', news: [{ version: '1.10.0', lines: ['New', '**Faster** lists'] }], url: 'https://github.com/a/b/app', size: 40e6, sha256: hash });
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
  it('tells what an update changed, and when versions came out', () => {
    const list = ['1.3.0', '1.2.0', '1.1.0', '1.0.0'].map((version) => ({ version, lines: [] }));
    expect(between(list, '1.0.0', '1.2.0').map((n) => n.version)).toEqual(['1.2.0', '1.1.0']);
    expect(between(list, '1.2.0', '1.2.0')).toEqual([]);
    expect(datesOf([answer({ published_at: '2026-12-25T06:00:00Z' }), answer({ tag_name: 'v1.0.0' })])).toEqual({ '1.10.0': '2026-12-25T06:00:00Z' });
  });
  it('tells what is bold', () => {
    expect(pointOf('**Repeat a part:** choose **Start here** twice.')).toEqual({ lead: 'Repeat a part', rest: [{ text: 'Choose ', bold: false }, { text: 'Start here', bold: true }, { text: ' twice.', bold: false }] });
    expect(pointOf('**Out of time?** Move them.').lead).toBe('Out of time?');
    expect(pointOf('A new icon.')).toEqual({ lead: '', rest: [{ text: 'A new icon.', bold: false }] });
  });
  it('carries the whole changelog, up to this version', () => {
    const parts = readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8').split(/^## /m).slice(1);
    expect(notes).toEqual(parts.map((p) => { const [version, ...rest] = p.split('\n'); return { version, lines: linesOf(rest.join('\n')) }; }));
    // The next version may be written about before it is out.
    expect(newer(app.expo.version, notes[0].version)).toBe(false);
    expect(notes.some((n) => n.version === app.expo.version)).toBe(true);
    expect(notes.flatMap((n) => n.lines).filter((l) => (l.split('**').length - 1) % 2)).toEqual([]);
  });
});
