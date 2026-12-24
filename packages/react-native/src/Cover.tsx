import { calmLevels, coverCorner, coverEdge, flowerPath, icons, waveHeight, waveSweep, type IconName, type Shape } from '@lumen-player/core';
import { Image as Picture } from 'expo-image';
import { requireNativeView } from 'expo';
import { memo, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, processColor, StyleSheet, useWindowDimensions, View, type ViewProps } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Image as SvgImage, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { media } from './media';

export const shapes: { shape: Shape; icon: IconName }[] = [{ shape: 'disc', icon: 'coverDisc' }, { shape: 'square', icon: 'coverSquare' }, { shape: 'flower', icon: 'coverFlower' }];

/** Viewers who asked their phone for less movement get none here. */
export function useStillness() {
  const [still, setStill] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill, () => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => sub.remove();
  }, []);
  return still;
}

// ---- turning ----

/** Turns while `on`. It goes on from where it stood, and runs out slowly when it stops, like a record. */
function useTurn(on: boolean, seconds: number) {
  const turn = useRef(new Animated.Value(0)).current, RUN = 1.1;
  // The phone moves it without telling where it is, so that is worked out from the time.
  const at = useRef<() => number>(() => 0);
  useEffect(() => {
    if (!on) return;
    let live = true, loop: Animated.CompositeAnimation | undefined;
    const go = () => {
      const from = at.current() % 1, began = Date.now();
      at.current = () => from + (Date.now() - began) / 1000 / seconds;
      turn.setValue(from);
      const round = Animated.timing(turn, { toValue: from + 1, duration: seconds * 1000, easing: Easing.linear, useNativeDriver: true });
      // The phone repeats a turn by itself, however busy the app is. A browser would start the next one at 0.
      if (Platform.OS === 'web') round.start(({ finished }) => { if (finished && live) go(); });
      else (loop = Animated.loop(round)).start();
    };
    go();
    return () => {
      live = false;
      loop?.stop();
      const from = at.current(), way = RUN / 2 / seconds, began = Date.now();
      at.current = () => { const left = 1 - Math.min(1, (Date.now() - began) / 1000 / RUN); return from + way * (1 - left * left); };
      Animated.timing(turn, { toValue: from + way, duration: RUN * 1000, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    };
  }, [on, seconds, turn]);
  return useMemo(() => turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }), [turn]);
}

/** Comes closer when the music starts, and steps back when it stops. */
function useStep(on: boolean, moving: boolean) {
  const step = useRef(new Animated.Value(on || !moving ? 1 : 0.92)).current;
  useEffect(() => {
    if (!moving) return step.setValue(1);
    Animated.spring(step, { toValue: on ? 1 : 0.92, friction: on ? 5 : 9, tension: 60, useNativeDriver: true }).start();
  }, [on, moving, step]);
  return step;
}

/** The colours of the cover, or of the music, in a slow drift behind everything. */
export const Ambient = memo(function Ambient({ uri, frame, mood, moving }: { uri?: string; frame?: boolean; mood: [string, string, string]; moving: boolean }) {
  const { width, height } = useWindowDimensions(), size = Math.ceil(Math.hypot(width, height) * 1.08), small = Math.ceil(size / 8), angle = useTurn(moving, 80), id = useId().replace(/\W/g, '');
  const spots: [string, number, number, number][] = [[mood[0], 0.3, 0.28, 0.6], [mood[1], 0.74, 0.62, 0.52], [mood[2], 0.3, 0.8, 0.46]];
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: '#15161a' }]}>
      <Animated.View style={{ position: 'absolute', left: (width - size) / 2, top: (height - size) / 2, width: size, height: size, transform: [{ rotate: angle }] }}>
        {(!uri || frame) && (
          // Soft colours look the same drawn small and made larger, for a fraction of the work and memory.
          <Svg width={small} height={small} viewBox="0 0 100 100" style={{ position: 'absolute', left: (size - small) / 2, top: (size - small) / 2, transform: [{ scale: size / small }] }}>
            <Defs>{spots.map(([colour], i) => <RadialGradient key={i} id={`${id}${i}`}><Stop offset="0" stopColor={colour} stopOpacity="1" /><Stop offset="1" stopColor={colour} stopOpacity="0" /></RadialGradient>)}</Defs>
            <Rect width="100" height="100" fill={mood[0]} opacity={0.35} />
            {spots.map(([, x, y, r], i) => <Circle key={i} cx={x * 100} cy={y * 100} r={r * 100} fill={`url(#${id}${i})`} />)}
          </Svg>
        )}
        {!!uri && <Picture accessible={false} source={{ uri }} style={[StyleSheet.absoluteFill, frame && { opacity: 0.75 }]} contentFit="cover" blurRadius={70} transition={500} />}
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(12,12,16,0.42)' }]} />
    </View>
  );
});

// ---- the sound around it ----

// Every quarter of the way around moves alike, so its lines share their values with those of the others.
const BARS = 72, VALUES = BARS / 4;

/** Android draws them itself, which costs far less for something that moves all the time. */
const NativeWaves = media ? requireNativeView<ViewProps & { edge: number[]; cover: number; colour: unknown; on: boolean; calm: boolean }>('LumenMedia') : null;
const Lines = memo(function Lines({ shape, size, reach, colour, on, levels }: { shape: Shape; size: number; reach: number; colour: string; on: boolean; levels?: () => number[] }) {
  const room = size + reach * 2, edge = useMemo(() => coverEdge(shape, 72).flatMap(({ x, y, angle }, i) => [x, y, Math.sin(angle), -Math.cos(angle), i / 72]), [shape]);
  return NativeWaves
    ? <NativeWaves pointerEvents="none" style={{ position: 'absolute', left: -reach, top: -reach, width: room, height: room }} edge={edge} cover={size / room} colour={processColor(colour)} on={on} calm={!levels} />
    : <Waves shape={shape} size={size} reach={reach} colour={colour} on={on} levels={levels} />;
});

const Waves = memo(function Waves({ shape, size, reach, colour, on, levels }: { shape: Shape; size: number; reach: number; colour: string; on: boolean; levels?: () => number[] }) {
  const values = useRef(Array.from({ length: VALUES }, () => new Animated.Value(0))).current;
  const heard = useRef(levels);
  heard.current = levels;
  useEffect(() => {
    if (!on) return;
    const began = Date.now();
    const tick = () => {
      const t = Date.now() / 1000, bands = heard.current?.() ?? calmLevels(t);
      Animated.parallel(values.map((value, i) => {
        return Animated.timing(value, { toValue: Date.now() - began < (i / VALUES) * waveSweep * 1000 ? 0 : waveHeight(bands, i / BARS, t), duration: 130, easing: Easing.linear, useNativeDriver: true });
      })).start();
    };
    tick();
    const timer = setInterval(tick, 120);
    return () => { clearInterval(timer); Animated.parallel(values.map((value, i) => Animated.timing(value, { toValue: 0, delay: (i / VALUES) * waveSweep * 500, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true }))).start(); };
  }, [on, values]);
  const bars = useMemo(() => coverEdge(shape, BARS).map(({ x, y, angle }, i) => {
    const value = values[i % VALUES], width = Math.max(2.5, size * 0.011);
    return (
      <Animated.View key={i} style={{ position: 'absolute', left: size / 2 + x * size - width / 2, top: size / 2 + y * size - reach, width, height: reach * 2, borderRadius: width, backgroundColor: colour,
        opacity: value.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0, 0.6, 0.95] }), transform: [{ rotate: `${angle}rad` }, { scaleY: value.interpolate({ inputRange: [0, 1], outputRange: [0.02, 1] }) }] }} />
    );
  }), [shape, size, reach, colour, values]);
  return <View testID="waves" pointerEvents="none" style={{ position: 'absolute', width: size, height: size }}>{bars}</View>;
});

/**
 * What makes any picture look like a cover. A frame of a video may be dark, dull or have black bars, so it is also
 * tinted in the colours of the song and softened towards the edge.
 */
const Finish = ({ frame, mood, id }: { frame?: boolean; mood: [string, string, string]; id: string }) => (
  <>
    <Defs>
      <LinearGradient id={`${id}t`} x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor={mood[1]} stopOpacity={0.34} /><Stop offset="0.5" stopColor={mood[0]} stopOpacity={0.04} /><Stop offset="1" stopColor={mood[2]} stopOpacity={0.4} /></LinearGradient>
      <RadialGradient id={`${id}v`} cx="50" cy="50" r="54" gradientUnits="userSpaceOnUse"><Stop offset="0.45" stopColor="#000" stopOpacity={0} /><Stop offset="1" stopColor="#000" stopOpacity={0.34} /></RadialGradient>
      <LinearGradient id={`${id}s`} x1="0" y1="0" x2="0.7" y2="1"><Stop offset="0" stopColor="#fff" stopOpacity={0.26} /><Stop offset="0.42" stopColor="#fff" stopOpacity={0.05} /><Stop offset="0.6" stopColor="#fff" stopOpacity={0} /></LinearGradient>
    </Defs>
    {frame && <Rect width="100" height="100" fill="#fff" opacity={0.1} />}
    {frame && <Rect width="100" height="100" fill={`url(#${id}t)`} />}
    {frame && <Rect width="100" height="100" fill={`url(#${id}v)`} />}
    <Rect width="100" height="100" fill={`url(#${id}s)`} />
  </>
);

/** The cover as a record, a rounded square or a flower, with the sound around it. */
export function Cover({ uri, frame, size: room, shape, playing, moving, waves, levels, mood, colour }: {
  uri?: string; /** The picture is a moment of a video, not a cover made for it. */ frame?: boolean; size: number; shape: Shape; playing: boolean; /** Whether anything may move at all. */ moving: boolean; waves: boolean; levels?: () => number[]; mood: [string, string, string]; colour: string;
}) {
  const reach = room * 0.085, size = room - reach * 2, turns = shape !== 'square', angle = useTurn(turns && playing && moving, shape === 'disc' ? 9 : 18), step = useStep(playing, moving), id = useId().replace(/\W/g, '');
  const note = (part: number, tint = 'rgba(255,255,255,0.85)'): ReactNode => <Svg width={size * part} height={size * part} viewBox="0 0 24 24"><Path d={icons.audio} fill={tint} /></Svg>;
  const inner = size * 0.6;
  // Closer in, which leaves the black bars of films outside.
  const picture = <Picture accessible={false} source={{ uri }} style={[StyleSheet.absoluteFill, frame && { transform: [{ scale: 1.35 }] }]} contentFit="cover" transition={250} />;
  const finish = <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 100 100"><Finish frame={frame} mood={mood} id={id} /></Svg>;
  return (
    <Animated.View style={{ width: room, height: room, alignItems: 'center', justifyContent: 'center', transform: [{ scale: step }] }}>
      <Animated.View testID={`cover-${shape}`} style={[{ width: size, height: size }, turns && { transform: [{ rotate: angle }] }]}>
        {waves && <Lines shape={shape} size={size} reach={reach} colour={colour} on={playing && moving} levels={levels} />}
        {shape === 'square' && (
          <View style={[s.middle, { width: size, height: size, borderRadius: size * coverCorner, overflow: 'hidden', backgroundColor: mood[0] }]}>
            {uri ? <>{picture}{finish}<View style={[StyleSheet.absoluteFill, { borderRadius: size * coverCorner, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)' }]} /></> : note(0.34)}
          </View>
        )}
        {shape === 'disc' && (
          <View style={[s.middle, { width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: '#111114' }]}>
            {[0.96, 0.9, 0.84, 0.78, 0.72].map((k) => <View key={k} style={{ position: 'absolute', width: size * k, height: size * k, borderRadius: size, borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)' }} />)}
            {/* Light on the grooves, so that one can see it turn. */}
            <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100"><Path d="M50 50 38 0H62zM50 50 62 100H38z" fill="#fff" opacity={0.07} /></Svg>
            {/* The paper rim of the label. */}
            <View style={{ position: 'absolute', width: inner + size * 0.05, height: inner + size * 0.05, borderRadius: size, backgroundColor: '#f1e9dc' }} />
            <View style={[s.middle, { width: inner, height: inner, borderRadius: inner / 2, overflow: 'hidden', backgroundColor: mood[1] }]}>
              {uri ? <>{picture}{finish}</> : <View style={{ marginBottom: inner * 0.5 }}>{note(0.13)}</View>}
            </View>
            <View style={{ position: 'absolute', width: size * 0.09, height: size * 0.09, borderRadius: size, backgroundColor: '#111114', borderWidth: 2.5, borderColor: '#f1e9dc' }} />
          </View>
        )}
        {shape === 'flower' && (
          <Svg width={size} height={size} viewBox="0 0 100 100">
            <Defs>
              <ClipPath id={`${id}f`}><Path d={flowerPath} /></ClipPath>
              <RadialGradient id={`${id}g`} cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse"><Stop offset="0.1" stopColor={mood[1]} /><Stop offset="1" stopColor={mood[0]} /></RadialGradient>
            </Defs>
            <Path d={flowerPath} fill={`url(#${id}g)`} />
            {uri ? <G clipPath={`url(#${id}f)`}><SvgImage href={{ uri }} x={frame ? -17.5 : 0} y={frame ? -17.5 : 0} width={frame ? 135 : 100} height={frame ? 135 : 100} preserveAspectRatio="xMidYMid slice" /><Finish frame={frame} mood={mood} id={id} /><Path d={flowerPath} fill="none" stroke="#fff" strokeOpacity={0.45} strokeWidth={0.9} /></G> : (
              <>
                <G transform="translate(14 14) scale(0.72) rotate(22.500 50 50)"><Path d={flowerPath} fill="#fff" opacity={0.1} /></G>
                <G transform="translate(34 34) scale(1.333)"><Path d={icons.audio} fill="#fff" opacity={0.88} /></G>
              </>
            )}
          </Svg>
        )}
      </Animated.View>
    </Animated.View>
  );
}
const s = StyleSheet.create({ middle: { alignItems: 'center', justifyContent: 'center' } });
