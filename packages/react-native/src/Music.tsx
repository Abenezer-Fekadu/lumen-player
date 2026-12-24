import {
  clamp, fill, formatTime, historyKey, icons, lineAt, moodOf, parseLyrics, songOf, stepOf, SubtitleError,
  type LyricLine, type Lyrics, type LyricsResult, type MediaItem, type MenuPage, type Player, type Song,
} from '@lumen-player/core';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, AppState, BackHandler, KeyboardAvoidingView, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Ambient, Cover, shapes, useStillness } from './Cover';
import type { ExpoVideoEngine } from './engine';
import { media } from './media';
import { useStill } from './Still';
import { Icon, Seconds, usePlayerState, type Pad } from './VideoPlayer';

const onPhone = (uri = '') => /^(content|file):/.test(uri);

/** The name, the artist and the cover: from the file itself, or else from its name. */
function useSong(player: Player, item: MediaItem | null): { song: Song; genre: string; cover?: string; frame: boolean } {
  const [read, setRead] = useState<{ src: string; song: Partial<Song>; genre: string; cover: string } | null>(null), src = item?.src ?? '';
  const [still] = useStill(item?.picture || item?.poster);
  useEffect(() => {
    if (!media || !onPhone(src)) return;
    let live = true;
    media.tags(src).then(({ title, artist, album, genre, cover }) => { if (live) setRead({ src, song: { title: title || undefined, artist: artist || undefined, album: album || undefined }, genre: genre ?? '', cover: cover ?? '' }); }, () => {});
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
  return useMemo(() => ({ song: songOf(item?.title ?? '', { ...(item?.subtitle && { artist: item.subtitle }), ...known?.song }), genre: known?.genre ?? '', cover, frame: !made && film && !item?.poster }), [item, known, cover, made, film]);
}

interface Words { status: 'loading' | 'ready' | 'none' | 'error'; note?: string; lyrics?: Lyrics; found: LyricsResult[] }
/** The words of the song. They are asked for once the viewer opens them, and then kept on the device. */
function useLyrics(player: Player, item: MediaItem | null, song: Song, on: boolean) {
  const [words, setWords] = useState<Words | null>(null), turn = useRef(0), key = item ? `lumen:lyrics:${historyKey(item)}` : '';
  const latest = useRef(song);
  latest.current = song;
  const keep = useCallback((text: string) => {
    const { storage, incognito } = player.config;
    if (storage && !incognito) void Promise.resolve(storage.set(key, text)).catch(() => {});
  }, [player, key]);
  const search = useCallback(async (wanted: Song, choose: boolean) => {
    const provider = player.config.lyricsProvider, mine = ++turn.current;
    if (!provider) return;
    setWords((w) => ({ found: [], lyrics: choose ? undefined : w?.lyrics, status: 'loading' }));
    try {
      const found = await provider.search(wanted);
      if (mine !== turn.current) return;
      if (choose && found[0]) keep(found[0].text);
      setWords({ status: found.length ? 'ready' : 'none', found, lyrics: choose && found[0] ? parseLyrics(found[0].text) : undefined });
    } catch (e) {
      if (mine === turn.current) setWords({ status: 'error', found: [], note: player.labels.subtitleErrors[e instanceof SubtitleError ? e.code : 'network'] });
    }
  }, [player, keep]);
  useEffect(() => { turn.current++; setWords(null); }, [key]);
  useEffect(() => {
    if (!on || !key) return;
    let live = true;
    void (async () => {
      const kept = await Promise.resolve(player.config.storage?.get(key)).catch(() => null);
      if (!live) return;
      if (kept) setWords({ status: 'ready', found: [], lyrics: parseLyrics(kept) });
      else void search({ ...latest.current, duration: player.getState().duration || undefined }, true);
    })();
    return () => { live = false; };
  }, [on, key, player, search]);
  const choose = (r: LyricsResult) => { keep(r.text); setWords({ status: 'ready', found: [], lyrics: parseLyrics(r.text) }); };
  return { words, search, choose };
}

/** Playing sound without a picture: the cover, the song and a few large buttons. */
export function Music({ player, pad, busy, onMenu, onClose }: { player: Player; pad: Pad; busy: boolean; onMenu(p: MenuPage): void; onClose?: () => void }) {
  const s = usePlayerState(player, (x) => ({ item: x.item, on: x.wantsPlay, ended: x.ended, many: x.playlist.length > 1, count: x.playlist.length, index: x.index, sleep: x.sleep !== null, sounds: x.audioOnly && !x.item?.sound, casting: x.cast.status === 'on', shuffled: x.shuffled, reading: x.reading && !!player.config.lyricsProvider }));
  const { controls, lyricsProvider } = player.config;
  const { theme, audio, loop, incognito } = player.config, { labels: l } = player;
  const { song, genre, cover: art, frame } = useSong(player, s.item), cover = incognito && !onPhone(art) ? undefined : art;
  const { reading } = s, { words, search, choose } = useLyrics(player, s.item, song, reading);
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
  const room = Math.floor(wide ? Math.min(height - pad.top - pad.bottom - 128, width * 0.4) : Math.min(width - 32, height * 0.4));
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
      {/* The keyboard takes the padding of its own view, so the edges of the screen need another. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}><View style={{ flex: 1, paddingTop: pad.top + 6, paddingBottom: pad.bottom + (wide ? 10 : 18), paddingLeft: pad.left, paddingRight: pad.right }}>
        <View style={m.top}>
          <View style={m.corner}>{(onClose || reading) && button(icons.chevronLeft, l.close, reading ? () => player.setReading(false) : onClose!)}</View>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ color: ink, fontFamily: font, fontSize: 15, fontWeight: '700' }}>{l.nowPlaying}</Text>
            {s.many && <Text style={{ color: ink, opacity: 0.7, fontSize: 12.5, fontVariant: ['tabular-nums'] }}>{s.index + 1} / {s.count}</Text>}
          </View>
          <View style={[m.corner, { justifyContent: 'flex-end' }]}>{s.casting && button(icons.cast, l.cast, () => onMenu('cast'), { active: true })}{s.sounds && !!player.engine.setPicture && !engine.music && button(icons.file, l.showPicture, () => player.setAudioOnly(false))}</View>
        </View>
        <View style={[{ flex: 1 }, wide && { flexDirection: 'row', alignItems: 'center', gap: 20, paddingHorizontal: 20 }]}>
          <View style={[{ flex: 1, justifyContent: 'center' }, wide && { alignSelf: 'stretch' }]}>
            {reading ? <Sung player={player} words={words} song={song} onSearch={(q) => void search({ title: q }, false)} onChoose={choose} /> : picture}
          </View>
          <View style={[{ gap: 14, paddingHorizontal: 26 }, wide && { flex: 1, paddingHorizontal: 0, gap: 4 }]}>
            <View style={{ gap: 3 }}>
              <Text accessibilityRole="header" numberOfLines={wide || reading ? 1 : 2} style={{ color: ink, fontFamily: font, fontSize: reading || wide ? 19 : 24, fontWeight: '800', letterSpacing: -0.3 }}>{song.title}</Text>
              {(!!song.artist || !!genre) && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {!!song.artist && <Text numberOfLines={1} style={{ flexShrink: 1, color: ink, opacity: 0.78, fontFamily: font, fontSize: reading || wide ? 14 : 16 }}>{song.artist}</Text>}
                  {!!genre && <Text numberOfLines={1} style={[m.genre, { color: ink }]}>{genre}</Text>}
                </View>
              )}
            </View>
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
            {tools}
          </View>
        </View>
      </View></KeyboardAvoidingView>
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
      <View {...pan.panHandlers} onLayout={(e) => { width.current = e.nativeEvent.layout.width || 1; }} style={{ height: 32, justifyContent: 'center' }} accessible accessibilityRole="adjustable" accessibilityLabel={player.labels.seek}
        accessibilityValue={{ text: `${formatTime(s.time)} / ${formatTime(s.duration)}` }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 10 : -10)}>
        <View pointerEvents="none" style={m.track}><View style={{ height: '100%', width: part, backgroundColor: foreground }} /></View>
        <View pointerEvents="none" style={[m.knob, { left: part, backgroundColor: foreground }, drag !== null && { transform: [{ scale: 1.4 }] }]} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>{[at, s.duration].map((t, i) => <Text key={i} style={{ color: foreground, opacity: 0.68, fontSize: 12.5, fontVariant: ['tabular-nums'] }}>{formatTime(t, s.duration >= 3600)}</Text>)}</View>
    </View>
  );
}

function Sung({ player, words, song, onSearch, onChoose }: { player: Player; words: Words | null; song: Song; onSearch: (q: string) => void; onChoose: (r: LyricsResult) => void }) {
  const { theme } = player.config, { labels: l } = player, ink = theme.foreground;
  const [asking, setAsking] = useState(false), [query, setQuery] = useState('');
  useEffect(() => { setAsking(false); setQuery([song.artist, song.title].filter(Boolean).join(' ')); }, [song.artist, song.title]);
  const lyrics = words?.lyrics;
  if (lyrics && !asking) return (
    <View style={{ flex: 1 }}>
      <Lines player={player} lyrics={lyrics} />
      <Pressable accessibilityRole="button" onPress={() => { setAsking(true); onSearch(query); }} hitSlop={8} style={{ alignSelf: 'center', padding: 10, marginBottom: 12 }}><Text style={{ color: ink, opacity: 0.6, fontSize: 13 }}>{l.changeLyrics}</Text></Pressable>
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
function Lines({ player, lyrics }: { player: Player; lyrics: Lyrics }) {
  const at = usePlayerState(player, (x) => lineAt(lyrics, x.currentTime + 0.15));
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null), places = useRef<number[]>([]), room = useRef(0), touched = useRef(0);
  const follow = useCallback((animated: boolean) => {
    const y = places.current[Math.max(0, at)];
    if (lyrics.synced && y !== undefined && Date.now() - touched.current > 4000) scroll.current?.scrollTo({ y: Math.max(0, y - room.current * 0.36), animated });
  }, [at, lyrics]);
  useEffect(() => { follow(true); }, [follow]);
  const { foreground, fontFamily } = player.config.theme;
  const line = (x: LyricLine, i: number) => (
    <Pressable key={i} disabled={x.time === null} accessibilityRole={x.time === null ? 'text' : 'button'} accessibilityState={{ selected: i === at }} onPress={() => { touched.current = 0; player.seek(x.time!); }} onLayout={(e) => { places.current[i] = e.nativeEvent.layout.y; if (i === Math.max(0, at)) follow(false); }}>
      <Text style={{ color: foreground, fontFamily: fontFamily ?? undefined, opacity: !lyrics.synced ? 0.92 : i === at ? 1 : 0.42, fontSize: lyrics.synced ? 23 : 18, lineHeight: lyrics.synced ? 31 : 27, fontWeight: lyrics.synced ? '800' : '500', letterSpacing: -0.2 }}>{x.text || (lyrics.synced ? '♪' : ' ')}</Text>
    </Pressable>
  );
  return (
    <ScrollView ref={scroll} onLayout={(e) => { room.current = e.nativeEvent.layout.height; follow(false); }} onScrollBeginDrag={() => { touched.current = Date.now(); }} onMomentumScrollEnd={() => { if (touched.current) touched.current = Date.now(); }}
      showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 28, paddingTop: 12, paddingBottom: 80, gap: lyrics.synced ? 14 : 2 }}>{lyrics.lines.map(line)}</ScrollView>
  );
}

const m = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, minHeight: 48 },
  button: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  corner: { flexDirection: 'row', width: 96 },
  looks: { flexDirection: 'row', gap: 2, padding: 4, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.12)' },
  look: { width: 46, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  tools: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: -10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  play: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' }, playSmall: { width: 58, height: 58 },
  side: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', bottom: 5, width: 16, height: 3, borderRadius: 2 },
  genre: { fontSize: 11.5, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.18)', maxWidth: 130 },
  track: { height: 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.28)', overflow: 'hidden' },
  knob: { position: 'absolute', width: 13, height: 13, borderRadius: 7, marginLeft: -6.5 },
  input: { flex: 1, minWidth: 0, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, backgroundColor: 'rgba(255,255,255,0.14)' },
  search: { borderRadius: 12, paddingHorizontal: 16, justifyContent: 'center' },
});
