import {
  clamp, fill, fitBox, formatTime, icons, markerAction, menuParent, menuRows, menuState, menuTitle, parseThumbnails, playerButtons, stepOf, subtitleBackground, shallowEqual,
  type IconName, type MenuPage, type MenuRow, type Player, type PlayerButton, type PlayerConfig, type PlayerState, type Thumbnail,
} from '@lumen-player/core';
import * as Orientation from 'expo-screen-orientation';
import { Image as Picture } from 'expo-image';
import { VideoAirPlayButton, VideoView, type VideoThumbnail } from 'expo-video';
import { memo, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  ActivityIndicator, Animated, BackHandler, FlatList, Image, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text,
  PixelRatio, TextInput, useWindowDimensions, View,
  type GestureResponderEvent, type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { ExpoVideoEngine } from './engine';
import { media } from './media';
import { Music } from './Music';
import { PartMark, PartNote } from './Part';
import { Still, useStill } from './Still';

/** Re-renders only when the selected value changes. */
export function usePlayerState<T>(player: Player, selector: (s: PlayerState) => T): T {
  const last = useRef<{ value: T } | null>(null);
  const read = () => {
    const value = selector(player.getState());
    if (!last.current || !shallowEqual(last.current.value, value)) last.current = { value };
    return last.current.value;
  };
  return useSyncExternalStore(player.subscribe, read, read);
}

export interface VideoPlayerProps {
  player: Player;
  /**
   * `inline`: a box in your layout; full screen opens above the app.
   * `screen`: the player already fills its screen; the full-screen button turns the picture.
   */
  presentation?: 'inline' | 'screen';
  style?: StyleProp<ViewStyle>;
  /** Shows a back arrow in the top bar. */
  onClose?: () => void;
  /** Drawn above the video and below nothing: watermarks, ads, up-next cards. */
  children?: ReactNode;
}

export function VideoPlayer({ player, presentation = 'inline', style, onClose, children }: VideoPlayerProps) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => player.on('configchange', rerender), [player]);
  const [fullscreen, wide] = usePlayerState(player, (s) => [s.fullscreen, s.videoWidth === 0 || s.videoWidth >= s.videoHeight] as const);
  const modal = fullscreen && presentation === 'inline';

  const { rotation } = player.config, screen = presentation === 'screen';
  useEffect(() => {
    if (screen || !fullscreen) return;
    if (wide) void turn(Orientation.OrientationLock.LANDSCAPE);
    return release;
  }, [screen, fullscreen, wide]);

  // A player with a screen of its own turns with the phone, and `fullscreen` says that it lies on its side.
  const size = useWindowDimensions(), lying = size.width > size.height;
  /** The viewer pressed the button, so the picture stays that way until the phone is held to match. */
  const [forced, setForced] = useState(false), seen = useRef<boolean | null>(null);
  useEffect(() => {
    if (!screen) return;
    void turn(locks[rotation]);
    setForced(false);
    return release;
  }, [screen, rotation]);
  // The phone's own buttons would stand on one side, over the controls there.
  useEffect(() => {
    if (!screen || !lying) return;
    media?.setImmersive(true);
    return () => media?.setImmersive(false);
  }, [screen, lying]);
  useEffect(() => { if (screen) { seen.current = lying; player.setFullscreen(lying); } }, [screen, lying, player]);
  useEffect(() => {
    if (!screen || seen.current === null || fullscreen === seen.current) return;
    let on = true;
    setForced(true);
    void turn(fullscreen ? Orientation.OrientationLock.LANDSCAPE : Orientation.OrientationLock.PORTRAIT_UP);
    if (rotation === 'auto') void media?.waitForTurn(fullscreen).then((held) => { if (on && held) { setForced(false); void turn(locks.auto); } }, () => {});
    return () => { on = false; };
  }, [screen, fullscreen, rotation]);

  useEffect(() => {
    if (!fullscreen || modal || !forced) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { player.setFullscreen(false); return true; });
    return () => sub.remove();
  }, [fullscreen, modal, forced, player]);

  const surface = <Surface player={player} edge={modal || screen} bleeds={screen} onClose={modal ? undefined : onClose}>{children}</Surface>;
  return (
    <View style={[presentation === 'screen' ? styles.fill : styles.inline, { backgroundColor: player.config.theme.backdrop }, style]}>
      {/* Only one view may show the player at a time. */}
      {!modal && surface}
      {modal && (
        <Modal visible animationType="none" statusBarTranslucent navigationBarTranslucent
          supportedOrientations={['portrait', 'landscape']} onRequestClose={() => player.setFullscreen(false)}>
          <SafeAreaProvider style={{ backgroundColor: player.config.theme.backdrop }}>{surface}</SafeAreaProvider>
        </Modal>
      )}
      {(modal || presentation === 'screen') && <StatusBar hidden />}
    </View>
  );
}

const { OrientationLock } = Orientation;
/** `ALL` follows how the phone is held, whatever its own rotation switch says; `DEFAULT` obeys that switch. */
const locks: Record<PlayerConfig['rotation'], Orientation.OrientationLock> = {
  auto: OrientationLock.ALL, system: OrientationLock.DEFAULT, landscape: OrientationLock.LANDSCAPE, portrait: OrientationLock.PORTRAIT_UP,
};
const turn = (lock: Orientation.OrientationLock) => Orientation.lockAsync(lock).catch(() => {});
const release = () => { void Orientation.unlockAsync().catch(() => {}); };

function Surface({ player, edge, bleeds, onClose, children }: { player: Player; edge: boolean; /** Nothing of the system stands at the sides. */ bleeds: boolean; onClose?: () => void; children?: ReactNode }) {
  const engine = player.engine as ExpoVideoEngine;
  const s = usePlayerState(player, (x) => ({
    fit: x.fit, w: x.videoWidth, h: x.videoHeight, audioOnly: x.audioOnly || isMusic(player), cast: x.cast.status, visible: x.controlsVisible, status: x.status, error: x.error, locked: x.locked, pip: x.pip,
    poster: !x.started ? x.item?.poster : undefined, busy: x.status === 'loading' ? x.wantsPlay : x.status === 'ready' && x.waiting,
  }));
  const [menu, setMenu] = useState<MenuPage | null>(null);
  const opener = useRef<MenuPage>('root');
  const insets = useSafeAreaInsets();
  const pad = edge ? insets : { top: 0, bottom: 0, left: 0, right: 0 };
  const { theme } = player.config, [bar, setBar] = useState(0);
  const [area, setArea] = useState({ width: 0, height: 0 }), away = s.audioOnly || s.cast !== 'off';
  // On another screen, or in a small box in a page, the usual controls do.
  const music = edge && s.audioOnly && s.cast === 'off';
  // On its side the camera is in the middle of a short edge, where the bars have nothing: they take the whole width.
  const bars = bleeds && area.width > area.height ? { ...pad, left: MARGIN, right: MARGIN } : { ...pad, left: pad.left + 8, right: pad.right + 8 };
  const { mode, size } = fitBox(s.fit, area, { width: s.w, height: s.h }, PixelRatio.get());

  const open = (page: MenuPage) => { opener.current = page; setMenu(page); };
  const menuOpen = menu !== null;
  useEffect(() => {
    player.hold('menu', menuOpen);
    return () => player.hold('menu', false);
  }, [menuOpen, player]);

  return (
    <View style={styles.fill} onLayout={(e) => { const { width, height } = e.nativeEvent.layout; setArea({ width, height }); }}>
      {player.config.ambient && !away && <Ambient player={player} />}
      <VideoView
        ref={(v) => { engine.view = v; }}
        style={size ? { position: 'absolute', ...size, left: (area.width - size.width) / 2, top: (area.height - size.height) / 2 } : [StyleSheet.absoluteFill, styles.full]}
        player={engine.native}
        nativeControls={false}
        contentFit={mode}
        allowsPictureInPicture={player.config.controls.pip && engine.features.pip}
        startsPictureInPictureAutomatically={player.config.controls.pip && player.config.background === 'pip' && !away}
        onPictureInPictureStart={() => engine.reportPip(true)}
        onPictureInPictureStop={() => engine.reportPip(false)}
        // SurfaceView goes straight to the display and is the cheapest way to show video on Android.
        surfaceType="surfaceView"
      />
      {s.poster && <Image source={{ uri: s.poster }} style={StyleSheet.absoluteFill} resizeMode={mode === 'fill' ? 'stretch' : mode} />}
      {away && !music && !s.pip && <Elsewhere player={player} />}
      {!s.pip && (
        <>
          {!music && <Cues player={player} raised={s.visible && !s.locked} pad={pad} bar={bar} />}
          {!music && <Gestures player={player} edge={edge} pad={pad} />}
          {children}
          {s.busy && !music && <Spinner color={theme.accent} />}
          {s.status === 'error' && s.error
            ? <ErrorCard player={player} message={player.labels.errors[s.error.code]} pad={pad} onClose={onClose} />
            : s.status !== 'idle' && (music ? <Music player={player} pad={pad} busy={s.busy} onMenu={open} onClose={onClose} /> : s.locked
              ? s.visible && <Unlock player={player} bottom={pad.bottom} />
              // Unmounted while hidden, so playing a film costs no rendering at all.
              : s.visible && <Controls player={player} edge={edge} pad={pad} bars={bars} width={area.width} busy={s.busy} onBar={setBar} onMenu={open} onClose={onClose} />)}
          <Notice player={player} />
          {!s.locked && <Skip player={player} pad={pad} bar={bar} />}
          {menu && s.status !== 'error' && <Menu player={player} page={menu} opener={opener.current} pad={pad} onPage={setMenu} />}
        </>
      )}
    </View>
  );
}

/** Between the controls and the round corners of a phone on its side. */
const MARGIN = 20;

/** A file that has only sound. */
export const isMusic = (player: Player) => !!player.getState().item?.sound || !!(player.engine as Partial<ExpoVideoEngine>).music;

/** Stands in for the picture while only the sound plays, or another screen shows it. */
function Elsewhere({ player }: { player: Player }) {
  const s = usePlayerState(player, (x) => ({ item: x.item, cast: x.cast, music: isMusic(player) }));
  const { theme } = player.config, { labels: l, incognito } = player, casting = s.cast.status !== 'off';
  const [uri] = useStill(incognito ? undefined : s.item?.picture || s.item?.poster);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: theme.backdrop }]}>
      {!!uri && <Picture accessible={false} source={{ uri }} style={[StyleSheet.absoluteFill, { opacity: 0.32 }]} contentFit="cover" blurRadius={20} />}
      <View style={[styles.center, { gap: 12, paddingHorizontal: 40, marginTop: -190 }]}>
        <Icon path={casting ? icons.cast : icons.audio} size={38} color={theme.accent} />
        <Text accessibilityLiveRegion="polite" style={{ color: theme.foreground, fontSize: 16, fontWeight: '600', textAlign: 'center' }}>
          {casting ? fill(s.cast.status === 'on' ? l.casting : l.connecting, s.cast.device ?? '') : s.music ? s.item?.title : l.audioOnly}
        </Text>
      </View>
    </View>
  );
}

/**
 * Soft light in the empty bars around the picture. The video itself is not touched: a file gives a tiny still
 * now and then, a stream uses its poster, and without either the accent colour glows. Off while saving battery.
 * Every frame of a fade draws the whole screen, so fades are short and rare.
 */
function Ambient({ player }: { player: Player }) {
  const s = usePlayerState(player, (x) => ({
    w: x.videoWidth, h: x.videoHeight, fit: x.fit, save: x.powerSave, pip: x.pip, ready: x.status === 'ready', on: x.wantsPlay, item: x.item,
  }));
  const [box, setBox] = useState({ w: 0, h: 0 }), [still, setStill] = useState<VideoThumbnail | null>(null);
  const bars = !s.save && !s.pip && s.ready && s.fit === 'contain' && box.h > 0 && Math.abs(box.w / box.h / (s.w && s.h ? s.w / s.h : 16 / 9) - 1) > 0.02;
  useEffect(() => setStill(null), [s.item]);
  useEffect(() => {
    if (!bars) return;
    let live = true;
    const look = () => void (player.engine as ExpoVideoEngine).frame(player.getState().currentTime + (s.on ? 2 : 0)).then((next) => { if (live && next) setStill(next); });
    look();
    const timer = s.on ? setInterval(look, 15_000) : undefined;
    return () => { live = false; clearInterval(timer); };
  }, [bars, s.on, s.item, player]);
  const [uri] = useStill(s.item?.picture || s.item?.poster), source = still ?? (uri ? { uri } : null);
  return (
    <View testID="ambient" pointerEvents="none" style={[StyleSheet.absoluteFill, styles.ambient]} onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; setBox({ w, h }); }}>
      {bars && !source && (
        <Svg key={box.w} width="100%" height="100%">
          <Defs><RadialGradient id="lumenGlow" cx="0.5" cy="0.5" r="0.75"><Stop offset="0" stopColor={player.config.theme.accent} stopOpacity="0.55" /><Stop offset="1" stopColor={player.config.theme.accent} stopOpacity="0" /></RadialGradient></Defs>
          <Rect width="100%" height="100%" fill="url(#lumenGlow)" />
        </Svg>
      )}
      {bars && source && <><Picture accessible={false} source={source} style={styles.glow} contentFit="cover" blurRadius={still ? 5 : 40} transition={300} /><View style={[StyleSheet.absoluteFill, styles.dusk]} /></>}
    </View>
  );
}

export const Icon = memo(({ path, size, color }: { path: string; size: number; color: string }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={path} fill={color} /></Svg>
));

/** How far below its middle the ring of a round arrow has its own middle, as a part of the icon. */
const RING = 1 / 24;
/** The number inside a round arrow. */
export const Seconds = ({ text, size, color }: { text: string; size: number; color: string }) => (
  <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { transform: [{ translateY: size * RING }] }]}>
    <Text allowFontScaling={false} style={{ fontSize: size * (text.length > 2 ? 0.24 : 0.3), lineHeight: size * 0.4, fontWeight: '800', letterSpacing: -0.3, textAlign: 'center', textAlignVertical: 'center', includeFontPadding: false, fontVariant: ['tabular-nums'], color }}>{text}</Text>
  </View>
);

function Button({ player, icon, label, onPress, onLongPress, size = 24, width, active, disabled, badge, framed, caption, note }: {
  player: Player; icon: string; label: string; onPress(): void; onLongPress?: () => void; size?: number; width?: number; active?: boolean; disabled?: boolean; badge?: string;
  /** The badge stands inside a frame instead of a round arrow. */
  framed?: boolean;
  /** A name under the icon. */
  caption?: string;
  /** A few letters beside the icon. */
  note?: string;
}) {
  const { theme } = player.config, big = size * theme.scale;
  const box = Math.max(44, size * 1.5) * theme.scale;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected: active }} disabled={disabled} hitSlop={caption ? 0 : 4}
      onPress={() => { onPress(); player.poke(); }} onLongPress={onLongPress}
      style={({ pressed }) => [styles.center, { width: note ? undefined : width ?? box, minWidth: width ?? box, height: caption ? 46 * theme.scale : box, borderRadius: caption ? 14 : box / 2, opacity: disabled ? 0.35 : 1 }, pressed && styles.pressed]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: note ? 6 : 0 }}>
        <View style={{ width: big, height: big }}>
          <Icon path={icon} size={big} color={note && active ? theme.accent : theme.foreground} />
          {badge && !framed && <Seconds text={badge} size={big} color={theme.foreground} />}
          {badge && framed && <Badge text={badge} size={big} color={theme.foreground} />}
        </View>
        {!!note && <Text maxFontSizeMultiplier={1.2} style={{ color: theme.accent, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{note}</Text>}
      </View>
      {!!caption && <Text numberOfLines={1} allowFontScaling={false} style={{ marginTop: 1, maxWidth: '100%', fontSize: 10 * theme.scale, lineHeight: 13 * theme.scale, fontWeight: '500', color: active ? theme.accent : theme.foreground, fontFamily: theme.fontFamily ?? undefined }}>{caption}</Text>}
      {active && !caption && !note && <View style={[styles.dot, { backgroundColor: theme.accent }]} />}
    </Pressable>
  );
}

/** Words such as "16:9" in the middle of an icon. */
const Badge = ({ text, size, color }: { text: string; size: number; color: string }) => (
  <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}><Text allowFontScaling={false} style={{ fontSize: size * 0.27, lineHeight: size * 0.36, letterSpacing: -0.3, fontWeight: '800', includeFontPadding: false, color }}>{text}</Text></View>
);

export interface Pad { top: number; bottom: number; left: number; right: number }

function Controls({ player, edge, pad, bars, width, busy, onBar, onMenu, onClose }: {
  player: Player; edge: boolean; pad: Pad; /** Where the rows at the top and bottom begin and end. */ bars: Pad; width: number; busy: boolean; /** Tells how high the row at the bottom is. */ onBar(height: number): void; onMenu(p: MenuPage): void; onClose?: () => void;
}) {
  const s = usePlayerState(player, (x) => ({
    item: x.item, on: x.wantsPlay, ended: x.ended, started: x.started, many: x.playlist.length > 1, index: x.index, texts: x.textTracks.length, audios: x.audioTracks.length,
    text: x.textTrackId !== null, fit: x.fit, full: x.fullscreen, custom: x.customControls, audioOnly: x.audioOnly, cast: x.cast, sleep: x.sleep, left: player.sleepLeft, rate: x.rate, live: x.isLive,
  }));
  const { config, labels: l } = player;
  const { theme, controls: c } = config, low = config.layout.seekButtons === 'bottom', named = config.layout.buttonLabels;
  const step = (dir: 1 | -1, size: number) => (
    <Button player={player} icon={dir < 0 ? icons.back : icons.forward} label={fill(dir < 0 ? l.back : l.forward, stepOf(config, dir))} size={size} badge={String(stepOf(config, dir))} onPress={() => player.seekBy(dir * stepOf(config, dir))} />
  );
  const color = { color: theme.foreground, fontFamily: theme.fontFamily ?? undefined };
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(opacity, { toValue: 1, duration: 140, useNativeDriver: true }).start(); }, [opacity]);
  const [playIcon, playLabel]: [IconName, string] = s.ended ? ['replay', l.replay] : s.on ? ['pause', l.pause] : ['play', l.play];
  const press = ({ name, page }: PlayerButton) => {
    if (page) return onMenu(page);
    if (name === 'snapshot') void player.snapshot();
    else if (name === 'pip') void Promise.resolve(player.setPip(true)).catch(() => {});
    else if (name === 'lock') player.setLocked(true);
    else if (name === 'fit') player.cycleFit();
    else if (name === 'fullscreen') player.setFullscreen(!s.full);
  };
  const row = (slot: 'top' | 'bottom') => {
    const own = s.custom.filter((x) => (x.slot ?? 'bottom') === slot), placed = playerButtons(player, slot), last = placed.findIndex((b) => b.name === 'settings' || b.name === 'fullscreen');
    const back = slot === 'top' && s.audioOnly && !isMusic(player) && !!player.engine.setPicture;
    const draw = (cell: number) => {
      const all = placed.map((b) => (
        <Button key={b.name} player={player} icon={icons[b.icon]} label={b.label} active={b.active} badge={b.badge} framed size={named ? 22 : 24} width={cell} caption={named ? (b.name === 'sleep' && s.left !== null ? `${s.left} min` : b.short) : undefined}
          note={!named && b.name === 'sleep' && s.left !== null ? `${s.left}m` : undefined} onPress={() => press(b)} onLongPress={() => (b.name === 'bookmarks' ? player.addBookmark() : onMenu('buttons'))} />
      ));
      const extra = [
        back && <Button key="picture" player={player} icon={icons.file} label={l.showPicture} width={cell} caption={named ? l.picture : undefined} onPress={() => player.setAudioOnly(false)} />,
        ...own.map((x) => <Button key={x.id} player={player} icon={x.icon} label={x.label} active={x.active} width={cell} caption={named ? x.label : undefined} onPress={() => x.onPress(player)} />),
        slot === 'top' && c.airplay && Platform.OS === 'ios' && <VideoAirPlayButton key="airplay" tint={theme.foreground} activeTint={theme.accent} prioritizeVideoDevices style={styles.airplay} />,
      ];
      // Settings and full screen keep the corner.
      return last < 0 ? [...all, ...extra] : [...all.slice(0, last), ...extra, ...all.slice(last)];
    };
    return { count: placed.length + own.length + Number(back) + Number(slot === 'top' && c.airplay && Platform.OS === 'ios'), draw };
  };
  // Buttons move closer together before they take a second line.
  const most = (named ? 56 : 44) * theme.scale, least = named ? 48 : 38, across = (width || 360) - bars.left - bars.right;
  const fits = (count: number, space: number) => clamp(space / Math.max(1, count), least, most);
  const top = row('top'), beside = across - (onClose ? 44 * theme.scale : 0) - (player.incognito ? 30 : 0), topCell = fits(top.count, beside);
  // Upright there is no room beside that many buttons, but plenty under them.
  const below = edge && beside - top.count * topCell < 120;
  const starts = low && (c.seekButtons || c.playButton);
  const bottom = row('bottom'), rest = across - (starts ? ((c.seekButtons ? 2 : 0) + (c.playButton ? 1 : 0)) * 45 * theme.scale : c.time ? 116 : 0), apart = bottom.count * least > rest;
  const titles = (
      <View style={below ? { paddingLeft: 12, paddingRight: 12, paddingTop: 2 } : styles.titles} pointerEvents="none">
        {c.title && !!s.item?.title && <Text numberOfLines={below ? 2 : 1} style={[styles.title, color, { fontSize: 17 * theme.scale }]}>{s.item.title}</Text>}
        {c.title && !!s.item?.subtitle && <Text numberOfLines={1} style={[color, { opacity: 0.72, fontSize: 13 * theme.scale }]}>{s.item.subtitle}</Text>}
      </View>
  );
  // As far in as the camera, on both sides.
  const inset = Math.max(pad.left, pad.right), sides = { ...pad, left: inset, right: inset };
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents="box-none">
      {/* A drawing keeps its first size on Android when the phone turns, so it is made anew. */}
      <Scrim key={width} />
      <View testID="top" pointerEvents="box-none" style={[styles.top, { paddingTop: bars.top + 6, paddingLeft: bars.left, paddingRight: bars.right }]}>
        <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: named ? 'flex-start' : 'center' }}>
          {onClose && <Button player={player} icon={icons.chevronLeft} label={l.close} onPress={onClose} />}
          {below ? <View style={{ flex: 1 }} /> : <View pointerEvents="none" style={{ flex: 1, minHeight: 44 * theme.scale, justifyContent: 'center' }}>{titles}</View>}
          {player.incognito && <View accessible accessibilityLabel="Incognito" style={[styles.center, { width: 30, height: 44 }]}><Icon path={icons.incognito} size={20} color={theme.accent} /></View>}
          <View pointerEvents="box-none" style={[styles.buttons, { maxWidth: beside }]}>{top.draw(topCell)}</View>
        </View>
        {below && titles}
      </View>

      <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.middle]}>
        {c.playlist && s.many && <Button player={player} icon={icons.previous} label={l.previous} size={28} disabled={!player.hasPrevious} onPress={() => player.previous()} />}
        {c.seekButtons && !low && step(-1, 38)}
        <View style={busy && { opacity: 0 }} pointerEvents={busy ? 'none' : 'auto'}>
          {s.started
            ? <Button player={player} icon={icons[playIcon]} label={playLabel} size={54} onPress={() => player.toggle()} />
            : (
              <Pressable accessibilityRole="button" accessibilityLabel={playLabel} onPress={() => player.toggle()}
                style={[styles.center, { width: 76 * theme.scale, height: 76 * theme.scale, borderRadius: 76, backgroundColor: theme.accent }]}>
                <Icon path={icons[playIcon]} size={36 * theme.scale} color={theme.onAccent} />
              </Pressable>
            )}
        </View>
        {c.seekButtons && !low && step(1, 38)}
        {c.playlist && s.many && <Button player={player} icon={icons.next} label={l.next} size={28} disabled={!player.hasNext} onPress={() => player.next()} />}
      </View>

      {edge && c.sideSliders && <><Rail player={player} side="left" pad={sides} /><Rail player={player} side="right" pad={sides} /></>}

      <View testID="bottom" pointerEvents="box-none" onLayout={(e) => onBar(e.nativeEvent.layout.height)} style={[styles.bottom, { paddingBottom: bars.bottom + 6, paddingLeft: bars.left, paddingRight: bars.right }]}>
        <Timeline player={player} start={starts && <>{c.seekButtons && step(-1, 30)}{c.playButton && <Button player={player} icon={icons[playIcon]} label={playLabel} size={29} onPress={() => player.toggle()} />}{c.seekButtons && step(1, 30)}</>}>
          {!apart && <View pointerEvents="box-none" style={styles.buttons}>{bottom.draw(fits(bottom.count, rest))}</View>}
        </Timeline>
        {apart && <View pointerEvents="box-none" style={[styles.buttons, { justifyContent: 'space-around' }]}>{bottom.draw(fits(bottom.count, across))}</View>}
      </View>
    </Animated.View>
  );
}

const Scrim = memo(() => (
  <View style={StyleSheet.absoluteFill} pointerEvents="none"><Svg width="100%" height="100%">
    <Defs>
      <LinearGradient id="lumenScrim" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor="#000" stopOpacity="0.6" /><Stop offset="0.3" stopColor="#000" stopOpacity="0.2" />
        <Stop offset="0.6" stopColor="#000" stopOpacity="0.2" /><Stop offset="1" stopColor="#000" stopOpacity="0.8" />
      </LinearGradient>
    </Defs>
    <Rect width="100%" height="100%" fill="url(#lumenScrim)" />
  </Svg></View>
));

/** Room above and below the groove inside a rail, for the number and the icon. */
const RAIL = { top: 34, bottom: 44 };
/** A slider for brightness or volume, centred on the picture. Tap it or drag it; `Gestures` handles swipes elsewhere. */
function Rail({ player, side, pad }: { player: Player; side: 'left' | 'right'; pad: Pad }) {
  const value = usePlayerState(player, (s) => (side === 'left' ? s.brightness : s.muted ? 0 : s.volume));
  const { theme, controls, labels } = player.config, { features } = player.engine;
  // Sideways the middle is too low: the time stands there.
  const short = useWindowDimensions().height < 480, clear = short ? pad.bottom + (player.config.layout.seekButtons === 'bottom' ? 40 : 20) : 0;
  const height = useRef(1), origin = useRef(0), latest = useRef(value);
  latest.current = value;
  const pan = useMemo(() => {
    const move = (y: number) => setLevel(player, side, 1 - (y - RAIL.top) / Math.max(1, height.current - RAIL.top - RAIL.bottom));
    const end = () => player.hold(side, false);
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        player.hold(side, true);
        origin.current = e.nativeEvent.locationY;
        // Below the groove is the icon: dragging from there starts at the present level.
        if (origin.current > height.current - RAIL.bottom + 8) origin.current = RAIL.top + (1 - latest.current) * (height.current - RAIL.top - RAIL.bottom);
        else move(origin.current);
      },
      onPanResponderMove: (_e, g) => move(origin.current + g.dy),
      onPanResponderRelease: end, onPanResponderTerminate: end,
    });
  }, [player, side]);
  useEffect(() => { player.syncLevels(); return () => player.hold(side, false); }, [player, side]);
  if (side === 'left' ? !features.brightness || !controls.brightness : !features.volume) return null;
  const now = Math.round(value * 100);
  return (
    <View pointerEvents="box-none" style={[styles.rails, { paddingBottom: clear }, side === 'left' ? { left: pad.left + 14 } : { right: pad.right + 14 }]}>
      <View {...pan.panHandlers} style={[styles.rail, { backgroundColor: `rgba(16,17,20,${player.config.layout.sliderShade})` }]} onLayout={(e) => { height.current = e.nativeEvent.layout.height; }} hitSlop={{ left: 10, right: 10 }}
        accessible accessibilityRole="adjustable" accessibilityLabel={side === 'left' ? labels.brightness : labels.volume} accessibilityValue={{ min: 0, max: 100, now }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => setLevel(player, side, value + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))}>
        <Text style={[styles.level, { color: theme.foreground, fontFamily: theme.fontFamily ?? undefined }]}>{now}</Text>
        <View pointerEvents="none" style={styles.groove}>
          <View style={[styles.filled, { height: `${now}%`, backgroundColor: theme.foreground }]} />
          <View style={[styles.grip, { bottom: `${now}%`, backgroundColor: theme.foreground }]} />
        </View>
        <View pointerEvents="none" style={styles.railIcon}><Icon path={side === 'left' ? icons.sun : value === 0 ? icons.volumeOff : icons.volume} size={20} color={theme.foreground} /></View>
      </View>
    </View>
  );
}
const setLevel = (player: Player, side: 'left' | 'right', value: number) => {
  const v = clamp(value, 0, 1);
  if (side === 'left') player.setBrightness(v); else player.setVolume(v);
};

function Notice({ player }: { player: Player }) {
  const [text, setText] = useState('');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const off = player.on('notice', (t) => { setText(t); clearTimeout(timer); timer = setTimeout(() => setText(''), Math.max(2200, t.length * 65)); });
    return () => { off(); clearTimeout(timer); };
  }, [player]);
  if (!text) return null;
  return <View pointerEvents="none" accessibilityLiveRegion="polite" style={[styles.hint, { alignSelf: 'center', top: '14%' }]}><Text style={styles.hintText}>{text}</Text></View>;
}

/** The picture for a moment: a cell of the item's `thumbnails` sheet, or a frame out of the file. */
function usePreview(player: Player, at: number | null) {
  const [frame, setFrame] = useState<Awaited<ReturnType<ExpoVideoEngine['preview']>>>(null), [cells, setCells] = useState<Thumbnail[] | null>(null);
  const want = useRef<number | null>(null), busy = useRef(false), on = at !== null && player.config.controls.preview;
  const sheet = usePlayerState(player, (s) => s.item?.thumbnails);
  want.current = on ? at : null;
  useEffect(() => {
    setCells(null);
    if (!on || !sheet) return;
    let live = true;
    fetch(sheet).then((r) => (r.ok ? r.text() : '')).then((t) => { if (live) setCells(parseThumbnails(t, sheet)); }).catch(() => {});
    return () => { live = false; };
  }, [on, sheet]);
  useEffect(() => {
    if (!on || sheet) return;
    return () => { setFrame(null); (player.engine as ExpoVideoEngine).endPreview(); };
  }, [on, sheet, player]);
  // One at a time, and always for where the finger is by then.
  useEffect(() => {
    if (!on || sheet || busy.current) return;
    busy.current = true;
    void (async () => {
      for (let done: number | null = null; want.current !== null && Math.floor(want.current) !== done;) {
        done = Math.floor(want.current);
        const next = await (player.engine as ExpoVideoEngine).preview(want.current);
        if (!next) break;
        if (want.current !== null) setFrame(next);
      }
      busy.current = false;
    })();
  }, [on && Math.floor(at!), sheet, player]);
  return { frame: on ? frame : null, cell: on ? cells?.find((x) => at! >= x.start && at! < x.end) ?? null : null };
}

function Timeline({ player, start, children }: { player: Player; start: ReactNode; children: ReactNode }) {
  const s = usePlayerState(player, (x) => ({ time: x.currentTime, duration: x.duration, buffered: x.bufferedEnd, live: x.isLive, chapters: x.item?.chapters, bookmarks: x.bookmarks, w: x.videoWidth, h: x.videoHeight }));
  const [drag, setDrag] = useState<number | null>(null);
  const width = useRef(1), origin = useRef(0), latest = useRef(0);
  const { theme, controls } = player.config;

  const pan = useMemo(() => {
    const move = (x: number) => { latest.current = clamp(x / width.current, 0, 1) * player.getState().duration; setDrag(latest.current); };
    const end = (commit: boolean) => { if (commit) player.seek(latest.current); setDrag(null); player.hold('drag', false); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => player.getState().duration > 0,
      onMoveShouldSetPanResponder: () => player.getState().duration > 0,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => { player.hold('drag', true); origin.current = e.nativeEvent.locationX; move(origin.current); },
      onPanResponderMove: (_e, g) => move(origin.current + g.dx),
      onPanResponderRelease: () => end(true),
      onPanResponderTerminate: () => end(false),
    });
  }, [player]);
  // The controls can unmount mid-drag, for example on an error.
  useEffect(() => () => player.hold('drag', false), [player]);

  const at = drag ?? s.time, { frame, cell } = usePreview(player, drag), [bubble, setBubble] = useState(0);
  const ratio = s.w > 0 && s.h > 0 ? s.w / s.h : 16 / 9, tall = Math.min(168 / ratio, 128);
  const under = s.duration > 0 && drag !== null ? drag / s.duration : 0;
  const pct = (t: number) => `${(s.duration > 0 ? clamp(t / s.duration, 0, 1) : 0) * 100}%` as const;
  const long = s.duration >= 3600;
  const chapter = drag === null ? undefined : s.chapters?.filter((ch) => ch.start <= drag).pop();
  const text = { color: theme.foreground, fontSize: 13 * theme.scale, fontVariant: ['tabular-nums' as const], fontFamily: theme.fontFamily ?? undefined };
  return (
    <>
      <PartNote player={player} />
      {controls.time && !!start && !s.live && <Text style={[text, styles.clock, drag !== null && { opacity: 0 }]}>{formatTime(at, long)}<Text style={{ opacity: 0.65 }}> / {formatTime(s.duration, long)}</Text></Text>}
      <View style={styles.seek} onLayout={(e) => { width.current = e.nativeEvent.layout.width || 1; }} {...pan.panHandlers}
        accessible accessibilityRole="adjustable" accessibilityLabel={player.labels.seek}
        accessibilityValue={{ text: `${formatTime(s.time)} / ${formatTime(s.duration)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => player.seekBy(e.nativeEvent.actionName === 'increment' ? stepOf(player.config, 1) : -stepOf(player.config, -1))}>
        {drag !== null && (
          <View pointerEvents="none" onLayout={(e) => setBubble(e.nativeEvent.layout.width)}
            style={[styles.bubble, { opacity: bubble ? 1 : 0, left: clamp(under * width.current - bubble / 2, 0, Math.max(0, width.current - bubble)) }]}>
            {cell ? (
              <View testID="preview" style={[styles.shot, { width: cell.w, height: cell.h, borderColor: theme.foreground }]}>
                <Sheet uri={cell.url} x={cell.x} y={cell.y} />
              </View>
            ) : frame && <Picture testID="preview" accessible={false} source={frame} contentFit="cover" cachePolicy="none" style={[styles.shot, { width: tall * ratio, height: tall, borderColor: theme.foreground }]} />}
            <Text numberOfLines={1} style={[text, styles.stamp, { backgroundColor: theme.surface }]}>{chapter ? `${chapter.title} · ` : ''}{formatTime(drag, long)}</Text>
          </View>
        )}
        <View pointerEvents="none" style={[styles.track, drag !== null && styles.trackActive]}>
          <View style={[styles.part, { width: pct(s.buffered), backgroundColor: 'rgba(255,255,255,0.32)' }]} />
          <View style={[styles.part, { width: pct(at), backgroundColor: theme.accent }]} />
          {s.duration > 0 && s.chapters?.filter((ch) => ch.start > 0 && ch.start < s.duration)
            .map((ch) => <View key={ch.start} style={[styles.tick, { left: pct(ch.start) }]} />)}
        </View>
        {s.duration > 0 && s.bookmarks.map((b) => <View key={b.time} testID="bookmark" pointerEvents="none" style={[styles.pin, { left: pct(b.time), backgroundColor: theme.foreground }]} />)}
        <PartMark player={player} />
        <View pointerEvents="none" style={[styles.knob, { left: pct(at), backgroundColor: theme.accent, transform: [{ scale: drag === null ? 1 : 1.4 }] }]} />
      </View>
      <View style={styles.row} pointerEvents="box-none">
        {start}
        {controls.time && (s.live
          ? <View style={[styles.row, { gap: 7, paddingLeft: 8 }]}><View style={styles.live} /><Text style={[text, { fontWeight: '700' }]}>{player.labels.live}</Text></View>
          : !start && <Text style={[text, { paddingLeft: 8 }]}>{formatTime(at, long)}<Text style={{ opacity: 0.65 }}> / {formatTime(s.duration, long)}</Text></Text>)}
        <View style={styles.fill} pointerEvents="none" />
        {children}
      </View>
    </>
  );
}

/** A picture with all previews in it, moved so that the right one shows. */
function Sheet({ uri, x, y }: { uri: string; x: number; y: number }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => { Image.getSize(uri, (width, height) => setSize({ width, height }), () => {}); }, [uri]);
  return <Image source={{ uri }} style={[size, { position: 'absolute', left: -x, top: -y }]} />;
}

/** Tap for controls, double-tap a side to skip, hold to speed up, swipe the sides for brightness and volume. */
function Gestures({ player, edge, pad }: { player: Player; edge: boolean; pad: Pad }) {
  const [hint, setHint] = useState<{ text: string; side: 'left' | 'right' | 'mid' } | null>(null);
  const width = useRef(1), height = useRef(1), last = useRef(0), taps = useRef(0);
  const [side, setSide] = useState<'left' | 'right' | null>(null), shown = usePlayerState(player, (s) => s.controlsVisible && player.config.controls.sideSliders);
  const swipe = useMemo(() => {
    let from = 0, at: 'left' | 'right' = 'left';
    const end = () => setSide(null);
    return PanResponder.create({
      onMoveShouldSetPanResponder: (e, g) => {
        const { gestures, controls } = player.config, s = player.getState();
        // `x0` and `y0` are only known once the gesture is accepted.
        const y = (g.moveY - g.dy) / height.current;
        at = g.moveX - g.dx < width.current / 2 ? 'left' : 'right';
        const on = at === 'left' ? gestures.brightness && controls.brightness && !!player.engine.features.brightness : gestures.volume && player.engine.features.volume;
        // Only when the player fills the screen: inside a page, swipes scroll. The edges belong to the system.
        return edge && on && !s.locked && e.nativeEvent.touches.length === 1 && y > 0.08 && y < 0.94 && Math.abs(g.dy) > 12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { player.syncLevels(); const s = player.getState(); from = at === 'left' ? s.brightness : s.muted ? 0 : s.volume; setSide(at); },
      onPanResponderMove: (_e, g) => setLevel(player, at, from - g.dy / Math.min(height.current * 0.7, 320)),
      onPanResponderRelease: end, onPanResponderTerminate: end,
    });
  }, [player, edge]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => { clearTimeout(timer.current); player.boost(null); }, [player]);

  const press = (e: GestureResponderEvent) => {
    const { gestures } = player.config, { locked, controlsVisible } = player.getState();
    const x = e.nativeEvent.locationX / width.current, now = Date.now(), quick = now - last.current < 320;
    last.current = now;
    if (!locked && gestures.doubleTapSeek && quick && (x < 0.38 || x > 0.62)) {
      const dir = x < 0.5 ? -1 : 1;
      taps.current++;
      const step = stepOf(player.config, dir);
      player.seekBy(dir * step);
      setHint({ text: `${dir < 0 ? '−' : '+'}${taps.current * step} s`, side: dir < 0 ? 'left' : 'right' });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setHint(null), 600);
      return;
    }
    taps.current = 0;
    if (controlsVisible) player.hideControls(); else player.poke();
  };
  const boost = () => {
    const rate = player.config.gestures.longPressRate, { paused, locked } = player.getState();
    if (!rate || paused || locked) return;
    player.boost(rate);
    setHint({ text: `${rate}×`, side: 'mid' });
  };
  return (
    <>
      <View style={StyleSheet.absoluteFill} {...swipe.panHandlers} onLayout={(e) => { width.current = e.nativeEvent.layout.width || 1; height.current = e.nativeEvent.layout.height || 1; }}>
      <Pressable style={StyleSheet.absoluteFill} accessible={false}
        onPress={press} onLongPress={boost} delayLongPress={450}
        onPressOut={() => { if (hint?.side === 'mid') { player.boost(null); setHint(null); } }} />
      </View>
      {side && !shown && <Rail player={player} side={side} pad={pad} />}
      {hint && (
        <View pointerEvents="none" style={[styles.hint, hint.side === 'left' ? { left: '12%', top: '44%' } : hint.side === 'right' ? { right: '12%', top: '44%' } : { alignSelf: 'center', top: '14%' }]}>
          <Text style={styles.hintText}>{hint.text}</Text>
        </View>
      )}
    </>
  );
}

const faces = {
  standard: undefined,
  serif: Platform.select({ android: 'serif', default: 'Georgia' }),
  mono: Platform.select({ android: 'monospace', default: 'Menlo' }),
  condensed: Platform.select({ android: 'sans-serif-condensed', ios: 'AvenirNextCondensed-Medium', default: 'Arial Narrow' }),
};
/** One subtitle in the viewer's style, also for showing what a setting does. */
export function SubtitleText({ config, size, second, children }: { config: PlayerConfig; size: number; second?: boolean; children: string }) {
  const { subtitles: look, theme } = config, edge = Math.max(1, size * 0.07);
  const text: TextStyle = {
    fontSize: size, lineHeight: size * 1.35, color: second ? look.secondColor : look.color, fontWeight: look.bold ? '700' : '400', textAlign: 'center',
    fontFamily: look.font === 'standard' ? theme.fontFamily ?? undefined : faces[look.font],
    ...(look.edge === 'shadow' && { textShadowColor: look.edgeColor, textShadowOffset: { width: edge * 0.6, height: edge * 0.8 }, textShadowRadius: size * 0.16 }),
  };
  return (
    <View style={[styles.cue, { backgroundColor: subtitleBackground(look) }]}>
      {/* Phones cannot draw a line around letters, so copies in the colour of the edge stand behind them. */}
      {look.edge === 'outline' && [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1.3], [0, -1.3], [1.3, 0], [-1.3, 0]].map(([x, y]) => (
        <Text key={`${x},${y}`} accessible={false} aria-hidden importantForAccessibility="no" style={[text, styles.behind, { color: look.edgeColor, transform: [{ translateX: x * edge * 0.7 }, { translateY: y * edge * 0.7 }] }]}>{children}</Text>
      ))}
      <Text style={text}>{children}</Text>
    </View>
  );
}

function Cues({ player, raised, pad, bar }: { player: Player; raised: boolean; pad: Pad; bar: number }) {
  const s = usePlayerState(player, (x) => ({ cues: x.cues, second: x.secondCues, inside: !!x.textTrackId?.startsWith('eng:') && !x.cues.length && Platform.OS !== 'web', scale: x.textScale, casting: x.cast.status === 'on' }));
  const [{ width, height }, setBox] = useState({ width: 0, height: 0 });
  const { subtitles, theme } = player.config;
  // The short side, so that the letters are as large upright as they are sideways.
  const size = clamp(Math.min(width, height) * 0.052, 14, 30) * s.scale, up = height * subtitles.position;
  if (s.casting) return null; // shown there
  const second = s.second.map((text, i) => <SubtitleText key={`second:${i}`} config={player.config} size={size * 0.84} second>{text}</SubtitleText>);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.cues, { paddingBottom: raised ? Math.max(bar ? bar + 8 : pad.bottom + 106 * theme.scale, up) : up }]}
      onLayout={(e) => { const box = e.nativeEvent.layout; setBox({ width: box.width, height: box.height }); }}>
      {s.cues.map((text, i) => (
        <SubtitleText key={i} config={player.config} size={size}>{text}</SubtitleText>
      ))}
      {!s.inside && second}
      {/* Subtitles inside the video are drawn by the system at the bottom, so the others go to the top. */}
      {s.inside && !!s.second.length && <View style={[StyleSheet.absoluteFill, styles.cues, { justifyContent: 'flex-start', paddingTop: raised ? pad.top + 66 * theme.scale : Math.max(pad.top, up) }]}>{second}</View>}
    </View>
  );
}

function Skip({ player, pad, bar }: { player: Player; pad: Pad; bar: number }) {
  usePlayerState(player, (s) => [s.marker, s.index]);
  const action = markerAction(player);
  if (!action) return null;
  const { theme } = player.config;
  return (
    <Pressable accessibilityRole="button" onPress={action.run}
      style={({ pressed }) => [styles.skip, { right: pad.right + (player.config.controls.sideSliders ? 68 : 16), bottom: Math.max(pad.bottom + 92 * theme.scale, bar + 6), borderRadius: theme.radius, backgroundColor: pressed ? theme.accent : theme.foreground }]}>
      <Text style={styles.skipText}>{action.label}</Text>
    </Pressable>
  );
}

function Spinner({ color }: { color: string }) {
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 800, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [turn]);
  return (
    <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
      <Animated.View style={[styles.spinner, { borderTopColor: color, transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]} />
    </View>
  );
}

function Unlock({ player, bottom }: { player: Player; bottom: number }) {
  const { theme } = player.config;
  return (
    <View pointerEvents="box-none" style={[styles.unlock, { bottom: bottom + 18 }]}>
      <Pressable accessibilityRole="button" onPress={() => player.setLocked(false)} style={[styles.unlockButton, { backgroundColor: theme.surface, borderRadius: theme.radius }]}>
        <Icon path={icons.unlock} size={20} color={theme.foreground} />
        <Text style={{ color: theme.foreground, fontWeight: '600', fontSize: 15 }}>{player.labels.unlock}</Text>
      </Pressable>
    </View>
  );
}

function ErrorCard({ player, message, pad, onClose }: { player: Player; message: string; pad: Pad; onClose?: () => void }) {
  const { theme } = player.config;
  return (
    <View style={[StyleSheet.absoluteFill, styles.center, { padding: 24, gap: 18, backgroundColor: theme.backdrop }]}>
      <Text accessibilityRole="alert" style={{ color: theme.foreground, fontSize: 16, lineHeight: 23, textAlign: 'center', maxWidth: 380 }}>{message}</Text>
      <Pressable accessibilityRole="button" onPress={() => player.retry()} style={{ backgroundColor: theme.accent, borderRadius: theme.radius, paddingHorizontal: 22, paddingVertical: 12 }}>
        <Text style={{ color: theme.onAccent, fontWeight: '700', fontSize: 15 }}>{player.labels.retry}</Text>
      </Pressable>
      {onClose && (
        <View style={{ position: 'absolute', top: pad.top + 6, left: pad.left + 8 }}>
          <Button player={player} icon={icons.chevronLeft} label={player.labels.close} onPress={onClose} />
        </View>
      )}
    </View>
  );
}

function Menu({ player, page, opener, pad, onPage }: { player: Player; page: MenuPage; opener: MenuPage; pad: Pad; onPage(p: MenuPage | null): void }) {
  usePlayerState(player, menuState);
  useEffect(() => { if (page === 'subtitleSearch' && player.getState().subtitleSearch.status === 'idle') void player.searchSubtitles(); }, [page, player]);
  // Looking for devices costs power, so only while they are being chosen.
  useEffect(() => { if (page !== 'cast') return; player.engine.cast?.scan?.(true); return () => player.engine.cast?.scan?.(false); }, [page, player]);
  const { theme } = player.config;
  const text = { color: theme.foreground, fontSize: 15, fontFamily: theme.fontFamily ?? undefined };
  const row = ({ pressed }: { pressed: boolean }) => [styles.item, pressed && styles.pressed];
  const round = theme.radius * 1.35;
  const back = () => onPage(page === opener ? null : menuParent(page, opener));
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  });
  const screen = useWindowDimensions(), side = screen.width > screen.height && screen.width > 560;
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(enter, { toValue: 1, duration: 200, useNativeDriver: true }).start(); }, [enter]);
  const slide = enter.interpolate({ inputRange: [0, 1], outputRange: [60, 0] });
  /** Every icon has the same place, so that the words stand in one column. */
  const sign = (name?: IconName, on = false) => name && (
    <View style={[styles.sign, styles.center, { borderRadius: Math.min(17, theme.radius * 0.85) }]}>
      {on && <View style={[StyleSheet.absoluteFill, { borderRadius: Math.min(17, theme.radius * 0.85), backgroundColor: theme.accent, opacity: 0.2 }]} />}<Icon path={icons[name]} size={17} color={on ? theme.accent : theme.foreground} />
    </View>
  );
  const small = (icon: IconName, label: string, run: () => void) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={() => { run(); player.poke(); }} style={({ pressed }) => [styles.round, styles.center, pressed && { opacity: 0.6 }]}><Icon path={icons[icon]} size={17} color={theme.foreground} /></Pressable>
  );
  const rows = menuRows(player, page), inside = { paddingHorizontal: 12, paddingBottom: 14 };
  const draw = (r: MenuRow) => {
    switch (r.kind) {
      case 'tiles': return (
        <View key={r.id} style={styles.tiles}>{r.tiles.map((x) => (
          <Pressable key={x.id} accessibilityRole={x.on === undefined ? 'button' : 'switch'} accessibilityLabel={x.label} accessibilityState={x.on === undefined ? {} : { checked: x.on }} onPress={() => { x.run(); if (x.closes) onPage(null); }}
            style={({ pressed }) => [styles.tile, { borderRadius: round, backgroundColor: x.on ? theme.accent : FIELD }, pressed && { opacity: 0.75 }]}>
            <Icon path={icons[x.icon]} size={22} color={x.on ? theme.onAccent : theme.foreground} />
            <Text numberOfLines={2} maxFontSizeMultiplier={1.15} style={[text, styles.tileText, x.on && { color: theme.onAccent }]}>{x.label}</Text>
          </Pressable>
        ))}</View>
      );
      case 'options': {
        const inline = r.options.length <= 3 && r.options.reduce((n, o) => n + o.label.length, 0) <= 18, many = r.options.length > 6;
        const chips = r.options.map((o, i) => (
          <Pressable key={o.label} accessibilityRole="radio" accessibilityLabel={`${r.label}: ${o.label}`} accessibilityState={{ checked: o.selected }} onPress={() => r.pick(i)}
            style={({ pressed }) => [inline ? styles.part3 : styles.chip, { borderRadius: Math.max(6, theme.radius * 0.75), backgroundColor: o.selected ? theme.accent : inline ? 'transparent' : FIELD }, pressed && { opacity: 0.7 }]}>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={[text, { fontSize: inline ? 13 : 14, fontWeight: '600' }, o.selected && { color: theme.onAccent }]}>{o.label}</Text>
          </Pressable>
        ));
        const head = <>{sign(r.icon)}<Text numberOfLines={2} style={[text, styles.grow]}>{r.label}</Text></>;
        return inline
          ? <View key={r.id} accessibilityRole="radiogroup" accessibilityLabel={r.label} style={styles.item}>{head}<View style={[styles.parts, { borderRadius: Math.max(8, theme.radius * 0.95) }]}>{chips}</View></View>
          : (
            <View key={r.id} accessibilityRole="radiogroup" accessibilityLabel={r.label} style={{ paddingBottom: 12 }}>
              <View style={styles.item}>{head}</View>
              {many ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>{chips}</ScrollView> : <View style={[styles.strip, { flexWrap: 'wrap' }]}>{chips}</View>}
            </View>
          );
      }
      case 'link': return (
        <Pressable key={r.id} accessibilityRole="button" style={row} onPress={() => onPage(r.page)}>
          {sign(r.icon)}<Text numberOfLines={2} style={[text, styles.grow]}>{r.label}</Text>{!!r.value && <Text numberOfLines={1} style={[text, styles.value]}>{r.value}</Text>}
          <View style={{ opacity: 0.45 }}><Icon path={icons.chevron} size={16} color={theme.foreground} /></View>
        </Pressable>
      );
      case 'choice': return (
        <Pressable key={r.id} accessibilityRole="radio" accessibilityState={{ checked: r.selected }} style={(p) => [row(p), r.picture !== undefined && styles.episode]}
          onPress={() => { r.select(); if (r.closes) onPage(null); else if (r.page) onPage(r.page); }}>
          {r.selected && <View pointerEvents="none" style={[StyleSheet.absoluteFill, r.picture !== undefined && { borderRadius: theme.radius }, { backgroundColor: theme.accent, opacity: 0.15 }]} />}
          {r.picture !== undefined && (
            <View style={[styles.still, styles.center, { borderRadius: theme.radius * 0.7 }]}>
              <Icon path={icons[r.blank ?? 'file']} size={22} color="rgba(255,255,255,0.45)" />
              {!!r.picture && <Still uri={r.picture} style={StyleSheet.absoluteFill} />}
            </View>
          )}
          {r.icon && <View style={styles.choice}><Icon path={icons[r.icon]} size={26} color={r.selected ? theme.accent : theme.foreground} />{r.badge && <Badge text={r.badge} size={26} color={r.selected ? theme.accent : theme.foreground} />}</View>}
          <View style={styles.grow}>
            <Text numberOfLines={2} style={[text, r.selected && { fontWeight: '700' }]}>{r.label}</Text>
            {!!r.detail && (r.picture !== undefined || r.label.length > 24) && <Text numberOfLines={1} style={[text, styles.small, r.selected && { color: theme.accent, opacity: 1 }]}>{r.detail}</Text>}
          </View>
          {!!r.detail && r.picture === undefined && r.label.length <= 24 && <Text numberOfLines={1} style={[text, styles.value]}>{r.detail}</Text>}
          {r.extras ? r.extras.map((x) => small(x.icon, `${x.label}: ${r.label}`, x.run)) : <View style={{ width: 20 }}>{r.busy ? <ActivityIndicator size="small" color={theme.accent} /> : r.selected && <Icon path={r.picture === undefined ? icons.check : icons.play} size={18} color={theme.accent} />}</View>}
        </Pressable>
      );
      case 'toggle': return (
        <Pressable key={r.id} accessibilityRole="switch" accessibilityState={{ checked: r.on }} style={row} onPress={r.toggle}>
          {sign(r.icon)}<Text style={[text, styles.grow]}>{r.label}</Text>
          <View style={[styles.switch, { backgroundColor: r.on ? theme.accent : 'rgba(255,255,255,0.25)', alignItems: r.on ? 'flex-end' : 'flex-start' }]}><View style={styles.thumb} /></View>
        </Pressable>
      );
      case 'action': return (
        <Pressable key={r.id} accessibilityRole="button" style={row} onPress={() => { r.run(); if (r.closes) onPage(null); }}>
          {sign(r.icon, true)}<Text style={[text, styles.grow]}>{r.label}</Text>{!!r.value && <Text style={[text, styles.value]}>{r.value}</Text>}
        </Pressable>
      );
      case 'heading': return <Text key={r.id} accessibilityRole="header" style={[text, styles.partName]}>{r.text}</Text>;
      case 'sample': return (
        <View key={r.id} style={[styles.sample, { borderRadius: theme.radius }]} accessible={false}>
          <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>{['#3b5f8a', '#7d7470', '#c98a5b', '#deb27f', '#f3d9a4'].map((x) => <View key={x} style={{ flex: 1, backgroundColor: x }} />)}</View>
          <SubtitleText config={player.config} size={18}>{r.text}</SubtitleText>
        </View>
      );
      case 'colours': return (
        <View key={r.id} accessibilityRole="radiogroup" accessibilityLabel={r.label} style={styles.colours}>
          <Text style={text}>{r.label}</Text>
          <View style={styles.dots}>{r.colours.map((x) => (
            <Pressable key={x.value} accessibilityRole="radio" accessibilityLabel={`${r.label}: ${x.name}`} accessibilityState={{ checked: x.selected }} onPress={() => r.pick(x.value)} style={[styles.ring, { borderColor: x.selected ? theme.accent : 'transparent' }]}>
              <View style={[styles.colour, { backgroundColor: x.value }]} />
            </Pressable>
          ))}</View>
        </View>
      );
      case 'fact': return (
        <View key={r.id} style={[styles.item, { alignItems: 'flex-start', minHeight: 0, paddingVertical: 11 }]}><Text style={[text, { width: 84, flexShrink: 0, opacity: 0.62, fontSize: 14 }]}>{r.label}</Text><Text selectable style={[text, styles.grow, { minWidth: 0, fontSize: 14.5, ...(Platform.OS === 'web' && { overflowWrap: 'anywhere' } as object) }]}>{r.value}</Text></View>
      );
      case 'note': return <Text key={r.id} style={[text, styles.note]}>{r.text}</Text>;
      case 'input': return <Ask key={r.id} player={player} row={r} />;
      case 'stepper': return (
        <View key={r.id} style={styles.item}>
          {sign(r.icon)}<Text style={[text, styles.grow]}>{r.label}</Text>
          {small('minus', `${r.label} −`, r.decrease)}
          <Text style={[text, { width: 58, textAlign: 'center', fontWeight: '600', fontVariant: ['tabular-nums'] }]}>{r.value}</Text>
          {small('plus', `${r.label} +`, r.increase)}
        </View>
      );
    }
  };
  /** Rows that belong together share a card. */
  const cards = () => {
    const out: ReactNode[] = [];
    let card: MenuRow[] = [];
    const close = () => {
      if (!card.length) return;
      const [first] = card, inset = 'icon' in first && first.icon ? 56 : 14;
      out.push(<View key={`card:${first.id}`} style={[styles.card, { borderRadius: round }]}>{card.map((r, i) => <View key={r.id}>{i > 0 && <View style={[styles.hair, { marginLeft: inset }]} />}{draw(r)}</View>)}</View>);
      card = [];
    };
    for (const r of rows) if (r.kind === 'heading' || r.kind === 'note' || r.kind === 'sample' || r.kind === 'tiles') { close(); out.push(draw(r)); } else card.push(r);
    close();
    return out;
  };
  return (
    <KeyboardAvoidingView behavior="padding" style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end' }]}>
      <Pressable style={[StyleSheet.absoluteFill, styles.dim]} accessibilityLabel={player.labels.close} onPress={() => onPage(null)} />
      <Animated.View style={[styles.sheet, side ? { alignSelf: 'flex-end', width: 360, maxHeight: undefined, flex: 1, marginTop: pad.top + 10, marginRight: pad.right + 10 } : screen.width <= 500 ? { alignSelf: 'stretch', marginHorizontal: 10 } : { width: 480 },
        { backgroundColor: theme.surface, borderRadius: theme.radius * 2.2, marginBottom: pad.bottom + 10, opacity: enter, transform: [side ? { translateX: slide } : { translateY: slide }] }]}>
        <View style={styles.sheetHead}>
          {page !== opener && <Button player={player} icon={icons.chevronLeft} label={player.labels.backToMenu} size={20} onPress={back} />}
          <Text accessibilityRole="header" style={[text, styles.sheetTitle, { paddingLeft: page === opener ? 12 : 2 }]}>{menuTitle(player, page)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={player.labels.close} hitSlop={8} onPress={() => onPage(null)} style={({ pressed }) => [styles.shut, styles.center, pressed && styles.pressed]}><Icon path={icons.close} size={15} color={theme.foreground} /></Pressable>
        </View>
        {page === 'episodes'
          // Only what is on the screen is drawn, as a folder can hold thousands of videos.
          ? <FlatList data={rows} keyExtractor={(r) => r.id} renderItem={({ item }) => draw(item)} getItemLayout={(_d, i) => ({ length: EPISODE, offset: EPISODE * i, index: i })}
              initialScrollIndex={Math.max(0, Math.min(player.getState().index - 1, rows.length - 4))} initialNumToRender={8} windowSize={5} bounces={false} contentContainerStyle={inside} />
          : <ScrollView key={page} bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={inside}>{cards()}</ScrollView>}
      </Animated.View>
    </KeyboardAvoidingView>
  );
}
const EPISODE = 72;
/** Behind things that can be pressed. */
const FIELD = 'rgba(255,255,255,0.09)';

function Ask({ player, row }: { player: Player; row: Extract<ReturnType<typeof menuRows>[number], { kind: 'input' }> }) {
  const [value, setValue] = useState(row.value);
  useEffect(() => setValue(row.value), [row.value]);
  const { theme } = player.config;
  const submit = () => { if (value.trim() || row.empty) row.submit(value.trim()); };
  return (
    <View style={[styles.item, { paddingVertical: 6 }]}>
      <TextInput value={value} onChangeText={setValue} onSubmitEditing={submit} accessibilityLabel={row.label} placeholder={row.label} placeholderTextColor="rgba(255,255,255,0.5)"
        autoCorrect={false} autoCapitalize="none" returnKeyType="search" style={[styles.input, { color: theme.foreground, borderRadius: theme.radius * 0.7 }]} />
      <Pressable accessibilityRole="button" onPress={submit} style={{ backgroundColor: theme.accent, borderRadius: theme.radius * 0.7, paddingHorizontal: 16, paddingVertical: 11 }}>
        <Text style={{ color: theme.onAccent, fontWeight: '700' }}>{row.button}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  full: { width: '100%', height: '100%' },
  inline: { width: '100%', aspectRatio: 16 / 9, overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: 'rgba(255,255,255,0.14)' },
  dot: { position: 'absolute', bottom: 5, width: 16, height: 3, borderRadius: 2 },
  row: { flexDirection: 'row', alignItems: 'center' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', flexShrink: 1 },
  pin: { position: 'absolute', top: 9, width: 4, height: 12, marginLeft: -2, borderRadius: 2, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.5)' },
  tiles: { flexDirection: 'row', gap: 8, paddingTop: 2 },
  tile: { flex: 1, minHeight: 62, alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 5, paddingVertical: 8 },
  tileText: { fontSize: 12, lineHeight: 15, fontWeight: '600', textAlign: 'center' },
  card: { backgroundColor: 'rgba(255,255,255,0.055)', overflow: 'hidden' },
  hair: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.16)' },
  round: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.1)' },
  parts: { flexDirection: 'row', padding: 3, backgroundColor: 'rgba(255,255,255,0.08)' },
  part3: { height: 30, justifyContent: 'center', paddingHorizontal: 9 },
  strip: { flexDirection: 'row', gap: 7, paddingHorizontal: 12 },
  chip: { height: 36, justifyContent: 'center', paddingHorizontal: 13 },
  behind: { position: 'absolute', left: 8, right: 8, top: 0 },
  choice: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  top: { position: 'absolute', top: 0, left: 0, right: 0 },
  titles: { paddingHorizontal: 8 },
  title: { fontWeight: '700', letterSpacing: -0.2 },
  airplay: { width: 44, height: 44 },
  middle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  seek: { height: 30, marginHorizontal: 8, justifyContent: 'center' },
  track: { height: 4, borderRadius: 4, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.26)' },
  trackActive: { height: 7 },
  part: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  tick: { position: 'absolute', top: 0, bottom: 0, width: 3, backgroundColor: 'rgba(0,0,0,0.75)' },
  knob: { position: 'absolute', width: 14, height: 14, borderRadius: 7, marginLeft: -7, top: 8 },
  bubble: { position: 'absolute', bottom: 34, alignItems: 'center', gap: 6, zIndex: 2 },
  shot: { borderRadius: 10, borderWidth: 2, overflow: 'hidden', backgroundColor: '#000' },
  stamp: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 9, overflow: 'hidden', fontWeight: '600' },
  live: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ff4d4d' },
  hint: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11 },
  hintText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  cues: { justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: '6%', gap: 3 },
  cue: { paddingHorizontal: 9, borderRadius: 5, overflow: 'hidden' },
  skip: { position: 'absolute', paddingHorizontal: 18, paddingVertical: 12 },
  skipText: { color: '#111', fontWeight: '700', fontSize: 15 },
  spinner: { width: 46, height: 46, borderRadius: 23, borderWidth: 4, borderColor: 'rgba(255,255,255,0.25)' },
  unlock: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  unlockButton: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 18, paddingVertical: 12 },
  dim: { backgroundColor: 'rgba(0,0,0,0.45)' },
  ambient: { overflow: 'hidden' },
  glow: { position: 'absolute', left: '-8%', right: '-8%', top: '-8%', bottom: '-8%' },
  dusk: { backgroundColor: 'rgba(0,0,0,0.32)' },
  sheet: { alignSelf: 'center', maxWidth: '100%', maxHeight: '62%', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 14, minHeight: 52 },
  sheetTitle: { flex: 1, fontWeight: '700', fontSize: 18, letterSpacing: -0.3 },
  shut: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.1)' },
  episode: { height: 72, paddingHorizontal: 10, borderRadius: 12 },
  still: { width: 88, height: 52, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.08)' },
  small: { fontSize: 13, opacity: 0.65, marginTop: 2 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 12, paddingVertical: 6 },
  grow: { flex: 1 },
  partName: { fontSize: 13, fontWeight: '600', opacity: 0.6, marginHorizontal: 12, paddingTop: 16, paddingBottom: 7 },
  sign: { width: 32, height: 32, backgroundColor: 'rgba(255,255,255,0.09)' },
  sample: { height: 84, marginBottom: 4, paddingBottom: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'flex-end' },
  colours: { paddingHorizontal: 14, paddingVertical: 11, gap: 8 },
  dots: { flexDirection: 'row', flexWrap: 'wrap', gap: 3, marginLeft: -5 },
  ring: { width: 40, height: 40, borderRadius: 20, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  colour: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
  note: { opacity: 0.72, fontSize: 14, lineHeight: 20, paddingHorizontal: 14, paddingVertical: 8 },
  input: { flex: 1, backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  rails: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center' },
  rail: { width: 44, height: '46%', minHeight: 130, maxHeight: 200, borderRadius: 22, alignItems: 'center', opacity: 0.88 },
  level: { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4, height: 34, paddingTop: 10, fontSize: 12, lineHeight: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  groove: { flex: 1, width: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.28)' },
  filled: { position: 'absolute', left: 0, right: 0, bottom: 0, borderRadius: 2 },
  grip: { position: 'absolute', left: -5, width: 14, height: 14, borderRadius: 7, marginBottom: -7 },
  railIcon: { height: 44, justifyContent: 'center' },
  clock: { paddingLeft: 10 },
  value: { opacity: 0.62, maxWidth: '48%', flexShrink: 1, textAlign: 'right' },
  switch: { width: 40, height: 24, borderRadius: 12, padding: 3 },
  thumb: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff' },
});
