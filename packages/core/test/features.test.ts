import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  coverEdge, menuParent, waveHeight, Player, SubtitleError, fitBox, fits, getSetting, historyLabel, defaultConfig, episodesOf, findSettings, settingParts, getTheme, luminance, menuRows, menuTitle, offersEpisodes, openSubtitles, playerColours, publicSubtitles, themes, parseTitle, settingGroups, stepOf, subtitleBackground, upgradeOptions, withSetting,
  type AudioCompanion, type EngineSink, type MediaEngine, type MediaItem, type PlayerOptions, type StorageAdapter, type SubtitleProvider, lyricsLater, withLater, parseLyrics,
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
  it('finds subtitles from public services without a key', async () => {
    const calls: [string, RequestInit | undefined][] = [];
    let subs: unknown = [{ id: '1', url: 'https://dl/1', lang: 'eng' }, { id: 2, url: 'https://dl/2', lang: 'amh' }, { id: '3', url: 'https://dl/3', lang: 'eng' }, { id: '4', url: 'https://dl/4', lang: 'eng', subtitleFileName: 'Some.Show.S01E02.WEB.srt' }];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      if (url.includes('/catalog/')) return Response.json({ metas: [{ id: 'tt9', name: 'Some Show Again' }, { id: 'tt1', imdb_id: 'tt1', name: 'Some Show', releaseInfo: '2019-' }] });
      return url.startsWith('https://dl/') ? new Response(srt) : Response.json({ subtitles: subs });
    });
    const p = publicSubtitles({ catalogue: 'https://c', subtitles: 'https://s' });
    expect(p.setup).toBeUndefined();
    const ask = { title: 'Some Show', season: 1, episode: 2, language: 'en', item: { src: 'x' } };
    const found = await p.search(ask);
    expect(calls.map(([u]) => u)).toEqual(['https://c/catalog/series/top/search=Some%20Show.json', 'https://s/subtitles/series/tt1:1:2.json']);
    expect(found.map((x) => [x.id, x.label, x.detail])).toEqual([['1', 'Some Show S01E02', 'English'], ['3', 'Some Show S01E02 · 2', 'English'], ['4', 'Some.Show.S01E02.WEB', 'Some Show S01E02']]);
    expect(await p.download(found[1])).toBe(srt);
    expect(calls.at(-1)![0]).toBe('https://dl/3');
    expect((await p.search({ ...ask, language: 'am' })).map((x) => x.id)).toEqual(['2']);
    await p.search({ title: 'Some Show', year: 2019, language: 'en', item: { src: 'x' } });
    expect(calls.at(-1)![0]).toBe('https://s/subtitles/movie/tt1.json');
    // The release that is playing comes first, and titles that have nothing in common are left out.
    expect((await p.search({ ...ask, item: { src: 'x', title: 'Some.Show.S01E02.WEB' } }))[0].id).toBe('4');
    expect(await p.search({ ...ask, title: 'Sintel' })).toEqual([]);
    subs = undefined;
    expect(await p.search(ask)).toEqual([]);
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
    await expect(p.search(ask)).rejects.toMatchObject({ code: 'network' });
  });
  it('does not wait for good, asks again, and tries a shorter title', async () => {
    vi.useRealTimers();
    const calls: string[] = [];
    let hangs = 1;
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      if (hangs-- > 0) return new Promise(() => {});
      return Response.json(url.includes('/catalog/') ? { metas: url.endsWith('search=long%20way.json') ? [{ id: 'tt1', name: 'Long Way' }] : [] } : { subtitles: [{ id: '1', url: 'u', lang: 'eng' }] });
    });
    const p = publicSubtitles({ catalogue: 'https://c', subtitles: 'https://s', patience: 20 }), ask = { title: 'Long Way extended cut', language: 'en', item: { src: 'x' } };
    expect((await p.search(ask)).map((x) => x.id)).toEqual(['1']);
    expect(calls.filter((u) => u.includes('/catalog/')).length).toBe(4);
    hangs = 9;
    await expect(p.search(ask)).rejects.toMatchObject({ code: 'network' });
  });
  it('opens as sound only when that is set, until the viewer wants the picture', async () => {
    const setPicture = vi.fn(), t = setup({ audio: { only: true } }, { setPicture });
    await t.start('a');
    expect(t.player.getState().audioOnly).toBe(true);
    t.player.setAudioOnly(false);
    await t.player.load(['a', 'b'], { index: 1 });
    expect(t.player.getState().audioOnly).toBe(false);
    t.player.unload();
    await t.start('a');
    expect(t.player.getState().audioOnly).toBe(true);
  });
  it('reads titles', () => {
    expect(parseTitle('The Long Way (2019) [1080p]')).toEqual({ title: 'The Long Way', year: 2019 });
    expect(parseTitle('show_name_2x05_hdtv.mkv')).toEqual({ title: 'show name', season: 2, episode: 5 });
    expect(parseTitle('[Group] Far Away - 05 (1080p).mkv')).toEqual({ title: 'Far Away', episode: 5 });
    expect(parseTitle('Far Away Season 2 Episode 7')).toEqual({ title: 'Far Away', season: 2, episode: 7 });
    expect(parseTitle('Film - 12 Reasons')).toEqual({ title: 'Film - 12 Reasons' });
    expect(parseTitle('2012')).toEqual({ title: '2012' });
    expect(parseTitle('Home video 1080p WEB')).toEqual({ title: 'Home video' });
  });
});

describe('episodes', () => {
  it('puts the episodes of one show in order, and leaves other videos out', () => {
    const list = ['Show.S01E10.mkv', 'Film (2001).mp4', 'show s01e02.mp4', 'Other S01E01.mkv', 'Show.S02E01.mkv', 'Show.S01E09.mkv'];
    expect(episodesOf(list, 'Show.S01E10.mkv', (x) => x)).toEqual(['show s01e02.mp4', 'Show.S01E09.mkv', 'Show.S01E10.mkv', 'Show.S02E01.mkv']);
    expect(episodesOf(list, 'Film (2001).mp4', (x) => x)).toBeNull();
    expect(episodesOf(list, 'Other S01E01.mkv', (x) => x)).toBeNull();
    // "Episode 2" says nothing about the show, so only the same folder counts.
    const loose = [['Episode 2.mp4', 'a'], ['Episode 1.mp4', 'a'], ['Episode 1.mp4', 'b']];
    expect(episodesOf(loose, loose[0], (x) => x[0], (x) => x[1])).toEqual([loose[1], loose[0]]);
  });
  it('lists them in the player and opens the chosen one', async () => {
    const t = setup();
    await t.start('a');
    expect(offersEpisodes(t.player)).toBe(false);
    await t.player.load([1, 2, 3].map((n) => ({ src: `${n}`, title: `Show S01E0${n}` })));
    expect([offersEpisodes(t.player), menuTitle(t.player, 'episodes')]).toEqual([true, 'Episodes']);
    const rows = menuRows(t.player, 'episodes');
    expect(rows.map((r) => r.kind === 'choice' && r.selected)).toEqual([true, false, false]);
    if (rows[2].kind === 'choice') rows[2].select();
    expect(t.state().index).toBe(2);
    await t.player.load([{ src: 'x', title: 'Film' }, { src: 'y', title: 'Birthday' }]);
    expect(menuTitle(t.player, 'episodes')).toBe('Up next');
  });
});

describe('themes', () => {
  it('are readable everywhere, with any accent', () => {
    const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const poor: string[] = [];
    const check = (what: string, a: string, b: string, least: number) => { const r = contrast(a, b); if (r < least) poor.push(`${what}: ${r.toFixed(2)}`); };
    for (const t of themes) {
      for (const under of ['bg', 'panel', 'raised'] as const) {
        check(`${t.id} ink on ${under}`, t.ink, t[under], 7);
        for (const k of ['dim', 'accent', 'second', 'bad'] as const) check(`${t.id} ${k} on ${under}`, t[k], t[under], 4.5);
      }
      const p = playerColours(t);
      check(`${t.id} on accent`, t.onAccent, t.accent, 4.5);
      check(`${t.id} in the player`, p.accent!, p.surface!, 4.5);
      check(`${t.id} on accent in the player`, p.onAccent!, p.accent!, 4.5);
    }
    expect(poor).toEqual([]);
    expect(getTheme('ocean', '#112233')).toMatchObject({ id: 'ocean', accent: '#112233', onAccent: '#ffffff' });
    expect(getTheme('nothing').id).toBe('ember');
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

describe('phones and rooms', () => {
  it('goes through the picture sizes', () => {
    const { player } = setup();
    const said: string[] = [];
    player.on('notice', (t) => said.push(t));
    for (let i = 0; i < fits.length; i++) player.cycleFit();
    expect(player.getState().fit).toBe('contain');
    expect(said).toEqual(['Crop to fill', 'Stretch', '16:9', '4:3', '21:9', 'Original size', 'Best fit']);
    const phone = { width: 400, height: 800 }, film = { width: 1920, height: 1080 };
    expect(fitBox('fill', phone, film)).toEqual({ mode: 'fill', size: null });
    expect(fitBox('4:3', phone, film)).toEqual({ mode: 'fill', size: { width: 400, height: 300 } });
    expect(fitBox('4:3', { width: 800, height: 300 }, film).size).toEqual({ width: 400, height: 300 });
    expect(fitBox('original', phone, { width: 640, height: 480 }, 2).size).toEqual({ width: 320, height: 240 });
    expect(fitBox('original', phone, film, 2).size).toBeNull();
    expect(fitBox('16:9', { width: 0, height: 0 }, film).size).toBeNull();
  });

  it('writes nothing in incognito mode, and keeps what was there', async () => {
    const storage = memory(), writes = vi.spyOn(storage, 'set'), gone = vi.spyOn(storage, 'remove');
    const t = setup({ storage, incognito: true });
    await t.start({ src: 'a', id: 'a' });
    t.at(500); t.player.setVolume(0.2); t.player.setMark('introEnd');
    t.player.addTextTrack({ label: 'x', content: '1\n00:00:01,000 --> 00:00:02,000\nhi' });
    t.sink.ended(); t.player.save(); t.player.unload();
    await Promise.resolve();
    expect(await t.player.history()).toEqual([]);
    expect(writes).not.toHaveBeenCalled();
    expect(gone).not.toHaveBeenCalled();
  });

  it('sleeps by the clock, also when timers are held back', async () => {
    vi.useFakeTimers();
    try {
      const t = setup();
      await t.start('a');
      t.player.setSleep(15);
      expect(t.player.sleepLeft).toBe(15);
      const later = Date.now() + 15 * 60_000 + 1;
      vi.spyOn(Date, 'now').mockReturnValue(later);
      t.at(20);
      expect(t.engine.pause).toHaveBeenCalled();
      expect(t.player.getState().sleep).toBeNull();
    } finally { vi.restoreAllMocks(); vi.useRealTimers(); }
  });

  it('marks videos as watched without opening them', async () => {
    const t = setup({ storage: memory() });
    await t.player.setWatched({ src: 'a', id: 'a', title: 'A' }, true, 90);
    expect(await t.player.history()).toMatchObject([{ key: 'a', title: 'A', finished: true, duration: 90 }]);
    await t.player.setWatched({ src: 'a', id: 'a' }, false);
    expect(await t.player.history()).toEqual([]);
  });

  it('lists TVs, and hands them the subtitles', async () => {
    const cast = { scan: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), setText: vi.fn(), mirror: vi.fn() };
    const t = setup({}, { cast });
    t.sink.cast({ available: true, devices: [{ id: 'tv', name: 'Living room', about: 'Samsung' }] }); // before anything plays
    await t.start('a');
    t.player.addTextTrack({ label: 'x', content: '1\n00:00:01,000 --> 00:00:02,500\na < b' });
    await Promise.resolve();
    const row = menuRows(t.player, 'cast')[0];
    expect(row).toMatchObject({ kind: 'choice', label: 'Living room' });
    if (row.kind === 'choice') row.select();
    expect(cast.connect).toHaveBeenCalledWith('tv');
    t.sink.cast({ status: 'on', device: 'Living room' });
    expect(cast.setText).toHaveBeenLastCalledWith('WEBVTT\n\n00:00:01.000 --> 00:00:02.500\na &lt; b\n');
    expect(menuRows(t.player, 'cast').map((r) => r.id)).toEqual(['now', 'stop', 'mirror']);
    await t.player.load('b');
    expect(t.player.getState().cast.status).toBe('on');
  });

  it('finds settings by name, choice and page, and keeps them under headings', () => {
    const names = (q: string, where: 'web' | 'ios' | 'android' = 'android') => findSettings(q, where).flatMap((g) => g.fields.map((f) => f.path));
    expect(names('outline')).toEqual(['subtitles.edge']);
    expect(names('swipe VOLUME')).toEqual(['gestures.volume']);
    expect(names('rotation')).toEqual(['rotation']);
    expect(names('rotation', 'web')).toEqual([]);
    expect(names('equaliser')).toEqual(['audio.equaliser']);
    expect(names('equaliser', 'ios')).toEqual([]);
    expect(names('  ')).toEqual([]);
    for (const g of settingGroups) {
      const parts = settingParts(g);
      expect(parts.flatMap((p) => p.fields)).toEqual(g.fields);
      expect(new Set(parts.map((p) => p.title)).size).toBe(parts.length);
    }
  });
  it('offers the style of the subtitles in the player', async () => {
    const t = setup();
    const row = (id: string) => menuRows(t.player, 'subtitleStyle').find((r) => r.id === id)!;
    const edge = row('subtitles.edge');
    if (edge.kind === 'options') edge.pick(1);
    expect(t.player.config.subtitles).toMatchObject({ edge: 'shadow', color: '#ffffff' });
    const height = row('subtitles.position');
    if (height.kind === 'stepper') { for (let i = 0; i < 20; i++) { const r = row('subtitles.position'); if (r.kind === 'stepper') r.increase(); } }
    expect(t.player.config.subtitles.position).toBe(0.4);
  });
  it('skips back and forward by different times', async () => {
    const t = setup({ seekStep: 30 });
    expect([stepOf(t.player.config, -1), stepOf(t.player.config, 1)]).toEqual([30, 30]);
    const back = menuRows(t.player, 'customise').find((r) => r.id === 'seekBackStep')!;
    expect(back).toMatchObject({ kind: 'options' });
    if (back.kind === 'options') { expect(back.options.find((o) => o.selected)?.label).toBe('Same as forward'); back.pick(1); }
    expect([stepOf(t.player.config, -1), stepOf(t.player.config, 1)]).toEqual([3, 30]);
    t.player.configure({ seekStep: 12 });
    const forward = menuRows(t.player, 'customise')[0];
    expect(forward.kind === 'options' && forward.options.find((o) => o.selected)).toMatchObject({ label: '12' });
  });
  it('colours what is behind and around the letters', () => {
    const t = setup(), row = (id: string) => menuRows(t.player, 'subtitleStyle').find((r) => r.id === id)!;
    expect(subtitleBackground(t.player.config.subtitles)).toBe('rgba(0,0,0,0.6)');
    const behind = row('subtitles.background'), edge = () => row('subtitles.edgeColor');
    expect(edge()).toBeUndefined(); // there is no edge to colour yet
    t.player.configure({ subtitles: { edge: 'outline' } });
    const line = edge();
    if (behind.kind === 'colours') behind.pick('#20304f');
    if (line.kind === 'colours') line.pick('#ffffff');
    expect(subtitleBackground(t.player.config.subtitles)).toBe('rgba(32,48,79,0.6)');
    expect(t.player.config.subtitles.edgeColor).toBe('#ffffff');
    expect(row('subtitles.background')).toMatchObject({ colours: expect.arrayContaining([{ value: '#20304f', name: 'Navy', selected: true }]) });
    // Written by an app, with its own strength.
    expect(subtitleBackground({ ...t.player.config.subtitles, background: 'rgba(1,2,3,0.2)' })).toBe('rgba(1,2,3,0.2)');
    expect(upgradeOptions({ subtitles: { background: 'rgba(0,0,0,0.35)', bold: true } })).toEqual({ subtitles: { background: '#000000', backgroundOpacity: 0.4, bold: true } });
    expect(upgradeOptions({ seekStep: 5 })).toEqual({ seekStep: 5 });
  });
  it('lays the sound out like the subtitles', async () => {
    const t = setup();
    await t.player.load({ src: 'a' });
    t.sink.update({ audioTracks: [{ id: '1', label: 'English' }, { id: '2', label: 'French' }], audioTrackId: '1' } as never);
    const rows = menuRows(t.player, 'audio');
    expect(rows.map((r) => r.id).slice(0, 5)).toEqual(['#choose', '1', '2', '#adjust', 'volume']);
    const loud = rows.find((r) => r.id === 'volume')!;
    if (loud.kind === 'stepper') loud.decrease();
    expect(menuRows(t.player, 'audio').find((r) => r.id === 'volume')).toMatchObject({ value: '90%', icon: 'volume' });
  });
  it('starts a subtitle search with the title of the file', async () => {
    const search = vi.fn(async () => []), t = setup({ subtitleProvider: { search, download: vi.fn() } as never });
    const box = () => menuRows(t.player, 'subtitleSearch').find((r) => r.id === 'query');
    await t.player.load([{ src: 'a', title: 'Dark.S01E02.1080p' }, { src: 'b', title: 'Dune 2021' }]);
    expect(box()).toMatchObject({ value: 'Dark.S01E02.1080p' }); // before anything was searched
    await t.player.searchSubtitles({ query: 'something else' });
    expect(box()).toMatchObject({ value: 'something else' });
    await t.player.next();
    expect(box()).toMatchObject({ value: 'Dune 2021' });
    await t.player.searchSubtitles();
    expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Dune', year: 2021 }));
  });
  it('keeps what is done to subtitles apart from the subtitles', async () => {
    const t = setup({ files: { pick: vi.fn(), save: vi.fn() } as never });
    await t.player.load({ src: 'a', textTracks: [{ src: 'data:text/vtt,WEBVTT', label: 'English', language: 'en', default: true }] } as never);
    const rows = menuRows(t.player, 'subtitles'), heads = rows.filter((r) => r.kind === 'heading').map((r) => r.id);
    expect(rows[0].id).toBe('#choose');
    expect(heads.at(-1)).toBe('#get');
    expect(rows.filter((r) => r.kind === 'choice').every((r) => rows.indexOf(r) < rows.findIndex((x) => x.id === heads[1]))).toBe(true);
  });
});

describe('music', () => {
  const songs = ['a', 'b', 'c', 'd', 'e'].map((n) => ({ src: `${n}.mp3`, title: n }));
  const names = (list: MediaItem[]) => list.map((x) => x.title).join('');
  it('mixes what comes next and puts it back in order', async () => {
    const t = setup();
    await t.start(songs);
    t.player.goTo(2);
    await settle();
    t.player.setShuffle(true);
    expect([t.state().index, t.state().item?.title, t.state().shuffled, [...names(t.state().playlist)].sort().join('')]).toEqual([0, 'c', true, 'abcde']);
    t.player.next();
    await settle();
    const now = t.state().item!.title;
    expect(t.state().shuffled).toBe(true);
    t.player.setShuffle(false);
    expect([names(t.state().playlist), t.state().playlist[t.state().index].title, t.state().shuffled]).toEqual(['abcde', now, false]);
    t.player.setShuffle(true);
    await t.start(songs.slice(0, 2));
    expect(t.state().shuffled).toBe(false);
  });
  it('offers a song as a sound of the phone only where that works', async () => {
    const setTone = vi.fn(async () => true), t = setup({}, { music: true, setTone });
    await t.start({ src: 'content://media/1', type: 'file', title: 'a' });
    const row = menuRows(t.player, 'song').find((r) => r.id === 'ringtone');
    expect(row?.kind).toBe('action');
    if (row?.kind === 'action') row.run();
    await settle();
    expect(setTone).toHaveBeenCalledWith('ringtone', expect.any(Function));
    const plain = setup();
    await plain.start('https://x/a.mp3');
    expect(menuRows(plain.player, 'song').some((r) => r.id === 'ringtone')).toBe(false);
  });
  it('goes back to the menu of the song', () => {
    expect([menuParent('cast', 'song'), menuParent('subtitleStyle', 'song'), menuParent('cast'), menuParent('root', 'song')]).toEqual(['song', 'subtitles', 'root', 'song']);
  });
  it('keeps the waves on the edge of every shape', () => {
    for (const shape of ['square', 'disc', 'flower'] as const) for (const { x, y } of coverEdge(shape, 72)) {
      const far = Math.hypot(x, y);
      expect(far).toBeLessThan(0.72);
      expect(far).toBeGreaterThan(0.35);
    }
    const quiet = waveHeight([0, 0, 0, 0, 0, 0], 0.5, 1);
    expect(quiet).toBeGreaterThan(0.1);
    expect(waveHeight([1, 1, 1, 1, 1, 1], 0.5, 1)).toBeGreaterThan(quiet);
    // The highest line moves on around the edge, in silence too.
    const top = (t: number) => { const all = Array.from({ length: 72 }, (_, i) => waveHeight([0, 0, 0, 0, 0, 0], i / 72 / 4, t)); return all.indexOf(Math.max(...all)); };
    expect(top(0.5) - top(0.2)).toBeGreaterThan(8);
  });
  it('moves the words of a song and tells about its file', async () => {
    const lrc = '[00:01.00]One', later = withLater(lrc, 1.5);
    expect([lyricsLater(lrc), lyricsLater(later), lyricsLater(withLater(later, -2)), withLater(later, 0)]).toEqual([0, 1.5, -2, lrc]);
    expect(parseLyrics(later)).toEqual(parseLyrics(lrc));
    const details = vi.fn(async () => ({ size: 5_250_000, audioCodec: 'audio/mpeg', sampleRate: 44100, channels: 2, bitrate: 320_000, path: '/Music/a.mp3' }));
    const t = setup({}, { details });
    await t.start([{ src: 'https://x.y/a.mp3?key=secret', title: 'Tizita' }]);
    menuRows(t.player, 'details');
    await settle();
    const facts = Object.fromEntries(menuRows(t.player, 'details').flatMap((r) => (r.kind === 'fact' ? [[r.id, r.value]] : [])));
    expect(facts).toMatchObject({ title: 'Tizita', format: 'MP3', size: '5.3 MB', audio: 'MP3 · 44.1 kHz · Stereo', bitrate: '320 kbps', location: '/Music/a.mp3' });
    expect(details).toHaveBeenCalledTimes(1);
  });
  it('goes over into the next song before the end, and lets the viewer choose a speaker', async () => {
    const crossfade = vi.fn(() => true), choose = vi.fn(); let tell: (all: never[]) => void = () => {};
    const t = setup({ audio: { crossfade: 6 } }, { music: true, crossfade, speakers: { watch: (run: typeof tell) => { tell = run; return () => {}; }, choose } });
    await t.start(songs);
    t.sink.update({ ready: true, paused: false, duration: 100, currentTime: 50 });
    t.sink.update({ currentTime: 93 });
    expect([crossfade.mock.calls.length, t.state().index]).toEqual([0, 0]);
    t.sink.update({ currentTime: 95 });
    await settle();
    expect([crossfade.mock.calls, t.state().index]).toEqual([[[5]], 1]);
    tell([{ id: '7', name: 'JBL Flip', kind: 'bluetooth' }] as never);
    const row = menuRows(t.player, 'speakers').find((r) => r.id === '7');
    if (row?.kind === 'choice') row.select();
    expect([t.state().speakerId, choose.mock.calls.at(-1)]).toEqual(['7', ['7']]);
    tell([]);
    expect([t.state().speakerId, choose.mock.calls.at(-1)]).toEqual([null, [null]]);
  });
});
