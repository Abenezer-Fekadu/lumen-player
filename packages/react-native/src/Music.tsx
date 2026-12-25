import {
  clamp, fill, formatTime, historyKey, icons, lineAt, lyricsLater, moodOf, parseLyrics, pickLine, songOf, withLater, stepOf, SubtitleError,
  type LyricLine, type Lyrics, type LyricsResult, type MediaItem, type MenuPage, type Player, type Song,
} from '@lumen-player/core';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, AppState, BackHandler, KeyboardAvoidingView, PanResponder, Platform, Pressable, processColor, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Ambient, Cover, shapes, useStillness } from './Cover';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Image } from 'expo-image';
import type { ExpoVideoEngine } from './engine';
import { media } from './media';
import { PartMark, PartNote } from './Part';
import { useStill } from './Still';
import { Icon, Seconds, usePlayerState, type Pad } from './VideoPlayer';

export const onPhone = (uri = '') => /^(content|file):/.test(uri);

/** The name, the artist and the cover: from the file itself, or else from its name. */
export function useSong(player: Player, item: MediaItem | null): { song: Song; genre: string; cover?: string; frame: boolean; /** The file has been looked into. */ known: boolean } {
  const [read, setRead] = useState<{ src: string; song: Partial<Song>; genre: string; cover: string } | null>(null), src = item?.src ?? '';
  const [still] = useStill(item?.picture || item?.poster);
  useEffect(() => {
    if (!media || !onPhone(src)) return;
    let live = true;
    media.tags(src).then(({ title, artist, album, genre, cover }) => { if (live) setRead({ src, song: { title: title || undefined, artist: artist || undefined, album: album || undefined }, genre: genre ?? '', cover: cover ?? '' }); }, () => { if (live) setRead({ src, song: {}, genre: '', cover: '' }); });
    return () => { live = false; };
  }, [src]);
  const known = read?.src === src ? read : null;
  // A song has a cover of its own; a video played as sound only has scenes.
  const film = !item?.sound && !(player.engine as Partial<ExpoVideoEngine>).music, raw = known?.cover || (film && onPhone(item?.picture) ? item!.picture! : '');
  const [art, setArt] = useState<{ raw: string; uri: string } | null>(null);
  useEffect(() => {
    if (!media || !raw) return;
    let live = true;
    const done = (uri: string) => { if (live) setArt({ raw, uri }); };
    media.artwork(raw).then(done, () => done(''));
    return () => { live = false; };
  }, [raw]);
  const waits = !!media && !!raw && art?.raw !== raw, made = art?.raw === raw ? art.uri : '', cover = waits ? undefined : made || known?.cover || still;
  return useMemo(() => ({ song: songOf(item?.title ?? '', { ...(item?.subtitle && { artist: item.subtitle }), ...known?.song }), genre: known?.genre ?? '', cover, frame: !made && film && !item?.poster, known: !media || !onPhone(src) || !!known }), [item, known, cover, made, film, src]);
}

interface Words { status: 'loading' | 'ready' | 'none' | 'error'; note?: string; lyrics?: Lyrics; /** As they are kept. */ text?: string; found: LyricsResult[] }
const read = (text: string) => ({ text, lyrics: parseLyrics(text) });
/** The words of the song. They are asked for once when `on`, and then kept on the device. */
function useLyrics(player: Player, item: MediaItem | null, song: Song, on: boolean) {
  const [words, setWords] = useState<Words | null>(null), turn = useRef(0), key = item ? `lumen:words:${historyKey(item)}` : '';
  const latest = useRef(song);
  latest.current = song;
  const keep = useCallback((text: string) => {
    const { config: { storage }, incognito } = player;
    if (storage && !incognito) void Promise.resolve(storage.set(key, text)).catch(() => {});
  }, [player, key]);
  const search = useCallback(async (wanted: Song, choose: boolean) => {
    const provider = player.config.lyricsProvider, mine = ++turn.current;
    if (!provider) return;
    setWords((w) => ({ found: [], ...(!choose && { lyrics: w?.lyrics, text: w?.text }), status: 'loading' }));
    try {
      const found = await provider.search(wanted), best = choose && found[0]?.sure !== false ? found[0] : undefined;
      if (mine !== turn.current) return;
      if (best) keep(best.text);
      setWords((w) => ({ status: found.length ? 'ready' : 'none', found, ...(choose ? best && read(best.text) : { lyrics: w?.lyrics, text: w?.text }) }));
    } catch (e) {
      if (mine === turn.current) setWords((w) => ({ status: 'error', found: [], ...(!choose && { lyrics: w?.lyrics, text: w?.text }), note: player.labels.subtitleErrors[e instanceof SubtitleError ? e.code : 'network'] }));
    }
  }, [player, keep]);
  useEffect(() => { turn.current++; setWords(null); }, [key]);
  useEffect(() => {
    if (!on || !key) return;
    let live = true;
    void (async () => {
      const kept = await Promise.resolve(player.config.storage?.get(key)).catch(() => null);
      if (!live) return;
      if (kept) setWords({ status: 'ready', found: [], ...read(kept) });
      else void search({ ...latest.current, duration: player.getState().duration || undefined }, true);
    })();
    return () => { live = false; };
  }, [on, key, player, search]);
  const choose = (r: LyricsResult) => { keep(r.text); setWords({ status: 'ready', found: [], ...read(r.text) }); };
  /** Moves the words against the music, for this song only. */
  const move = (later: number) => { if (!words?.text) return; const text = withLater(words.text, later); keep(text); setWords({ ...words, text }); };
  return { words, search, choose, move };
}

/** Playing sound without a picture: the cover, the song and a few large buttons. */
export function Music({ player, pad, busy, onMenu, onClose }: { player: Player; pad: Pad; busy: boolean; onMenu(p: MenuPage): void; onClose?: () => void }) {
  const s = usePlayerState(player, (x) => ({ item: x.item, on: x.wantsPlay, ended: x.ended, many: x.playlist.length > 1, count: x.playlist.length, index: x.index, sleep: x.sleep !== null, sounds: x.audioOnly && !x.item?.sound, casting: x.cast.status === 'on', shuffled: x.shuffled, favourite: x.favourite, reading: x.reading && !!player.config.lyricsProvider }));
  const { controls, lyricsProvider } = player.config;
  const { theme, audio, loop } = player.config, { labels: l, incognito } = player;
  const { song, genre, cover: art, frame, known } = useSong(player, s.item), cover = incognito && !onPhone(art) ? undefined : art;
  const { reading } = s, timed = usePlayerState(player, (x) => x.duration > 0);
  // Only songs are looked up without being asked: the name of a video of one's own is nobody's business.
  const listed = !!s.item?.sound || !!(player.engine as Partial<ExpoVideoEngine>).music || Platform.OS === 'web';
  const { words, search, choose, move } = useLyrics(player, s.item, song, known && (reading || (audio.lyrics && !incognito && listed && timed)));
  const card = !!words?.lyrics?.lines.length && !reading, later = lyricsLater(words?.text ?? ''), [view, setView] = useState(0);
  const [here, setHere] = useState(true), { width, height } = useWindowDimensions(), wide = width > height;
  // Times come more often while someone looks, and rarely once the app is away.
  useEffect(() => {
    const look = (state: string) => { player.hold('music', state === 'active'); setHere(state !== 'background'); };
    look(AppState.currentState ?? 'active');
    const sub = AppState.addEventListener('change', look);
    return () => { sub.remove(); player.hold('music', false); };
  }, [player]);
  useEffect(() => {
    if (!reading || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { player.setReading(false); return true; });
    return () => sub.remove();
  }, [reading, player]);

  const ink = theme.foreground, font = theme.fontFamily ?? undefined, still = useStillness(), moving = here && (audio.motion === 'always' || (audio.motion === 'auto' && !still)), mood = useMemo(() => moodOf(genre, song.title), [genre, song.title]);
  // A short wait for more of the file does not stop the record.
  const [stuck, setStuck] = useState(busy);
  useEffect(() => { if (!busy) return setStuck(false); const late = setTimeout(() => setStuck(true), 700); return () => clearTimeout(late); }, [busy]);
  const playing = s.on && !s.ended && !stuck, watching = audio.waves && playing && moving && !reading;
  // The sound is only looked at while the waves are on the screen.
  const engine = player.engine as Partial<ExpoVideoEngine>;
  useEffect(() => { if (!watching) return; engine.watch?.(true); return () => engine.watch?.(false); }, [watching, engine]);
  const button = (icon: string, label: string, run: () => void, { size = 25, active = false } = {}) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }} hitSlop={6} onPress={run} style={({ pressed }) => [m.button, pressed && { opacity: 0.5 }]}>
      <Icon path={icon} size={size} color={active ? theme.accent : ink} />
    </Pressable>
  );
  /** The ones beside play. */
  const side = (icon: string, label: string, run: () => void, off = false, badge = 0) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }} disabled={off} hitSlop={6} onPress={run} style={({ pressed }) => [m.side, { opacity: off ? 0.35 : 1 }, pressed && { opacity: 0.5 }]}>
      <View style={{ width: 34, height: 34 }}><Icon path={icon} size={34} color={ink} />{badge > 0 && <Seconds text={String(badge)} size={34} color={ink} />}</View>
    </Pressable>
  );
  const room = Math.floor(wide ? Math.min(height - pad.top - pad.bottom - 128, width * 0.4) : Math.min(width - 32, height * (card ? 0.36 : 0.4)));
  const picture = (
    <View style={{ alignItems: 'center', gap: wide ? 4 : 16 }}>
      <Cover uri={cover} frame={frame} size={room} shape={audio.cover} playing={playing} moving={moving} waves={audio.waves} levels={s.casting ? undefined : engine.levels} mood={mood} colour={ink} />
      <View accessibilityRole="radiogroup" accessibilityLabel={l.lookOfCover} style={m.looks}>
        {shapes.map(({ shape, icon }) => (
          <Pressable key={shape} accessibilityRole="radio" accessibilityLabel={l.covers[shape]} accessibilityState={{ checked: audio.cover === shape }} hitSlop={{ top: 6, bottom: 6 }} onPress={() => player.configure({ audio: { cover: shape } })}
            style={({ pressed }) => [m.look, audio.cover === shape && { backgroundColor: 'rgba(255,255,255,0.26)' }, pressed && { opacity: 0.6 }]}><Icon path={icons[icon]} size={20} color={ink} /></Pressable>
        ))}
      </View>
    </View>
  );
  /** Shuffle and repeat, lit while they are on. */
  const mode = (icon: string, label: string, on: boolean, run: () => void) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} hitSlop={4} onPress={run} style={({ pressed }) => [m.button, pressed && { opacity: 0.5 }]}>
      <Icon path={icon} size={24} color={ink} />
      {on && <View style={[m.dot, { backgroundColor: theme.accent }]} />}
    </Pressable>
  );
  /** What is used now and then, in a quiet row under the rest. */
  const tools = (
    <View style={m.tools}>
      {controls.sleep && button(icons.moon, l.sleep, () => onMenu('sleep'), { active: s.sleep })}
      {!!lyricsProvider && button(icons.lyrics, l.lyrics, () => player.setReading(!reading), { active: reading })}
      {s.many ? button(icons.list, l.upNext, () => onMenu('episodes')) : mode(icons.repeat, l.repeat, loop, () => player.configure({ loop: !loop }))}
      {button(icons.more, l.more, () => onMenu('song'))}
    </View>
  );
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: '#15161a' }]}>
      <Ambient uri={cover} frame={frame} mood={mood} moving={playing && moving} />
      {!!reading && <View style={[StyleSheet.absoluteFill, { backgroundColor: mood[0] }]}><View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.38)' }]} /></View>}
      {/* The keyboard takes the padding of its own view, so the edges of the screen need another. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}><Page still={reading} onRoom={setView}><View style={{ ...(reading ? { flex: 1 } : { height: (view || height) - (card ? PEEK + pad.bottom : 0) }), paddingTop: pad.top + 6, paddingBottom: card ? 8 : pad.bottom + (wide ? 10 : 18), paddingLeft: pad.left, paddingRight: pad.right }}>
        <View style={m.top}>
          <View style={m.corner}>{(onClose || reading) && button(icons.chevronLeft, l.close, reading ? () => player.setReading(false) : onClose!)}</View>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ color: ink, fontFamily: font, fontSize: 15, fontWeight: '700' }}>{reading ? l.lyrics : l.nowPlaying}</Text>
            {s.many && !reading && <Text style={{ color: ink, opacity: 0.7, fontSize: 12.5, fontVariant: ['tabular-nums'] }}>{s.index + 1} / {s.count}</Text>}
          </View>
          <View style={[m.corner, { justifyContent: 'flex-end' }]}>{s.casting && button(icons.cast, l.cast, () => onMenu('cast'), { active: true })}{reading ? button(icons.shrink, l.shrinkLyrics, () => player.setReading(false)) : s.sounds && !!player.engine.setPicture && !engine.music && button(icons.file, l.showPicture, () => player.setAudioOnly(false))}</View>
        </View>
        <View style={[{ flex: 1 }, wide && { flexDirection: 'row', alignItems: 'center', gap: 20, paddingHorizontal: 20 }]}>
          <View style={[{ flex: 1, justifyContent: 'center' }, wide && { alignSelf: 'stretch' }]}>
            {reading ? <Sung player={player} words={words} song={song} later={later} onMove={move} cover={cover} colour={mood[0]} onSearch={(q) => void search({ title: q }, false)} onChoose={choose} /> : picture}
          </View>
          <View style={[{ gap: 14, paddingHorizontal: 26 }, wide && { flex: 1, paddingHorizontal: 0, gap: 4 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><View style={{ flex: 1, gap: 3 }}>
              <Text accessibilityRole="header" numberOfLines={wide || reading ? 1 : 2} style={{ color: ink, fontFamily: font, fontSize: reading || wide ? 19 : 24, fontWeight: '800', letterSpacing: -0.3 }}>{song.title}</Text>
              {(!!song.artist || !!genre) && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {!!song.artist && <Text numberOfLines={1} style={{ flexShrink: 1, color: ink, opacity: 0.78, fontFamily: font, fontSize: reading || wide ? 14 : 16 }}>{song.artist}</Text>}
                  {!!genre && <Text numberOfLines={1} style={[m.genre, { color: ink }]}>{genre}</Text>}
                </View>
              )}
            </View>{player.canFavourite && button(icons[s.favourite ? 'heart' : 'heartEmpty'], s.favourite ? l.unfavourite : l.favourite, () => player.toggleFavourite(), { size: 26, active: s.favourite })}</View>
            <Seek player={player} />
            <View style={m.row}>
              {s.many && mode(icons.shuffle, l.shuffle, s.shuffled, () => player.setShuffle(!s.shuffled))}
              {s.many ? side(icons.previous, l.previous, () => player.previous(), !player.hasPrevious) : side(icons.back, fill(l.back, stepOf(player.config, -1)), () => player.seekBy(-stepOf(player.config, -1)), false, stepOf(player.config, -1))}
              <Pressable accessibilityRole="button" accessibilityLabel={s.ended ? l.replay : s.on ? l.pause : l.play} onPress={() => player.toggle()} style={({ pressed }) => [m.play, wide && m.playSmall, { backgroundColor: ink }, pressed && { transform: [{ scale: 0.95 }] }]}>
                {busy ? <ActivityIndicator color="#101114" size="large" /> : <Icon path={icons[s.ended ? 'replay' : s.on ? 'pause' : 'play']} size={34} color="#101114" />}
              </Pressable>
              {s.many ? side(icons.next, l.next, () => player.next(), !player.hasNext) : side(icons.forward, fill(l.forward, stepOf(player.config, 1)), () => player.seekBy(stepOf(player.config, 1)), false, stepOf(player.config, 1))}
              {s.many && mode(icons.repeat, l.repeat, loop, () => player.configure({ loop: !loop }))}
            </View>
            {!reading && tools}
          </View>
        </View>
      </View>
        {card && (
          <View style={[m.card, { backgroundColor: mood[0], marginLeft: pad.left + 14, marginRight: pad.right + 14, marginBottom: pad.bottom + 18 }]}>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.3)' }]} />
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 12, paddingTop: 10 }}>
              <Text accessibilityRole="header" style={{ flex: 1, color: ink, fontFamily: font, fontSize: 17, fontWeight: '800' }}>{l.lyrics}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={l.growLyrics} hitSlop={8} onPress={() => player.setReading(true)} style={({ pressed }) => [m.grow, pressed && { opacity: 0.6 }]}><Icon path={icons.grow} size={18} color={ink} /></Pressable>
            </View>
            <View style={{ height: 300 }}>
              <Lines player={player} lyrics={words!.lyrics!} later={later} small />
              <Fade colour={mood[0]} />
            </View>
            {words!.lyrics!.synced && <Timing player={player} later={later} onMove={move} />}
          </View>
        )}
      </Page></KeyboardAvoidingView>
    </View>
  );
}

/** How much of the lyrics looks out from under the player. */
const PEEK = 74;
/** The player, with the lyrics under it to scroll to. */
function Page({ still, onRoom, children }: { still: boolean; onRoom: (height: number) => void; children: ReactNode }) {
  if (still) return <View style={{ flex: 1 }}>{children}</View>;
  return <ScrollView style={{ flex: 1 }} onLayout={(e) => onRoom(e.nativeEvent.layout.height)} showsVerticalScrollIndicator={false} overScrollMode="never" bounces={false}>{children}</ScrollView>;
}
/** The words go out at the bottom of the card. */
function Fade({ colour }: { colour: string }) {
  return (
    <Svg pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }} width="100%" height={54}>
      <Defs>{[colour, '#000'].map((x, i) => <LinearGradient key={i} id={`words${i}`} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={x} stopOpacity={0} /><Stop offset="1" stopColor={x} stopOpacity={i ? 0.3 : 1} /></LinearGradient>)}</Defs>
      <Rect width="100%" height="100%" fill="url(#words0)" /><Rect width="100%" height="100%" fill="url(#words1)" />
    </Svg>
  );
}
/** Words that come too early or too late are moved here. Holding a button goes on. */
function Timing({ player, later, onMove }: { player: Player; later: number; onMove: (later: number) => void }) {
  const { labels: l, config: { theme } } = player, ink = theme.foreground, run = useRef<ReturnType<typeof setInterval>>(undefined), at = useRef(later);
  at.current = later;
  const stop = () => clearInterval(run.current);
  useEffect(() => stop, []);
  const by = (d: number) => onMove(clamp(Math.round((at.current + d) * 10) / 10, -60, 60));
  const said = later ? fill(later > 0 ? l.lyricsLater : l.lyricsEarlier, Math.abs(later)) : l.synced;
  const step = (d: number, icon: string, label: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={() => by(d)} onLongPress={() => { stop(); run.current = setInterval(() => by(d), 110); }} onPressOut={stop} style={({ pressed }) => [m.step, pressed && { opacity: 0.6 }]}><Icon path={icon} size={16} color={ink} /></Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', paddingHorizontal: 20, paddingVertical: 10, gap: 8 }}>
      <Text style={{ flex: 1, color: ink, opacity: 0.75, fontSize: 14 }}>{l.lyricsTime}</Text>
      {step(-0.5, icons.minus, `${l.lyricsTime} −`)}
      <Pressable accessibilityRole="button" accessibilityLabel={`${l.lyricsTime}: ${said}`} onPress={() => onMove(0)} disabled={!later} style={{ minWidth: 92, alignItems: 'center', paddingVertical: 6 }}><Text style={{ color: ink, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{said}</Text></Pressable>
      {step(0.5, icons.plus, `${l.lyricsTime} +`)}
    </View>
  );
}

function Seek({ player }: { player: Player }) {
  const s = usePlayerState(player, (x) => ({ time: x.currentTime, duration: x.duration })), [drag, setDrag] = useState<number | null>(null);
  const width = useRef(1), from = useRef(0), to = useRef(0);
  const pan = useMemo(() => {
    const move = (x: number) => { to.current = clamp(x / width.current, 0, 1) * player.getState().duration; setDrag(to.current); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => player.getState().duration > 0, onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => { from.current = e.nativeEvent.locationX; move(from.current); },
      onPanResponderMove: (_e, g) => move(from.current + g.dx),
      onPanResponderRelease: () => { player.seek(to.current); setDrag(null); }, onPanResponderTerminate: () => setDrag(null),
    });
  }, [player]);
  const at = drag ?? s.time, part = `${s.duration > 0 ? clamp(at / s.duration, 0, 1) * 100 : 0}%` as const, { foreground } = player.config.theme;
  const step = (d: number) => player.seekBy(d);
  return (
    <View>
      <PartNote player={player} centred />
      <View {...pan.panHandlers} onLayout={(e) => { width.current = e.nativeEvent.layout.width || 1; }} style={{ height: 32, justifyContent: 'center' }} accessible accessibilityRole="adjustable" accessibilityLabel={player.labels.seek}
        accessibilityValue={{ text: `${formatTime(s.time)} / ${formatTime(s.duration)}` }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 10 : -10)}>
        <View pointerEvents="none" style={m.track}><View style={{ height: '100%', width: part, backgroundColor: foreground }} /></View>
        <PartMark player={player} />
        <View pointerEvents="none" style={[m.knob, { left: part, backgroundColor: foreground }, drag !== null && { transform: [{ scale: 1.4 }] }]} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>{[at, s.duration].map((t, i) => <Text key={i} style={{ color: foreground, opacity: 0.68, fontSize: 12.5, fontVariant: ['tabular-nums'] }}>{formatTime(t, s.duration >= 3600)}</Text>)}</View>
    </View>
  );
}

function Sung({ player, words, song, cover, colour, later, onMove, onSearch, onChoose }: { player: Player; words: Words | null; song: Song; cover?: string; colour: string; later: number; onMove: (later: number) => void; onSearch: (q: string) => void; onChoose: (r: LyricsResult) => void }) {
  const { theme } = player.config, { labels: l } = player, ink = theme.foreground;
  const [asking, setAsking] = useState(false), [query, setQuery] = useState('');
  useEffect(() => { setAsking(false); setQuery([song.artist, song.title].filter(Boolean).join(' ')); }, [song.artist, song.title]);
  const lyrics = words?.lyrics;
  const [chosen, setChosen] = useState<[number, number] | null>(null), [card, setCard] = useState(''), [sharing, setSharing] = useState(false);
  const done = useCallback(() => { setSharing(false); setChosen(null); setCard(''); }, []);
  useEffect(done, [lyrics, done]);
  // The picture is what will be sent, drawn again after every tap.
  useEffect(() => {
    if (!media || !sharing || !lyrics || !chosen) return setCard('');
    let live = true;
    const lines = lyrics.lines.slice(chosen[0], chosen[1] + 1).map((x) => x.text).filter(Boolean);
    media.lyricsCard(lines, song.title, song.artist ?? '', cover ?? '', processColor(colour) as number).then((uri) => { if (live) setCard(uri); }, () => { if (live) player.notify(player.labels.shareFailed); });
    return () => { live = false; };
  }, [sharing, chosen, lyrics, song, cover, colour, player]);
  useEffect(() => {
    if (!sharing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { done(); return true; });
    return () => sub.remove();
  }, [sharing, done]);
  const share = (i?: number) => {
    const at = i ?? (lyrics!.synced ? Math.max(0, lineAt(lyrics!, player.getState().currentTime - later)) : 0), first = lyrics!.lines.findIndex((x, n) => n >= at && !!x.text);
    setChosen([Math.max(0, first), Math.max(0, first)]); setSharing(true);
  };
  if (lyrics && !asking && sharing) return (
    <View style={{ flex: 1 }}>
      <Lines player={player} lyrics={lyrics} later={later} chosen={chosen ?? [-1, -1]} onPick={(i) => setChosen((x) => pickLine(x, i))} />
      <View style={m.share}>
        {card ? <Image source={{ uri: card }} accessibilityLabel={l.shareLyrics} contentFit="contain" style={{ width: 104, height: 118, borderRadius: 12 }} /> : <View style={{ width: 104, height: 118, alignItems: 'center', justifyContent: 'center' }}>{!!chosen && <ActivityIndicator color={ink} />}</View>}
        <View style={{ flex: 1, gap: 10 }}>
          <Text style={{ color: ink, opacity: 0.8, fontSize: 14, lineHeight: 20 }}>{l.shareHint}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable accessibilityRole="button" disabled={!card} onPress={() => { media!.share(card, 'image/png'); }} style={({ pressed }) => [m.search, { height: 42, paddingHorizontal: 18, backgroundColor: theme.accent, opacity: !card ? 0.5 : pressed ? 0.7 : 1 }]}><Text style={{ color: theme.onAccent, fontWeight: '700' }}>{l.share}</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={done} style={({ pressed }) => [m.search, { height: 42, paddingHorizontal: 16, backgroundColor: 'rgba(255,255,255,0.16)' }, pressed && { opacity: 0.7 }]}><Text style={{ color: ink, fontWeight: '600' }}>{l.close}</Text></Pressable>
          </View>
        </View>
      </View>
    </View>
  );
  if (lyrics && !asking) return (
    <View style={{ flex: 1 }}>
      <Lines player={player} lyrics={lyrics} later={later} onHold={media ? share : undefined} />
      {lyrics.synced && <Timing player={player} later={later} onMove={onMove} />}
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 18, marginBottom: 6 }}>
        {!!media && <Pressable accessibilityRole="button" onPress={() => share()} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8 }}><Icon path={icons.share} size={15} color={ink} /><Text style={{ color: ink, opacity: 0.85, fontSize: 13, fontWeight: '600' }}>{l.shareLyrics}</Text></Pressable>}
        <Pressable accessibilityRole="button" onPress={() => { setAsking(true); onSearch(query); }} hitSlop={8} style={{ padding: 8 }}><Text style={{ color: ink, opacity: 0.6, fontSize: 13 }}>{l.changeLyrics}</Text></Pressable>
      </View>
    </View>
  );
  const go = () => { if (query.trim()) { setAsking(true); onSearch(query.trim()); } };
  const waiting = !words || words.status === 'loading';
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, paddingTop: 8, gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput value={query} onChangeText={setQuery} onSubmitEditing={go} selectTextOnFocus accessibilityLabel={l.findLyrics} placeholder={l.findLyrics} placeholderTextColor="rgba(255,255,255,0.5)" autoCorrect={false} returnKeyType="search" style={[m.input, { color: ink }]} />
        <Pressable accessibilityRole="button" onPress={go} style={({ pressed }) => [m.search, { backgroundColor: theme.accent }, pressed && { opacity: 0.7 }]}><Text style={{ color: theme.onAccent, fontWeight: '700' }}>{l.search}</Text></Pressable>
      </View>
      {waiting ? <ActivityIndicator color={ink} style={{ margin: 28 }} />
        : words.status !== 'ready' && <Text accessibilityLiveRegion="polite" style={{ color: ink, opacity: 0.75, fontSize: 15, lineHeight: 22, padding: 8 }}>{words.note ?? l.noLyrics}</Text>}
      {!waiting && !lyrics && words.status === 'ready' && <Text style={{ color: ink, opacity: 0.75, fontSize: 15, lineHeight: 22, padding: 8 }}>{l.unsureLyrics}</Text>}
      {words?.found.map((r) => (
        <Pressable key={r.id} accessibilityRole="button" onPress={() => { onChoose(r); setAsking(false); }} style={({ pressed }) => [{ paddingHorizontal: 8, paddingVertical: 10, borderRadius: 12 }, pressed && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
          <Text numberOfLines={1} style={{ color: ink, fontSize: 16, fontWeight: '600' }}>{r.title}</Text>
          <Text numberOfLines={1} style={{ color: ink, opacity: 0.65, fontSize: 13.5 }}>{[r.artist, r.duration && formatTime(r.duration), r.synced && l.synced].filter(Boolean).join(' · ')}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** Timed words follow the song, and a tap on a line goes there. Others are only read. */
function Lines({ player, lyrics, later, small = false, chosen, onPick, onHold }: { player: Player; lyrics: Lyrics; later: number; /** While lines are chosen to be shared. */ chosen?: [number, number]; onPick?: (i: number) => void; onHold?: (i: number) => void; /** In the card, where the page scrolls instead. */ small?: boolean }) {
  const at = usePlayerState(player, (x) => lineAt(lyrics, x.currentTime + 0.15 - later));
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null), places = useRef<number[]>([]), room = useRef(0), touched = useRef(0);
  const follow = useCallback((animated: boolean) => {
    const y = places.current[Math.max(0, at)];
    if (!chosen && lyrics.synced && y !== undefined && Date.now() - touched.current > 4000) scroll.current?.scrollTo({ y: Math.max(0, y - room.current * 0.36), animated });
  }, [at, lyrics, !chosen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { follow(true); }, [follow]);
  const { foreground, fontFamily } = player.config.theme;
  const line = (x: LyricLine, i: number) => (
    <Pressable key={i} disabled={chosen ? !x.text : x.time === null && !onHold} accessibilityRole={x.time === null && !chosen ? 'text' : 'button'} accessibilityState={{ selected: chosen ? i >= chosen[0] && i <= chosen[1] : i === at }} onLongPress={onHold && x.text ? () => onHold(i) : undefined} onPress={() => { if (chosen) return onPick!(i); if (x.time === null) return; touched.current = 0; player.seek(Math.max(0, x.time! + later)); }} onLayout={(e) => { places.current[i] = e.nativeEvent.layout.y; if (i === Math.max(0, at)) follow(false); }}>
      <Text style={{ color: foreground, fontFamily: fontFamily ?? undefined, opacity: chosen ? (i >= chosen[0] && i <= chosen[1] ? 1 : 0.42) : !lyrics.synced ? 0.92 : i === at ? 1 : 0.42, fontSize: small ? 19 : lyrics.synced ? 23 : 18, lineHeight: small ? 27 : lyrics.synced ? 31 : 27, fontWeight: lyrics.synced || small ? '800' : '500', letterSpacing: -0.2 }}>{x.text || (lyrics.synced ? '♪' : ' ')}</Text>
    </Pressable>
  );
  return (
    <ScrollView ref={scroll} scrollEnabled={!small} onLayout={(e) => { room.current = e.nativeEvent.layout.height; follow(false); }} onScrollBeginDrag={() => { touched.current = Date.now(); }} onMomentumScrollEnd={() => { if (touched.current) touched.current = Date.now(); }}
      showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: small ? 20 : 28, paddingTop: small ? 6 : 12, paddingBottom: 80, gap: small ? 8 : lyrics.synced ? 14 : 2 }}>{lyrics.lines.map(line)}</ScrollView>
  );
}

const m = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, minHeight: 48 },
  button: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  corner: { flexDirection: 'row', width: 96 },
  looks: { flexDirection: 'row', gap: 2, padding: 4, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.12)' },
  look: { width: 46, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  tools: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: -10 },
  card: { borderRadius: 22, overflow: 'hidden' },
  grow: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.28)' },
  step: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.28)' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  play: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' }, playSmall: { width: 58, height: 58 },
  side: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', bottom: 5, width: 16, height: 3, borderRadius: 2 },
  genre: { fontSize: 11.5, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.18)', maxWidth: 130 },
  share: { flexDirection: 'row', alignItems: 'center', gap: 16, marginHorizontal: 16, marginBottom: 10, padding: 12, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.32)' },
  track: { height: 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.28)', overflow: 'hidden' },
  knob: { position: 'absolute', width: 13, height: 13, borderRadius: 7, marginLeft: -6.5 },
  input: { flex: 1, minWidth: 0, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, backgroundColor: 'rgba(255,255,255,0.14)' },
  search: { borderRadius: 12, paddingHorizontal: 16, justifyContent: 'center' },
});
