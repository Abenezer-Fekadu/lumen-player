import { Image } from 'expo-image';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { icons as playerIcons, type HistoryEntry } from '@lumen-player/react-native';

export const c = { bg: '#0c0d10', panel: '#17181c', raised: '#212329', line: '#2c2e35', ink: '#f3f1ec', dim: '#a09d96', accent: '#ffb23e', onAccent: '#1d1203', bad: '#ff9d8a' };

const icons = {
  ...playerIcons,
  globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.900 6h-2.700a14 14 0 0 0-1.300-3.400A8 8 0 0 1 18.900 8zM12 4c.7 1 1.400 2.300 1.900 4h-3.800c.5-1.700 1.200-3 1.900-4zM4.300 14a8 8 0 0 1 0-4h3.200a17 17 0 0 0 0 4zm.8 2h2.700c.3 1.200.7 2.400 1.300 3.400A8 8 0 0 1 5.100 16zm2.700-8H5.100a8 8 0 0 1 4-3.400A14 14 0 0 0 7.800 8zM12 20c-.7-1-1.400-2.300-1.900-4h3.800c-.5 1.700-1.200 3-1.900 4zm2.400-6H9.600a15 15 0 0 1 0-4h4.800a15 15 0 0 1 0 4zm.5 5.400c.6-1 1-2.200 1.300-3.400h2.700a8 8 0 0 1-4 3.400zm1.600-5.400a17 17 0 0 0 0-4h3.200a8 8 0 0 1 0 4z',
  clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm0 2.500a1 1 0 0 0-1 1V12c0 .3.1.5.3.7l3 3a1 1 0 0 0 1.400-1.400L13 11.600V7.500a1 1 0 0 0-1-1z',
  filter: 'M4 6a1 1 0 0 0 0 2h16a1 1 0 0 0 0-2zm3 5a1 1 0 0 0 0 2h10a1 1 0 0 0 0-2zm3 5a1 1 0 0 0 0 2h4a1 1 0 0 0 0-2z',
  list: 'M4 5a1 1 0 0 0 0 2h12a1 1 0 0 0 0-2zm0 5a1 1 0 0 0 0 2h12a1 1 0 0 0 0-2zm0 5a1 1 0 0 0 0 2h7a1 1 0 0 0 0-2zm11.500-.8v5.600c0 .5.500.8 1 .5l4.500-2.800a.6.6 0 0 0 0-1l-4.500-2.800a.7.700 0 0 0-1 .5z',
  up: 'M12.700 6.300a1 1 0 0 0-1.400 0l-6 6a1 1 0 0 0 1.400 1.400L12 8.400l5.300 5.300a1 1 0 0 0 1.400-1.400z',
  down: 'M12.700 17.700a1 1 0 0 1-1.400 0l-6-6a1 1 0 0 1 1.400-1.400l5.300 5.300 5.300-5.300a1 1 0 0 1 1.400 1.400z',
  edit: 'M4 20a1 1 0 0 0 1 1h3.200a2 2 0 0 0 1.400-.6L20.300 9.700a2.400 2.400 0 0 0 0-3.400l-2.600-2.600a2.400 2.400 0 0 0-3.400 0L3.600 14.400A2 2 0 0 0 3 15.800V20zm11-13.600 2.600 2.600-9.600 9.600H5v-2.600z',
  shuffle: 'M17.300 3.300a1 1 0 0 1 1.400 0l2.600 2.600a1 1 0 0 1 0 1.400l-2.600 2.600a1 1 0 0 1-1.400-1.400l.9-.9H16.500a2 2 0 0 0-1.600.8l-5 6.700A4 4 0 0 1 6.700 17H4a1 1 0 0 1 0-2h2.700a2 2 0 0 0 1.600-.8l5-6.700a4 4 0 0 1 3.200-1.900h1.700l-.9-.9a1 1 0 0 1 0-1.400zM4 5.600h2.700a4 4 0 0 1 3.200 1.600l.5.700-1.200 1.600-.9-1.100a2 2 0 0 0-1.600-.8H4a1 1 0 0 1 0-2zm13.300 7.700a1 1 0 0 1 1.400 0l2.600 2.600a1 1 0 0 1 0 1.400l-2.600 2.600a1 1 0 0 1-1.400-1.400l.9-.9h-1.700a4 4 0 0 1-3.200-1.600l-.5-.7 1.200-1.600.9 1.100a2 2 0 0 0 1.600.8h1.700l-.9-.9a1 1 0 0 1 0-1.400z',
  more: 'M12 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
} as const;
export type Icon = keyof typeof icons;

export const Glyph = ({ name, color = c.dim, size = 24 }: { name: Icon; color?: string; size?: number }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={icons[name]} fill={color} /></Svg>
);

export const TextButton = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" hitSlop={12} onPress={onPress}><Text style={{ color: c.dim, fontSize: 15 }}>{label}</Text></Pressable>
);
export const IconButton = ({ icon, label, onPress, size = 22, color }: { icon: Icon; label: string; onPress: () => void; size?: number; color?: string }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [ui.icon, pressed && { opacity: 0.5 }]}><Glyph name={icon} size={size} color={color} /></Pressable>
);
export const Primary = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [ui.primary, pressed && { opacity: 0.8 }]}><Text style={ui.primaryText}>{label}</Text></Pressable>
);

export const Chip = ({ icon, label, main, onPress }: { icon: Icon; label: string; main?: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [ui.chip, main && { backgroundColor: c.accent }, pressed && { opacity: 0.7 }]}>
    <Glyph name={icon} size={18} color={main ? c.onAccent : c.ink} /><Text style={{ color: main ? c.onAccent : c.ink, fontSize: 15, fontWeight: '600' }}>{label}</Text>
  </Pressable>
);

/** `value` is null while the search field is closed. */
export interface BarSearch { value: string | null; set: (v: string | null) => void }
/** Every top bar can lead to the settings. */
export const OpenSettings = createContext<() => void>(() => {});

/** The top of every screen: its name, then search, filter and settings. */
export function Bar({ title, onBack, search, filter, children }: {
  title: string; onBack?: () => void; search?: BarSearch; filter?: { on: boolean; open: () => void } | null; children?: ReactNode;
}) {
  const settings = useContext(OpenSettings), typing = !!search && search.value !== null;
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
      {!typing && children}
      <View style={{ flexDirection: 'row', marginRight: -12 }}>
        {search && !typing && <IconButton icon="search" label="Search" color={c.ink} onPress={() => search.set('')} />}
        {filter && <IconButton icon="filter" label={filter.on ? 'View and filter, filter is on' : 'View and filter'} color={filter.on ? c.accent : c.ink} onPress={filter.open} />}
        {!typing && <IconButton icon="settings" label="Settings" color={c.ink} onPress={settings} />}
      </View>
    </View>
  );
}
export const Heading = ({ title, children }: { title: string; children?: ReactNode }) => (
  <View style={ui.heading}><Text accessibilityRole="header" style={ui.headingText}>{title}</Text>{children}</View>
);
export function Row({ icon, thumb, title, detail, note, badge, large, entry, onPress, action, checked }: {
  icon: Icon; thumb?: string; title: string; detail?: string; note?: string; badge?: string; large?: boolean; entry?: HistoryEntry; onPress: () => void;
  action?: { icon: Icon; label: string; run: () => void }; checked?: boolean;
}) {
  const picture = thumb !== undefined;
  return (
    <View style={[ui.row, large && { alignItems: 'flex-end' }]}>
      <Pressable accessibilityRole={checked === undefined ? 'button' : 'checkbox'} accessibilityState={{ checked }} onPress={onPress} onLongPress={action?.icon === 'more' ? action.run : undefined} style={({ pressed }) => [ui.press, large && ui.card, pressed && { opacity: 0.6 }]}>
        <View style={picture ? [ui.thumb, large && ui.big] : ui.lead}>
          <Glyph name={icon} color={icon === 'folder' ? c.accent : c.dim} size={icon === 'folder' ? 28 : 24} />
          {picture && !!thumb && <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={thumb} cachePolicy="memory-disk" accessible={false} />}
          {!!badge && <Text style={ui.badge}>{badge}</Text>}
          {picture && entry && <View style={ui.track}><View style={[ui.fill, { width: percent(entry) }]} /></View>}
        </View>
        <View style={large ? { gap: 3, minHeight: 48 } : { flex: 1, gap: 3 }}>
          <Text numberOfLines={2} style={ui.title}>{title}</Text>
          {!!detail && <Text numberOfLines={2} style={ui.detail}>{detail}</Text>}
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

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const pad = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={ui.dim} accessible={false} onPress={onClose} />
      <KeyboardAvoidingView behavior="padding" pointerEvents="box-none" style={{ flex: 1, justifyContent: 'flex-end' }}>
      <View style={[ui.sheet, { paddingBottom: pad.bottom + 14 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}><Text accessibilityRole="header" numberOfLines={3} style={ui.sheetTitle}>{title}</Text><IconButton icon="close" label="Close" size={17} onPress={onClose} /></View>
        <ScrollView bounces={false} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export const Option = ({ label, icon, selected, onPress }: { label: string; icon?: Icon; selected?: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole={selected === undefined ? 'button' : 'radio'} accessibilityState={{ checked: selected }} onPress={onPress} style={({ pressed }) => [ui.option, pressed && { backgroundColor: c.raised }]}>
    {icon && <Glyph name={icon} size={20} color={c.ink} />}
    <Text style={{ color: c.ink, fontSize: 16, flex: 1 }}>{label}</Text>{selected && <Glyph name="check" color={c.accent} size={20} />}
  </Pressable>
);

/** One line of text and a button, for names. */
export function Ask({ label, button, value = '', onSubmit }: { label: string; button: string; value?: string; onSubmit: (text: string) => void }) {
  const [text, setText] = useState(value);
  const submit = () => { if (text.trim()) onSubmit(text.trim()); };
  return (
    <View style={{ flexDirection: 'row', gap: 8, padding: 8 }}>
      <TextInput autoFocus value={text} onChangeText={setText} onSubmitEditing={submit} placeholder={label} placeholderTextColor={c.dim} accessibilityLabel={label} maxLength={80} returnKeyType="done" style={ui.input} />
      <Pressable accessibilityRole="button" onPress={submit} style={ui.small}><Text style={ui.primaryText}>{button}</Text></Pressable>
    </View>
  );
}

const Pill = ({ label, on, many, onPress }: { label: string; on: boolean; many?: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole={many ? 'checkbox' : 'radio'} accessibilityState={{ checked: on }} onPress={onPress} style={[ui.pill, on && { backgroundColor: c.accent, borderColor: c.accent }]}>
    <Text style={{ color: on ? c.onAccent : c.ink, fontSize: 14.5, fontWeight: on ? '600' : '400' }}>{label}</Text>
  </Pressable>
);

export const Pills = <K extends string>({ options, keys = Object.keys(options) as K[], on, press, many }: { options: Record<K, string>; keys?: K[]; on: (k: K) => boolean; press: (k: K) => void; many?: boolean }) => (
  <View style={ui.pills}>{keys.map((k) => <Pill key={k} label={options[k]} on={on(k)} many={many} onPress={() => press(k)} />)}</View>
);

/** The main thing to do on a screen, always in reach of the thumb. */
export const Fab = ({ icon, label, onPress }: { icon: Icon; label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [ui.fab, pressed && { transform: [{ scale: 0.96 }] }]}>
    <Glyph name={icon} size={22} color={c.onAccent} /><Text style={ui.primaryText}>{label}</Text>
  </Pressable>
);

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
      {tabs.map(([id, label, icon]) => (
        <Pressable key={id} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: tab === id }} onPress={() => onTab(id)} style={ui.tab}>
          <Glyph name={icon} size={23} color={tab === id ? c.accent : c.dim} />
          <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: tab === id ? c.ink : c.dim, fontSize: 11.5, fontWeight: tab === id ? '600' : '400' }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export const ui = StyleSheet.create({
  group: { color: c.dim, fontSize: 13.5, paddingTop: 14, paddingBottom: 7 },
  input: { flex: 1, color: c.ink, backgroundColor: c.raised, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16 },
  small: { backgroundColor: c.accent, borderRadius: 12, paddingHorizontal: 18, justifyContent: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, minHeight: 60 },
  barTitle: { flex: 1, color: c.ink, fontSize: 26, fontWeight: '700', letterSpacing: -0.6 },
  icon: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 42, paddingHorizontal: 14, borderRadius: 12, backgroundColor: c.raised },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: c.dim, alignItems: 'center', justifyContent: 'center' },
  fab: { position: 'absolute', right: 18, bottom: 18, height: 56, paddingLeft: 18, paddingRight: 22, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.accent, elevation: 6, boxShadow: '0 4px 14px rgba(0,0,0,0.45)' },
  list: { paddingHorizontal: 20, paddingBottom: 96, width: '100%', maxWidth: 760, alignSelf: 'center' },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 8, marginTop: 28 },
  headingText: { color: c.ink, fontWeight: '700', fontSize: 16 },
  text: { color: c.dim, fontSize: 15, lineHeight: 22 },
  problem: { color: c.bad, paddingHorizontal: 20, paddingVertical: 10, fontSize: 15, lineHeight: 21 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, height: 44, paddingLeft: 14, borderRadius: 14, backgroundColor: c.panel },
  searchInput: { flex: 1, color: c.ink, fontSize: 16, paddingVertical: 0, height: 46 },
  row: { flexDirection: 'row', alignItems: 'center', marginRight: -10 },
  press: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8, minHeight: 60 },
  card: { flexDirection: 'column', alignItems: 'stretch', gap: 8 },
  big: { width: '100%', height: 'auto', aspectRatio: 16 / 9, borderRadius: 14 },
  lead: { width: 36, alignItems: 'center' },
  thumb: { width: 116, height: 68, borderRadius: 10, overflow: 'hidden', backgroundColor: c.panel, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: 5, bottom: 6, color: '#fff', backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 5, overflow: 'hidden', paddingHorizontal: 5, paddingVertical: 1, fontSize: 11.5, fontVariant: ['tabular-nums'] },
  title: { color: c.ink, fontSize: 15.5, fontWeight: '500', lineHeight: 20 },
  detail: { color: c.dim, fontSize: 13.5, lineHeight: 18 },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  fill: { height: 3, backgroundColor: c.accent },
  primary: { backgroundColor: c.accent, borderRadius: 14, alignItems: 'center', paddingVertical: 14, paddingHorizontal: 20 },
  primaryText: { color: c.onAccent, fontWeight: '700', fontSize: 16 },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { alignSelf: 'center', width: '100%', maxWidth: 560, maxHeight: '80%', backgroundColor: c.panel, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 8 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 19, borderWidth: 1, borderColor: c.line },
  sheetTitle: { flex: 1, color: c.ink, fontSize: 18, fontWeight: '700', padding: 14 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50, paddingHorizontal: 14, borderRadius: 12 },
  tabs: { flexDirection: 'row', backgroundColor: c.panel, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: 58 },
});
