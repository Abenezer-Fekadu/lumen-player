import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Player, type EngineSink, type MediaEngine, type MediaItem, type PlayerOptions } from '../src';

function setup(options: PlayerOptions = {}) {
  const data: Record<string, string> = {}, storage = { get: (k: string) => data[k] ?? null, set: (k: string, v: string) => { data[k] = v; }, remove: (k: string) => { delete data[k]; } };
  let sink!: EngineSink, at = 0;
  const engine = {
    name: 'fake', features: { pip: true, volume: true }, attach: (s: EngineSink) => { sink = s; }, load: vi.fn(), unload: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(),
    setVolume: vi.fn(), setRate: vi.fn(), setQuality: vi.fn(), setMaxHeight: vi.fn(), setAudioTrack: vi.fn(), setTextTrack: vi.fn(), destroy: vi.fn(),
  } satisfies MediaEngine;
  const player = new Player(engine, { storage, remember: { plays: true }, ...options });
  return {
    player, data,
    start: async (id: string, artist = '', duration = 200, more: Partial<MediaItem> = {}) => { at = 0; await player.load({ src: `${id}.mp3`, id, title: id, subtitle: artist, sound: true, ref: id, ...more }); sink.update({ ready: true, duration, paused: false, currentTime: 0 }); },
    /** Lets `seconds` pass, with a report every `step`. */
    hear: (seconds: number, step = 1) => { for (let n = 0; n < seconds; n += step) { vi.advanceTimersByTime(step * 1000); sink.update({ currentTime: at += step }); } },
    jump: (to: number) => sink.update({ currentTime: at = to }), pause: () => sink.update({ paused: true }),
  };
}
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(new Date(2026, 5, 10, 21, 0)); });
afterEach(() => { vi.useRealTimers(); });

describe('the year in music', () => {
  it('counts songs, artists and time', async () => {
    const t = setup();
    await t.start('a', 'Mulatu'); t.hear(100);
    await t.start('b', 'Selam'); t.hear(40); t.pause();
    await t.start('a', 'mulatu'); t.hear(50);
    const y = (await t.player.listened())!;
    expect(y).toMatchObject({ year: 2026, plays: 3, seconds: 190 });
    expect(y.songs.map((s) => [s.key, s.plays, s.seconds])).toEqual([['a', 2, 150], ['b', 1, 40]]);
    expect(y.artists.map((a) => [a.name.toLowerCase(), a.plays])).toEqual([['mulatu', 2], ['selam', 1]]);
    expect(y.months[5]).toBe(190);
    expect(y.hours[21]).toBe(190);
  });
  it('does not count what was only tried, or skipped over', async () => {
    const t = setup();
    await t.start('a'); t.hear(10);
    await t.start('b'); t.hear(5); t.jump(150); t.hear(10);
    expect(await t.player.listened()).toBeNull(); // no song was heard long enough
    await t.start('c', '', 20); t.hear(12); // half of a short one is enough
    expect((await t.player.listened())!.songs.map((s) => s.key)).toEqual(['c']);
  });
  it('believes rare reports while the app is away', async () => {
    const t = setup();
    await t.start('a'); t.hear(60, 20);
    expect((await t.player.listened())!.songs[0]).toMatchObject({ plays: 1, seconds: 60 });
  });
  it('counts a song on repeat every time', async () => {
    const t = setup();
    await t.start('a', '', 40); t.hear(39); t.jump(0); t.hear(39);
    expect((await t.player.listened())!.songs[0].plays).toBe(2);
  });
  it('adds what was heard elsewhere, once', async () => {
    const t = setup(), at = Date.now(), item = { src: 'a.mp3', id: 'a', title: 'Tizita', subtitle: 'Mulatu', sound: true, ref: 'a' };
    await t.player.addListened([
      { item: { ...item, id: 'b', title: 'Ambassel' }, at: at - 90_000, time: 200, duration: 200, finished: true, seconds: 200, heard: 200, play: true, counted: true },
      { item, at: at - 30_000, time: 60, duration: 200, finished: false, seconds: 60, heard: 60, play: true, counted: true },
      { item, at, time: 90, duration: 200, finished: false, seconds: 30, heard: 90, play: false, counted: true },
    ]);
    expect((await t.player.history()).map((e) => [e.key, e.time, e.finished])).toEqual([['a', 90, false], ['b', 200, true]]);
    expect(JSON.parse(t.data['lumen:pos:a'])).toEqual([90, 200]);
    await t.start('a', 'Mulatu'); t.hear(60); // it goes on here
    const y = (await t.player.listened())!;
    expect([y.plays, y.seconds, y.songs.find((x) => x.key === 'a')!.plays]).toEqual([2, 350, 1]);
    // An older note does not move the place back.
    t.pause(); t.player.save();
    await t.player.load({ src: 'c.mp3', id: 'c', sound: true });
    await t.player.addListened([{ item, at: at - 5000, time: 12, duration: 200, finished: false, seconds: 1, heard: 1, play: false, counted: false }]);
    expect((await t.player.history())[0].time).not.toBe(12);
  });
  it('keeps the time of a song that was heard in short parts', async () => {
    const t = setup();
    await t.player.addListened([{ item: { src: 'b', id: 'b', sound: true }, at: Date.now(), time: 28, duration: 200, finished: false, seconds: 28, heard: 28, play: false, counted: false }, { item: { src: 'b', id: 'b', sound: true }, at: Date.now(), time: 33, duration: 200, finished: false, seconds: 5, heard: 33, play: true, counted: true }]);
    expect((await t.player.listened())!.songs.map((s) => [s.key, s.plays, s.seconds])).toEqual([['b', 1, 33]]);
  });
  it('adds only what is remembered', async () => {
    const t = setup({ remember: { plays: false, history: false, position: false } });
    await t.player.addListened([{ item: { src: 'a', id: 'a' }, at: Date.now(), time: 90, duration: 200, finished: false, seconds: 90, heard: 90, play: true, counted: true }]);
    expect(Object.keys(t.data)).toEqual([]);
  });
  it('leaves videos, incognito mode and those who do not want it alone', async () => {
    const video = setup();
    await video.start('a', '', 200, { sound: false }); video.hear(100);
    for (const t of [video, setup({ incognito: true }), setup({ remember: { plays: false } })]) {
      if (t !== video) { await t.start('a'); t.hear(100); }
      expect(await t.player.listened()).toBeNull();
      expect(Object.keys(t.data).some((k) => k.startsWith('lumen:plays'))).toBe(false);
    }
  });
  it('can be forgotten', async () => {
    const t = setup();
    await t.start('a'); t.hear(100);
    await t.player.forgetListened();
    expect(await t.player.listened()).toBeNull();
  });
});
