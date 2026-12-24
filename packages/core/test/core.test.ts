import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Player, cuesAt, detectType, formatTime, markerAction, menuRows, mergeConfig, defaultConfig, parseCues, parseThumbnails,
  type EngineSink, type MediaEngine, type MediaItem, type PlayerOptions, type StorageAdapter,
} from '../src';

function setup(options?: PlayerOptions) {
  let sink!: EngineSink;
  const engine = {
    name: 'fake', features: { pip: false, volume: true },
    attach: (s: EngineSink) => { sink = s; },
    load: vi.fn(), unload: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(), setVolume: vi.fn(), setRate: vi.fn(),
    setQuality: vi.fn(), setMaxHeight: vi.fn(), setAudioTrack: vi.fn(), setTextTrack: vi.fn(), setIdle: vi.fn(), destroy: vi.fn(),
  } satisfies MediaEngine;
  const player = new Player(engine, options);
  const start = async (item: string | MediaItem | MediaItem[], duration = 100) => {
    await player.load(item, { autoplay: true });
    sink.update({ ready: true, duration });
    sink.update({ paused: false });
  };
  return { player, engine, start, get sink() { return sink; } };
}
const memory = (init: Record<string, string> = {}): StorageAdapter & { data: Record<string, string> } => ({
  data: init, get(k) { return this.data[k] ?? null; }, set(k, v) { this.data[k] = v; }, remove(k) { delete this.data[k]; },
});

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('helpers', () => {
  it('detects stream types, including signed and proxied links', () => {
    expect(detectType('https://a.b/x/master.m3u8?token=1')).toBe('hls');
    expect(detectType('https://a.b/x.mpd#t')).toBe('dash');
    expect(detectType('https://a.b/movie.mp4?from=list.m3u8')).toBe('file');
    expect(detectType('https://a.b/proxy?url=https%3A%2F%2Fc%2Flive.m3u8')).toBe('hls');
    expect(detectType('blob:https://a.b/123')).toBe('file');
  });
  it('formats time', () => {
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3661)).toBe('1:01:01');
    expect(formatTime(65, true)).toBe('0:01:05');
    expect(formatTime(NaN)).toBe('0:00');
  });
  it('parses SRT and VTT and strips markup', () => {
    const srt = parseCues('\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hi</i> &amp; <script>bye\r\n\r\n2\r\n00:01:00,000 --> 00:01:01,000\r\nTwo\r\nlines');
    expect(srt).toEqual([{ start: 1.5, end: 3, text: 'Hi & bye' }, { start: 60, end: 61, text: 'Two\nlines' }]);
    expect(parseCues('WEBVTT\n\n00:01.000 --> 00:02.000 line:0\nA')).toEqual([{ start: 1, end: 2, text: 'A' }]);
  });
  it('finds overlapping cues and the next change', () => {
    const cues = [{ start: 1, end: 5, text: 'a' }, { start: 2, end: 3, text: 'b' }, { start: 9, end: 10, text: 'c' }];
    expect(cuesAt(cues, 2.5)).toEqual({ lines: ['a', 'b'], next: 3 });
    expect(cuesAt(cues, 6)).toEqual({ lines: [], next: 9 });
  });
  it('parses thumbnail storyboards', () => {
    expect(parseThumbnails('WEBVTT\n\n00:00.000 --> 00:05.000\ns.jpg#xywh=160,0,160,90', 'https://a.b/t/x.vtt'))
      .toEqual([{ start: 0, end: 5, url: 'https://a.b/t/s.jpg', x: 160, y: 0, w: 160, h: 90 }]);
  });
  it('merges config deeply without touching the defaults', () => {
    const c = mergeConfig(defaultConfig, { theme: { accent: 'red' }, rates: [1] });
    expect([c.theme.accent, c.theme.radius, c.rates]).toEqual(['red', defaultConfig.theme.radius, [1]]);
    expect(defaultConfig.theme.accent).not.toBe('red');
  });
});

describe('player', () => {
  it('ignores a load that was replaced while it was being prepared', async () => {
    const t = setup();
    let release!: () => void;
    t.player.use({ name: 'slow', setup: ({ transformItem }) => transformItem((i) =>
      i.src === 'a' ? new Promise((r) => { release = () => r(i); }) : i) });
    const first = t.player.load('a');
    await vi.advanceTimersByTimeAsync(0);
    await t.player.load('b');
    release();
    await first;
    expect(t.engine.load.mock.calls.map(([i]) => i.src)).toEqual(['b']);
  });
  it('resumes, and forgets the position at the end', async () => {
    const storage = memory({ 'lumen:pos:film': '[42,100]' });
    const t = setup({ storage });
    await t.start({ src: 'x.mp4', id: 'film' });
    expect(t.engine.load.mock.calls[0][1]).toBe(42);
    t.sink.update({ currentTime: 60 });
    expect(storage.data['lumen:pos:film']).toBe('[60,100]');
    t.sink.ended();
    expect(storage.data['lumen:pos:film']).toBeUndefined();
  });
  it('never writes the raw URL to storage', async () => {
    const storage = memory();
    const t = setup({ storage });
    await t.start('https://cdn/x.mp4?token=secret');
    t.sink.update({ currentTime: 30 });
    const keys = Object.keys(storage.data).join() + Object.values(storage.data).join();
    expect(keys).toContain('lumen:pos:');
    expect(keys).not.toContain('secret');
  });
  it('restores preferences', async () => {
    const t = setup({ storage: memory({ 'lumen:prefs': '{"volume":0.3,"rate":1.5}' }) });
    await t.player.load('a');
    expect(t.player.getState()).toMatchObject({ volume: 0.3, rate: 1.5 });
  });
  it('moves through a playlist and stops at the end', async () => {
    const t = setup();
    await t.start(['a', 'b'].map((src) => ({ src })));
    t.sink.ended();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.player.getState()).toMatchObject({ index: 1, wantsPlay: true });
    t.sink.update({ ready: true });
    t.sink.ended();
    expect(t.player.getState()).toMatchObject({ index: 1, ended: true, wantsPlay: false });
  });
  it('shows external subtitles on time, between progress updates', async () => {
    const t = setup();
    await t.start({ src: 'a', textTracks: [{ label: 'English', language: 'en', default: true, content: '1\n00:00:01,000 --> 00:00:02,000\nHello' }] });
    await vi.advanceTimersByTimeAsync(0);
    t.sink.update({ currentTime: 0.5 });
    expect(t.player.getState().cues).toEqual([]);
    vi.advanceTimersByTime(510);
    expect(t.player.getState().cues).toEqual(['Hello']);
    vi.advanceTimersByTime(1000);
    expect(t.player.getState().cues).toEqual([]);
    t.player.setTextOffset(5);
    t.sink.update({ currentTime: 6.5 });
    expect(t.player.getState().cues).toEqual(['Hello']);
  });
  it('picks subtitle and audio languages from the config', async () => {
    const t = setup({ preferredTextLanguage: 'fr', preferredAudioLanguage: 'am' });
    await t.start('a');
    t.sink.update({ engineTextTracks: [{ id: '0', label: 'EN', language: 'en' }, { id: '1', label: 'FR', language: 'fr-CA' }] });
    t.sink.update({ audioTracks: [{ id: '0', label: 'EN', language: 'en' }, { id: '1', label: 'AM', language: 'am' }], audioTrackId: '0' });
    expect(t.engine.setTextTrack).toHaveBeenLastCalledWith('1');
    expect(t.engine.setAudioTrack).toHaveBeenCalledWith('1');
  });
  it('hides controls only while playing, and tells the engine it is idle', async () => {
    const t = setup();
    await t.start('a');
    t.player.hold('menu', true);
    vi.advanceTimersByTime(5000);
    expect(t.player.getState().controlsVisible).toBe(true);
    t.player.hold('menu', false);
    vi.advanceTimersByTime(3000);
    expect(t.player.getState().controlsVisible).toBe(false);
    expect(t.engine.setIdle).toHaveBeenLastCalledWith(true);
    t.player.hold('drag', false);
    expect(t.player.getState().controlsVisible).toBe(false);
    t.sink.update({ paused: true });
    vi.advanceTimersByTime(9000);
    expect(t.player.getState().controlsVisible).toBe(true);
  });
  it('caps quality when the battery is low', () => {
    const t = setup({ power: { maxHeight: 1080 } });
    expect(t.engine.setMaxHeight).toHaveBeenLastCalledWith(1080);
    t.player.setDeviceLowPower(true);
    expect(t.engine.setMaxHeight).toHaveBeenLastCalledWith(720);
    t.player.configure({ power: { saver: 'off' } });
    expect(t.engine.setMaxHeight).toHaveBeenLastCalledWith(1080);
  });
  it('offers skip intro, and next episode at the credits', async () => {
    const t = setup();
    await t.start([{ src: 'a', markers: [{ kind: 'intro', start: 5, end: 20 }, { kind: 'credits', start: 90, end: 100 }] }, { src: 'b' }]);
    t.sink.update({ currentTime: 6 });
    markerAction(t.player)!.run();
    expect(t.engine.seek).toHaveBeenLastCalledWith(20);
    t.sink.update({ currentTime: 91 });
    expect(markerAction(t.player)!.label).toBe('Next episode');
  });
  it('reports errors and can retry from the same place', async () => {
    const t = setup();
    await t.start('a');
    t.sink.update({ currentTime: 33 });
    t.sink.error({ code: 'decode' });
    expect(t.player.getState().status).toBe('error');
    t.player.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.engine.load).toHaveBeenLastCalledWith(expect.objectContaining({ src: 'a' }), 33);
  });
  it('builds menus from what the video offers', async () => {
    const t = setup();
    await t.start('a');
    expect(menuRows(t.player, 'root').map((r) => r.id)).toEqual(['tiles', '#play', 'bookmarks', 'speed', 'sleep', 'markers', '#see', 'fit', '#player', 'details', 'buttons', 'customise']);
    t.sink.update({ qualities: [{ id: '1', height: 1080 }, { id: '0', height: 480 }] });
    expect(menuRows(t.player, 'root').map((r) => r.id)).toEqual(['tiles', '#play', 'bookmarks', 'speed', 'sleep', 'markers', '#see', 'quality', 'fit', '#player', 'details', 'buttons', 'customise']);
  });
  it('stops everything on destroy', async () => {
    const t = setup();
    await t.start('a');
    const seen = vi.fn();
    t.player.subscribe(seen);
    t.player.destroy();
    t.sink.update({ currentTime: 5 });
    vi.advanceTimersByTime(10000);
    expect(seen).not.toHaveBeenCalled();
    expect(t.engine.destroy).toHaveBeenCalledOnce();
  });
});
