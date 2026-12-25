import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { FlashList, type FlashListProps } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { icons as playerIcons, Still, type HistoryEntry } from '@lumen-player/react-native';
import { SnowCap } from './season';
import { c, themed, tint } from './theme';


export { c };

const icons = {
  ...playerIcons,
  globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.900 6h-2.700a14 14 0 0 0-1.300-3.400A8 8 0 0 1 18.900 8zM12 4c.7 1 1.400 2.300 1.900 4h-3.800c.5-1.700 1.200-3 1.900-4zM4.300 14a8 8 0 0 1 0-4h3.200a17 17 0 0 0 0 4zm.8 2h2.700c.3 1.200.7 2.400 1.300 3.400A8 8 0 0 1 5.100 16zm2.700-8H5.100a8 8 0 0 1 4-3.400A14 14 0 0 0 7.800 8zM12 20c-.7-1-1.400-2.300-1.900-4h3.800c-.5 1.700-1.200 3-1.900 4zm2.400-6H9.600a15 15 0 0 1 0-4h4.800a15 15 0 0 1 0 4zm.5 5.400c.6-1 1-2.200 1.300-3.400h2.700a8 8 0 0 1-4 3.400zm1.600-5.400a17 17 0 0 0 0-4h3.200a8 8 0 0 1 0 4z',
  github: 'M12 2a10 10 0 0 0-3.160 19.490c.5.09.680-.220.680-.480v-1.700c-2.780.6-3.370-1.340-3.370-1.340-.450-1.160-1.110-1.470-1.110-1.470-.910-.620.070-.610.070-.610 1 .070 1.530 1.030 1.530 1.030.890 1.530 2.340 1.090 2.910.830.090-.650.350-1.090.630-1.340-2.220-.250-4.550-1.110-4.550-4.940 0-1.090.390-1.980 1.030-2.680-.1-.250-.450-1.270.1-2.640 0 0 .840-.270 2.750 1.020a9.600 9.600 0 0 1 5 0c1.910-1.290 2.750-1.020 2.750-1.020.550 1.370.2 2.390.1 2.640.640.7 1.030 1.590 1.030 2.680 0 3.840-2.340 4.690-4.570 4.930.360.310.680.920.680 1.850V21c0 .270.180.580.690.480A10 10 0 0 0 12 2z',
  bug: 'M12 3a4 4 0 0 0-3.900 3.100A6 6 0 0 0 7.300 7L5.700 5.400a1 1 0 0 0-1.400 1.400l2 2A7 7 0 0 0 6 11H4a1 1 0 0 0 0 2h2a7 7 0 0 0 .3 2.200l-2 2a1 1 0 0 0 1.400 1.400l1.600-1.600a6 6 0 0 0 9.400 0l1.600 1.600a1 1 0 0 0 1.400-1.400l-2-2A7 7 0 0 0 18 13h2a1 1 0 1 0 0-2h-2a7 7 0 0 0-.3-2.200l2-2a1 1 0 0 0-1.400-1.400L16.700 7a6 6 0 0 0-.8-.9A4 4 0 0 0 12 3zm-1 7a1 1 0 1 1 2 0v5a1 1 0 1 1-2 0z',
  layers: 'M11.100 2.700a2 2 0 0 1 1.800 0l7.900 4.100a1 1 0 0 1 0 1.800l-7.900 4.100a2 2 0 0 1-1.800 0L3.200 8.600a1 1 0 0 1 0-1.800zM3.600 11.100a1 1 0 0 1 1.300-.4l7.100 3.700 7.100-3.700a1 1 0 0 1 .9 1.800l-7.100 3.700a2 2 0 0 1-1.800 0L4 12.500a1 1 0 0 1-.4-1.400zm0 4.300a1 1 0 0 1 1.300-.4l7.100 3.700 7.100-3.700a1 1 0 0 1 .9 1.800l-7.100 3.700a2 2 0 0 1-1.800 0L4 16.800a1 1 0 0 1-.4-1.400z',
  out: 'M9 6a1 1 0 0 0 0 2h5.600l-8.300 8.300a1 1 0 0 0 1.400 1.400L16 9.400V15a1 1 0 1 0 2 0V7a1 1 0 0 0-1-1z',
  trash: 'M9 2.5a1 1 0 0 0-1 1V5H4a1 1 0 0 0 0 2h.6l.9 12.200A3 3 0 0 0 8.500 22h7a3 3 0 0 0 3-2.800L19.400 7H20a1 1 0 1 0 0-2h-4V3.500a1 1 0 0 0-1-1zm1 2.500v-.5h4V5zM6.600 7h10.800l-.9 12.100a1 1 0 0 1-1 .9h-7a1 1 0 0 1-1-.9zM10 9.500a1 1 0 0 0-1 1v6a1 1 0 1 0 2 0v-6a1 1 0 0 0-1-1zm4 0a1 1 0 0 0-1 1v6a1 1 0 1 0 2 0v-6a1 1 0 0 0-1-1z',
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm0 2.500a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600zm0 4a1 1 0 0 0-1 1V16a1 1 0 1 0 2 0v-4.500a1 1 0 0 0-1-1z',
  up: 'M12.700 6.300a1 1 0 0 0-1.400 0l-6 6a1 1 0 0 0 1.400 1.400L12 8.400l5.300 5.300a1 1 0 0 0 1.400-1.400z',
  down: 'M12.700 17.700a1 1 0 0 1-1.400 0l-6-6a1 1 0 0 1 1.400-1.400l5.300 5.300 5.300-5.300a1 1 0 0 1 1.400 1.400z',
  edit: 'M4 20a1 1 0 0 0 1 1h3.200a2 2 0 0 0 1.400-.6L20.300 9.700a2.400 2.400 0 0 0 0-3.400l-2.600-2.600a2.400 2.400 0 0 0-3.400 0L3.600 14.400A2 2 0 0 0 3 15.800V20zm11-13.600 2.600 2.600-9.600 9.600H5v-2.600z',
  calendar: 'M8 2a1 1 0 0 0-1 1v1H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3h-1V3a1 1 0 1 0-2 0v1H9V3a1 1 0 0 0-1-1zM5 10h14v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z',
  disk: 'M6 3a2 2 0 0 0-1.900 1.400L2.200 11A5 5 0 0 0 2 12.500V17a4 4 0 0 0 4 4h12a4 4 0 0 0 4-4v-4.500a5 5 0 0 0-.2-1.500l-1.900-6.600A2 2 0 0 0 18 3zm0 2h12l1.700 6H4.300zM4 13h16v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm13 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  frame: 'M5 3a2 2 0 0 0-2 2v3a1 1 0 0 0 2 0V5h3a1 1 0 0 0 0-2zm11 0a1 1 0 1 0 0 2h3v3a1 1 0 1 0 2 0V5a2 2 0 0 0-2-2zM4 15a1 1 0 0 0-1 1v3a2 2 0 0 0 2 2h3a1 1 0 1 0 0-2H5v-3a1 1 0 0 0-1-1zm16 0a1 1 0 0 0-1 1v3h-3a1 1 0 1 0 0 2h3a2 2 0 0 0 2-2v-3a1 1 0 0 0-1-1z',
  more: 'M12 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
} as const;
export type Icon = keyof typeof icons;

export const Glyph = ({ name, color = c.dim, size = 24 }: { name: Icon; color?: string; size?: number }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={icons[name]} fill={color} /></Svg>
);

const drawn = new Map<Icon, string>();
/**
 * An icon for the rows of long lists. A vector is painted anew for every row, on the thread that scrolls;
 * this is one picture, made once in the background and coloured by the phone.
 */
const RowGlyph = ({ name, color = c.dim, size = 24 }: { name: Icon; color?: string; size?: number }) => {
  if (Platform.OS === 'web') return <Glyph name={name} color={color} size={size} />;
  let uri = drawn.get(name);
  // Black here, as only the shape counts.
  if (!uri) drawn.set(name, uri = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"><path d="${icons[name]}"/></svg>`)}`);
  return <Image source={{ uri, width: 24, height: 24 }} tintColor={color} style={{ width: size, height: size }} contentFit="contain" cachePolicy="memory" accessible={false} />;
};
/** The buttons at the top of a screen: larger, in two tones, on a soft patch. */
export const TopButton = ({ icon, label, on, dot, onPress }: { /** Something waits behind it. */ dot?: boolean; icon: 'search' | 'filter' | 'settings'; label: string; /** Something is chosen behind it. */ on?: boolean; onPress: () => void }) => {
  const line = { stroke: on ? c.accent : c.ink, strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const, soft = tint(c.accent, 0.28);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={4} onPress={onPress} style={({ pressed }) => [ui.top, on && { backgroundColor: tint(c.accent, 0.16) }, pressed && { opacity: 0.55, transform: [{ scale: 0.94 }] }]}>
      <Svg width={27} height={27} viewBox="0 0 28 28">
        {icon === 'search' && <><Circle cx={12} cy={12} r={8} {...line} fill={soft} /><Path d="M18.200 18.200 24 24" {...line} strokeWidth={3} /><Path d="M8.200 11.500a4 4 0 0 1 3.300-3.300" {...line} stroke={c.accent} strokeWidth={2} /></>}
        {icon === 'filter' && <><Path d="M4 8h9M21 8h3M4 20h3M15 20h9" {...line} /><Circle cx={17} cy={8} r={3.600} {...line} stroke={c.accent} fill={soft} /><Circle cx={11} cy={20} r={3.600} {...line} stroke={c.accent} fill={soft} /></>}
        {icon === 'settings' && <><Path d="M11.900 3.500h4.200l.8 3.100 2.200 1.300 3.100-.9 2.100 3.600-2.300 2.200v2.500l2.300 2.200-2.100 3.600-3.100-.9-2.200 1.300-.8 3.100h-4.200l-.8-3.100-2.200-1.300-3.100.9-2.100-3.600L6 15.300v-2.500l-2.300-2.200L5.800 7l3.100.9 2.200-1.300z" {...line} /><Circle cx={14} cy={14} r={3.500} {...line} stroke={c.accent} fill={soft} /></>}
      </Svg>
      {dot && <View style={{ position: 'absolute', top: 7, right: 7, width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderColor: c.panel, backgroundColor: c.accent }} />}
    </Pressable>
  );
};
// The web needs more than no opacity, to keep the keyboard out.
const away = [StyleSheet.absoluteFill, { opacity: 0 }, Platform.OS === 'web' && { visibility: 'hidden' } as object];
/** Hides a screen and keeps its size: a list that shrinks to nothing has to measure all its rows again. */
export const Screen = ({ shown, children }: { shown: boolean; children: ReactNode }) => (
  <View style={shown ? { flex: 1 } : away} pointerEvents={shown ? 'auto' : 'none'} aria-hidden={!shown} accessibilityElementsHidden={!shown} importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}>{children}</View>
);
/**
 * A long list that reuses its rows. Making the views of a row is the slow part of scrolling, so rows that leave
 * the screen are filled with the next video. What a row remembers has to belong to its video, not to the row.
 */
export function LongList<T>(props: FlashListProps<T>) {
  return <View style={ui.wide}><FlashList keyboardShouldPersistTaps="handled" contentContainerStyle={ui.flow} maintainVisibleContentPosition={{ disabled: true }} {...props} /></View>;
}
export const TextButton = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" hitSlop={12} onPress={onPress}><Text style={{ color: c.dim, fontSize: 15 }}>{label}</Text></Pressable>
);
export const IconButton = ({ icon, label, onPress, size = 22, color }: { icon: Icon; label: string; onPress: () => void; size?: number; color?: string }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [ui.icon, pressed && { opacity: 0.5 }]}><Glyph name={icon} size={size} color={color} /></Pressable>
);
export const Primary = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [ui.primary, pressed && { opacity: 0.8 }]}><Text style={ui.primaryText}>{label}</Text></Pressable>
);

export const Chip = ({ icon, label, main, snug, onPress }: { icon: Icon; label: string; main?: boolean; /** As wide as its words, instead of sharing the row. */ snug?: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [ui.chip, snug ? { minHeight: 42, paddingHorizontal: 14 } : { flex: 1 }, main && { backgroundColor: c.accent }, pressed && { opacity: 0.7 }]}>
    <Glyph name={icon} size={18} color={main ? c.onAccent : c.ink} /><Text style={{ color: main ? c.onAccent : c.ink, fontSize: 15, fontWeight: '600' }}>{label}</Text>
  </Pressable>
);

/** `value` is null while the search field is closed. */
export interface BarSearch { value: string | null; set: (v: string | null) => void }
/** Nothing is remembered at the moment. */
export const Incognito = createContext(false);
/** Every top bar can lead to the settings. */
export const OpenSettings = createContext<() => void>(() => {});
/** A new version waits there. */
export const Waiting = createContext(false);

/** The top of every screen: its name, then search, filter and settings. */
export function Bar({ title, onBack, search, filter, children }: {
  title: string; onBack?: () => void; search?: BarSearch; filter?: { on: boolean; open: () => void } | null; children?: ReactNode;
}) {
  const settings = useContext(OpenSettings), waiting = useContext(Waiting), hidden = useContext(Incognito), typing = !!search && search.value !== null;
  return (
    <View style={ui.bar}>
      {onBack && !typing && <View style={{ marginLeft: -12 }}><IconButton icon="chevronLeft" label="Back" color={c.ink} size={26} onPress={onBack} /></View>}
      {typing ? (
        <View style={ui.search}>
          <Glyph name="search" size={18} />
          <TextInput autoFocus value={search.value!} onChangeText={search.set} placeholder={`Search ${title.toLowerCase()}`} placeholderTextColor={c.dim} accessibilityLabel="Search" autoCorrect={false} returnKeyType="search" style={ui.searchInput} />
          <IconButton icon="close" label="Close search" size={16} onPress={() => search.set(null)} />
        </View>
      ) : <Text numberOfLines={1} accessibilityRole="header" style={ui.barTitle}>{title}</Text>}
      {!typing && hidden && <View accessible accessibilityLabel="Incognito is on" style={ui.hidden}><Glyph name="incognito" size={18} color={c.accent} /></View>}
      {!typing && children}
      <View style={{ flexDirection: 'row', gap: 8, marginRight: -4 }}>
        {search && !typing && <TopButton icon="search" label="Search" onPress={() => search.set('')} />}
        {filter && <TopButton icon="filter" label={filter.on ? 'View and filter, filter is on' : 'View and filter'} on={filter.on} onPress={filter.open} />}
        {!typing && <TopButton icon="settings" label={waiting ? 'Settings, a new version is available' : 'Settings'} dot={waiting} onPress={settings} />}
      </View>
    </View>
  );
}
export const Heading = ({ title, children }: { title: string; children?: ReactNode }) => (
  <View style={ui.heading}><Text accessibilityRole="header" style={ui.headingText}>{title}</Text>{children}</View>
);
/** One fact about a video. Facts keep to their own line and column, so that they can be compared from row to row. */
export interface Tag { text: string; kind: 'strong' | 'second' | 'outline' | 'plain'; icon?: Icon; line: 1 | 2 | 3; /** Room kept free, so that what follows lines up. */ column?: number }
const Tags = ({ tags, large }: { tags: Tag[]; large?: boolean }) => {
  const lines = ([1, 2, 3] as const).map((n) => tags.filter((t) => t.line === n)).filter((l) => l.length);
  return (
    <View style={[ui.tags, large && { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 }]}>{lines.map((line, n) => (
      <View key={n} style={[ui.tagLine, line[0].kind === 'plain' && { gap: 9 }]}>{line.map(({ text, kind, icon, column }, at) => {
        const color = kind === 'strong' ? c.accent : kind === 'second' ? c.second : kind === 'outline' ? c.ink : c.dim;
        if (kind === 'plain') return <View key={at} style={[ui.fact, !large && { minWidth: column }]}>{icon && <RowGlyph name={icon} size={13} />}<Text numberOfLines={1} style={ui.factText}>{text}</Text></View>;
        return (
          <View key={at} style={[ui.tag, !large && { minWidth: column }, kind === 'outline' ? { borderColor: c.line } : { backgroundColor: tint(color, 0.15), borderColor: tint(color, 0.28) }]}>
            <Text numberOfLines={1} style={[ui.tagText, { color }]}>{text}</Text>
          </View>
        );
      })}</View>
    ))}</View>
  );
};

export function Row({ icon, thumb, title, detail, tags, note, badge, large, entry, onPress, action, checked }: {
  icon: Icon; thumb?: string; title: string; detail?: string; tags?: Tag[]; note?: string; badge?: string; large?: boolean; entry?: HistoryEntry; onPress: () => void;
  action?: { icon: Icon; label: string; run: () => void }; checked?: boolean;
}) {
  const picture = thumb !== undefined;
  return (
    <View style={[ui.row, large && { alignItems: 'flex-end' }]}>
      <Pressable accessibilityRole={checked === undefined ? 'button' : 'checkbox'} accessibilityState={{ checked }} onPress={onPress} onLongPress={action?.icon === 'more' ? action.run : undefined} style={({ pressed }) => [ui.press, large && ui.card, pressed && { opacity: 0.6 }]}>
        <View style={picture ? [ui.thumb, large && ui.big] : ui.lead}>
          <RowGlyph name={icon} color={picture ? c.dim : c.accent} size={picture ? 24 : 22} />
          {picture && !!thumb && <Still uri={thumb} style={StyleSheet.absoluteFill} />}
          {!!badge && <Text style={ui.badge}>{badge}</Text>}
          {picture && entry && <View style={ui.track}><View style={[ui.fill, { width: percent(entry) }]} /></View>}
        </View>
        <View style={large ? { gap: 3, minHeight: 48 } : { flex: 1, gap: 3 }}>
          <Text numberOfLines={2} style={ui.title}>{title}</Text>
          {!!detail && <Text numberOfLines={2} style={ui.detail}>{detail}</Text>}
          {!!tags?.length && <Tags tags={tags} large={large} />}
          {!!note && <Text numberOfLines={1} style={[ui.detail, { color: c.accent }]}>{note}</Text>}
          {!picture && entry && <View style={[ui.track, { position: 'relative', borderRadius: 3, marginTop: 3 }]}><View style={[ui.fill, { width: percent(entry) }]} /></View>}
        </View>
      </Pressable>
      {checked !== undefined && <View style={ui.icon}><View style={[ui.box, checked && { backgroundColor: c.accent, borderColor: c.accent }]}>{checked && <Glyph name="check" size={16} color={c.onAccent} />}</View></View>}
      {action && <IconButton icon={action.icon} label={action.label} size={action.icon === 'close' ? 16 : 22} onPress={action.run} />}
    </View>
  );
}
const percent = (e: HistoryEntry) => `${e.finished ? 100 : Math.min(100, (e.time / Math.max(1, e.duration)) * 100)}%` as const;

// ---- questions ----
interface Question { title: string; message: string; action: string; icon: Icon; run: () => void; also?: { label: string; run: () => void } }
let put: ((q: Question | null) => void) | null = null;
/** Asks before something that cannot be undone, in the style of the app. */
export const confirm = (title: string, message: string, action: string, run: () => void, also?: Question['also'], icon: Icon = 'trash') => put?.({ title, message, action, icon, run, also });
/** Draws the question. Once, at the top of the app. */
export function Questions() {
  const [q, setQ] = useState<Question | null>(null);
  useEffect(() => { put = setQ; return () => { put = null; }; }, []);
  if (!q) return null;
  const close = () => setQ(null), calm = q.icon === 'lock';
  return (
    <Sheet title={q.title} onClose={close} lead={<Tile icon={q.icon} color={calm ? c.accent : c.bad} size={46} />}>
      <Text style={[ui.text, { paddingHorizontal: 14 }]}>{q.message}</Text>
      {q.also && <Pressable accessibilityRole="button" onPress={() => { close(); q.also!.run(); }} style={{ paddingHorizontal: 14, paddingTop: 8 }}><Text style={{ color: c.accent, fontSize: 15, fontWeight: '600' }}>{q.also.label}</Text></Pressable>}
      <View style={ui.askRow}>
        <Pressable accessibilityRole="button" onPress={close} style={({ pressed }) => [ui.askButton, { backgroundColor: c.raised }, pressed && { opacity: 0.7 }]}><Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>Cancel</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={() => { close(); q.run(); }} style={({ pressed }) => [ui.askButton, { backgroundColor: calm ? c.accent : c.bad }, pressed && { opacity: 0.7 }]}><Text style={{ color: calm ? c.onAccent : c.light ? '#fff' : '#1a0b0b', fontSize: 16, fontWeight: '700' }}>{q.action}</Text></Pressable>
      </View>
    </Sheet>
  );
}

/** A picture of the video a sheet is about. */
export const HeadThumb = ({ uri, icon }: { uri?: string; icon: Icon }) => (
  <View style={ui.headThumb}><Glyph name={icon} size={22} />{!!uri && <Still uri={uri} style={StyleSheet.absoluteFill} />}</View>
);

export function Sheet({ title, onClose, lead, about, foot, glow, onBack, children }: { title: string; /** A line under the title. */ about?: string; /** Stays in view below what scrolls. */ foot?: ReactNode; /** A light behind the title, for something special. */ glow?: boolean; onClose: () => void; /** Stands before the title. */ lead?: ReactNode; onBack?: () => void; children: ReactNode }) {
  const pad = useSafeAreaInsets(), up = useRef(new Animated.Value(0)).current, drag = useRef(new Animated.Value(0)).current;
  const close = useStable(onClose);
  useEffect(() => { Animated.spring(up, { toValue: 1, useNativeDriver: true, damping: 24, stiffness: 260, mass: 0.9 }).start(); }, [up]);
  // Pulled down by its handle, it closes.
  const [pan] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && g.dy > Math.abs(g.dx),
    onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_e, g) => { if (g.dy > 90 || g.vy > 0.8) close(); else Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start(); },
    onPanResponderTerminate: () => { Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start(); },
  }));
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onBack ?? onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={ui.dim} accessible={false} onPress={onClose} />
      <KeyboardAvoidingView behavior="padding" pointerEvents="box-none" style={{ flex: 1, justifyContent: 'flex-end', paddingHorizontal: 10 }}>
        <Animated.View style={[ui.sheet, { marginBottom: Math.max(pad.bottom, 10), transform: [{ translateY: Animated.add(drag, up.interpolate({ inputRange: [0, 1], outputRange: [260, 0] })) }] }]}>
          {glow && <View pointerEvents="none" style={ui.glow}><Svg width="100%" height="100%"><Defs><RadialGradient id="glow" cx="14%" cy="0%" rx="80%" ry="100%"><Stop offset="0" stopColor={c.accent} stopOpacity={0.3} /><Stop offset="1" stopColor={c.accent} stopOpacity={0} /></RadialGradient></Defs><Rect width="100%" height="100%" fill="url(#glow)" /></Svg></View>}
          <View {...pan.panHandlers}>
            <View style={ui.handle} />
            <View style={ui.sheetHead}>
              {onBack ? <View style={{ marginLeft: -12 }}><IconButton icon="chevronLeft" label="Back to the options" color={c.ink} onPress={onBack} /></View> : lead}
              <View style={{ flex: 1, gap: 1 }}><Text accessibilityRole="header" numberOfLines={3} style={ui.sheetTitle}>{title}</Text>{!!about && <Text style={ui.detail}>{about}</Text>}</View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={onClose} style={({ pressed }) => [ui.shut, pressed && { opacity: 0.6 }]}><Glyph name="close" size={14} color={c.ink} /></Pressable>
            </View>
          </View>
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 12, gap: 4 }}>{children}</ScrollView>
          {foot && <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20 }}>{foot}</View>}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export const Option = ({ label, icon, selected, danger, onPress }: { label: string; icon?: Icon; selected?: boolean; danger?: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole={selected === undefined ? 'button' : 'radio'} accessibilityState={{ checked: selected }} onPress={onPress} style={({ pressed }) => [ui.option, selected && { backgroundColor: tint(c.accent, 0.15) }, pressed && { backgroundColor: c.raised }]}>
    {icon && <Tile icon={icon} color={danger ? c.bad : undefined} />}
    <Text style={{ color: danger ? c.bad : c.ink, fontSize: 16, flex: 1, fontWeight: selected ? '600' : '400' }}>{label}</Text>
    {selected !== undefined && <View style={[ui.radio, selected && { backgroundColor: c.accent, borderColor: c.accent }]}>{selected && <Glyph name="check" color={c.onAccent} size={14} />}</View>}
  </Pressable>
);
/** An icon on a soft patch of its own colour. */
export const Tile = ({ icon, color = c.accent, size = 38 }: { icon: Icon; color?: string; size?: number }) => (
  <View style={{ width: size, height: size, borderRadius: size * 0.32, alignItems: 'center', justifyContent: 'center', backgroundColor: tint(color, 0.15) }}><Glyph name={icon} size={size * 0.53} color={color} /></View>
);
export const Toggle = ({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) => (
  <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on }} hitSlop={12} onPress={() => onChange(!on)}
    style={{ width: 50, height: 30, borderRadius: 15, padding: 4, alignItems: on ? 'flex-end' : 'flex-start', backgroundColor: on ? c.accent : c.line }}>
    <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: on ? c.onAccent : c.dim }} />
  </Pressable>
);
/** Settings and choices that belong together. */
export const Card = ({ title, children }: { title?: string; children: ReactNode }) => (
  <View style={{ paddingTop: 18 }}>{!!title && <Text accessibilityRole="header" style={ui.cardTitle}>{title}</Text>}<View style={ui.group2}>{children}</View></View>
);

/** One line of text and a button, for names. */
export function Ask({ label, button, value = '', quiet, busy, onSubmit }: { label: string; button: string; value?: string; /** Does not open the keyboard by itself. */ quiet?: boolean; /** It is being done. */ busy?: boolean; onSubmit: (text: string) => void }) {
  const [text, setText] = useState(value);
  const submit = () => { if (!text.trim()) return; if (quiet) Keyboard.dismiss(); onSubmit(text.trim()); };
  return (
    <View style={{ flexDirection: 'row', gap: 8, padding: 8 }}>
      <TextInput autoFocus={!quiet} selectTextOnFocus={quiet} value={text} onChangeText={setText} onSubmitEditing={submit} placeholder={label} placeholderTextColor={c.dim} accessibilityLabel={label} maxLength={120} returnKeyType={quiet ? 'search' : 'done'} style={ui.input} />
      <Pressable accessibilityRole="button" accessibilityLabel={button} accessibilityState={{ busy: !!busy }} onPress={submit} style={({ pressed }) => [ui.small, pressed && { opacity: 0.7 }]}>
        {/* The word keeps its room, so the button keeps its size. */}
        <Text style={[ui.primaryText, busy && { opacity: 0 }]}>{button}</Text>
        {busy && <ActivityIndicator size="small" color={c.onAccent} style={StyleSheet.absoluteFill} />}
      </Pressable>
    </View>
  );
}

const Pill = ({ label, on, many, wide, onPress }: { label: string; on: boolean; many?: boolean; wide: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole={many ? 'checkbox' : 'radio'} accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={onPress}
    style={({ pressed }) => [ui.pill, { width: wide ? '48.8%' : '32%' }, on && { backgroundColor: tint(c.accent, 0.16), borderColor: c.accent }, pressed && { opacity: 0.7 }]}>
    {many && <Glyph name={on ? 'check' : 'plus'} size={13} color={on ? c.accent : c.dim} />}
    <Text numberOfLines={2} style={{ color: on ? c.accent : c.ink, fontSize: 13.5, fontWeight: on ? '700' : '500', textAlign: 'center', flexShrink: 1 }}>{label}</Text>
  </Pressable>
);

/** Choices in even columns: three, or two when the words are long or one would be left over. */
export const Pills = <K extends string>({ options, keys = Object.keys(options) as K[], on, press, many }: { options: Record<K, string>; keys?: K[]; on: (k: K) => boolean; press: (k: K) => void; many?: boolean }) => {
  const wide = keys.length % 3 === 1 || keys.some((k) => options[k].length > 13);
  return <View style={ui.pills}>{keys.map((k) => <Pill key={k} label={options[k]} on={on(k)} many={many} wide={wide} onPress={() => press(k)} />)}</View>;
};

/** The main thing to do on a screen, always in reach of the thumb. */
export const Fab = ({ icon, label, onPress }: { icon: Icon; label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [ui.fab, pressed && { transform: [{ scale: 0.96 }] }]}>
    <Glyph name={icon} size={22} color={c.onAccent} /><Text style={ui.primaryText}>{label}</Text>
  </Pressable>
);

/** A page with nothing on it yet: a small fan of cards that opens once, what the page is for, and a way to begin. */
export function Empty({ icons: [left, front, right], title, text, children }: { icons: [Icon, Icon, Icon]; title: string; text: string; children?: ReactNode }) {
  const open = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(open, { toValue: 1, friction: 6, tension: 50, useNativeDriver: true }).start(); }, [open]);
  const card = (icon: Icon, side: -1 | 0 | 1) => (
    <Animated.View key={side} style={{ position: 'absolute', width: 74, height: 96, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: side ? c.line : 'transparent', backgroundColor: side ? c.raised : c.accent,
      transform: [{ translateX: open.interpolate({ inputRange: [0, 1], outputRange: [0, side * 50] }) }, { translateY: side ? 8 : 0 }, { rotate: open.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${side * 13}deg`] }) }] }}>
      <Glyph name={icon} size={side ? 24 : 32} color={side ? c.dim : c.onAccent} />
    </Animated.View>
  );
  return (
    <View style={{ alignItems: 'center', paddingTop: 44, paddingHorizontal: 12 }}>
      <View accessible={false} style={{ width: 220, height: 128, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ position: 'absolute', width: 128, height: 128, borderRadius: 64, backgroundColor: tint(c.accent, 0.1) }} />
        {card(left, -1)}{card(right, 1)}{card(front, 0)}
      </View>
      <Text accessibilityRole="header" style={{ color: c.ink, fontSize: 19, fontWeight: '700', marginTop: 20, textAlign: 'center' }}>{title}</Text>
      <Text style={[ui.text, { marginTop: 6, textAlign: 'center', maxWidth: 300 }]}>{text}</Text>
      {children && <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 20 }}>{children}</View>}
    </View>
  );
}

/** The same function every time, running the latest version, so that rows do not have to be drawn again. */
export function useStable<A extends unknown[], R>(run: (...a: A) => R): (...a: A) => R {
  const latest = useRef(run);
  latest.current = run;
  return useCallback((...a: A) => latest.current(...a), []);
}

export type Tab = 'videos' | 'folders' | 'network' | 'playlists' | 'history';
const tabs: [Tab, string, Icon][] = [['videos', 'Videos', 'file'], ['folders', 'Folders', 'folder'], ['network', 'Network', 'globe'], ['playlists', 'Playlists', 'list'], ['history', 'History', 'clock']];
export function TabBar({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  const pad = useSafeAreaInsets();
  return (
    <View accessibilityRole="tablist" style={[ui.tabs, { paddingBottom: pad.bottom, paddingLeft: pad.left, paddingRight: pad.right }]}>
      <SnowCap />
      {tabs.map(([id, label, icon]) => (
        <Pressable key={id} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: tab === id }} onPress={() => onTab(id)} style={ui.tab}>
          {/* Always there and only faded in: a background that comes later loses its round corners on Android. */}
          <View style={ui.mark}><View collapsable={false} style={[ui.markFill, { opacity: tab === id ? 1 : 0 }]} /><Glyph name={icon} size={22} color={tab === id ? c.accent : c.dim} /></View>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: tab === id ? c.ink : c.dim, fontSize: 11.5, fontWeight: tab === id ? '600' : '400' }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export const ui = themed(() => StyleSheet.create({
  group: { color: c.dim, fontSize: 13.5, fontWeight: '600', paddingTop: 16, paddingBottom: 9 },
  group2: { backgroundColor: c.panel, borderRadius: 22, overflow: 'hidden', borderWidth: 1, borderColor: c.line },
  cardTitle: { color: c.dim, fontSize: 13.5, fontWeight: '600', paddingLeft: 16, paddingBottom: 9 },
  tags: { gap: 5, paddingTop: 3 },
  tagLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tag: { height: 21, paddingHorizontal: 7, borderRadius: 6, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tagText: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 0.3, fontVariant: ['tabular-nums'] },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  factText: { color: c.dim, fontSize: 12.5, lineHeight: 17, flexShrink: 1, fontVariant: ['tabular-nums'] },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: c.dim, opacity: 0.45, marginTop: 10 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 24, paddingRight: 16, paddingTop: 14, paddingBottom: 12 },
  shut: { width: 34, height: 34, borderRadius: 17, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: c.dim, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minWidth: 0, color: c.ink, backgroundColor: c.raised, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16 },
  small: { backgroundColor: c.accent, borderRadius: 12, paddingHorizontal: 18, justifyContent: 'center' },
  hidden: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: tint(c.accent, 0.16) },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, paddingRight: 16, marginBottom: 14, borderRadius: 20, backgroundColor: c.panel, borderWidth: 1, borderColor: c.line },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, minHeight: 64 },
  top: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: c.panel },
  barTitle: { flex: 1, color: c.ink, fontSize: 26, fontWeight: '700', letterSpacing: -0.6 },
  icon: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 46, paddingHorizontal: 10, borderRadius: 15, backgroundColor: c.raised },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: c.dim, alignItems: 'center', justifyContent: 'center' },
  fab: { position: 'absolute', right: 18, bottom: 18, height: 56, paddingLeft: 18, paddingRight: 22, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.accent, elevation: 6, boxShadow: '0 4px 14px rgba(0,0,0,0.45)' },
  wide: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' },
  flow: { paddingHorizontal: 20, paddingBottom: 96 },
  list: { paddingHorizontal: 20, paddingBottom: 96, width: '100%', maxWidth: 760, alignSelf: 'center' },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 8, marginTop: 28 },
  listHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4, paddingBottom: 10 },
  clear: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: 13, borderRadius: 17, backgroundColor: c.panel },
  headingText: { color: c.ink, fontWeight: '700', fontSize: 16 },
  text: { color: c.dim, fontSize: 15, lineHeight: 22 },
  problem: { color: c.bad, paddingHorizontal: 20, paddingVertical: 10, fontSize: 15, lineHeight: 21 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, height: 44, paddingLeft: 14, borderRadius: 14, backgroundColor: c.panel },
  searchInput: { flex: 1, color: c.ink, fontSize: 16, paddingVertical: 0, height: 46 },
  row: { flexDirection: 'row', alignItems: 'center', marginRight: -10 },
  press: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8, minHeight: 60 },
  card: { flexDirection: 'column', alignItems: 'stretch', gap: 8 },
  big: { width: '100%', height: 'auto', aspectRatio: 16 / 9, borderRadius: 14 },
  lead: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: tint(c.accent, 0.14) },
  thumb: { width: 122, height: 72, borderRadius: 14, overflow: 'hidden', backgroundColor: c.panel, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: 5, bottom: 6, color: '#fff', backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 5, overflow: 'hidden', paddingHorizontal: 5, paddingVertical: 1, fontSize: 11.5, fontVariant: ['tabular-nums'] },
  title: { color: c.ink, fontSize: 15.5, fontWeight: '500', lineHeight: 20 },
  detail: { color: c.dim, fontSize: 13.5, lineHeight: 18 },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  fill: { height: 3, backgroundColor: c.accent },
  primary: { backgroundColor: c.accent, borderRadius: 14, alignItems: 'center', paddingVertical: 14, paddingHorizontal: 20 },
  primaryText: { color: c.onAccent, fontWeight: '700', fontSize: 16 },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { alignSelf: 'center', width: '100%', maxWidth: 560, maxHeight: '84%', backgroundColor: c.panel, borderRadius: 30, overflow: 'hidden', borderWidth: 1, borderColor: c.line },
  pills: { flexDirection: 'row', flexWrap: 'wrap', columnGap: '2%', rowGap: 8 },
  pill: { minHeight: 42, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, paddingVertical: 6, borderRadius: 13, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: c.raised },
  glow: { position: 'absolute', left: 0, right: 0, top: 0, height: 200 },
  sheetTitle: { color: c.ink, fontSize: 20, lineHeight: 25, fontWeight: '700', letterSpacing: -0.4 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 54, paddingVertical: 7, paddingHorizontal: 14, borderRadius: 18 },
  tabs: { flexDirection: 'row', backgroundColor: c.panel, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  mark: { width: 60, height: 32, alignItems: 'center', justifyContent: 'center' },
  markFill: { ...StyleSheet.absoluteFill, borderRadius: 16, overflow: 'hidden', backgroundColor: tint(c.accent, 0.2) },
  headThumb: { width: 84, height: 50, borderRadius: 12, overflow: 'hidden', backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
  askRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 8, paddingTop: 14, paddingBottom: 4 },
  askButton: { flex: 1, minHeight: 52, borderRadius: 17, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: 62 },
}));
