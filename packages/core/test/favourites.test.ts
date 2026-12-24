import { describe, expect, it, vi } from 'vitest';
import { menuRows, Player, type EngineSink, type MediaEngine, type PlayerOptions, type StorageAdapter } from '../src';

const memory = (data: Record<string, string> = {}): StorageAdapter & { data: Record<string, string> } => ({
  data, get: (k) => data[k] ?? null, set: (k, v) => { data[k] = v; }, remove: (k) => { delete data[k]; },
});
function setup(options?: PlayerOptions) {
  let sink!: EngineSink;
  const engine = {
    name: 'fake', features: { pip: true, volume: true }, attach: (s: EngineSink) => { sink = s; }, load: vi.fn(), unload: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(),
    setVolume: vi.fn(), setRate: vi.fn(), setQuality: vi.fn(), setMaxHeight: vi.fn(), setAudioTrack: vi.fn(), setTextTrack: vi.fn(), destroy: vi.fn(),
  } satisfies MediaEngine;
  const player = new Player(engine, options);
  const start = async (id: string, duration = 200) => { await player.load({ src: `${id}.mp3`, id, title: id, subtitle: 'Someone', ref: id, sound: true }); sink.update({ ready: true, duration }); };
  return { player, start, on: () => player.getState().favourite };
}

describe('favourites', () => {
  it('are kept, latest first, and known again', async () => {
    const storage = memory(), t = setup({ storage });
    await t.start('a');
    expect(t.on()).toBe(false);
    t.player.toggleFavourite();
    expect(t.on()).toBe(true);
    await t.start('b');
    expect(t.on()).toBe(false);
    t.player.toggleFavourite();
    const again = setup({ storage });
    await t.player.favourites();
    await again.start('a');
    expect(again.on()).toBe(true);
    const list = await again.player.favourites();
    expect(list.map((e) => e.key)).toEqual(['b', 'a']);
    expect(list[1]).toMatchObject({ title: 'a', subtitle: 'Someone', ref: 'a', sound: true, duration: 200 });
    again.player.toggleFavourite();
    expect(again.on()).toBe(false);
    expect((await again.player.favourites()).map((e) => e.key)).toEqual(['b']);
  });
  it('can be set from a list while something else plays', async () => {
    const t = setup({ storage: memory() }), changed = vi.fn();
    await t.start('a');
    t.player.on('favouriteschange', changed);
    await t.player.setFavourite({ src: 'x', id: 'c', title: 'c' }, true, 61.4);
    await t.player.setFavourite({ src: 'x', id: 'c', title: 'c' }, true, 61.4);
    expect(t.on()).toBe(false);
    expect((await t.player.favourites()).map((e) => [e.key, e.duration])).toEqual([['c', 61]]);
    await t.player.setFavourite({ src: 'a.mp3', id: 'a' }, true);
    expect(t.on()).toBe(true);
    await t.player.forgetFavourite('a');
    expect(t.on()).toBe(false);
    expect(changed).toHaveBeenCalledTimes(4);
  });
  it('are not offered without storage, in incognito mode or when turned off', async () => {
    for (const options of [{ storage: null }, { storage: memory(), incognito: true }, { storage: memory(), controls: { favourites: false } }] as PlayerOptions[]) {
      const t = setup(options);
      await t.start('a');
      t.player.toggleFavourite();
      expect(t.on()).toBe(false);
      expect(menuRows(t.player, 'song').some((r) => r.id === 'favourite')).toBe(false);
    }
    const t = setup({ storage: memory() });
    await t.start('a');
    expect(menuRows(t.player, 'song').find((r) => r.id === 'favourite')).toMatchObject({ icon: 'heartEmpty', label: 'Add to favourites' });
    expect(menuRows(t.player, 'root').some((r) => r.id === 'favourite')).toBe(true);
  });
  it('survive a broken note', async () => {
    const t = setup({ storage: memory({ 'lumen:favourites': '{oops' }) });
    expect(await t.player.favourites()).toEqual([]);
  });
});
