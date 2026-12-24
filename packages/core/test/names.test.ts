import { expect, it } from 'vitest';
import { alike, inLatin, known } from '../src/names';
import { lrclib, speakerIcon } from '../src';

it('knows a name however it is spelled', () => {
  expect([inLatin('ትዝታ'), inLatin('ፍቅር'), known('ቴዲ አፍሮ'), known('አስቴር አወቀ'), known('Adele')]).toEqual(['tizita', 'fikir', 'Teddy Afro', 'Aster Aweke', 'Adele']);
  for (const [a, b] of [['ትዝታ', 'Tezeta'], ['Tizita', 'Tezeta'], ['በሰባ ደረጃ', 'Beseba Dereja'], ['Lambadina', 'ላምባዲና']]) expect([a, b, alike(a, b)]).toEqual([a, b, true]);
  for (const [a, b] of [['Tizita', 'Yehager Tizita'], ['Hello', 'Halo'], ['Nafkot', 'Ayzoh'], ['Abebe', 'Babi']]) expect([a, b, alike(a, b)]).toEqual([a, b, false]);
});

it('only takes lyrics by itself that surely fit', async () => {
  const real = globalThis.fetch, t = (id: number, trackName: string, artistName: string, duration: number) => ({ id, trackName, artistName, duration, plainLyrics: 'x', syncedLyrics: null });
  const all = [t(1, 'Yehager Tizita', 'Aster Aweke', 268), t(2, 'Aster Aweke - Tezeta (Official Video)', 'Aster Aweke', 401), t(3, 'Tizita', 'Somebody Else', 400)];
  globalThis.fetch = (async () => ({ ok: true, status: 200, json: async () => all })) as unknown as typeof fetch;
  try {
    const ask = async (title: string, artist?: string, duration?: number) => { const [x] = await lrclib().search({ title, artist, duration }); return [x.id, x.sure]; };
    expect(await ask('ትዝታ', 'አስቴር አወቀ', 400)).toEqual(['2', true]);
    expect(await ask('Tizita', 'Aster Aweke', 268)).not.toContain(true);
    expect((await ask('Nafkot', 'Aster Aweke', 396))[1]).toBe(false);
    expect(await ask('Tizita', undefined, 400)).toEqual(['3', true]);
  } finally { globalThis.fetch = real; }
});

it('gives every speaker its sign', () => {
  const of = (kind: string, name = '') => speakerIcon({ id: '1', kind, name } as never);
  expect([of('phone'), of('headphones'), of('bluetooth', 'Galaxy Buds2'), of('bluetooth', 'JBL Flip 6'), of('bluetooth', 'Toyota'), of('bluetooth', 'X'), of('usb'), of('tv')])
    .toEqual(['handset', 'headphones', 'headphones', 'speaker', 'car', 'bluetooth', 'usb', 'tv']);
});
