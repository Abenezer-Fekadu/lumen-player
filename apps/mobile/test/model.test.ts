import { describe, expect, it } from 'vitest';
import { shownOf, toLibrary, type Found } from '../src/model';

const found = (uri: string, folder: string): Found => ({ uri, name: `${uri}.mp4`, duration: 1, modified: 1, width: 1, height: 1, size: 1, folder, path: `/storage/emulated/0/${folder}/${uri}.mp4` });

describe('hidden folders', () => {
  const all = toLibrary([found('a', 'Movies'), found('b', 'WhatsApp'), found('c', 'Movies/Trips')]);
  it('leaves out their videos, and only theirs', () => {
    const { videos, albums } = shownOf(all, ['WhatsApp', 'gone']);
    expect(videos.map((v) => v.uri)).toEqual(['a', 'c']);
    expect(albums.map((a) => a.id)).toEqual(['Movies', 'Movies/Trips']);
    expect(shownOf(all, ['Movies']).videos.map((v) => v.uri)).toEqual(['b', 'c']);
  });
  it('gives the same lists when nothing is hidden', () => expect(shownOf(all, []).videos).toBe(all.videos));
  it('keeps a video that another shown album has too', () => {
    const [a, b] = all.videos, inside = new Map([['x', [a, b]], ['y', [b]]]);
    expect(shownOf({ videos: all.videos, albums: [{ id: 'x', name: 'x', kind: 'album' }, { id: 'y', name: 'y', kind: 'album' }], inside }, ['x']).videos).toEqual([b, all.videos[2]]);
  });
});
