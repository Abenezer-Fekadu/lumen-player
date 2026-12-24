import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, AppState, BackHandler, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { formatTime, historyLabel, type BookmarkEntry, type FavouriteEntry, type HistoryEntry, type MediaItem, type Year } from '@lumen-player/react-native';
import { FolderChoice, readHidden, writeHidden } from './folders';
import { access, hasPrivate, homeNetwork, hasSongs, library, openSettings, pickFolder, songAccess, songs as readSongs, type Access } from './device';
import { FileList, VideoRow, type Actions, type Play, type Seen } from './FileList';
import { fromFavourite, fromHistory, fromLink, open } from './files';
import { HomeFolder, HomeRows, SignIn, useHomes } from './Homes';
import { shownOf, type Entry, type Library, type Listing, type Place } from './model';
import type { Playlists } from './playlists';
import { samples } from './samples';
import { PrivateFolder, type Secret } from './Private';
import { useLook } from './theme';
import { YearPage, YearRow } from './YearInMusic';
import { useShown, useTools, type Tools } from './tools';
import { Ask, Bar, c, Chip, confirm, Empty, Fab, Glyph, Heading, IconButton, LongList, Option, Pills, Primary, Row, Sheet, Tile, Toggle, ui, useStable } from './ui';

// ---- what is on the phone, shared by the two file screens ----
export interface Phone { /** Music, which the viewer allows apart from videos. Null while that is not known. */ songs: Entry[]; songAccess: Access | null; loadSongs: (ask?: boolean) => Promise<void>;
  access: Access | null; videos: Entry[]; albums: Place[];
  /** Every folder with videos, also those left out of the lists. */
  folders: Place[]; hidden: string[]; hide: (ids: string[]) => void; load: (ask?: boolean) => Promise<void>; problem: boolean }
export function usePhone(quiet: boolean): Phone {
  const [state, setState] = useState<Pick<Phone, 'access' | 'videos' | 'albums' | 'problem'> & { inside: Library['inside'] }>({ access: null, videos: [], albums: [], inside: new Map(), problem: false });
  const [hidden, setHidden] = useState<string[] | null>(null);
  useEffect(() => { void readHidden().then(setHidden); }, []);
  const hide = useCallback((ids: string[]) => { setHidden(ids); writeHidden(ids); }, []);
  const load = useCallback(async (ask = false) => {
    try {
      const now = await access(ask);
      if (now !== 'granted') return setState((s) => ({ ...s, access: now }));
      const { videos, albums, inside } = await library();
      setState((s) => (s.videos === videos && s.access === now && !s.problem ? s : { access: now, videos, albums, inside, problem: false }));
    } catch { setState((s) => ({ ...s, access: s.access ?? 'ask', problem: true })); }
  }, []);
  const [music, setMusic] = useState<{ songs: Entry[]; songAccess: Access | null }>({ songs: [], songAccess: null });
  const loadSongs = useCallback(async (ask = false) => {
    if (!hasSongs) return;
    try {
      const now = await songAccess(ask), songs = now === 'granted' ? await readSongs() : [];
      setMusic((m) => (m.songs === songs && m.songAccess === now ? m : { songs, songAccess: now }));
    } catch { setMusic((m) => ({ ...m, songAccess: m.songAccess ?? 'ask' })); }
  }, []);
  // One question at a time: that for music comes when the viewer opens it.
  useEffect(() => { void load(true).then(() => loadSongs()); }, [load, loadSongs]);
  // Files may have been added while the app was away. Not while a video plays: that would only cost battery.
  const still = useRef(quiet);
  still.current = quiet;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active' && !still.current) { void load(); void loadSongs(); } });
    return () => sub.remove();
  }, [load, loadSongs]);
  const shown = useMemo(() => shownOf(state, hidden ?? []), [state.videos, state.albums, state.inside, hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  // Nothing is listed before it is known what to leave out.
  return { ...music, loadSongs, access: hidden && state.access, problem: state.problem, ...shown, folders: state.albums, hidden: hidden ?? [], hide, load };
}

/** Whether a screen is the one in view. */
const Showing = createContext(true);
/** Keeps a screen as it is while it is out of view: opening a video must not draw every list again. */
export const Kept = ({ on, children }: { on: boolean; children: ReactNode }) => <Showing.Provider value={on}><Still on={on}>{children}</Still></Showing.Provider>;
const Still = memo(({ children }: { on: boolean; children: ReactNode }) => <>{children}</>, (_was, next) => !next.on);
/** The back gesture for a screen inside `Kept`. */
function Back({ when, run }: { when: boolean; run: () => void }) {
  useBack(useContext(Showing) && when, 'screen', run);
  return null;
}

// The system asks whoever listened last, which depends on what was drawn when. So all of the app's
// screens share one listener here, and the innermost of them goes first.
export type Level = 'tab' | 'screen' | 'settings' | 'video';
const levels: Level[] = ['tab', 'screen', 'settings', 'video'];
const backs = new Map<object, { level: Level; run: () => void }>();
/** Does what the back button should do. False when nothing in the app wants it, which leaves the app. */
export function goBack(): boolean {
  const first = [...backs.values()].reduce<{ level: Level; run: () => void } | null>((best, x) => (!best || levels.indexOf(x.level) >= levels.indexOf(best.level) ? x : best), null);
  first?.run();
  return !!first;
}
let listening: { remove(): void } | null = null;
function listen() {
  if (backs.size && !listening) {
    if (Platform.OS !== 'web') listening = BackHandler.addEventListener('hardwareBackPress', goBack);
    else { // Escape does the same in a browser
      const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[aria-modal=true]')) goBack(); };
      addEventListener('keydown', key);
      listening = { remove: () => removeEventListener('keydown', key) };
    }
  } else if (!backs.size) { listening?.remove(); listening = null; }
}
/** The back gesture, while `on`. Inner levels go before outer ones. */
export function useBack(on: boolean, level: Level, run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (!on) return;
    const me = {};
    backs.set(me, { level, run: () => latest.current() });
    listen();
    return () => { backs.delete(me); listen(); };
  }, [on, level]);
}

const Allow = ({ phone }: { phone: Phone }) => (
  <View style={[ui.list, { gap: 16, paddingVertical: 12 }]}>
    <Text style={ui.text}>{phone.access === 'settings' ? 'Access to videos is turned off. Allow it in the system settings to see them here.' : 'Allow access to your videos to see them here. Nothing leaves this phone.'}</Text>
    <Primary label={phone.access === 'settings' ? 'Open system settings' : 'Allow access'} onPress={() => { if (phone.access === 'settings') openSettings(); else void phone.load(true); }} />
  </View>
);
/** Stands still behind a playing video, where turning would draw the screen all the way through the film. */
const Busy = () => <ActivityIndicator animating={useContext(Showing)} color={c.accent} style={{ margin: 40 }} />;
const FAILED = 'The videos on this phone could not be listed. Pull down to try again.';

interface FileScreen { phone: Phone; seen: Seen; play: Play; forget: (key: string) => void; addTo: (entry: Entry) => void; more: Actions }

function Songs({ phone, header, tools, ...rest }: FileScreen & { header: ReactElement; tools: Tools }) {
  const { songAccess: may, songs, loadSongs } = phone;
  useEffect(() => { void loadSongs(true); }, [loadSongs]);
  if (may === 'granted') return (
    <FileList entries={songs} tools={tools} {...rest} words={['song', 'songs']} refresh={loadSongs} empty={<Empty icons={['headphones', 'audio', 'folder']} title="No music here yet" text="Songs on this phone show up here. You can also share one to Lumen from another app." />}
      header={<>{header}{songs.length > 1 && !tools.search.value && <View style={{ flexDirection: 'row', gap: 10, paddingBottom: 14 }}><Chip main icon="play" label="Play all" onPress={() => rest.play(songs, songs[0])} /><Chip icon="shuffle" label="Shuffle" onPress={() => { const mixed = shuffle(songs); rest.play(mixed, mixed[0]); }} /></View>}</>} />
  );
  return (
    <View style={ui.list}>
      {header}
      {may === null ? <Busy /> : (
        <Empty icons={['headphones', 'audio', 'folder']} title="Your music, in one place" text={may === 'settings' ? 'Access to music is turned off. Allow it in the system settings to see your songs here.' : 'Allow access to your music to see it here. Nothing leaves this phone.'}>
          <Chip snug main icon="check" label={may === 'settings' ? 'Open system settings' : 'Allow access'} onPress={() => { if (may === 'settings') openSettings(); else void loadSongs(true); }} />
        </Empty>
      )}
    </View>
  );
}

export function Videos({ phone, ...rest }: FileScreen) {
  const tools = useTools(), sung = useTools('name'), [music, setMusic] = useState(false);
  const what = hasSongs ? <View style={{ paddingBottom: 14 }}><Pills options={{ videos: 'Videos', music: 'Music' }} on={(k) => (k === 'music') === music} press={(k) => { setMusic(k === 'music'); tools.clear(); sung.clear(); }} /></View> : <></>;
  if (music) return <><Bar title="Music" search={sung.search} /><Songs phone={phone} header={what} tools={sung} {...rest} /></>;
  return (
    <>
      <Bar title="Videos" search={tools.search} filter={{ on: tools.filtered, open: tools.open }} />
      {phone.access === null ? <Busy /> : phone.access !== 'granted' ? <Allow phone={phone} /> : (
        <FileList entries={phone.videos} tools={tools} {...rest} header={what} refresh={phone.load} empty={phone.problem ? FAILED : phone.folders.length ? 'All folders are hidden. Choose what to show in the settings, under Folders.' : 'There are no videos on this phone yet. Add a folder, or play a link under Network.'} />
      )}
    </>
  );
}

const FOLDERS = 'lumen:folders';
export function Folders({ phone, onFiles, gone, secret, onChanged, ...rest }: FileScreen & { secret: Secret; /** A file came back out of the private folder. */ onChanged: () => void; onFiles: () => void; /** Grows when a file was deleted. */ gone: number }) {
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

  useEffect(() => { if (gone && here) void read(here); }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (list: Place[]) => { setAdded(list); void AsyncStorage.setItem(FOLDERS, JSON.stringify(list)).catch(() => {}); };
  const add = async () => {
    const place = await pickFolder();
    if (!place) return;
    if (!added.some((f) => f.id === place.id)) save([...added, place]);
    go([place]);
  };

  const find = useTools(), [about, setAbout] = useState<Place | null>(null), [choosing, setChoosing] = useState(false);
  const away = phone.folders.length - phone.albums.length;
  if (secret.open) return <><Back when run={secret.leave} /><PrivateFolder secret={secret} play={rest.play} more={rest.more} onChanged={onChanged} /></>;
  if (here) return <><Back when run={() => go(path.slice(0, -1))} /><Inside key={here.id} path={path} listing={listing} go={go} refresh={async () => { await phone.load(); await read(here); }} {...rest} /></>;
  return (
    <>
      <Bar title="Folders" search={find.search} />
      {!!problem && <Text accessibilityRole="alert" style={ui.problem}>{problem}</Text>}
      <ScrollView contentContainerStyle={ui.list}>
        {phone.access === 'granted' && phone.albums.filter((p) => find.match(p.name)).map((p) => <Row key={p.id} icon="folder" title={p.name} detail={`${p.count} video${p.count === 1 ? '' : 's'}${p.where ? ` in ${p.where}` : ''}`} onPress={() => go([p])} action={{ icon: 'more', label: `Options for ${p.name}`, run: () => setAbout(p) }} />)}
        {phone.access === 'granted' && away > 0 && !find.search.value && <Row icon="hide" title="Hidden folders" detail={`${away} left out of the lists`} onPress={() => setChoosing(true)} />}
        {(phone.access === 'ask' || phone.access === 'settings') && <Allow phone={phone} />}
        {added.length > 0 && <Heading title="Added by you" />}
        {added.filter((p) => find.match(p.name)).map((p) => <Row key={p.id} icon="folder" title={p.name} onPress={() => go([p])} action={{ icon: 'close', label: `Remove ${p.name} from this list`, run: () => save(added.filter((f) => f !== p)) }} />)}
        <Heading title="Other places" />
        {hasPrivate && <Row icon="lock" title="Private folder" detail="Opens with your fingerprint, face or PIN" onPress={secret.enter} />}
        <Row icon="file" title="Open single files" detail="Pick a video, with subtitles or audio if you like" onPress={onFiles} />
        <Text style={[ui.text, { paddingTop: 8 }]}>Add a folder to see everything in it, folder by folder. Subtitle and audio files next to a video are then used too.</Text>
      </ScrollView>
      <Fab icon="plus" label="Add folder" onPress={() => void add()} />
      {about && (
        <Sheet title={about.name} onClose={() => setAbout(null)}>
          <Option icon="folder" label="Open" onPress={() => { setAbout(null); go([about]); }} />
          <Option icon="hide" label="Hide this folder" onPress={() => { setAbout(null); phone.hide([...phone.hidden, about.id]); }} />
          <Text style={[ui.text, { paddingHorizontal: 14, paddingVertical: 8 }]}>Its videos leave every list, and stay on your phone. Show them again under “Hidden folders”.</Text>
        </Sheet>
      )}
      {choosing && <Sheet title="Folders to show" onClose={() => setChoosing(false)}><FolderChoice phone={phone} /></Sheet>}
    </>
  );
}

function Inside({ path, listing, go, refresh, ...rest }: Omit<FileScreen, 'phone'> & { path: Place[]; listing: Listing | null; go: (p: Place[]) => void; refresh: () => Promise<void> }) {
  const here = path.at(-1)!, tools = useTools(here.kind === 'folder' ? 'name' : 'modified');
  return (
    <>
      <Bar title={here.name} onBack={() => go(path.slice(0, -1))} search={tools.search} filter={{ on: tools.filtered, open: tools.open }} />
      {!listing ? <Busy /> : (
        <FileList {...listing} place={here} tools={tools} {...rest} onPlace={(p) => go([...path, p])} refresh={refresh} empty="No videos in this folder."
          header={path.length > 1 ? <Text numberOfLines={2} style={[ui.text, { paddingBottom: 8 }]}>{path.map((p) => p.name).join(' / ')}</Text> : undefined} />
      )}
    </>
  );
}

// ---- playlists ----
/** Everything with a heart. It stands above the playlists and fills itself. */
function Favourites({ entries, onBack, ...rest }: Omit<FileScreen, 'phone'> & { entries: Entry[]; onBack: () => void }) {
  const tools = useTools('added');
  return (
    <>
      <Back when run={onBack} />
      <Bar title="Favourites" onBack={onBack} search={tools.search} filter={{ on: tools.filtered, open: tools.open }} />
      <FileList ordered entries={entries} tools={tools} {...rest} words={['favourite', 'favourites']} empty={<Empty icons={['audio', 'heart', 'play']} title="Nothing here any more" text="Tap the heart on the player, or in the menu of any file, and it shows up here." />}
        header={entries.length > 0 ? (
          <View style={{ flexDirection: 'row', gap: 10, paddingBottom: 14 }}>
            <Chip icon="play" label="Play all" main onPress={() => rest.play(entries, entries[0])} />
            {entries.length > 1 && <Chip icon="shuffle" label="Shuffle" onPress={() => { const mixed = shuffle(entries); rest.play(mixed, mixed[0]); }} />}
          </View>
        ) : undefined} />
    </>
  );
}

export function PlaylistsScreen({ phone, lists, hearts, ...rest }: FileScreen & { lists: Playlists; hearts: FavouriteEntry[] }) {
  const [loved, setLoved] = useState(false);
  const liked = useMemo(() => {
    const known = new Map([...phone.songs, ...phone.videos].map((e) => [e.id, e]));
    return hearts.map((e) => fromFavourite(e, known)).filter((e) => e !== null);
  }, [hearts, phone.songs, phone.videos]);
  const [at, setAt] = useState<string | null>(null), [ask, setAsk] = useState<'new' | 'rename' | 'menu' | 'pick' | null>(null);
  const find = useTools(), tools = useTools('added');
  const here = lists.all.find((p) => p.id === at);
  const close = () => setAsk(null);
  const back = <Back when={!!here} run={() => { if (ask === 'pick') close(); else setAt(null); }} />;

  if (here && ask === 'pick') return <>{back}<Picker phone={phone} have={here.entries} seen={rest.seen} onClose={close} onAdd={(entries) => { lists.add(here.id, entries); close(); }} /></>;
  if (here) return (
    <>
      {back}
      <Bar title={here.name} onBack={() => { setAt(null); tools.clear(); }} search={tools.search} filter={{ on: tools.filtered, open: tools.open }} />
      <FileList ordered entries={here.entries} tools={tools} {...rest} empty={<Empty icons={['file', 'plus', 'globe']} title="Ready for its first video" text="Add videos below, or use “Add to playlist” in the menu of any file." />}
        header={(
          <View style={{ flexDirection: 'row', gap: 10, paddingBottom: 14 }}>
            {here.entries.length > 0 && <Chip icon="play" label="Play all" main onPress={() => rest.play(here.entries, here.entries[0])} />}
            {here.entries.length > 1 && <Chip icon="shuffle" label="Shuffle" onPress={() => { const mixed = shuffle(here.entries); rest.play(mixed, mixed[0]); }} />}
            <Chip snug={!here.entries.length} icon="more" label="More" onPress={() => setAsk('menu')} />
          </View>
        )}
        extra={(entry, done) => (
          <>
            {tools.sort === 'added' && here.entries[0].id !== entry.id && <Option icon="up" label="Move up" onPress={() => lists.move(here.id, entry.id, -1)} />}
            {tools.sort === 'added' && here.entries.at(-1)!.id !== entry.id && <Option icon="down" label="Move down" onPress={() => lists.move(here.id, entry.id, 1)} />}
            <Option icon="minus" label="Remove from this playlist" onPress={() => { lists.drop(here.id, entry.id); done(); }} />
          </>
        )} />
      <Fab icon="plus" label="Add videos" onPress={() => setAsk('pick')} />
      {ask === 'menu' && (
        <Sheet title={here.name} onClose={close}>
          <Option icon="edit" label="Rename" onPress={() => setAsk('rename')} />
          <Option icon="trash" danger label="Delete playlist" onPress={() => { close(); confirm(`Delete “${here.name}”?`, 'The videos themselves stay on your phone.', 'Delete', () => { setAt(null); lists.remove(here.id); }); }} />
        </Sheet>
      )}
      {ask === 'rename' && <Sheet title="Rename playlist" onClose={close}><Ask label="Name" button="Save" value={here.name} onSubmit={(name) => { lists.rename(here.id, name); close(); }} /></Sheet>}
    </>
  );
  if (loved) return <Favourites entries={liked} onBack={() => setLoved(false)} {...rest} />;
  const shown = lists.all.filter((p) => find.match(p.name));
  return (
    <>
      <Bar title="Playlists" search={lists.all.length ? find.search : undefined} />
      <ScrollView contentContainerStyle={ui.list} keyboardShouldPersistTaps="handled">
        {liked.length > 0 && find.match('Favourites') && <Row icon="heart" thumb={liked[0].thumb ?? ''} title="Favourites" detail={`${liked.length} with a heart`} onPress={() => setLoved(true)} />}
        {shown.map((p) => {
          const total = p.entries.reduce((n, e) => n + (e.duration ?? 0), 0);
          return <Row key={p.id} icon="list" thumb={p.entries[0]?.thumb ?? ''} title={p.name} detail={`${p.entries.length} video${p.entries.length === 1 ? '' : 's'}${total ? `, ${formatTime(total)}` : ''}`} onPress={() => setAt(p.id)} />;
        })}
        {!shown.length && lists.all.length > 0 && <Text style={[ui.text, { paddingTop: 8 }]}>Nothing here matches.</Text>}
        {!lists.all.length && (
          <Empty icons={['audio', 'play', 'file']} title="Line up what plays next" text="Put videos, songs and links together and they play one after another. Start with one of these, or make your own.">
            {starters.map(([icon, name]) => <Chip snug key={name} icon={icon} label={name} onPress={() => setAt(lists.create(name))} />)}
          </Empty>
        )}
      </ScrollView>
      <Fab icon="plus" label="New playlist" onPress={() => setAsk('new')} />
      {ask === 'new' && <Sheet title="New playlist" onClose={close}><Ask label="Name" button="Create" onSubmit={(name) => { setAt(lists.create(name)); close(); }} /></Sheet>}
    </>
  );
}
const starters = [['clock', 'Watch later'], ['moon', 'For the evening'], ['audio', 'Music']] as const;
const shuffle = <T,>(list: T[]) => {
  const mixed = [...list];
  for (let i = mixed.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [mixed[i], mixed[j]] = [mixed[j], mixed[i]]; }
  return mixed;
};

/** Choosing several videos at once. */
function Picker({ phone, have, seen, onAdd, onClose }: { phone: Phone; have: Entry[]; seen: Seen; onAdd: (list: Entry[]) => void; onClose: () => void }) {
  const [picked, setPicked] = useState<Entry[]>([]), tools = useTools();
  const shown = useShown(phone.videos, tools, seen), there = useMemo(() => new Set(have.map((e) => e.id)), [have]);
  const toggle = useStable((e: Entry) => { if (!there.has(e.id)) setPicked((list) => (list.includes(e) ? list.filter((x) => x !== e) : [...list, e])); });
  const { look } = useLook();
  if (phone.access !== 'granted') return <><Bar title="Add videos" onBack={onClose} /><Allow phone={phone} /></>;
  return (
    <>
      <Bar title="Add videos" onBack={onClose} search={tools.search} filter={{ on: tools.filtered, open: tools.open }} />
      <LongList data={shown} extraData={[look, picked, there]} keyExtractor={(e) => e.id} ListEmptyComponent={<Text style={ui.text}>Nothing here matches.</Text>}
        renderItem={({ item }) => <VideoRow entry={item} checked={there.has(item.id) || picked.includes(item)} onPress={toggle} />} />
      <View style={{ padding: 14 }}><Primary label={picked.length ? `Add ${picked.length} video${picked.length === 1 ? '' : 's'}` : 'Choose videos to add'} onPress={() => { if (picked.length) onAdd(picked); }} /></View>
      {tools.sheet}
    </>
  );
}

/** Asks which playlist a video should go to. */
export function AddTo({ entry, lists, onClose }: { entry: Entry; lists: Playlists; onClose: () => void }) {
  const [naming, setNaming] = useState(!lists.all.length);
  return (
    <Sheet title={`Add “${entry.name}” to`} onClose={onClose}>
      {naming ? <Ask label="Name of the new playlist" button="Create" onSubmit={(name) => { lists.create(name, [entry]); onClose(); }} /> : <Option icon="plus" label="New playlist" onPress={() => setNaming(true)} />}
      {lists.all.map((p) => <Option key={p.id} icon="list" label={p.name} selected={p.entries.some((e) => e.id === entry.id)} onPress={() => { lists.add(p.id, [entry]); onClose(); }} />)}
    </Sheet>
  );
}

export function Network({ history, again, forget, onLink, onSample, problem, addTo, seen, play, more }: Pick<FileScreen, 'seen' | 'play' | 'more'> & {
  history: HistoryEntry[]; again: (e: HistoryEntry) => void; forget: (key: string) => void; onLink: (link: string) => void; onSample: (item: MediaItem) => void; problem: string; addTo: (entry: Entry) => void;
}) {
  const [link, setLink] = useState(''), [about, setAbout] = useState<HistoryEntry | null>(null);
  const go = () => { if (link.trim()) onLink(link.trim()); };
  const at = useHomes();
  const links = history.filter((e) => /^https?:/.test(e.ref ?? '')).slice(0, 10);
  return (
    <>
      <SignIn at={at} />
      <Back when={at.path.length > 0} run={() => at.go(at.path.slice(0, -1))} />
      {at.path.length > 0 ? <HomeFolder key={at.path.at(-1)!.id} {...{ at, seen, play, more, forget, addTo }} /> : <>
      <Bar title="Network" />
      <ScrollView contentContainerStyle={ui.list} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 10 }}>
          <TextInput value={link} onChangeText={setLink} placeholder="Paste a video link" placeholderTextColor={c.dim} accessibilityLabel="Video link" keyboardType="url" autoCapitalize="none" autoCorrect={false} returnKeyType="go" onSubmitEditing={go}
            style={{ color: c.ink, fontSize: 16, padding: 16, borderRadius: 14, backgroundColor: c.panel }} />
          <Primary label="Play link" onPress={go} />
        </View>
        {!!problem && <Text style={[ui.problem, { paddingHorizontal: 0 }]} accessibilityRole="alert">{problem}</Text>}
        <Text style={[ui.text, { paddingTop: 10 }]}>Direct links to video files (.mp4, .mkv) and streams (.m3u8, .mpd).</Text>
        {homeNetwork && <HomeRows at={at} />}
        {links.length > 0 && <Heading title="Recent links" />}
        {links.map((e) => <Row key={e.key} icon="globe" title={e.title ?? e.ref!} detail={historyLabel(e)} entry={e} onPress={() => again(e)} action={{ icon: 'more', label: `Options for ${e.title ?? 'this link'}`, run: () => setAbout(e) }} />)}
        <Heading title="Try a sample" />
        {samples.filter(({ item }) => Platform.OS !== 'ios' || !item.src.endsWith('.mpd')).map(({ note, item }) => <Row key={item.src} icon="play" title={item.title!} detail={note} onPress={() => onSample(item)} action={{ icon: 'list', label: `Add ${item.title} to a playlist`, run: () => addTo(fromLink(item.src, item.title!)) }} />)}
      </ScrollView>
      {about && <Past entry={about} {...{ again, forget, addTo }} onClose={() => setAbout(null)} />}
      </>}
    </>
  );
}

/** What can be done with something watched earlier. */
function Past({ entry, again, forget, addTo, onClose }: { entry: HistoryEntry; again: (e: HistoryEntry) => void; forget: (key: string) => void; addTo: (entry: Entry) => void; onClose: () => void }) {
  const item = fromHistory(entry);
  return (
    <Sheet title={entry.title ?? 'Video'} onClose={onClose}>
      {/^https?:/.test(entry.ref ?? '') && <Text selectable style={[ui.text, { paddingHorizontal: 14, paddingBottom: 8 }]}>{entry.ref}</Text>}
      <Option icon="play" label={entry.finished ? 'Play again' : 'Continue'} onPress={() => { onClose(); again(entry); }} />
      {item && <Option icon="list" label="Add to playlist" onPress={() => { onClose(); addTo(item); }} />}
      <Option icon="close" danger label="Forget this video" onPress={() => { onClose(); forget(entry.key); }} />
    </Sheet>
  );
}

/** The saved moments of one video. */
function Moments({ entry, again, forget, onClose }: { entry: BookmarkEntry; again: (e: HistoryEntry, at?: number) => void; forget: (key: string, time?: number) => void; onClose: () => void }) {
  return (
    <Sheet title={entry.title ?? 'Video'} onClose={onClose}>
      {entry.marks.map((m) => (
        <View key={m.time} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}><Option icon="bookmark" label={m.name ? `${m.name}, ${formatTime(m.time)}` : formatTime(m.time)} onPress={() => { onClose(); again(asWatched(entry), m.time); }} /></View>
          <IconButton icon="trash" label={`Remove ${m.name ?? formatTime(m.time)}`} size={19} onPress={() => { forget(entry.key, m.time); if (entry.marks.length === 1) onClose(); }} />
        </View>
      ))}
    </Sheet>
  );
}
const asWatched = (e: BookmarkEntry): HistoryEntry => ({ key: e.key, title: e.title, ref: e.ref, poster: e.poster, duration: e.duration, time: e.marks[0]?.time ?? 0, at: e.at, finished: false });

export function History({ history, bookmarks, onForgetBookmark, again, forget, addTo, incognito, onIncognito, years, songs, play, onForgetYear }: { years: Year[]; songs: Entry[]; play: Play; onForgetYear: (year: number) => void; bookmarks: BookmarkEntry[]; onForgetBookmark: (key: string, time?: number) => void; incognito: boolean; onIncognito: (on: boolean) => void; history: HistoryEntry[]; again: (e: HistoryEntry, at?: number) => void; forget: (key?: string) => void; addTo: (entry: Entry) => void }) {
  const [about, setAbout] = useState<HistoryEntry | null>(null), tools = useTools();
  const [saved, setSaved] = useState(false), [marked, setMarked] = useState<string | null>(null), open = bookmarks.find((e) => e.key === marked);
  const [story, setStory] = useState(false);
  if (story && years.length) return <><Back when run={() => setStory(false)} /><YearPage {...{ years, songs, play }} onForget={onForgetYear} onBack={() => setStory(false)} /></>;
  return (
    <>
      <Bar title="History" search={history.length || bookmarks.length ? tools.search : undefined} />
      <LongList data={(saved ? bookmarks.map(asWatched) : history).filter((e) => tools.match(e.title ?? ''))} extraData={bookmarks} keyExtractor={(e) => e.key}
        ListHeaderComponent={(<>
          <Pressable accessibilityRole="switch" accessibilityLabel="Incognito mode" accessibilityState={{ checked: incognito }} onPress={() => onIncognito(!incognito)} style={ui.notice}>
            <Tile icon="incognito" size={42} color={incognito ? c.accent : c.dim} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>Incognito mode</Text>
              <Text style={ui.detail}>{incognito ? 'On. What you watch now is not remembered.' : 'Watch without leaving a trace here'}</Text>
            </View>
            <View pointerEvents="none"><Toggle label="" on={incognito} onChange={() => {}} /></View>
          </Pressable>
          {years.length > 0 && <YearRow year={years[0]} onOpen={() => setStory(true)} />}
          <View style={{ paddingTop: 14 }}><Pills options={{ watched: 'Watched', saved: 'Bookmarks' }} on={(k) => (k === 'saved') === saved} press={(k) => setSaved(k === 'saved')} /></View>
          {!saved && history.length > 0 && !tools.search.value && (
            <View style={ui.listHead}>
              <Text accessibilityRole="header" style={ui.headingText}>{`${history.length} watched`}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Clear watch history" hitSlop={8} onPress={() => confirm('Clear watch history?', 'This also forgets where every video stopped.', 'Clear', () => forget())} style={({ pressed }) => [ui.clear, pressed && { opacity: 0.6 }]}>
                <Glyph name="trash" size={15} color={c.dim} /><Text style={{ color: c.dim, fontSize: 14, fontWeight: '600' }}>Clear all</Text>
              </Pressable>
            </View>
          )}
        </>)}
        ListEmptyComponent={<Text style={ui.text}>{(saved ? bookmarks : history).length ? 'Nothing here matches.' : saved ? 'Moments you save in the player show up here. Press the bookmark button while a video plays.' : 'Videos you watch show up here, with the place where you stopped.'}</Text>}
        renderItem={({ item: e }) => saved ? (
          <Row icon="bookmark" thumb={fromHistory(e)?.thumb ?? ''} title={e.title ?? 'Video'} detail={((n) => `${n} saved moment${n === 1 ? '' : 's'}`)(bookmarks.find((b) => b.key === e.key)?.marks.length ?? 0)} onPress={() => setMarked(e.key)}
            action={{ icon: 'trash', label: `Remove the bookmarks of ${e.title ?? 'this video'}`, run: () => confirm('Remove these bookmarks?', `All saved moments in “${e.title ?? 'this video'}” are forgotten.`, 'Remove', () => onForgetBookmark(e.key)) }} />
        ) : (
          <Row icon={/^https?:/.test(e.ref ?? '') ? 'globe' : 'file'} thumb={fromHistory(e)?.thumb ?? ''} title={e.title ?? 'Video'} detail={historyLabel(e)} entry={e} onPress={() => again(e)} action={{ icon: 'more', label: `Options for ${e.title ?? 'this video'}`, run: () => setAbout(e) }} />
        )} />
      {open && <Moments entry={open} again={again} forget={onForgetBookmark} onClose={() => setMarked(null)} />}
      {about && <Past entry={about} {...{ again, forget, addTo }} onClose={() => setAbout(null)} />}
    </>
  );
}
