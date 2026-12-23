import { describe, expect, it, vi } from 'vitest';
import { Player, menuRows, playerButtons, upgradeOptions, type EngineSink, type MediaEngine, type PlayerOptions, type StorageAdapter } from '../src';

const memory = (data: Record<string, string> = {}): StorageAdapter & { data: Record<string, string> } => ({
  data, get: (k) => data[k] ?? null, set: (k, v) => { data[k] = v; }, remove: (k) => { delete data[k]; },
});
function setup(options?: PlayerOptions, extra?: Partial<MediaEngine>) {
  let sink!: EngineSink;
  const engine = {
    name: 'fake', features: { pip: true, volume: true }, attach: (s: EngineSink) => { sink = s; }, load: vi.fn(), unload: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(),
    setVolume: vi.fn(), setRate: vi.fn(), setQuality: vi.fn(), setMaxHeight: vi.fn(), setAudioTrack: vi.fn(), setTextTrack: vi.fn(), destroy: vi.fn(), ...extra,
  } satisfies MediaEngine;
  const player = new Player(engine, options);
  const start = async (src: string, duration = 1000) => { await player.load({ src, title: src, ref: src }); sink.update({ ready: true, duration }); };
  return { player, engine, start, at: (currentTime: number) => sink.update({ currentTime }), marks: () => player.getState().bookmarks };
}

describe('bookmarks', () => {
  it('are kept for each video, in order and once', async () => {
    const storage = memory(), t = setup({ storage });
    await t.start('a');
    t.at(90.7); t.player.addBookmark();
    t.at(30); t.player.addBookmark(); t.player.addBookmark();
    t.player.nameBookmark(90, '  The harbour ');
    expect(t.marks()).toEqual([{ time: 30 }, { time: 90, name: 'The harbour' }]);
    await t.start('b');
    expect(t.marks()).toEqual([]);
    t.player.addBookmark(5);
    const again = setup({ storage });
    await again.start('a');
    expect(again.marks()).toEqual([{ time: 30 }, { time: 90, name: 'The harbour' }]);
    expect((await again.player.allBookmarks()).map((e) => [e.title, e.marks.length])).toEqual([['b', 1], ['a', 2]]);
    const [, a] = await again.player.allBookmarks();
    await again.player.forgetBookmarks(a.key, 30);
    expect(again.marks()).toEqual([{ time: 90, name: 'The harbour' }]);
    again.player.removeBookmark(90);
    expect((await again.player.allBookmarks()).map((e) => e.title)).toEqual(['b']);
  });
  it('leave no trace in incognito mode', async () => {
    const storage = memory(), t = setup({ storage, incognito: true });
    await t.start('a');
    t.player.addBookmark(10);
    expect(t.marks()).toHaveLength(1);
    expect(await t.player.allBookmarks()).toEqual([]);
  });
  it('can be opened, named and removed in the menu', async () => {
    const t = setup();
    await t.start('a');
    t.at(61);
    const rows = () => menuRows(t.player, 'bookmarks');
    expect(rows().map((r) => r.id)).toEqual(['addBookmark', 'hint']);
    const add = rows()[0];
    if (add.kind === 'action') add.run();
    const row = rows().find((r) => r.id === 'at:61')!;
    expect(row).toMatchObject({ kind: 'choice', label: '1:01' });
    if (row.kind !== 'choice') return;
    row.extras![0].run();
    const name = rows().find((r) => r.id === 'name:61')!;
    if (name.kind === 'input') name.submit('Here');
    expect(rows().find((r) => r.id === 'at:61')).toMatchObject({ label: 'Here', detail: '1:01' });
    row.select();
    expect(t.engine.seek).toHaveBeenLastCalledWith(61);
    row.extras![1].run();
    expect(t.marks()).toEqual([]);
  });
});

describe('the place of the buttons', () => {
  const names = (t: ReturnType<typeof setup>, place: 'top' | 'bottom') => playerButtons(t.player, place).map((b) => b.name);
  it('follows the settings', async () => {
    const t = setup();
    await t.start('a');
    expect(names(t, 'top')).toEqual(['sleep', 'bookmarks', 'pip', 'settings']);
    expect(names(t, 'bottom')).toEqual(['lock', 'fit', 'fullscreen']);
    const rows = menuRows(t.player, 'buttons'), pip = rows.find((r) => r.id === 'layout.buttons.pip')!;
    if (pip.kind === 'options') pip.pick(1);
    t.player.configure({ layout: { buttons: { speed: 'bottom', bookmarks: 'off' } } });
    expect(names(t, 'top')).toEqual(['sleep', 'settings']);
    expect(names(t, 'bottom')).toEqual(['pip', 'speed', 'lock', 'fit', 'fullscreen']);
    // A hidden button is still in the menu; one that an app turned off is nowhere.
    expect(menuRows(t.player, 'root').map((r) => r.id)).toContain('bookmarks');
    t.player.configure({ controls: { bookmarks: false, pip: false } });
    expect(menuRows(t.player, 'root').map((r) => r.id)).not.toContain('bookmarks');
    expect(names(t, 'bottom')).not.toContain('pip');
  });
  it('takes over what was switched off before', () => {
    expect(upgradeOptions({ controls: { pip: false, lock: true, title: false }, layout: { seekButtons: 'center' } })).toEqual({ controls: { title: false }, layout: { seekButtons: 'center', buttons: { pip: 'off' } } });
  });
});

describe('channels', () => {
  it('are offered where the sound can be changed', async () => {
    const without = setup(), t = setup({}, { tunes: true });
    await without.start('a'); await t.start('a');
    expect(menuRows(without.player, 'audio').some((r) => r.id === 'audio.channels')).toBe(false);
    const row = menuRows(t.player, 'audio').find((r) => r.id === 'audio.channels')!;
    if (row.kind === 'options') row.pick(1);
    expect(t.player.config.audio.channels).toBe('mono');
  });
});
