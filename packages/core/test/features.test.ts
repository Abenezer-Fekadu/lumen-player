import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Player, SubtitleError, getSetting, historyLabel, defaultConfig, menuRows, openSubtitles, parseTitle, settingGroups, withSetting,
  type AudioCompanion, type EngineSink, type MediaEngine, type MediaItem, type PlayerOptions, type StorageAdapter, type SubtitleProvider,
} from '../src';

const memory = (data: Record<string, string> = {}): StorageAdapter & { data: Record<string, string> } => ({
  data, get: (k) => data[k] ?? null, set: (k, v) => { data[k] = v; }, remove: (k) => { delete data[k]; },
});
function setup(options?: PlayerOptions, extra?: Partial<MediaEngine>) {
  let sink!: EngineSink;
  const audio = { at: 0, playing: false, time: () => audio.at, play: vi.fn(() => { audio.playing = true; }), pause: vi.fn(() => { audio.playing = false; }),
    seek: vi.fn((t: number) => { audio.at = t; }), setRate: vi.fn(), setVolume: vi.fn(), destroy: vi.fn() } satisfies AudioCompanion & Record<string, unknown>;
  let audioError = () => {};
  const engine = {
    name: 'fake', features: { pip: false, volume: true, brightness: true }, attach: (s: EngineSink) => { sink = s; },
    load: vi.fn(), unload: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(), setVolume: vi.fn(), setRate: vi.fn(), setQuality: vi.fn(),
    setMaxHeight: vi.fn(), setAudioTrack: vi.fn(), setTextTrack: vi.fn(), destroy: vi.fn(), setBrightness: vi.fn(),
    openAudio: vi.fn((_t, onError: () => void) => { audioError = onError; return audio; }), ...extra,
  } satisfies MediaEngine;
  const player = new Player(engine, options);
  const start = async (item: string | MediaItem | MediaItem[], duration = 1000) => {
    await player.load(item, { autoplay: true });
    sink.update({ ready: true, duration });
    sink.update({ paused: false });
  };
  const at = (currentTime: number) => sink.update({ currentTime });
  return { player, engine, audio, start, at, state: () => player.getState(), failAudio: () => audioError(), get sink() { return sink; } };
}
const settle = () => vi.advanceTimersByTimeAsync(0);
beforeEach(() => void vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('intro and outro', () => {
  it('finds them by chapter name', async () => {
    const t = setup();
    await t.start({ src: 'a', chapters: [{ start: 0, title: 'Previously on' }, { start: 20, title: 'Opening' }, { start: 80, title: 'The Introduction of Tom' }, { start: 900, title: 'End credits' }] });
    expect(t.state().markers).toEqual([{ kind: 'recap', start: 0, end: 20 }, { kind: 'intro', start: 20, end: 80 }, { kind: 'credits', start: 900, end: 1000 }]);
  });
  it('keeps what the viewer marks for the whole series, the outro counted from the end', async () => {
    const storage = memory(), t = setup({ storage });
    await t.start({ src: 'e1', series: 'show' });
    t.at(5); t.player.setMark('introStart');
    t.at(65); t.player.setMark('introEnd');
    t.at(950); t.player.setMark('outro');
    await t.start({ src: 'e2', series: 'show' }, 2000);
    expect(t.state().markers).toEqual([{ kind: 'intro', start: 5, end: 65 }, { kind: 'credits', start: 1950, end: 2000 }]);
    await t.start({ src: 'other' });
    expect(t.state().markers).toEqual([]);
    await t.start({ src: 'e1', series: 'show' });
    t.player.setMark(null);
    expect(t.state().markers).toEqual([]);
    expect(Object.keys(storage.data).filter((k) => k.startsWith('lumen:marks'))).toEqual([]);
  });
  it('skips by itself once, and not when the viewer goes back to watch', async () => {
    const t = setup({ autoSkip: true });
    await t.start([{ src: 'a', markers: [{ kind: 'intro', start: 10, end: 60 }, { kind: 'credits', start: 900, end: 1000 }] }, 'b']);
    t.at(10.2); await settle();
    expect(t.engine.seek).toHaveBeenLastCalledWith(60);
    t.player.seek(20); t.at(21); await settle();
    expect(t.state().currentTime).toBe(21);
    t.at(901); await settle();
    expect(t.state().index).toBe(1);
  });
});

describe('audio files', () => {
  const item: MediaItem = { src: 'a', audioTracks: [{ label: 'Amharic', language: 'am', src: 'am.mp3' }] };
  it('plays one in step with the muted video and goes back', async () => {
    const t = setup();
    await t.start(item);
    expect(t.state().audioTracks.map((a) => a.label)).toEqual(['Original audio', 'Amharic']);
    t.at(50);
    t.player.setAudioTrack('ext:0');
    expect(t.audio.at).toBe(50);
    expect(t.engine.setVolume).toHaveBeenLastCalledWith(1, true);
    expect(t.audio.setVolume).toHaveBeenLastCalledWith(1, false);
    t.sink.update({ waiting: true }); expect(t.audio.playing).toBe(false);
    t.sink.update({ waiting: false }); expect(t.audio.playing).toBe(true);
    t.player.setRate(1.5); expect(t.audio.setRate).toHaveBeenLastCalledWith(1.5);
    t.player.seek(200); expect(t.audio.at).toBe(200);
    t.audio.at = 201.1; t.audio.seek.mockClear();
    t.at(201); expect(t.audio.seek).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000);
    t.at(204); expect(t.audio.seek).toHaveBeenCalledWith(204);
    t.player.setAudioOffset(0.5); expect(t.audio.at).toBe(203.5);
    t.player.setAudioTrack('main');
    expect(t.audio.destroy).toHaveBeenCalled();
    expect(t.engine.setVolume).toHaveBeenLastCalledWith(1, false);
  });
  it('is chosen by language, and falls back when it cannot be played', async () => {
    const t = setup({ preferredAudioLanguage: 'am' }), notices: string[] = [];
    t.player.on('notice', (n) => notices.push(n));
    await t.start(item);
    expect(t.state().audioTrackId).toBe('ext:0');
    t.failAudio();
    expect([t.state().audioTrackId, notices.length]).toEqual(['main', 1]);
    expect(t.engine.setVolume).toHaveBeenLastCalledWith(1, false);
  });
});

describe('track names', () => {
  it('shows languages instead of technical names', async () => {
    const t = setup();
    await t.start('a');
    t.sink.update({ audioTracks: [{ id: '0', label: 'stream_5', language: 'en' }, { id: '1', label: 'fr', language: 'fr' }, { id: '2', label: 'stream_6', language: 'en' }, { id: '3', label: 'Commentary', language: 'en' }, { id: '4', label: '5' }] });
    expect(t.state().audioTracks.map((a) => a.label)).toEqual(['English', 'Français', 'English 2', 'Commentary', '5']);
  });
});

describe('history label', () => {
  const now = new Date(2026, 4, 10, 15, 0).getTime(), min = 60_000;
  const at = (ago: number, finished = false) => historyLabel({ key: 'k', time: 1390, duration: 6120, at: now - ago, finished } as never, now);
  it('says where and when', () => {
    expect(at(0)).toBe('Stopped at 0:23:10 of 1:42:00, just now');
    expect(at(min)).toMatch(/, 1 minute ago$/);
    expect(at(120 * min)).toMatch(/, 2 hours ago$/);
    expect(at(16 * 60 * min)).toMatch(/, yesterday$/);
    expect(at(3 * 1440 * min, true)).toBe('Watched 3 days ago');
  });
});

describe('history', () => {
  it('records where each video stopped, latest first', async () => {
    const storage = memory(), t = setup({ storage });
    await t.start({ src: 'https://a/b.mp4?secret=1', title: 'One' });
    t.at(300); t.player.pause(); t.sink.update({ paused: true });
    await t.start({ src: 'two', title: 'Two', ref: 'two' });
    t.at(40); t.player.unload();
    const list = await t.player.history();
    expect(list.map((e) => [e.title, e.time, e.duration, e.finished, e.ref])).toEqual([['Two', 40, 1000, false, 'two'], ['One', 300, 1000, false, undefined]]);
    expect(JSON.stringify(storage.data)).not.toContain('secret');
    await t.player.clearHistory(list[1].key);
    expect((await t.player.history()).length).toBe(1);
    expect(Object.keys(storage.data).filter((k) => k.startsWith('lumen:pos')).length).toBe(1);
  });
  it('knows what was finished, survives bad data, and can be off', async () => {
    const t = setup({ storage: memory({ 'lumen:history': '{oops' }) });
    await t.start('a'); t.at(999); t.sink.ended();
    expect((await t.player.history())[0].finished).toBe(true);
    const off = setup({ storage: memory(), remember: { history: false } });
    await off.start('a'); off.at(50); off.player.unload();
    expect(await off.player.history()).toEqual([]);
  });
});

describe('lost connection', () => {
  it('reconnects where it was with what the viewer had chosen', async () => {
    const t = setup();
    await t.start({ src: 'a', audioTracks: [{ label: 'Dub', src: 'd.mp3' }] });
    t.player.addTextTrack({ label: 'Mine', content: '1\n00:00:01,000 --> 00:10:00,000\nHi' });
    t.player.setAudioTrack('ext:0');
    t.at(120);
    t.sink.error({ code: 'network' });
    expect([t.state().status, t.state().reconnecting, t.state().currentTime]).toEqual(['loading', true, 120]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.engine.load).toHaveBeenLastCalledWith(expect.objectContaining({ src: 'a' }), 120);
    t.sink.update({ ready: true, duration: 1000 }); t.sink.update({ paused: false });
    await settle();
    expect(t.state()).toMatchObject({ status: 'ready', reconnecting: false, textTrackId: 'ext:0', audioTrackId: 'ext:0', cues: ['Hi'] });
  });
  it('gives up after a few tries, and at once when nothing ever played', async () => {
    const t = setup({ reconnect: 2 });
    await t.start('a');
    for (let i = 0; i < 3; i++) { t.sink.error({ code: 'network' }); await vi.advanceTimersByTimeAsync(20000); }
    expect(t.state().status).toBe('error');
    await t.player.load('b'); t.sink.error({ code: 'network' });
    expect(t.state().status).toBe('error');
  });
});

describe('sleep timer', () => {
  it('pauses after the time, or stays on this video at its end', async () => {
    const t = setup();
    await t.start(['a', 'b']);
    t.player.setSleep(15);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect([t.state().wantsPlay, t.state().sleep]).toEqual([false, null]);
    t.sink.update({ paused: true }); t.sink.update({ paused: false });
    t.player.setSleep('end'); t.sink.ended();
    expect([t.state().index, t.state().ended, t.state().sleep]).toEqual([0, true, null]);
  });
});

describe('subtitle search', () => {
  const srt = '1\n00:00:01,000 --> 00:00:02,000\nHi';
  const provider = (over: Partial<SubtitleProvider> = {}): SubtitleProvider =>
    ({ name: 'x', search: async () => [{ id: '7', label: 'Release', language: 'am' }], download: async () => srt, ...over });
  it('searches by title, adds the choice, and has it again next time', async () => {
    const storage = memory(), search = vi.fn(provider().search), t = setup({ storage, subtitleProvider: provider({ search }) });
    const item = { src: 'f', title: 'Some.Show.S01E02.1080p' };
    await t.start(item);
    await t.player.searchSubtitles({ language: 'am' });
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ title: 'Some Show', season: 1, episode: 2, language: 'am' }));
    await t.player.downloadSubtitle('7');
    expect(t.state().textTracks.map((x) => x.label)).toEqual(['Release']);
    await settle();
    await t.start('else'); expect(t.state().textTracks).toEqual([]);
    await t.start(item); expect(t.state().textTracks.map((x) => x.label)).toEqual(['Release']);
    const saved: string[] = [];
    t.player.configure({ files: { save: (name) => void saved.push(name) } });
    await t.player.saveSubtitle();
    expect(saved).toEqual(['Some.Show.S01E02.1080p.am.srt']);
  });
  it('tells a bad key, a limit and a dead service apart', async () => {
    const t = setup({ subtitleProvider: provider({ search: async () => { throw new SubtitleError('key'); } }) });
    await t.start({ src: 'f', title: 'Film' });
    await t.player.searchSubtitles();
    expect(t.state().subtitleSearch.error).toBe('key');
    t.player.configure({ subtitleProvider: provider({ download: async () => '<html>oops</html>' }) });
    await t.player.searchSubtitles(); await t.player.downloadSubtitle('7');
    expect([t.state().subtitleSearch.error, t.state().textTracks.length]).toEqual(['network', 0]);
  });
  it('talks to OpenSubtitles and asks the viewer for a key first', async () => {
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      calls.push([url, init]);
      if (url.includes('/subtitles?')) return Response.json({ data: [{ attributes: { language: 'en', release: 'Rel', download_count: 5, files: [{ file_id: 9 }] } }, { attributes: { files: [] } }] });
      return url.endsWith('/download') ? Response.json({ link: 'https://dl/x' }) : new Response(srt);
    });
    const storage = memory(), p = openSubtitles({ storage, baseUrl: 'https://api' });
    expect(p.setup!.ready()).toBe(false);
    await p.setup!.save(' abc ');
    const found = await p.search({ title: 'Some Show', season: 1, episode: 2, language: 'en', item: { src: 'x' } });
    expect(calls[0][0]).toBe('https://api/subtitles?episode_number=2&languages=en&order_by=download_count&query=some+show&season_number=1');
    expect(calls[0][1].headers).toMatchObject({ 'Api-Key': 'abc' });
    expect(found).toEqual([{ id: '9', label: 'Rel', language: 'en', detail: '↓ 5' }]);
    expect(await p.download(found[0])).toBe(srt);
    expect(calls[2][1].headers).toBeUndefined(); // the key goes to the API only
    vi.stubGlobal('fetch', async () => new Response('', { status: 406 }));
    await expect(p.download(found[0])).rejects.toMatchObject({ code: 'limit' });
  });
  it('reads titles', () => {
    expect(parseTitle('The Long Way (2019) [1080p]')).toEqual({ title: 'The Long Way', year: 2019 });
    expect(parseTitle('show_name_2x05_hdtv.mkv')).toEqual({ title: 'show name', season: 2, episode: 5 });
    expect(parseTitle('2012')).toEqual({ title: '2012' });
    expect(parseTitle('Home video 1080p WEB')).toEqual({ title: 'Home video' });
  });
});

describe('settings', () => {
  it('only offers options that exist, and changes one at a time', () => {
    const fields = settingGroups.flatMap((g) => g.fields);
    for (const f of fields) expect(getSetting(defaultConfig, f.path), f.path).not.toBe(undefined);
    expect(withSetting({ theme: { scale: 1 } }, 'theme.accent', 'red')).toEqual({ theme: { scale: 1, accent: 'red' } });
  });
  it('gives brightness back to the device when the player closes', async () => {
    const t = setup();
    await t.start('a');
    t.player.setBrightness(0.3); expect(t.engine.setBrightness).toHaveBeenLastCalledWith(0.3);
    t.player.unload(); expect(t.engine.setBrightness).toHaveBeenLastCalledWith(null);
  });
  it('offers ways to add files only when the app can', async () => {
    const t = setup();
    await t.start('a');
    expect(menuRows(t.player, 'root').map((r) => r.id)).not.toContain('audio');
    t.player.configure({ files: { pick: async () => [{ name: 'dub.fr.mp3', src: 'u' }] } });
    expect(menuRows(t.player, 'root').map((r) => r.id)).toEqual(expect.arrayContaining(['audio', 'subtitles']));
    await t.player.pickTracks('audio');
    expect(t.state().audioTracks.at(-1)).toMatchObject({ label: 'dub.fr', language: 'fr' });
  });
});

describe('the volume of the device', () => {
  const phone = (level: number) => ({ level, get: () => phone1.level, set: (v: number) => { phone1.level = v; } });
  let phone1: { level: number };
  it('is what the slider shows and moves, and is never changed by itself', async () => {
    const deviceVolume = phone(0.4); phone1 = deviceVolume;
    const t = setup({ storage: memory({ 'lumen:prefs': JSON.stringify({ volume: 0.9, muted: true }) }) }, { deviceVolume });
    await t.start('a'); await settle();
    expect([t.state().volume, t.state().muted, phone1.level]).toEqual([0.4, false, 0.4]);
    expect(t.engine.setVolume).toHaveBeenLastCalledWith(1, false);
    t.player.setVolume(0);
    expect([phone1.level, t.state().muted]).toEqual([0, true]);
    expect(t.engine.setVolume).toHaveBeenLastCalledWith(1, false);
    phone1.level = 0.6; // the buttons on the phone
    t.player.syncLevels();
    expect([t.state().volume, t.state().muted]).toEqual([0.6, false]);
  });
});
