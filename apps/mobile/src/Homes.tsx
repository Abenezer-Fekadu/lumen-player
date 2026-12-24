import type { Home } from '@lumen-player/react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { homeNetwork, secrets } from './device';
import { FileList, type Actions, type Play, type Seen } from './FileList';
import { dropHome, homes, keepHome, openHome, placeOfHome } from './homes';
import type { Entry, Listing, Place } from './model';
import { useTools } from './tools';
import { Ask, Bar, c, Heading, Option, Primary, Row, Sheet, Tile, ui } from './ui';

const kinds = { smb: 'Shared folders', dlna: 'Media server' } as const;
type Trouble = '' | 'denied' | 'gone' | 'away';
const troubleOf = (e: unknown): Trouble => ({ HOME_DENIED: 'denied', HOME_GONE: 'gone' } as Record<string, Trouble>)[(e as { code?: string }).code ?? ''] ?? 'away';

export interface AtHome { saved: Home[]; found: Home[]; looking: boolean; note: string; path: Place[]; listing: Listing | null; trouble: Trouble; signing: Home | null; wrong: boolean;
  look: () => void; add: (host: string) => void; enter: (h: Home) => void; go: (path: Place[]) => void; again: () => Promise<void>; forget: (id: string) => void; signIn: (h: Home) => void; sign: (user: string, password: string) => void; cancel: () => void }

/** Computers and media servers in the same Wi-Fi. */
export function useHomes(): AtHome {
  const [saved, setSaved] = useState<Home[]>([]), [found, setFound] = useState<Home[]>([]), [looking, setLooking] = useState(false), [note, setNote] = useState('');
  const [path, setPath] = useState<Place[]>([]), [listing, setListing] = useState<Listing | null>(null), [trouble, setTrouble] = useState<Trouble>(''), [signing, setSigning] = useState<Home | null>(null), [wrong, setWrong] = useState(false);
  const turn = useRef(0), tried = useRef('');
  useEffect(() => { void homes().then(setSaved); }, []);
  const homeOf = (place: Place) => saved.concat(found).find((h) => place.id.startsWith(`${h.id}\n`)) ?? null;

  const read = async (next: Place[]) => {
    const place = next.at(-1)!, mine = ++turn.current;
    setTrouble('');
    try {
      const inside = await openHome(place);
      if (mine === turn.current) { setListing(inside); tried.current = ''; }
    } catch (e) {
      if (mine !== turn.current) return;
      const what = troubleOf(e);
      setTrouble(what);
      if (what === 'denied') { const home = (await homes()).find((h) => place.id.startsWith(`${h.id}\n`)); setWrong(tried.current === home?.id); setSigning(home ?? null); }
    }
  };
  const go = (next: Place[]) => { turn.current++; setPath(next); setListing(null); setTrouble(''); setSigning(null); if (next.length) void read(next); };
  const enter = (h: Home) => void (async () => { tried.current = ''; setSaved(await keepHome(h)); go([placeOfHome(h)]); })();
  return {
    saved, found, looking, note, path, listing, trouble, signing, wrong, go, enter,
    look: () => void (async () => {
      if (looking) return;
      setLooking(true); setNote(''); setFound([]);
      const seen: Home[] = [];
      try {
        const wifi = await homeNetwork!.search((h) => {
          seen.push(h);
          setFound((list) => [...list.filter((x) => x.id !== h.id), h]);
          // It may have a new address since.
          void homes().then(async (list) => { const old = list.find((x) => x.id === h.id); if (old && old.host !== h.host) setSaved(await keepHome(h)); });
        });
        setNote(!wifi ? 'Connect to your Wi-Fi first.' : seen.length ? '' : 'Nothing found. Check that the computer is on, in the same Wi-Fi, and shares a folder.');
      } catch { setNote('The network could not be searched.'); }
      setLooking(false);
    })(),
    add: (host) => void (async () => {
      setLooking(true); setNote('');
      try { enter(await homeNetwork!.look(host)); } catch { setNote(`Nothing answers at “${host}”.`); }
      setLooking(false);
    })(),
    again: async () => { if (path.length) await read(path); },
    forget: (id) => void dropHome(id).then(setSaved),
    signIn: (h) => { setWrong(false); setSigning(h); },
    sign: (user, password) => void (async () => {
      if (!signing) return;
      const inside = path.length && homeOf(path[0])?.id === signing.id ? path : [placeOfHome(signing)];
      tried.current = signing.id;
      setSaved(await keepHome({ ...signing, user, password }));
      go(inside);
    })(),
    cancel: () => { setSigning(null); if (path.length && !listing) go(path.slice(0, -1)); },
  };
}

/** The part of the Network page about them. */
export function HomeRows({ at }: { at: AtHome }) {
  const [about, setAbout] = useState<Home | null>(null), [typing, setTyping] = useState(false);
  const fresh = at.found.filter((h) => !at.saved.some((s) => s.id === h.id));
  return (
    <>
      <Heading title="At home" />
      {at.saved.map((h) => <Row key={h.id} icon={h.kind === 'dlna' ? 'cast' : 'folder'} title={h.name} detail={kinds[h.kind]} onPress={() => at.enter(h)} action={{ icon: 'more', label: `Options for ${h.name}`, run: () => setAbout(h) }} />)}
      {fresh.map((h) => <Row key={h.id} icon={h.kind === 'dlna' ? 'cast' : 'folder'} title={h.name} detail={`${kinds[h.kind]}, just found`} onPress={() => at.enter(h)} />)}
      <Row icon="search" title={at.looking ? 'Looking around…' : 'Find computers and media servers'} detail="Play what they share in your Wi-Fi, without copying it" onPress={at.look} />
      {at.looking && <ActivityIndicator accessibilityLabel="Looking" color={c.accent} style={{ margin: 10 }} />}
      {!!at.note && <Text accessibilityRole="alert" style={[ui.text, { paddingVertical: 6 }]}>{at.note}</Text>}
      <Row icon="plus" title="Add one by its address" detail="When it is not found by itself" onPress={() => setTyping(true)} />
      {typing && (
        <Sheet title="Address of the computer" onClose={() => setTyping(false)}>
          <Ask label="Such as 192.168.1.20" button="Add" onSubmit={(host) => { setTyping(false); at.add(host); }} />
          <Text style={[ui.text, { paddingHorizontal: 14, paddingBottom: 10 }]}>Windows shows it in the settings under Network. Macs and Linux too.</Text>
        </Sheet>
      )}
      {about && (
        <Sheet title={about.name} onClose={() => setAbout(null)}>
          <Option icon="folder" label="Open" onPress={() => { setAbout(null); at.enter(about); }} />
          {about.kind === 'smb' && <Option icon="lock" label="Name and password" onPress={() => { setAbout(null); at.signIn(about); }} />}
          <Option icon="close" danger label="Remove from this list" onPress={() => { setAbout(null); at.forget(about.id); }} />
        </Sheet>
      )}
    </>
  );
}

const TROUBLES = { away: ['It does not answer', 'The computer may be off or asleep, or your phone is in another network.'], gone: ['It is not there any more', 'The folder was moved, or is no longer shared.'], denied: ['Sign in to look inside', 'This computer only opens for people it knows.'] } as const;
/** Inside one of them, folder by folder. */
export function HomeFolder({ at, more, ...rest }: { at: AtHome; seen: Seen; play: Play; forget: (key: string) => void; addTo: (entry: Entry) => void; more: Actions }) {
  const here = at.path.at(-1)!, tools = useTools('name'), wrong = at.trouble && TROUBLES[at.trouble];
  return (
    <>
      <Bar title={here.name} onBack={() => at.go(at.path.slice(0, -1))} search={tools.search} filter={{ on: tools.filtered, open: tools.open }} />
      {wrong ? (
        <ScrollView contentContainerStyle={[ui.list, { gap: 12 }]}>
          <Text accessibilityRole="alert" style={{ color: c.ink, fontSize: 18, fontWeight: '700', paddingTop: 24 }}>{wrong[0]}</Text>
          <Text style={ui.text}>{wrong[1]}</Text>
          <Primary label={at.trouble === 'denied' ? 'Sign in' : 'Try again'} onPress={() => { if (at.trouble !== 'denied') return at.go(at.path); const home = at.saved.find((h) => here.id.startsWith(`${h.id}\n`)); if (home) at.signIn(home); }} />
        </ScrollView>
      ) : !at.listing ? <ActivityIndicator accessibilityLabel="Loading" color={c.accent} style={{ margin: 40 }} /> : (
        <FileList {...at.listing} place={here} tools={tools} more={{ ...more, hide: undefined, tone: undefined }} {...rest} onPlace={(p) => at.go([...at.path, p])} refresh={at.again} words={['file', 'files']} empty={at.path.length === 1 ? 'Nothing is shared here yet.' : 'No videos or music in this folder.'}
          header={at.path.length > 1 ? <Text numberOfLines={2} style={[ui.text, { paddingBottom: 8 }]}>{at.path.map((p) => p.name).join(' / ')}</Text> : undefined} />
      )}
    </>
  );
}

export function SignIn({ at }: { at: AtHome }) {
  const home = at.signing, [user, setUser] = useState(''), [password, setPassword] = useState('');
  useEffect(() => { setPassword(''); if (home) void secrets.get(home.id).then((v) => setUser(v ? (JSON.parse(v) as [string, string])[0] : ''), () => {}); }, [home]);
  if (!home) return null;
  const field = { color: c.ink, fontSize: 16, padding: 15, borderRadius: 14, backgroundColor: c.raised } as const;
  return (
    <Sheet title={`Sign in to ${home.name}`} onClose={at.cancel} lead={<Tile icon="lock" color={c.accent} size={46} />}>
      <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 10 }}>
        <Text accessibilityRole={at.wrong ? 'alert' : undefined} style={[ui.text, at.wrong && { color: c.bad }]}>{at.wrong ? 'That name or password was not right.' : 'The name and password you use on that computer. They are kept encrypted on this phone.'}</Text>
        <TextInput value={user} onChangeText={setUser} placeholder="Name" placeholderTextColor={c.dim} accessibilityLabel="Name" autoCapitalize="none" autoCorrect={false} autoComplete="username" returnKeyType="next" style={field} />
        <TextInput value={password} onChangeText={setPassword} placeholder="Password" placeholderTextColor={c.dim} accessibilityLabel="Password" secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="password" returnKeyType="done" onSubmitEditing={() => { if (user.trim()) at.sign(user.trim(), password); }} style={field} />
        <Primary label="Sign in" onPress={() => { if (user.trim()) at.sign(user.trim(), password); }} />
      </View>
    </Sheet>
  );
}
