import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  defaultConfig, episodesOf, getSetting, getTheme, playerColours, publicSubtitles, settingGroups, usePlayer, usePlayerState, VideoPlayer, withSetting,
  type HistoryEntry, type PlayerOptions, type StorageAdapter,
} from '@lumen-player/react-native';
import type { Play } from './src/FileList';
import { deviceFiles, libraryPlugin, pickVideos, reopen, toItems } from './src/files';
import { base, type Entry } from './src/model';
import { usePlaylists } from './src/playlists';
import { samples } from './src/samples';
import { Folders, History, Kept, AddTo, Network, PlaylistsScreen, useBack, usePhone, Videos } from './src/screens';
import { Settings } from './src/Settings';
import { readLook, ThemeProvider, useLook, type Look } from './src/theme';
import { ViewProvider } from './src/view';
import { c, OpenSettings, Option, Sheet, TabBar, type Tab } from './src/ui';

const storage: StorageAdapter = {
  get: (k) => AsyncStorage.getItem(k), set: (k, v) => AsyncStorage.setItem(k, v), remove: (k) => AsyncStorage.removeItem(k),
};
const CUSTOM = 'lumen:custom';
const subtitles = publicSubtitles();
const folderOf = (e: Entry) => e.path?.split('/').slice(0, -1).join('/') ?? '';

function titleOf(url: string) {
  let path = url.split(/[?#]/)[0];
  try { path = decodeURIComponent(path); } catch { /* keep it as it is */ }
  const name = base(path.split('/').pop() ?? '');
  return !name || /^(index|main|master|manifest|playlist|video|stream|hls|dash)$/i.test(name) ? url.split('/')[2] ?? '' : name;
}

/** Settings are read first, so the player starts with them. */
export default function Root() {
  const [saved, setSaved] = useState<{ custom: PlayerOptions; look: Look } | null>(null);
  useEffect(() => {
    void (async () => {
      let custom: PlayerOptions = {};
      try { custom = JSON.parse(await AsyncStorage.getItem(CUSTOM) ?? '{}') as PlayerOptions; } catch { /* start fresh */ }
      setSaved({ custom, look: await readLook(custom.theme?.accent) });
    })();
  }, []);
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      {saved ? <ThemeProvider saved={saved.look}><ViewProvider><App saved={saved.custom} /></ViewProvider></ThemeProvider> : <View style={{ flex: 1, backgroundColor: c.bg }} />}
    </SafeAreaProvider>
  );
}

function App({ saved }: { saved: PlayerOptions }) {
  const { look, choose } = useLook();
  const player = usePlayer({ ...saved, theme: { ...saved.theme, ...playerColours(getTheme(look.id, look.accent)) }, storage, autoplay: true, files: deviceFiles, subtitleProvider: subtitles, plugins: [libraryPlugin] });
  const playing = usePlayerState(player, (st) => st.status !== 'idle');
  const [custom, setCustom] = useState(saved);
  const [tab, setTab] = useState<Tab>('videos'), [settings, setSettings] = useState(false);
  const [visited, setVisited] = useState<Tab[]>(['videos']);
  const [linkProblem, setLinkProblem] = useState('');
  const [problem, setProblem] = useState<{ text: string; again?: () => void } | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const seen = useMemo(() => new Map(history.map((e) => [e.key, e])), [history]);
  const phone = usePhone(playing), lists = usePlaylists();
  const [adding, setAdding] = useState<Entry | null>(null);
  const openSettings = useCallback(() => setSettings(true), []);

  // The lists behind a playing video are left alone, which saves battery.
  useEffect(() => {
    if (playing) return;
    const read = () => void player.history().then(setHistory);
    read();
    return player.on('historychange', read);
  }, [player, playing]);

  const show = (next: Tab) => { setTab(next); setVisited((v) => (v.includes(next) ? v : [...v, next])); };
  const close = () => { player.setFullscreen(false); player.unload(); };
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
    player.configure(paths.reduce<PlayerOptions>((o, path) => withSetting(o, path, getSetting(defaultConfig, path)), {}));
    keep({});
    wear({ id: 'ember' });
  };
  // The player's own menu can change these too.
  useEffect(() => player.on('configchange', (config) => {
    if (config.autoSkip !== !!custom.autoSkip) keep(withSetting(custom, 'autoSkip', config.autoSkip));
    if (config.ambient !== (custom.ambient ?? true)) keep(withSetting(custom, 'ambient', config.ambient));
  }), [player, custom, keep]);

  const play: Play = (list, entry, { near, place, fromStart, pool } = {}) => {
    // An episode goes with the rest of its series, in order, whatever the list was sorted or searched by.
    const queue = (pool && episodesOf(pool, entry, (e) => e.name, folderOf)) ?? list;
    const items = toItems(queue, near, place), index = Math.max(0, queue.findIndex((e) => e.id === entry.id));
    void player.load(items, { index, autoplay: true, ...(fromStart && { startTime: 0 }) });
  };
  const openLink = (input: string) => {
    const url = /^[a-z][a-z\d+.-]*:/i.test(input) ? input : `https://${input}`;
    if (!/^https?:\/\/[^/\s]+\.[^\s]+$/i.test(url)) return setLinkProblem('Use a link that starts with http:// or https://');
    if (/^https?:\/\/([^/]+\.)?(youtube\.com|youtu\.be|netflix\.com|vimeo\.com)(\/|$)/i.test(url))
      return setLinkProblem('That is a web page, not a video file. Use a direct link such as .mp4, .m3u8 or .mpd.');
    setLinkProblem('');
    void player.load({ src: url, ref: url, title: titleOf(url) });
  };
  const openFiles = async () => {
    setProblem(null);
    try {
      const items = await pickVideos();
      if (items?.length) void player.load(items); else if (items) setProblem({ text: 'Choose a video too. Subtitles need one to go with.', again: () => void openFiles() });
    } catch { setProblem({ text: 'That file could not be read.' }); }
  };
  const again = async (e: HistoryEntry) => {
    const sample = samples.find((x) => x.item.src === e.ref);
    if (sample) return void player.load({ ...sample.item, ref: e.ref });
    if (e.ref && /^https?:/.test(e.ref)) return void player.load({ src: e.ref, ref: e.ref, title: e.title });
    if (!e.ref) return setProblem({ text: `Choose "${e.title}" again to continue where you stopped.`, again: () => void openFiles() });
    const known = phone.videos.find((v) => v.ref === e.ref);
    if (known) return play([known], known, { pool: phone.videos });
    const found = await reopen(e.ref);
    if (found) void player.load(found.items, { index: found.index }); else setProblem({ text: `"${e.title}" could not be opened. It may have been moved, or its folder has to be added again.` });
  };
  const forget = (key?: string) => void player.clearHistory(key);

  // Videos opened or shared from other apps ("Open with Lumen").
  const incoming = useCallback((url: string | null) => {
    if (url && /^(content|file|https?):/.test(url)) void player.load({ src: url, ref: /^http/.test(url) ? url : undefined, title: /^content:/.test(url) ? 'Video' : titleOf(url) });
  }, [player]);
  useEffect(() => {
    if (Platform.OS === 'web') return; // there, this is the page's own address
    void Linking.getInitialURL().then(incoming);
    const sub = Linking.addEventListener('url', (e) => incoming(e.url));
    return () => sub.remove();
  }, [incoming]);

  const files = { phone, seen, play, forget, addTo: setAdding };
  const screens: Record<Tab, ReactNode> = {
    videos: <Videos {...files} />,
    folders: <Folders {...files} onFiles={() => void openFiles()} />,
    network: <Network history={history} again={(e) => void again(e)} forget={forget} addTo={setAdding} onLink={openLink} problem={linkProblem} onSample={(item) => { setLinkProblem(''); void player.load({ ...item, ref: item.src }); }} />,
    playlists: <PlaylistsScreen {...files} lists={lists} />,
    history: <History history={history} again={(e) => void again(e)} forget={forget} addTo={setAdding} />,
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style={c.light && !playing ? 'dark' : 'light'} />
      {/* Kept while a video plays, so closing it returns to the same place in the list. */}
      <View style={[{ flex: 1 }, playing && { display: 'none' }]}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1 }}>
            <OpenSettings.Provider value={openSettings}>
              {visited.map((id) => <View key={id} style={[{ flex: 1 }, (settings || tab !== id) && { display: 'none' }]}><Kept on={!playing && !settings && tab === id}>{screens[id]}</Kept></View>)}
            </OpenSettings.Provider>
            {settings && <Settings player={player} onTheme={(id) => wear({ id })} onChange={change} onReset={reset} active={!playing} onClose={() => setSettings(false)} />}
          </SafeAreaView>
        </KeyboardAvoidingView>
        {!settings && <TabBar tab={tab} onTab={show} />}
      </View>
      {playing && <View style={StyleSheet.absoluteFill}><VideoPlayer player={player} presentation="screen" onClose={close} /></View>}
      {adding && !playing && <AddTo entry={adding} lists={lists} onClose={() => setAdding(null)} />}
      {problem && !playing && (
        <Sheet title={problem.text} onClose={() => setProblem(null)}>
          {problem.again && <Option icon="file" label="Choose the file" onPress={() => { const run = problem.again!; setProblem(null); run(); }} />}
          <Option icon="close" label="Close" onPress={() => setProblem(null)} />
        </Sheet>
      )}
    </View>
  );
}
