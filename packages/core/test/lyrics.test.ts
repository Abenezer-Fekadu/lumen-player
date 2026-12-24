import { expect, test } from 'vitest';
import { lineAt, lrclib, parseLyrics, pickLine, songOf } from '../src';

const same = (a: unknown, b: unknown) => expect(a).toEqual(b);

test('reads timed lyrics, with several times on a line, word times and an offset', () => {
  const l = parseLyrics('[ar:Someone]\n[offset:500]\n[00:10.50]One\n[00:20.5][01:00.500] <00:20.50>Again <00:21.00>now\r\n[00:15]\n');
  same(l.synced, true);
  same(l.lines, [{ time: 10, text: 'One' }, { time: 14.5, text: '' }, { time: 20, text: 'Again now' }, { time: 60, text: 'Again now' }]);
  same([0, 10, 14, 19.9, 20, 500].map((t) => lineAt(l, t)), [-1, 0, 0, 1, 2, 3]);
});

test('reads plain lyrics and keeps the gaps between verses', () => {
  const l = parseLyrics('\n[Chorus]\nOne\n\nTwo\n\n');
  same(l.synced, false);
  same(l.lines.map((x) => x.text), ['[Chorus]', 'One', '', 'Two']);
  same(lineAt(l, 10), -1);
});

test('finds the song in the name of a file, and trusts the file more', () => {
  const of = (n: string, t = {}) => { const s = songOf(n, t); return [s.artist, s.title]; };
  same(of('03. Adele - Hello.mp3'), ['Adele', 'Hello']);
  same(of('Queen_-_Bohemian_Rhapsody_(Remastered 2011) [Official Video]'), ['Queen', 'Bohemian Rhapsody']);
  same(of('07 - Night Song.flac'), [undefined, 'Night Song']);
  same(of('99 Problems'), [undefined, '99 Problems']);
  same(of('track01', { title: 'Hello', artist: 'Adele' }), ['Adele', 'Hello']);
  same(of('x', { title: 'Adele - Hello (Lyrics)' }), ['Adele', 'Hello']);
  same(of('1999.mp3'), [undefined, '1999']);
});

test('prefers the recording of the same length with timed words, and says when the network fails', async () => {
  const real = globalThis.fetch, asked: string[] = [];
  const t = (id: number, duration: number, syncedLyrics: string | null, artistName = 'Adele') => ({ id, trackName: 'Hello', artistName, duration, plainLyrics: 'Hello', syncedLyrics });
  try {
    globalThis.fetch = (async (u: string) => { asked.push(String(u)); return new Response(JSON.stringify([t(1, 200, '[00:01]a', 'Lionel'), t(2, 340, '[00:01]b'), t(3, 296, null), t(4, 295, '[00:01]c'), { ...t(5, 295, null), plainLyrics: null }])); }) as typeof fetch;
    const found = await lrclib().search({ title: 'Hello', artist: 'Adele', duration: 296 });
    same(found[0].id, '4');
    same(found.some((x) => x.id === '5'), false);
    expect(asked[0]).toMatch(/track_name=Hello&artist_name=Adele$/);
    globalThis.fetch = (async () => { throw new TypeError('offline'); }) as typeof fetch;
    await expect(lrclib().search({ title: 'x' })).rejects.toMatchObject({ code: 'network' });
  } finally { globalThis.fetch = real; }
});

test('lines to share stay together, six at the most', () => {
  same(pickLine(null, 4), [4, 4]);
  same(pickLine([4, 4], 6), [4, 6]);
  same(pickLine([4, 6], 2), [2, 6]);
  same(pickLine([2, 6], 9), [9, 9]); // too far: starts again there
  same(pickLine([2, 6], 2), [3, 6]);
  same(pickLine([2, 6], 6), [2, 5]);
  same(pickLine([2, 6], 3), [3, 6]);
  same(pickLine([2, 6], 5), [2, 5]);
  same(pickLine([4, 4], 4), null);
});
