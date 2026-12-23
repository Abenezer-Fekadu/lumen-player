import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { themed } from './theme';
import { c, Card, Glyph, Sheet, Toggle, ui } from './ui';
import { updatable, version, type Updates } from './updates';

const HOME = 'https://github.com/Abenezer-Fekadu/lumen-player';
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

export function About({ updates, onUpdates }: { updates: Updates; onUpdates: () => void }) {
  const [listing, setListing] = useState(false);
  return (
    <>
      <View style={s.hero}>
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id="wash" x1="0" y1="1" x2="1" y2="0"><Stop offset="0" stopColor={c.second} stopOpacity={0.34} /><Stop offset="1" stopColor={c.accent} stopOpacity={0.2} /></LinearGradient>
            <RadialGradient id="lamp" cx="1" cy="0" r="0.9"><Stop offset="0" stopColor={c.accent} stopOpacity={0.24} /><Stop offset="1" stopColor={c.accent} stopOpacity={0} /></RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#wash)" /><Rect width="100%" height="100%" fill="url(#lamp)" />
        </Svg>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Image source={require('../assets/icon.png')} style={s.icon} accessible={false} />
          <View style={{ flex: 1 }}><Text accessibilityRole="header" style={s.name}>Lumen Player</Text><Text style={s.fact}>{`Version ${version}`}</Text></View>
        </View>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {([['Libraries', () => setListing(true)], ['GitHub', () => open(HOME)]] as const).map(([label, run]) => (
            <Pressable key={label} accessibilityRole="button" onPress={run} style={({ pressed }) => [s.button, pressed && { opacity: 0.75 }]}><Text style={ui.primaryText}>{label}</Text></Pressable>
          ))}
        </View>
        <View style={{ gap: 5 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 4 }}><Glyph name="info" size={20} color={c.ink} /><Text style={s.heading}>This device</Text></View>
          {device().map(([k, v]) => <Text key={k} selectable style={s.fact}>{`${k}: ${v}`}</Text>)}
        </View>
      </View>
      {updatable && (
        <Card title="Updates">
          <View style={s.row}>
            <View style={{ flex: 1, gap: 2 }}><Text style={s.label}>Check for updates by itself</Text><Text style={ui.detail}>When the app opens</Text></View>
            <Toggle label="Check for updates by itself" on={updates.auto} onChange={updates.setAuto} />
          </View>
          <Pressable accessibilityRole="button" onPress={onUpdates} style={({ pressed }) => [s.check, pressed && { opacity: 0.7 }]}>
            <Glyph name="replay" size={20} color={c.ink} /><Text style={s.label}>{updates.release ? `See version ${updates.release.version}` : 'Check now'}</Text>
          </Pressable>
        </Card>
      )}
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
  hero: { marginTop: 8, borderRadius: 28, padding: 20, gap: 20, overflow: 'hidden', backgroundColor: c.panel },
  icon: { width: 72, height: 72, borderRadius: 22 },
  name: { color: c.ink, fontSize: 25, fontWeight: '700', letterSpacing: -0.5 },
  button: { flex: 1, height: 50, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
  heading: { color: c.ink, fontSize: 16, fontWeight: '600' },
  fact: { color: c.ink, opacity: 0.78, fontSize: 14, lineHeight: 20 },
  label: { color: c.ink, fontSize: 16, fontWeight: '500' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  check: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 50, margin: 16, marginTop: 0, borderRadius: 17, backgroundColor: c.raised },
}));
