import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  car, defaultConfig, episodesOf, fileName, historyKey, isSound, MiniPlayer, onShared, getSetting, getTheme, mergeConfig, upgradeOptions, playerColours, lrclib, publicSubtitles, setTone, settingGroups, usePlayer, usePlayerState, VideoPlayer, withSetting,
  widget, type Year, type BookmarkEntry, type FavouriteEntry, type HistoryEntry, type MediaItem, type PlayerOptions, type StorageAdapter,
} from '@lumen-player/react-native';
import { addressOf, asksTwice, hasPrivate, paintBars, remove, stopAskingTwice } from './src/device';
import type { Actions, Play } from './src/FileList';
import { FindSubtitles } from './src/FindSubtitles';
import { deviceFiles, libraryPlugin, pickVideos, reopen, toItems } from './src/files';
import { base, isAudio, type Entry } from './src/model';
import { usePlaylists } from './src/playlists';
import { SecretSheets, useSecret } from './src/Private';
import { samples } from './src/samples';
import { Folders, History, Kept, AddTo, Network, PlaylistsScreen, useBack, usePhone, Videos } from './src/screens';
import { Settings } from './src/Settings';
import { FestiveProvider, Season } from './src/season';
import { readLook, ThemeProvider, useLook, type Look } from './src/theme';
import { UpdateSheet } from './src/UpdateSheet';
import { useUpdates } from './src/updates';
import { ViewProvider } from './src/view';
import { c, confirm, Incognito, OpenSettings, Option, Questions, Screen, Sheet, TabBar, type Tab } from './src/ui';

const storage: StorageAdapter = {
  get: (k) => AsyncStorage.getItem(k), set: (k, v) => AsyncStorage.setItem(k, v), remove: (k) => AsyncStorage.removeItem(k),
};
const none: FavouriteEntry[] = [];
const CUSTOM = 'lumen:custom';
/** What this app does unless the viewer chose otherwise. */
const usual: PlayerOptions = { background: true, remember: { plays: true } };
const start = mergeConfig(defaultConfig, usual);
const subtitles = publicSubtitles();
const lyrics = lrclib(Platform.OS === 'web' ? {} : { headers: { 'User-Agent': 'Lumen Player' } });
const folderOf = (e: Entry) => e.path?.split('/').slice(0, -1).join('/') ?? '';

function titleOf(url: string) {
  let path = url.split(/[?#]/)[0];
  try { path = decodeURIComponent(path); } catch { /* keep it as it is */ }
  const name = base(path.split('/').pop() ?? '');
  return !name || /^(index|main|master|manifest|playlist|video|stream|hls|dash)$/i.test(name) ? url.split('/')[2] ?? '' : name;
}

/** The address of a song of the phone, which Android can play by itself. */
const songOf = (e: HistoryEntry) => /^media:(content:\/\/media\/external\/audio\/media\/\d+)$/.exec(e.ref ?? '')?.[1];

/** Settings are read first, so the player starts with them. */
export default function Root() {
  const [saved, setSaved] = useState<{ custom: PlayerOptions; look: Look } | null>(null);
  useEffect(() => {
    void (async () => {
      let custom: PlayerOptions = {};
      try { custom = upgradeOptions(JSON.parse(await AsyncStorage.getItem(CUSTOM) ?? '{}') as PlayerOptions); } catch { /* start fresh */ }
      setSaved({ custom, look: await readLook(custom.theme?.accent) });
    })();
  }, []);
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      {saved ? <ThemeProvider saved={saved.look}><ViewProvider><FestiveProvider><App saved={saved.custom} /></FestiveProvider></ViewProvider></ThemeProvider> : <View style={{ flex: 1, backgroundColor: c.bg }} />}
    </SafeAreaProvider>
  );
}

function App({ saved }: { saved: PlayerOptions }) {
  const { look, choose } = useLook();
  const player = usePlayer({ ...usual, ...saved, remember: { ...usual.remember, ...saved.remember }, theme: { ...saved.theme, ...playerColours(getTheme(look.id, look.accent)) }, storage, autoplay: true, files: deviceFiles, subtitleProvider: subtitles, lyricsProvider: lyrics, plugins: [libraryPlugin] });
  const open = usePlayerState(player, (st) => st.status !== 'idle');
  /** Music that plays on in a bar above the tabs. */
  const [small, setSmall] = useState(false);
  /** The player covers the lists. */
  const playing = open && !small;
  useEffect(() => { if (!open) setSmall(false); }, [open]);
  /** Something that was chosen shows itself, also when the song before was small. */
  const load: typeof player.load = (...what) => { setSmall(false); return player.load(...what); };
  const [custom, setCustom] = useState(saved);
  const [tab, setTab] = useState<Tab>('videos'), [settings, setSettings] = useState(false);
  const [visited, setVisited] = useState<Tab[]>(['videos']);
  const [linkProblem, setLinkProblem] = useState('');
  const [problem, setProblem] = useState<{ text: string; again?: () => void } | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]), [hearts, setHearts] = useState<FavouriteEntry[] | null>(null), [resume, setResume] = useState<string | null>(null), [bookmarks, setBookmarks] = useState<BookmarkEntry[]>([]);
  const seen = useMemo(() => new Map(history.map((e) => [e.key, e])), [history]);
  const updates = useUpdates(), [updating, setUpdating] = useState(false);
  const phone = usePhone(playing), lists = usePlaylists();
  const [adding, setAdding] = useState<Entry | null>(null), [finding, setFinding] = useState<Entry | null>(null), [gone, setGone] = useState(0);
  const incognito = custom.incognito ?? false;
  const openSettings = useCallback(() => setSettings(true), []);

  // This year and the last one: in January there is hardly anything in the new one.
  const [years, setYears] = useState<Year[]>([]), readYears = useCallback(async () => {
    const now = new Date().getFullYear();
    setYears((await Promise.all([player.listened(now), player.listened(now - 1)])).filter((y) => y !== null));
  }, [player]);
  // The lists behind a playing video are left alone, which saves battery.
  useEffect(() => {
    if (playing) return;
    const read = () => void player.history().then((list) => { setHistory(list); widget.keep(list, songOf); });
    read();
    const marks = () => void player.allBookmarks().then(setBookmarks);
    marks();
    const loved = () => void player.favourites().then(setHearts);
    loved();
    void readYears();
    const offs = [player.on('historychange', read), player.on('bookmarkschange', marks), player.on('favouriteschange', loved)];
    return () => offs.forEach((off) => off());
  }, [player, playing, readYears]);

  const secretive = usePlayerState(player, (st) => st.status !== 'idle' && !!st.item?.private);
  const show = (next: Tab) => { if (next !== tab) secret.leave(); setTab(next); setVisited((v) => (v.includes(next) ? v : [...v, next])); };
  const end = () => { player.setFullscreen(false); player.unload(); };
  /** Music is not lost by going back. What is private is: its name must not stay on the screen. */
  const close = () => {
    const { item, status } = player.getState();
    if (!isSound(player) || item?.private || status === 'error') return end();
    player.setFullscreen(false);
    setSmall(true);
  };
  const secret = useSecret(secretive, () => player.pause(), end);
  useBack(playing, 'video', close);
  useBack(!playing && !settings && tab !== 'videos', 'tab', () => setTab('videos'));

  const keep = useCallback((next: PlayerOptions) => { setCustom(next); void AsyncStorage.setItem(CUSTOM, JSON.stringify(next)).catch(() => {}); }, []);
  const wear = (next: Look) => { choose(next); player.configure({ theme: playerColours(getTheme(next.id, next.accent)) }); };
  const change = (path: string, value: unknown) => {
    if (path === 'theme.accent') return wear({ id: look.id, accent: value === getTheme(look.id).accent ? undefined : value as string });
    player.configure(withSetting({}, path, value)); keep(withSetting(custom, path, value));
  };
  const reset = () => {
    const paths = settingGroups.flatMap((g) => g.fields.map((f) => f.path));
    player.configure(paths.reduce<PlayerOptions>((o, path) => withSetting(o, path, getSetting(start, path)), {}));
    keep({});
    phone.hide([]);
    wear({ id: 'ember' });
  };
  // The player's own menu can change these too.
  useEffect(() => player.on('configchange', (config) => {
    let next = custom;
    for (const { path } of settingGroups.flatMap((g) => g.fields)) {
      if (path.startsWith('theme.')) continue;
      const now = getSetting(config, path);
      if (now !== (getSetting(custom, path) ?? getSetting(start, path))) next = withSetting(next, path, now);
    }
    if (next !== custom) keep(next);
  }), [player, custom, keep]);

  const play: Play = (list, entry, { near, place, fromStart, audioOnly, pool, at } = {}) => {
    // An episode goes with the rest of its series, in order, whatever the list was sorted or searched by.
    const queue = (pool && !isAudio(entry.name) ? episodesOf(pool, entry, (e) => e.name, folderOf) : null) ?? list;
    const items = toItems(queue, near, place), index = Math.max(0, queue.findIndex((e) => e.id === entry.id));
    void load(items, { index, autoplay: true, audioOnly, ...(fromStart && { startTime: 0 }), ...(at !== undefined && { startTime: at }) });
  };
  const openLink = (input: string) => {
    const url = /^[a-z][a-z\d+.-]*:/i.test(input) ? input : `https://${input}`;
    if (!/^https?:\/\/[^/\s]+\.[^\s]+$/i.test(url)) return setLinkProblem('Use a link that starts with http:// or https://');
    if (/^https?:\/\/([^/]+\.)?(youtube\.com|youtu\.be|netflix\.com|vimeo\.com)(\/|$)/i.test(url))
      return setLinkProblem('That is a web page, not a video file. Use a direct link such as .mp4, .m3u8 or .mpd.');
    setLinkProblem('');
    void load({ src: url, ref: url, title: titleOf(url) });
  };
  const openFiles = async () => {
    setProblem(null);
    try {
      const items = await pickVideos();
      if (items?.length) void load(items); else if (items) setProblem({ text: 'Choose a video too. Subtitles need one to go with.', again: () => void openFiles() });
    } catch { setProblem({ text: 'That file could not be read.' }); }
  };
  const again = async (e: HistoryEntry, at?: number) => {
    const from = at === undefined ? {} : { startTime: at };
    const sample = samples.find((x) => x.item.src === e.ref);
    if (sample) return void load({ ...sample.item, ref: e.ref }, from);
    if (e.ref && /^https?:/.test(e.ref)) return void load({ src: e.ref, ref: e.ref, title: e.title }, from);
    if (!e.ref) return setProblem({ text: `Choose "${e.title}" again to continue where you stopped.`, again: () => void openFiles() });
    const song = phone.songs.find((v) => v.ref === e.ref), known = song ?? phone.videos.find((v) => v.ref === e.ref);
    if (song) return play(phone.songs, song, { at });
    if (known) return play([known], known, { pool: phone.videos, at });
    const found = await reopen(e.ref);
    if (found) void load(found.items, { index: found.index, ...from }); else setProblem({ text: e.ref.startsWith('home:') ? `“${e.title}” could not be opened. Is the computer on, and your phone in the same Wi-Fi?` : `"${e.title}" could not be opened. It may have been moved, or its folder has to be added again.` });
  };
  const forget = (key?: string) => void player.clearHistory(key);

  const asked = useRef(0);
  /** A song from another app plays with the rest of the music on the phone after it, when that may be read. */
  const withOthers = useRef<(item: MediaItem, name: string) => void>(() => {});
  withOthers.current = (item, name) => {
    const { songs } = phone, same = songs.find((x) => x.name === name);
    if (!isAudio(name) || !songs.length) return void load(item);
    if (same) return play(songs, same);
    void load([item, ...toItems(songs)]);
  };
  // Videos opened or shared from other apps ("Open with Lumen").
  const incoming = useCallback((url: string | null) => {
    if (!url || !/^(content|file|https?):/.test(url)) return;
    const turn = ++asked.current, open = (title: string, name = '') => { if (turn === asked.current) withOthers.current({ src: url, ref: /^http/.test(url) ? url : undefined, title, sound: isAudio(name) || undefined }, name); };
    // The address of a file in another app says nothing about its name.
    if (/^content:/.test(url)) void fileName(url).then((name) => open(name ? base(name) : 'Video', name ?? '')); else open(titleOf(url));
  }, [player]);
  useEffect(() => {
    if (Platform.OS === 'web') return; // there, this is the page's own address
    void Linking.getInitialURL().then(incoming);
    const sub = Linking.addEventListener('url', (e) => incoming(e.url));
    return () => sub.remove();
  }, [incoming]);

  // Videos, music and links that other apps share with this one.
  const shared = useRef<(what: { files: string[]; text: string | null }) => void>(() => {});
  shared.current = ({ files, text }) => {
    const turn = ++asked.current, link = /https?:\/\/\S+/i.exec(text ?? '')?.[0].replace(/[)\]>.,;"']+$/, '');
    if (files.length) return void Promise.all(files.map(async (src) => { const name = await fileName(src); return { name: name ?? '', item: { src, type: 'file' as const, title: name ? base(name) : 'Shared file', sound: isAudio(name ?? '') || undefined } }; })).then((all) => {
      if (turn !== asked.current) return;
      if (all.length === 1) withOthers.current(all[0].item, all[0].name); else void load(all.map((x) => x.item));
    });
    if (link) { show('network'); return openLink(link); }
    setProblem({ text: 'Nothing in what was shared can be played. Share a video, music, or a link to one.' });
  };
  useEffect(() => onShared((what) => shared.current(what)), []);

  /** What is left of a file that is no longer in the lists. */
  const forgotten = async (entry: Entry) => {
    const { item } = player.getState();
    if (item && historyKey(item) === entry.id) player.unload();
    lists.gone(entry.id);
    forget(entry.id);
    void player.forgetBookmarks(entry.id);
    void player.forgetFavourite(entry.id);
    setGone((n) => n + 1);
    await Promise.all([phone.load(), phone.loadSongs()]);
  };
  /** The same for one that is private now: also where another app had opened it, which is only known by its name. */
  const hidden = async (entry: Entry) => {
    const same = (await player.history()).filter((h) => !h.ref && (h.title === base(entry.name) || h.title === entry.title));
    for (const { key } of same) { await player.clearHistory(key); void player.forgetBookmarks(key); void player.forgetFavourite(key); }
    await forgotten(entry);
  };
  const removeFile = (entry: Entry) => confirm(`Delete “${entry.name}”?`, `It is removed from this phone for good.${asksTwice() && !entry.ref.startsWith('folder:') ? ' Android will ask you once more.' : ''}`, 'Delete', () => void (async () => {
    try {
      if (!(await remove(entry))) return;
      await forgotten(entry);
    } catch { setProblem({ text: `“${entry.name}” could not be deleted. Another app may be using it, or its folder is read-only.` }); }
  })(), asksTwice() && !entry.ref.startsWith('folder:') ? { label: 'Stop Android from asking again', run: stopAskingTwice } : undefined);
  const more: Actions = {
    subtitles: setFinding, remove: removeFile,
    hide: !hasPrivate ? undefined : (entry) => confirm(`Move “${entry.title ?? entry.name}” to the private folder?`,
      `It leaves your gallery, your history and every other app. You find it under Folders, behind the lock of your phone. If you ever uninstall Lumen, move it back first.${asksTwice() !== false && !entry.ref.startsWith('folder:') ? ' Android then asks to delete it from its old place: allow that, the private copy is already safe.' : ''}`,
      'Move', () => secret.take(entry, () => void hidden(entry)), undefined, 'lock'),
    liked: (entry) => !!hearts?.some((e) => e.key === entry.id),
    like: (entry, on) => void player.setFavourite(toItems([entry])[0], on, entry.duration),
    tone: Platform.OS !== 'android' ? undefined : (entry, kind) => void (async () => {
      try {
        const done = await setTone(await addressOf(entry), entry.title ?? base(entry.name), kind);
        setProblem({ text: done ? `“${entry.title ?? base(entry.name)}” is your ${kind === 'ringtone' ? 'ringtone' : `${kind} sound`} now.` : 'Nothing was changed. Android has to allow Lumen to modify system settings first.' });
      } catch { setProblem({ text: 'The sound could not be changed.' }); }
    })(),
    watched: (entry, on) => { const [item] = toItems([entry]); void player.setWatched(item, on, entry.duration); },
  };
  const files = { phone, seen, play, forget, addTo: setAdding, more };
  const screens: Record<Tab, ReactNode> = {
    videos: <Videos {...files} />,
    folders: <Folders {...files} secret={secret} onChanged={() => void Promise.all([phone.load(), phone.loadSongs()])} gone={gone} onFiles={() => void openFiles()} />,
    network: <Network {...{ seen, play, more }} history={history} again={(e) => void again(e)} forget={forget} addTo={setAdding} onLink={openLink} problem={linkProblem} onSample={(item) => { setLinkProblem(''); void load({ ...item, ref: item.src }); }} />,
    playlists: <PlaylistsScreen {...files} lists={lists} hearts={hearts ?? none} />,
    history: <History history={history} bookmarks={bookmarks} onForgetBookmark={(key, time) => void player.forgetBookmarks(key, time)} again={(e, at) => void again(e, at)} forget={forget} addTo={setAdding} incognito={incognito} onIncognito={(on) => change('incognito', on)} years={years} songs={phone.songs} play={play} onForgetYear={(y) => void player.forgetListened(y).then(readYears)} />,
  };
  // Play on the widget while the app was closed: go on with the last one, once the files it may belong to are known.
  // What the car shows besides the songs of the phone. Android reads it itself, so the app need not run then.
  const drive = useMemo(() => {
    const songs = (list: { ref?: string }[]) => list.flatMap((e) => (e.ref?.startsWith('media:') ? [e.ref.slice(6)] : []));
    return [{ id: 'hearts', title: 'Favourites', songs: songs(hearts ?? none) }, ...lists.all.map((p) => ({ id: p.id, title: p.name, songs: songs(p.entries) }))].filter((s) => s.songs.length);
  }, [hearts, lists.all]);
  const ready = hearts !== null; // before, it would forget them for a moment
  useEffect(() => { if (ready) car?.keep(drive); }, [drive, ready]);
  useEffect(() => car?.follow(player), [player]);
  useEffect(() => widget.onResume(setResume), []);
  useEffect(() => {
    if (!resume || (Platform.OS === 'android' && (phone.access === null || phone.songAccess === null))) return;
    setResume(null);
    // Its button is only there for this while nothing plays; one of the last songs may come at any time.
    void player.history().then((list) => { const last = list.find((e) => e.key === resume); if (last) void again(last); });
  }, [resume, phone.access, phone.songAccess]); // eslint-disable-line react-hooks/exhaustive-deps
  // Music that the widget began without the app goes on here once the app is opened, where it is by then.
  const follow = useRef(async () => {});
  follow.current = async () => {
    if (!car || Platform.OS !== 'android' || phone.songAccess === null) return;
    const songs = new Map(phone.songs.map((x) => [x.ref, x]));
    // First what was heard, so that a song that goes on here counts once.
    const itemOf = ({ uri, title, artist }: { uri: string; title: string; artist: string }): MediaItem => {
      const ref = `media:${uri}`, song = songs.get(ref);
      return song ? toItems([song])[0] : { src: uri, id: ref, ref, title, subtitle: artist || undefined, sound: true };
    };
    const [heard, loved] = await Promise.all([car.heard(), car.hearts()]);
    for (const e of loved) await player.setFavourite(itemOf(e), e.on, e.duration);
    if (heard.length) {
      await player.addListened(heard.map((e) => ({ ...e, item: itemOf(e) })));
      void readYears();
    }
    const now = await widget.playsAlone(), song = now && songs.get(`media:${now.uri}`), { item, wantsPlay } = player.getState();
    // Android may say twice that the app is open.
    if (!song || (wantsPlay && item && historyKey(item) === song.id)) return;
    play(phone.songs, song, { at: now.at });
    if (now.shuffled) player.setShuffle(true);
    if (now.sleep) player.setSleep(now.sleep);
  };
  useEffect(() => { if (AppState.currentState === 'active') void follow.current(); }, [phone.songs, phone.songAccess]);
  useEffect(() => { const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void follow.current(); }); return () => sub.remove(); }, []);
  useEffect(() => { widget.paint(getTheme(look.id, look.accent)); }, [look]);
  useEffect(() => paintBars(!!c.light && !playing), [c.light, playing]);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style={c.light && !playing ? 'dark' : 'light'} />
      {/* Kept while a video plays, so closing it returns to the same place in the list. */}
      <Screen shown={!playing}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1 }}>
            <OpenSettings.Provider value={openSettings}><Incognito.Provider value={incognito}>
              {visited.map((id) => <Screen key={id} shown={!settings && tab === id}><Kept on={!playing && !settings && tab === id}>{screens[id]}</Kept></Screen>)}
            </Incognito.Provider></OpenSettings.Provider>
            {settings && <Settings player={player} phone={phone} onTheme={(id) => wear({ id })} onChange={change} onReset={reset} updates={updates} onUpdates={() => { setUpdating(true); if (!updates.release) updates.check(); }} active={!playing} onClose={() => setSettings(false)} />}
          </SafeAreaView>
        </KeyboardAvoidingView>
        {open && small && (
          <SafeAreaView edges={settings ? ['bottom', 'left', 'right'] : ['left', 'right']} style={{ paddingHorizontal: 10, paddingBottom: 10, paddingTop: 4 }}>
            <MiniPlayer player={player} onOpen={() => setSmall(false)} onClose={end} colors={{ background: c.raised, ink: c.ink, dim: c.dim, accent: c.accent, line: c.line }} />
          </SafeAreaView>
        )}
        {!settings && <TabBar tab={tab} onTab={show} />}
        {!playing && <Season place={settings ? 'settings' : tab} />}
      </Screen>
      {playing && <View style={StyleSheet.absoluteFill}><VideoPlayer player={player} presentation="screen" onClose={close} /></View>}
      {adding && !playing && <AddTo entry={adding} lists={lists} onClose={() => setAdding(null)} />}
      {finding && !playing && <FindSubtitles entry={finding} player={player} provider={subtitles} onClose={() => setFinding(null)} />}
      {(updating || updates.offer) && !playing && <UpdateSheet up={updates} onClose={() => { setUpdating(false); updates.later(); }} />}
      <Questions />
      {!playing && <SecretSheets secret={secret} />}
      {problem && !playing && (
        <Sheet title={problem.text} onClose={() => setProblem(null)}>
          {problem.again && <Option icon="file" label="Choose the file" onPress={() => { const run = problem.again!; setProblem(null); run(); }} />}
          <Option icon="close" label="Close" onPress={() => setProblem(null)} />
        </Sheet>
      )}
    </View>
  );
}
