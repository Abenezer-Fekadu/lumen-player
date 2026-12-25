import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { themed, tint } from './theme';
import { c, Card, Glyph, Sheet, Tile, Toggle, ui, type Icon } from './ui';
import { updatable, version, type Updates } from './updates';

const HOME = 'https://github.com/Abenezer-Fekadu/lumen-player';
const PRIVACY = 'https://lumen-hoshi-web.vercel.app/lumen/privacy/';
const open = (url: string) => void Linking.openURL(url).catch(() => {});

/** What this app is made with, and the licence of each. */
const libraries: [name: string, licence: string, url: string][] = [
  ['AndroidX Media3 (ExoPlayer)', 'Apache 2.0', 'https://github.com/androidx/media'],
  ['Expo', 'MIT', 'https://github.com/expo/expo'],
  ['FlashList', 'MIT', 'https://github.com/Shopify/flash-list'],
  ['React', 'MIT', 'https://github.com/facebook/react'],
  ['React Native', 'MIT', 'https://github.com/facebook/react-native'],
  ['React Native SVG', 'MIT', 'https://github.com/software-mansion/react-native-svg'],
  ['Safe Area Context', 'MIT', 'https://github.com/AppAndFlow/react-native-safe-area-context'],
  ['Async Storage', 'MIT', 'https://github.com/react-native-async-storage/async-storage'],
];

function device(): [string, string][] {
  if (Platform.OS === 'android') {
    const { Release, Brand, Manufacturer, Model } = Platform.constants;
    return [['Android', `${Release} (${Platform.Version})`], ['Brand', Brand], ['Made by', Manufacturer], ['Model', Model], ['Plays with', 'Media3 (ExoPlayer)']];
  }
  if (Platform.OS === 'ios') return [[Platform.constants.systemName, Platform.constants.osVersion], ['Plays with', 'AVPlayer']];
  return [['Plays in', 'This browser']];
}

export function About({ updates, onNews }: { updates: Updates; onNews: () => void }) {
  const [listing, setListing] = useState(false), { release, checking, answered, error, stage } = updates;
  const links: [icon: Icon, name: string, about: string, run: () => void, away?: boolean][] = [
    ['github', 'GitHub', 'The source code of this app', () => open(HOME), true],
    ['bug', 'Report a problem', 'Or ask for something new', () => open(`${HOME}/issues`), true],
    ['lock', 'Privacy policy', 'How Lumen treats your data', () => open(PRIVACY), true],
    ['layers', 'Libraries', 'What this app is made with', () => setListing(true)],
  ];
  return (
    <>
      <View style={s.hero}>
        {/* Two soft lights. Plain circles, as a drawn background does not reach under the padding. */}
        <View pointerEvents="none" style={[s.light, { right: -70, top: -90, backgroundColor: tint(c.accent, 0.13) }]} />
        <View pointerEvents="none" style={[s.light, { left: -90, bottom: -120, backgroundColor: tint(c.second, 0.11) }]} />
        <Image source={require('../assets/icon.png')} style={s.icon} accessible={false} />
        <Text accessibilityRole="header" style={s.name}>Lumen Player</Text>
        <Text style={s.about}>Plays your videos and links, made to be easy on the battery.</Text>
        <View style={s.chip}><Text style={s.version}>{`Version ${version}`}</Text></View>
      </View>
      <Card title="This version">
        <View style={s.row}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.label}>{`Lumen ${version}`}</Text>
            <Text accessibilityLiveRegion="polite" style={[ui.detail, !!release && { color: c.accent, fontWeight: '600' }]}>{!updatable ? 'Installed' : checking ? 'Looking for updates' : release ? (stage === 'loading' ? `Downloading ${release.version}, ${Math.round(updates.part * 100)}%` : stage === 'ready' ? `${release.version} is ready to install` : `${release.version} is available`) : error || (answered ? 'Up to date' : 'Installed')}</Text>
          </View>
          {updatable && (
            <Pressable accessibilityRole="button" disabled={checking} onPress={release ? updates.open : () => updates.check()} style={({ pressed }) => [s.act, !!release && { backgroundColor: c.accent }, (pressed || checking) && { opacity: 0.6 }]}>
              <Text style={{ color: release ? c.onAccent : c.ink, fontSize: 15, fontWeight: '600' }}>{release ? (stage === 'loading' ? 'Show' : stage === 'ready' ? 'Install' : 'Update') : 'Check'}</Text>
            </Pressable>
          )}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Release notes" onPress={onNews} style={({ pressed }) => [s.row, s.line, pressed && { backgroundColor: c.raised }]}>
          <View style={{ flex: 1, gap: 2 }}><Text style={s.label}>Release notes</Text><Text style={ui.detail}>What changed in each version</Text></View><Glyph name="chevron" size={18} />
        </Pressable>
        {updatable && (
          <View style={[s.row, s.line]}>
            <View style={{ flex: 1, gap: 2 }}><Text style={s.label}>Look for updates automatically</Text><Text style={ui.detail}>When the app starts. It tells you once about each new version.</Text></View>
            <Toggle label="Look for updates automatically" on={updates.auto} onChange={updates.setAuto} />
          </View>
        )}
      </Card>
      <Card title="Links">
        {links.map(([icon, name, about, run, away], i) => (
          <Pressable key={name} accessibilityRole={away ? 'link' : 'button'} accessibilityLabel={name} onPress={run} style={({ pressed }) => [s.link, i > 0 && s.line, pressed && { backgroundColor: c.raised }]}>
            <Tile icon={icon} color={i % 2 ? c.second : c.accent} size={42} />
            <View style={{ flex: 1, gap: 1 }}><Text style={s.label}>{name}</Text><Text style={ui.detail}>{about}</Text></View>
            <Glyph name={away ? 'out' : 'chevron'} size={18} />
          </Pressable>
        ))}
      </Card>
      <Card title="This device">
        {device().map(([k, v], i) => <View key={k} style={[s.pair, i > 0 && s.line]}><Text style={s.key}>{k}</Text><Text selectable style={s.fact}>{v}</Text></View>)}
      </Card>
      {listing && (
        <Sheet title="Libraries" onClose={() => setListing(false)}>
          {libraries.map(([name, licence, url]) => (
            <Pressable key={name} accessibilityRole="link" onPress={() => open(url)} style={({ pressed }) => [ui.option, pressed && { backgroundColor: c.raised }]}>
              <Text style={[s.label, { flex: 1 }]}>{name}</Text><Text style={ui.detail}>{licence}</Text><Glyph name="chevron" size={16} />
            </Pressable>
          ))}
        </Sheet>
      )}
    </>
  );
}

const s = themed(() => StyleSheet.create({
  hero: { marginTop: 8, borderRadius: 28, paddingHorizontal: 24, paddingVertical: 26, alignItems: 'center', overflow: 'hidden', backgroundColor: c.panel, borderWidth: 1, borderColor: c.line },
  light: { position: 'absolute', width: 240, height: 240, borderRadius: 120 },
  icon: { width: 84, height: 84, borderRadius: 25, marginBottom: 14 },
  name: { color: c.ink, fontSize: 26, fontWeight: '700', letterSpacing: -0.6 },
  about: { color: c.dim, fontSize: 14.5, lineHeight: 21, textAlign: 'center', paddingTop: 5, maxWidth: 270 },
  chip: { marginTop: 15, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, backgroundColor: tint(c.accent, 0.16) },
  version: { color: c.accent, fontSize: 13.5, fontWeight: '700' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingHorizontal: 14, paddingVertical: 10 },
  line: { borderTopWidth: 1, borderTopColor: c.line },
  pair: { flexDirection: 'row', justifyContent: 'space-between', gap: 20, paddingHorizontal: 16, paddingVertical: 13 },
  key: { color: c.dim, fontSize: 15 },
  fact: { color: c.ink, fontSize: 15, flexShrink: 1, textAlign: 'right' },
  label: { color: c.ink, fontSize: 16, fontWeight: '500' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  act: { minHeight: 40, minWidth: 84, paddingHorizontal: 18, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.raised },
}));
