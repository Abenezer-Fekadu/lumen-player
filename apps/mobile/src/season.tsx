import AsyncStorage from '@react-native-async-storage/async-storage';
import { useStillness } from '@lumen-player/react-native';
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, AppState, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { isFestive } from './model';
import { c, useLook } from './theme';

/** Snow and lights around Christmas: by the calendar, or as the viewer chooses. */
export const festiveChoices = { auto: 'In season', on: 'Always', off: 'Never' } as const;
export type Festive = keyof typeof festiveChoices;
const KEY = 'lumen:festive';
const Context = createContext<{ choice: Festive; on: boolean; set: (v: Festive) => void }>({ choice: 'auto', on: false, set: () => {} });
export const useFestive = () => useContext(Context);
export function FestiveProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState<Festive>('auto');
  useEffect(() => { AsyncStorage.getItem(KEY).then((v) => { if (v && v in festiveChoices) setChoice(v as Festive); }).catch(() => {}); }, []);
  const value = useMemo(() => ({ choice, on: choice === 'on' || (choice === 'auto' && isFestive(new Date())), set: (v: Festive) => { setChoice(v); void AsyncStorage.setItem(KEY, v).catch(() => {}); } }), [choice]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** It snows for a while whenever the viewer arrives somewhere, and then stops, which spares the battery. */
const WHILE = 45_000;
const flakes = Array.from({ length: 34 }, (_, i) => {
  const r = (n: number) => { const x = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return x - Math.floor(x); };
  const near = r(1);
  return { x: r(2), start: r(3), size: 3 + near * 6, seconds: 15 - near * 7, sway: 10 + r(4) * 22, opacity: 0.35 + near * 0.5, star: i % 5 === 0 };
});
const Flake = memo(function Flake({ x, start, size, seconds, sway, opacity, star, height, colour }: (typeof flakes)[number] & { height: number; colour: string }) {
  const fall = useRef(new Animated.Value(start)).current;
  useEffect(() => {
    // The first way down is shorter: the sky is not empty when the snow begins.
    const run = Animated.sequence([
      Animated.timing(fall, { toValue: 1, duration: seconds * 1000 * (1 - start), easing: Easing.linear, useNativeDriver: true }),
      Animated.loop(Animated.sequence([Animated.timing(fall, { toValue: 0, duration: 0, useNativeDriver: true }), Animated.timing(fall, { toValue: 1, duration: seconds * 1000, easing: Easing.linear, useNativeDriver: true })])),
    ]);
    run.start();
    return () => run.stop();
  }, [fall, seconds, start]);
  const at = { left: `${x * 100}%` as const, opacity, transform: [
    { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [-24, height + 24] }) },
    { translateX: fall.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, sway, 0, -sway, 0] }) },
    { rotate: fall.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '300deg'] }) },
  ] };
  if (star) return <Animated.View style={[s.flake, at]}><Svg width={size * 2.2} height={size * 2.2} viewBox="0 0 24 24"><Path d="M12 2v20M3.300 7l17.400 10M20.700 7 3.300 17M9.500 3.500 12 6l2.500-2.500M9.500 20.500 12 18l2.500 2.500M4 10.500 7.300 9.600 6.400 6.200M20 13.500l-3.300.9.900 3.400M20 10.500l-3.300-.9.900-3.400M4 13.500l3.300.9-.9 3.400" stroke={colour} strokeWidth={1.6} strokeLinecap="round" fill="none" /></Svg></Animated.View>;
  return <Animated.View style={[s.flake, at, { width: size, height: size, borderRadius: size, backgroundColor: colour }]} />;
});

const bulbs = ['#ff5d5d', '#ffd166', '#5de08a', '#6fc3ff', '#ff93e0'];
/** A string of lights below the top edge of the screen. */
function Lights({ shining }: { shining: boolean }) {
  const { width } = useWindowDimensions(), pad = useSafeAreaInsets(), glow = useRef([0, 1].map(() => new Animated.Value(1))).current;
  useEffect(() => {
    if (!shining) { glow.forEach((g) => g.setValue(1)); return; }
    const dim = (g: Animated.Value, to: number) => Animated.timing(g, { toValue: to, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const run = Animated.loop(Animated.sequence([Animated.parallel([dim(glow[0], 0.35), dim(glow[1], 1)]), Animated.parallel([dim(glow[0], 1), dim(glow[1], 0.35)])]));
    run.start();
    return () => run.stop();
  }, [shining, glow]);
  const bows = Math.max(3, Math.round(width / 110)), step = width / bows, sag = 13;
  const wire = `M0 1${Array.from({ length: bows }, (_, i) => `Q${(i + 0.5) * step} ${sag * 2} ${(i + 1) * step} 1`).join('')}`;
  const all = Array.from({ length: bows * 3 }, (_, i) => { const t = ((i % 3) + 0.5) / 3; return { x: (Math.floor(i / 3) + t) * step, y: 1 + 2 * t * (1 - t) * (sag * 2 - 1), colour: bulbs[i % bulbs.length] }; });
  const set = (odd: number) => (
    <Animated.View key={odd} style={[StyleSheet.absoluteFill, { opacity: glow[odd] }]}>
      <Svg width={width} height={34}>{all.filter((_, i) => i % 2 === odd).flatMap(({ x, y, colour }, i) => [<Circle key={`g${i}`} cx={x} cy={y + 6} r={9} fill={colour} opacity={0.2} />, <Path key={i} d={`M${x} ${y}c5 5 4 11 0 12c-4-1-5-7 0-12z`} fill={colour} />])}</Svg>
    </Animated.View>
  );
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: Math.max(0, pad.top - 8), height: 34 }}>
      <Svg width={width} height={34} style={StyleSheet.absoluteFill}><Path d={wire} stroke={c.light ? '#3c5a48' : '#4f7a61'} strokeWidth={1.6} fill="none" /></Svg>
      {[0, 1].map(set)}
    </View>
  );
}

/** Snow that has settled on the edge of what lies below. */
export function SnowCap() {
  const { on } = useFestive(), { width } = useWindowDimensions();
  useLook();
  if (!on) return null;
  const n = Math.ceil(width / 46), top = (i: number) => 5 - 3.5 * Math.abs(Math.sin(i * 1.9 + 0.6)), low = (i: number) => 11 + 5 * Math.abs(Math.sin(i * 2.7));
  const over = Array.from({ length: n }, (_, i) => `Q${(i + 0.5) * 46} ${top(i)} ${(i + 1) * 46} 6`).join(''), under = Array.from({ length: n }, (_, k) => { const i = n - 1 - k; return `Q${(i + 0.5) * 46} ${low(i)} ${i * 46} 11`; }).join('');
  return <Svg testID="snow-cap" pointerEvents="none" width={width} height={16} style={{ position: 'absolute', left: 0, top: -7 }}><Path d={`M0 6${over}V11${under}z`} fill={c.light ? '#ffffff' : '#eef5ff'} stroke={c.light ? '#c9d8ea' : 'none'} strokeWidth={1} opacity={0.94} /></Svg>;
}

/** Laid over the lists of the app, never over a video. `place` tells where the viewer is. */
export function Season({ place }: { place: string }) {
  const { on } = useFestive(), still = useStillness(), { height } = useWindowDimensions(), [falling, setFalling] = useState(true), fade = useRef(new Animated.Value(1)).current;
  useLook();
  useEffect(() => {
    if (!on || still) return;
    let end: ReturnType<typeof setTimeout>, stop: Animated.CompositeAnimation | undefined;
    const begin = () => {
      clearTimeout(end);
      stop?.stop();
      setFalling(true);
      Animated.timing(fade, { toValue: 1, duration: 600, useNativeDriver: true }).start();
      end = setTimeout(() => { stop = Animated.timing(fade, { toValue: 0, duration: 4000, useNativeDriver: true }); stop.start(({ finished }) => { if (finished) setFalling(false); }); }, WHILE);
    };
    begin();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') begin(); else { clearTimeout(end); setFalling(false); } });
    return () => { clearTimeout(end); stop?.stop(); sub.remove(); };
  }, [on, still, place, fade]);
  if (!on) return null;
  const snows = falling && !still;
  return (
    <View testID="season" pointerEvents="none" importantForAccessibility="no-hide-descendants" aria-hidden style={StyleSheet.absoluteFill}>
      {snows && <Animated.View style={[StyleSheet.absoluteFill, { opacity: fade }]}>{flakes.map((f, i) => <Flake key={i} {...f} height={height} colour={c.light ? '#9db9dc' : '#ffffff'} />)}</Animated.View>}
      <Lights shining={snows} />
    </View>
  );
}
const s = StyleSheet.create({ flake: { position: 'absolute', top: 0 } });
