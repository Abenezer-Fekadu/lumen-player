import { describe, expect, it } from 'vitest';
import { newer, read } from '../src/release';

const hash = 'a'.repeat(64);
const answer = (more = {}) => ({ tag_name: 'v1.10.0', body: '## New\n**Faster** lists', assets: [{ name: 'lumen-player.html', browser_download_url: 'https://github.com/a/b/page', size: 1 }, { name: 'lumen-player.apk', browser_download_url: 'https://github.com/a/b/app', size: 40e6, digest: `sha256:${hash}` }], ...more });

describe('updates', () => {
  it('compares versions as numbers', () => {
    expect(newer('1.10.0', '1.9.9')).toBe(true);
    expect(newer('1.9.9', '1.10.0')).toBe(false);
    expect(newer('1.0.0', '1.0.0')).toBe(false);
  });
  it('reads a newer release', () => {
    expect(read(answer(), '1.9.0')).toEqual({ version: '1.10.0', notes: 'New\nFaster lists', url: 'https://github.com/a/b/app', size: 40e6, sha256: hash });
  });
  it('leaves out what cannot be installed', () => {
    expect(read(answer(), '1.10.0')).toBeNull();
    expect(read(answer({ prerelease: true }), '1.0.0')).toBeNull();
    expect(read(answer({ assets: [] }), '1.0.0')).toBeNull();
    expect(read(answer({ tag_name: 'nightly' }), '1.0.0')).toBeNull();
    expect(read(answer({ assets: [{ name: 'x.apk', browser_download_url: 'https://example.com/x.apk', size: 1 }] }), '1.0.0')).toBeNull();
  });
});
