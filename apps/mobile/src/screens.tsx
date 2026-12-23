import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, FlatList, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { historyLabel, type HistoryEntry, type MediaItem } from '@lumen-player/react-native';
import { access, albums, allVideos, open, openSettings, pickFolder, type Access } from './device';
import { FileList, type Play, type Seen } from './FileList';
import type { Entry, Listing, Place } from './model';
import { samples } from './samples';
import { Bar, c, Heading, Option, Primary, Row, Sheet, TextButton, ui, IconButton } from './ui';

// ---- what is on the phone, shared by the two file screens ----
export interface Phone { access: Access | null; videos: Entry[]; albums: Place[]; load: (ask?: boolean) => Promise<void>; problem: boolean }
export function usePhone(quiet: boolean): Phone {
  const [state, setState] = useState<Omit<Phone, 'load'>>({ access: null, videos: [], albums: [], problem: false });
  const load = useCallback(async (ask = false) => {
    try {
      const now = await access(ask);
      if (now !== 'granted') return setState((s) => ({ ...s, access: now }));
      const [videos, places] = await Promise.all([allVideos(), albums()]);
      setState({ access: now, videos, albums: places, problem: false });
    } catch { setState((s) => ({ ...s, access: s.access ?? 'ask', problem: true })); }
  }, []);
  useEffect(() => { void load(true); }, [load]);
  // Files may have been added while the app was away. Not while a video plays: that would only cost battery.
  const still = useRef(quiet);
  still.current = quiet;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active' && !still.current) void load(); });
    return () => sub.remove();
  }, [load]);
  return { ...state, load };
}

/** The back gesture, while `on`. */
export function useBack(on: boolean, run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (!on || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { latest.current(); return true; });
    return () => sub.remove();
  }, [on]);
}
export const confirm = (title: string, message: string, action: string, run: () => void) => {
  if (Platform.OS === 'web') run();
  else Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: action, style: 'destructive', onPress: run }]);
};

const Allow = ({ phone }: { phone: Phone }) => (
  <View style={[ui.list, { gap: 16, paddingVertical: 12 }]}>
    <Text style={ui.text}>{phone.access === 'settings' ? 'Access to videos is turned off. Allow it in the system settings to see them here.' : 'Allow access to your videos to see them here. Nothing leaves this phone.'}</Text>
    <Primary label={phone.access === 'settings' ? 'Open system settings' : 'Allow access'} onPress={() => { if (phone.access === 'settings') openSettings(); else void phone.load(true); }} />
  </View>
);
const Busy = () => <ActivityIndicator color={c.accent} style={{ margin: 40 }} />;
const FAILED = 'The videos on this phone could not be listed. Pull down to try again.';

interface FileScreen { phone: Phone; seen: Seen; play: Play; forget: (key: string) => void }

export function Videos({ phone, seen, play, forget }: FileScreen) {
  return (
    <>
      <Bar title="Videos" />
      {phone.access === null ? <Busy /> : phone.access !== 'granted' ? <Allow phone={phone} /> : (
        <FileList entries={phone.videos} seen={seen} play={play} forget={forget} refresh={phone.load} empty={phone.problem ? FAILED : 'There are no videos on this phone yet. Add a folder, or play a link under Network.'} />
      )}
    </>
  );
}

const FOLDERS = 'lumen:folders';
export function Folders({ phone, seen, play, forget, active, onFiles }: FileScreen & { active: boolean; onFiles: () => void }) {
  const [path, setPath] = useState<Place[]>([]), [added, setAdded] = useState<Place[]>([]);
  const [listing, setListing] = useState<Listing | null>(null), [problem, setProblem] = useState('');
  const turn = useRef(0), here = path.at(-1);
  useEffect(() => { AsyncStorage.getItem(FOLDERS).then((v) => { if (v) setAdded(JSON.parse(v) as Place[]); }).catch(() => {}); }, []);

  const read = async (place: Place) => {
    const mine = ++turn.current;
    try {
      const found = await open(place);
      if (mine === turn.current) setListing(found);
    } catch {
      if (mine !== turn.current) return;
      setPath([]);
      setProblem(`"${place.name}" could not be opened. It may have been moved, or access has ended. Add it again to use it.`);
    }
  };
  const go = (next: Place[]) => {
    const place = next.at(-1);
    turn.current++;
    setPath(next); setProblem(''); setListing(null);
    if (place) void read(place);
  };
  useBack(active && path.length > 0, () => go(path.slice(0, -1)));

  const save = (list: Place[]) => { setAdded(list); void AsyncStorage.setItem(FOLDERS, JSON.stringify(list)).catch(() => {}); };
  const add = async () => {
    const place = await pickFolder();
    if (!place) return;
    if (!added.some((f) => f.id === place.id)) save([...added, place]);
    go([place]);
  };

  if (here) return (
    <>
      <Bar title={here.name} onBack={() => go(path.slice(0, -1))} />
      {!listing ? <Busy /> : (
        <FileList key={here.id} {...listing} place={here} seen={seen} play={play} forget={forget} onPlace={(p) => go([...path, p])} refresh={() => read(here)} empty="No videos in this folder."
          header={path.length > 1 ? <Text numberOfLines={2} style={[ui.text, { paddingBottom: 8 }]}>{path.map((p) => p.name).join(' / ')}</Text> : undefined} />
      )}
    </>
  );
  return (
    <>
      <Bar title="Folders"><IconButton icon="plus" label="Add folder" color={c.ink} onPress={() => void add()} /></Bar>
      {!!problem && <Text accessibilityRole="alert" style={ui.problem}>{problem}</Text>}
      <ScrollView contentContainerStyle={ui.list}>
        {phone.access === 'granted' && phone.albums.map((p) => <Row key={p.id} icon="folder" title={p.name} detail={`${p.count} video${p.count === 1 ? '' : 's'}`} onPress={() => go([p])} />)}
        {(phone.access === 'ask' || phone.access === 'settings') && <Allow phone={phone} />}
        {added.length > 0 && <Heading title="Added by you" />}
        {added.map((p) => <Row key={p.id} icon="folder" title={p.name} onPress={() => go([p])} action={{ icon: 'close', label: `Remove ${p.name} from this list`, run: () => save(added.filter((f) => f !== p)) }} />)}
        <Heading title="Other places" />
        <Row icon="plus" title="Add a folder" detail="Its subtitle and audio files are used too" onPress={() => void add()} />
        <Row icon="file" title="Open single files" detail="Pick a video, with subtitles or audio if you like" onPress={onFiles} />
      </ScrollView>
    </>
  );
}

export function Network({ history, again, forget, onLink, onSample, problem }: {
  history: HistoryEntry[]; again: (e: HistoryEntry) => void; forget: (key: string) => void; onLink: (link: string) => void; onSample: (item: MediaItem) => void; problem: string;
}) {
  const [link, setLink] = useState('');
  const go = () => { if (link.trim()) onLink(link.trim()); };
  const links = history.filter((e) => /^https?:/.test(e.ref ?? '')).slice(0, 10);
  return (
    <>
      <Bar title="Network" />
      <ScrollView contentContainerStyle={ui.list} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 10 }}>
          <TextInput value={link} onChangeText={setLink} placeholder="Paste a video link" placeholderTextColor={c.dim} accessibilityLabel="Video link" keyboardType="url" autoCapitalize="none" autoCorrect={false} returnKeyType="go" onSubmitEditing={go}
            style={{ color: c.ink, fontSize: 16, padding: 16, borderRadius: 14, backgroundColor: c.panel }} />
          <Primary label="Play link" onPress={go} />
        </View>
        {!!problem && <Text style={[ui.problem, { paddingHorizontal: 0 }]} accessibilityRole="alert">{problem}</Text>}
        <Text style={[ui.text, { paddingTop: 10 }]}>Direct links to video files (.mp4, .mkv) and streams (.m3u8, .mpd).</Text>
        {links.length > 0 && <Heading title="Recent links" />}
        {links.map((e) => <Row key={e.key} icon="globe" title={e.title ?? e.ref!} detail={historyLabel(e)} entry={e} onPress={() => again(e)} action={{ icon: 'close', label: `Forget ${e.title ?? 'this link'}`, run: () => forget(e.key) }} />)}
        <Heading title="Try a sample" />
        {samples.filter(({ item }) => Platform.OS !== 'ios' || !item.src.endsWith('.mpd')).map(({ note, item }) => <Row key={item.src} icon="play" title={item.title!} detail={note} onPress={() => onSample(item)} />)}
      </ScrollView>
    </>
  );
}

export function History({ history, again, forget }: { history: HistoryEntry[]; again: (e: HistoryEntry) => void; forget: (key?: string) => void }) {
  const [about, setAbout] = useState<HistoryEntry | null>(null);
  return (
    <>
      <Bar title="History">{history.length > 0 && <TextButton label="Clear" onPress={() => confirm('Clear watch history?', 'This also forgets where every video stopped.', 'Clear', () => forget())} />}</Bar>
      <FlatList data={history} keyExtractor={(e) => e.key} contentContainerStyle={ui.list}
        ListEmptyComponent={<Text style={ui.text}>Videos you watch show up here, with the place where you stopped.</Text>}
        renderItem={({ item: e }) => (
          <Row icon={/^https?:/.test(e.ref ?? '') ? 'globe' : 'file'} title={e.title ?? 'Video'} detail={historyLabel(e)} entry={e} onPress={() => again(e)} action={{ icon: 'more', label: `Options for ${e.title ?? 'this video'}`, run: () => setAbout(e) }} />
        )} />
      {about && (
        <Sheet title={about.title ?? 'Video'} onClose={() => setAbout(null)}>
          {/^https?:/.test(about.ref ?? '') && <Text selectable style={[ui.text, { paddingHorizontal: 14, paddingBottom: 8 }]}>{about.ref}</Text>}
          <Option icon="play" label={about.finished ? 'Play again' : 'Continue'} onPress={() => { setAbout(null); again(about); }} />
          <Option icon="close" label="Forget this video" onPress={() => { setAbout(null); forget(about.key); }} />
        </Sheet>
      )}
    </>
  );
}
