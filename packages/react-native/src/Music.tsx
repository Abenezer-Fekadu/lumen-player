import {
  clamp, fill, formatTime, historyKey, icons, lineAt, offersCast, parseLyrics, songOf, stepOf, SubtitleError,
  type LyricLine, type Lyrics, type LyricsResult, type MediaItem, type MenuPage, type Player, type Song,
} from '@lumen-player/core';
import { Image as Picture } from 'expo-image';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Animated, AppState, BackHandler, Easing, KeyboardAvoidingView, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { media } from './media';
import { useStill } from './Still';
import { Icon, usePlayerState, type Pad } from './VideoPlayer';

const onPhone = (uri = '') => /^(content|file):/.test(uri);

/** The name, the artist and the cover: from the file itself, or else from its name. */
function useSong(player: Player, item: MediaItem | null): { song: Song; cover?: string } {
  const [read, setRead] = useState<{ src: string; song: Partial<Song>; cover: string } | null>(null), src = item?.src ?? '';
  const [still] = useStill(item?.picture || item?.poster);
  useEffect(() => {
    if (!media || !onPhone(src)) return;
    let live = true;
    media.tags(src).then(({ title, artist, album, cover }) => { if (live) setRead({ src, song: { title: title || undefined, artist: artist || undefined, album: album || undefined }, cover: cover ?? '' }); }, () => {});
    return () => { live = false; };
  }, [src]);
  const known = read?.src === src ? read : null;
  return useMemo(() => ({ song: songOf(item?.title ?? '', { ...(item?.subtitle && { artist: item.subtitle }), ...known?.song }), cover: known?.cover || still }), [item, known, still]);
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
export function Music({ player, pad, busy, showsPicture, onMenu, onClose }: { player: Player; pad: Pad; busy: boolean; /** There is a picture to go back to. */ showsPicture: boolean; onMenu(p: MenuPage): void; onClose?: () => void }) {
  const s = usePlayerState(player, (x) => ({ item: x.item, on: x.wantsPlay, ended: x.ended, many: x.playlist.length > 1, index: x.index, sleep: x.sleep !== null, saving: x.powerSave, cast: x.cast.available }));
  const { theme, audio, loop, lyricsProvider, incognito, controls } = player.config, { labels: l } = player;
  const { song, cover: art } = useSong(player, s.item), cover = incognito && !onPhone(art) ? undefined : art;
  const [reading, setReading] = useState(false), { words, search, choose } = useLyrics(player, s.item, song, reading);
  const { width, height } = useWindowDimensions(), wide = width > height;
  // Times come more often while someone looks, and rarely once the app is away.
  useEffect(() => {
    const look = (state: string) => player.hold('music', state === 'active');
    look(AppState.currentState ?? 'active');
    const sub = AppState.addEventListener('change', look);
    return () => { sub.remove(); player.hold('music', false); };
  }, [player]);
  useEffect(() => {
    if (!reading || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setReading(false); return true; });
    return () => sub.remove();
  }, [reading]);

  const ink = theme.foreground, font = theme.fontFamily ?? undefined;
  const button = (icon: string, label: string, run: () => void, { size = 26, active = false, off = false, badge = 0 } = {}) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off, selected: active }} disabled={off} hitSlop={6} onPress={run} style={({ pressed }) => [m.button, { opacity: off ? 0.3 : pressed ? 0.5 : 1 }]}>
      <Icon path={icon} size={size} color={active ? theme.accent : ink} />
      {badge > 0 && <Text allowFontScaling={false} style={{ position: 'absolute', top: 24 - size * 0.06, fontSize: size * 0.27, fontWeight: '700', color: ink }}>{badge}</Text>}
    </Pressable>
  );
  const room = wide ? Math.min(height - pad.top - pad.bottom - 90, width * 0.4) : Math.min(width - 56, height * 0.42);
  const disc = audio.cover === 'disc';
  const names = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text accessibilityRole="header" numberOfLines={2} style={{ color: ink, fontFamily: font, fontSize: reading ? 18 : 24, fontWeight: '800', letterSpacing: -0.3 }}>{song.title}</Text>
        {!!song.artist && <Text numberOfLines={1} style={{ color: ink, opacity: 0.68, fontFamily: font, fontSize: reading ? 14 : 16 }}>{song.artist}</Text>}
      </View>
    </View>
  );
  const picture = (
    <Pressable accessibilityRole="button" accessibilityLabel={l.cover} onPress={() => player.configure({ audio: { cover: disc ? 'square' : 'disc' } })} style={{ width: room, height: room, alignSelf: 'center' }}>
      <Cover uri={cover} size={room} disc={disc} turning={disc && s.on && !s.saving} color={theme.accent} back={theme.surface} />
    </Pressable>
  );
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: '#0c0d10' }]}>
      {!!cover && <Picture accessible={false} source={{ uri: cover }} style={[StyleSheet.absoluteFill, { opacity: 0.75, transform: [{ scale: 1.25 }] }]} contentFit="cover" blurRadius={40} />}
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" key={width}>
        <Defs><LinearGradient id="lumenMusic" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={cover ? '#000' : theme.accent} stopOpacity={cover ? 0.35 : 0.34} /><Stop offset="0.6" stopColor="#000" stopOpacity={cover ? 0.55 : 0.3} /><Stop offset="1" stopColor="#000" stopOpacity="0.85" /></LinearGradient></Defs>
        <Rect width="100%" height="100%" fill="url(#lumenMusic)" />
      </Svg>
      {/* The keyboard takes the padding of its own view, so the edges of the screen need another. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}><View style={{ flex: 1, paddingTop: pad.top + 6, paddingBottom: pad.bottom + 14, paddingLeft: pad.left, paddingRight: pad.right }}>
        <View style={m.top}>
          {onClose ? button(icons.chevronLeft, l.close, onClose) : <View style={m.button} />}
          <View style={{ flex: 1 }} />
          {showsPicture && button(icons.file, l.showPicture, () => player.setAudioOnly(false))}
          {offersCast(player) && button(icons.cast, l.cast, () => onMenu('cast'))}
          {controls.settings && button(icons.settings, l.settings, () => onMenu('root'))}
        </View>
        <View style={[{ flex: 1 }, wide && { flexDirection: 'row', alignItems: 'center', gap: 24, paddingHorizontal: 24 }]}>
          <View style={[{ flex: 1, justifyContent: 'center' }, wide && { alignSelf: 'stretch' }]}>
            {reading ? <Sung player={player} words={words} song={song} onSearch={(q) => void search({ title: q }, false)} onChoose={choose} /> : picture}
          </View>
          <View style={[{ gap: 14, paddingHorizontal: 28 }, wide && { flex: 1, paddingHorizontal: 0 }]}>
            {names}
            <Seek player={player} />
            <View style={m.row}>
              {button(icons.repeat, l.repeat, () => player.configure({ loop: !loop }), { size: 22, active: loop })}
              {s.many ? button(icons.previous, l.previous, () => player.previous(), { size: 34, off: !player.hasPrevious }) : button(icons.back, fill(l.back, stepOf(player.config, -1)), () => player.seekBy(-stepOf(player.config, -1)), { size: 34, badge: stepOf(player.config, -1) })}
              <Pressable accessibilityRole="button" accessibilityLabel={s.ended ? l.replay : s.on ? l.pause : l.play} onPress={() => player.toggle()} style={({ pressed }) => [m.play, { backgroundColor: ink }, pressed && { transform: [{ scale: 0.95 }] }]}>
                {busy ? <ActivityIndicator color="#101114" size="large" /> : <Icon path={icons[s.ended ? 'replay' : s.on ? 'pause' : 'play']} size={32} color="#101114" />}
              </Pressable>
              {s.many ? button(icons.next, l.next, () => player.next(), { size: 34, off: !player.hasNext }) : button(icons.forward, fill(l.forward, stepOf(player.config, 1)), () => player.seekBy(stepOf(player.config, 1)), { size: 34, badge: stepOf(player.config, 1) })}
              {controls.sleep ? button(icons.moon, l.sleep, () => onMenu('sleep'), { size: 22, active: s.sleep }) : <View style={m.button} />}
            </View>
            {!!lyricsProvider && (
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: reading }} onPress={() => setReading(!reading)} style={({ pressed }) => [m.pill, reading && { backgroundColor: theme.accent }, pressed && { opacity: 0.7 }]}>
                <Icon path={icons.lyrics} size={18} color={reading ? theme.onAccent : ink} /><Text style={{ color: reading ? theme.onAccent : ink, fontFamily: font, fontSize: 14.5, fontWeight: '700' }}>{l.lyrics}</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View></KeyboardAvoidingView>
    </View>
  );
}

function Cover({ uri, size, disc, turning, color, back }: { uri?: string; size: number; disc: boolean; turning: boolean; color: string; back: string }) {
  const turn = useRef(new Animated.Value(0)).current, at = useRef(0);
  useEffect(() => {
    if (!turning) return;
    let live = true;
    // Goes on from where it stood, and stands still while paused.
    const go = () => {
      turn.setValue(at.current);
      Animated.timing(turn, { toValue: at.current + 1, duration: 24_000, easing: Easing.linear, useNativeDriver: true }).start(({ finished }) => { if (finished && live) go(); });
    };
    go();
    return () => { live = false; turn.stopAnimation((v) => { at.current = v % 1; }); };
  }, [turning, turn]);
  const hole = size * 0.16;
  return (
    <Animated.View style={[m.cover, { width: size, height: size, borderRadius: disc ? size / 2 : 14, backgroundColor: back }, disc && { transform: [{ rotate: turn.interpolate({ inputRange: [0, 2], outputRange: ['0deg', '720deg'] }) }] }]}>
      {uri ? <Picture accessible={false} source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} /> : (
        <>
          {disc && [0.92, 0.78, 0.64].map((k) => <View key={k} style={{ position: 'absolute', width: size * k, height: size * k, borderRadius: size, borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)' }} />)}
          <View style={disc && { marginBottom: size * 0.55 }}><Icon path={icons.audio} size={size * (disc ? 0.13 : 0.3)} color={color} /></View>
        </>
      )}
      {disc && <View style={{ position: 'absolute', width: hole, height: hole, borderRadius: hole, backgroundColor: '#0c0d10', borderWidth: hole * 0.2, borderColor: 'rgba(255,255,255,0.75)' }} />}
    </Animated.View>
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
        <View pointerEvents="none" style={m.track}><View style={{ height: '100%', width: part, borderRadius: 3, backgroundColor: foreground }} /></View>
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
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: -12 },
  play: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'center', minHeight: 40, paddingHorizontal: 18, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.14)' },
  cover: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  track: { height: 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.28)', overflow: 'hidden' },
  knob: { position: 'absolute', width: 13, height: 13, borderRadius: 7, marginLeft: -6.5 },
  input: { flex: 1, minWidth: 0, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, backgroundColor: 'rgba(255,255,255,0.14)' },
  search: { borderRadius: 12, paddingHorizontal: 16, justifyContent: 'center' },
});
