import { Image } from 'expo-image';
import { type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { icons as playerIcons, type HistoryEntry } from '@lumen-player/react-native';

export const c = { bg: '#0c0d10', panel: '#17181c', raised: '#212329', line: '#2c2e35', ink: '#f3f1ec', dim: '#a09d96', accent: '#ffb23e', onAccent: '#1d1203', bad: '#ff9d8a' };

const icons = {
  ...playerIcons,
  globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.900 6h-2.700a14 14 0 0 0-1.300-3.400A8 8 0 0 1 18.900 8zM12 4c.7 1 1.400 2.300 1.900 4h-3.800c.5-1.700 1.200-3 1.900-4zM4.300 14a8 8 0 0 1 0-4h3.200a17 17 0 0 0 0 4zm.8 2h2.700c.3 1.200.7 2.400 1.300 3.400A8 8 0 0 1 5.100 16zm2.700-8H5.100a8 8 0 0 1 4-3.400A14 14 0 0 0 7.800 8zM12 20c-.7-1-1.400-2.300-1.900-4h3.800c-.5 1.700-1.200 3-1.900 4zm2.400-6H9.600a15 15 0 0 1 0-4h4.800a15 15 0 0 1 0 4zm.5 5.400c.6-1 1-2.200 1.300-3.400h2.700a8 8 0 0 1-4 3.400zm1.600-5.400a17 17 0 0 0 0-4h3.200a8 8 0 0 1 0 4z',
  clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm0 2.500a1 1 0 0 0-1 1V12c0 .3.1.5.3.7l3 3a1 1 0 0 0 1.400-1.400L13 11.600V7.500a1 1 0 0 0-1-1z',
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

/** The top of every screen. */
export const Bar = ({ title, onBack, children }: { title: string; onBack?: () => void; children?: ReactNode }) => (
  <View style={ui.bar}>
    {onBack && <View style={{ marginLeft: -12 }}><IconButton icon="chevronLeft" label="Back" color={c.ink} size={26} onPress={onBack} /></View>}
    <Text numberOfLines={1} accessibilityRole="header" style={ui.barTitle}>{title}</Text>{children}
  </View>
);
export const Heading = ({ title, children }: { title: string; children?: ReactNode }) => (
  <View style={ui.heading}><Text accessibilityRole="header" style={ui.headingText}>{title}</Text>{children}</View>
);
export const Search = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => (
  <View style={ui.search}>
    <Glyph name="search" size={18} />
    <TextInput value={value} onChangeText={onChange} placeholder={label} placeholderTextColor={c.dim} accessibilityLabel={label} autoCorrect={false} style={ui.searchInput} />
    {!!value && <IconButton icon="close" label="Clear search" size={15} onPress={() => onChange('')} />}
  </View>
);

export function Row({ icon, thumb, title, detail, badge, entry, onPress, action }: {
  icon: Icon; thumb?: string; title: string; detail?: string; badge?: string; entry?: HistoryEntry; onPress: () => void;
  action?: { icon: Icon; label: string; run: () => void };
}) {
  const picture = thumb !== undefined;
  return (
    <View style={ui.row}>
      <Pressable accessibilityRole="button" onPress={onPress} onLongPress={action?.icon === 'more' ? action.run : undefined} style={({ pressed }) => [ui.press, pressed && { opacity: 0.6 }]}>
        <View style={picture ? ui.thumb : ui.lead}>
          <Glyph name={icon} color={icon === 'folder' ? c.accent : c.dim} size={icon === 'folder' ? 28 : 24} />
          {picture && !!thumb && <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={thumb} cachePolicy="disk" accessible={false} />}
          {!!badge && <Text style={ui.badge}>{badge}</Text>}
          {picture && entry && <View style={ui.track}><View style={[ui.fill, { width: percent(entry) }]} /></View>}
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text numberOfLines={2} style={ui.title}>{title}</Text>
          {!!detail && <Text numberOfLines={2} style={ui.detail}>{detail}</Text>}
          {!picture && entry && <View style={[ui.track, { position: 'relative', borderRadius: 3, marginTop: 3 }]}><View style={[ui.fill, { width: percent(entry) }]} /></View>}
        </View>
      </Pressable>
      {action && <IconButton icon={action.icon} label={action.label} size={action.icon === 'close' ? 16 : 22} onPress={action.run} />}
    </View>
  );
}
const percent = (e: HistoryEntry) => `${e.finished ? 100 : Math.min(100, (e.time / Math.max(1, e.duration)) * 100)}%` as const;

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const pad = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={ui.dim} accessibilityLabel="Close" onPress={onClose} />
      <View style={[ui.sheet, { paddingBottom: pad.bottom + 14 }]}>
        <Text accessibilityRole="header" numberOfLines={3} style={ui.sheetTitle}>{title}</Text>
        <ScrollView bounces={false}>{children}</ScrollView>
      </View>
    </Modal>
  );
}
export const Option = ({ label, icon, selected, onPress }: { label: string; icon?: Icon; selected?: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole={selected === undefined ? 'button' : 'radio'} accessibilityState={{ checked: selected }} onPress={onPress} style={({ pressed }) => [ui.option, pressed && { backgroundColor: c.raised }]}>
    {icon && <Glyph name={icon} size={20} color={c.ink} />}
    <Text style={{ color: c.ink, fontSize: 16, flex: 1 }}>{label}</Text>{selected && <Glyph name="check" color={c.accent} size={20} />}
  </Pressable>
);

export type Tab = 'videos' | 'folders' | 'network' | 'history' | 'settings';
const tabs: [Tab, string, Icon][] = [['videos', 'Videos', 'file'], ['folders', 'Folders', 'folder'], ['network', 'Network', 'globe'], ['history', 'History', 'clock'], ['settings', 'Settings', 'settings']];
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
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, minHeight: 60 },
  barTitle: { flex: 1, color: c.ink, fontSize: 26, fontWeight: '700', letterSpacing: -0.6 },
  icon: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: 20, paddingBottom: 28, width: '100%', maxWidth: 760, alignSelf: 'center' },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 8, marginTop: 28 },
  headingText: { color: c.ink, fontWeight: '700', fontSize: 16 },
  text: { color: c.dim, fontSize: 15, lineHeight: 22 },
  problem: { color: c.bad, paddingHorizontal: 20, paddingVertical: 10, fontSize: 15, lineHeight: 21 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 20, marginBottom: 8, height: 46, paddingLeft: 14, borderRadius: 14, backgroundColor: c.panel },
  searchInput: { flex: 1, color: c.ink, fontSize: 16, paddingVertical: 0, height: 46 },
  row: { flexDirection: 'row', alignItems: 'center', marginRight: -10 },
  press: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8, minHeight: 60 },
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
  sheet: { position: 'absolute', bottom: 0, alignSelf: 'center', width: '100%', maxWidth: 560, maxHeight: '80%', backgroundColor: c.panel, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 8 },
  sheetTitle: { color: c.ink, fontSize: 18, fontWeight: '700', padding: 14 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50, paddingHorizontal: 14, borderRadius: 12 },
  tabs: { flexDirection: 'row', backgroundColor: c.panel, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: 58 },
});
