import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { VideoPlayer, usePlayer, usePlayerState, type ExternalTextTrack, type MediaItem, type StorageAdapter } from '@lumen-player/react-native';

const storage: StorageAdapter = {
  get: (k) => AsyncStorage.getItem(k), set: (k, v) => AsyncStorage.setItem(k, v), remove: (k) => AsyncStorage.removeItem(k),
};
const RECENT = 'lumen:recent';
const base = (name: string) => name.replace(/\.[^.]+$/, '');
const isSubtitle = (name: string) => /\.(srt|vtt)$/i.test(name);

function titleOf(url: string) {
  const name = base(decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() ?? ''));
  return !name || /^(index|main|master|manifest|playlist|video|stream)$/i.test(name) ? url.split('/')[2] ?? '' : name;
}

export default function App() {
  const player = usePlayer({ storage, autoplay: true });
  const open = usePlayerState(player, (s) => s.status !== 'idle');
  const [link, setLink] = useState('');
  const [problem, setProblem] = useState('');
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => { AsyncStorage.getItem(RECENT).then((v) => { if (v) setRecent(JSON.parse(v)); }).catch(() => {}); }, []);
  const remember = (list: string[]) => { setRecent(list); void AsyncStorage.setItem(RECENT, JSON.stringify(list)).catch(() => {}); };

  const openLink = (input: string) => {
    const url = /^[a-z][a-z\d+.-]*:/i.test(input) ? input : `https://${input}`;
    if (!/^https?:\/\/[^/\s]+\.[^\s]+$/i.test(url)) return setProblem('Use a link that starts with http:// or https://');
    if (/^https?:\/\/([^/]+\.)?(youtube\.com|youtu\.be|netflix\.com|vimeo\.com)(\/|$)/i.test(url))
      return setProblem('That is a web page, not a video file. Use a direct link such as .mp4, .m3u8 or .mpd.');
    setProblem('');
    remember([url, ...recent.filter((u) => u !== url)].slice(0, 6));
    void player.load({ src: url, title: titleOf(url) });
  };

  const openFiles = async () => {
    setProblem('');
    const picked = await DocumentPicker.getDocumentAsync({
      multiple: true, type: Platform.OS === 'ios' ? ['public.movie', 'public.audio', 'public.text', 'public.data'] : '*/*',
      // Android can stream from where the file is. Copying a film first would be slow and need twice the space.
      copyToCacheDirectory: Platform.OS === 'ios',
    });
    if (picked.canceled) return;
    try {
      const subs = await Promise.all(picked.assets.filter((a) => isSubtitle(a.name)).map(async (a): Promise<ExternalTextTrack> => ({
        label: base(a.name), language: /\.([a-z]{2,3})$/i.exec(base(a.name))?.[1]?.toLowerCase(), content: await new File(a.uri).text(), default: true,
      })));
      const items = picked.assets.filter((a) => !isSubtitle(a.name))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
        .map((a, _i, all): MediaItem => ({
          src: a.uri, type: 'file', title: base(a.name), id: `file:${a.name}:${a.size}`,
          textTracks: subs.filter((s) => all.length === 1 || s.label.startsWith(base(a.name))),
        }));
      if (items.length) void player.load(items); else setProblem('Choose a video too. Subtitles need one to go with.');
    } catch { setProblem('That file could not be read.'); }
  };

  // Videos opened or shared from other apps ("Open with Lumen").
  const incoming = useCallback((url: string | null) => {
    if (url && (/^(content|file):/.test(url) || /^https?:/.test(url))) void player.load({ src: url, title: /^content:/.test(url) ? 'Video' : titleOf(url) });
  }, [player]);
  useEffect(() => {
    if (Platform.OS === 'web') return; // there, this is the page's own address
    void Linking.getInitialURL().then(incoming);
    const sub = Linking.addEventListener('url', (e) => incoming(e.url));
    return () => sub.remove();
  }, [incoming]);

  const close = () => { player.setFullscreen(false); player.unload(); };

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {open ? <VideoPlayer player={player} presentation="screen" onClose={close} /> : (
        <SafeAreaView style={s.page}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={s.inner} keyboardShouldPersistTaps="handled">
              <Text style={s.brand}>Lumen</Text>
              <Text style={s.heading} accessibilityRole="header">What are you watching?</Text>
              <View style={s.field}>
                <TextInput style={s.input} value={link} onChangeText={setLink} placeholder="Paste a video link" placeholderTextColor="#a09d96"
                  accessibilityLabel="Video link" keyboardType="url" autoCapitalize="none" autoCorrect={false} returnKeyType="go" onSubmitEditing={() => link.trim() && openLink(link.trim())} />
                <Pressable accessibilityRole="button" style={({ pressed }) => [s.primary, pressed && { opacity: 0.8 }]} onPress={() => link.trim() && openLink(link.trim())}>
                  <Text style={s.primaryText}>Play link</Text>
                </Pressable>
              </View>
              {!!problem && <Text style={s.problem} accessibilityRole="alert">{problem}</Text>}
              <Pressable accessibilityRole="button" style={({ pressed }) => [s.secondary, pressed && { backgroundColor: '#17181c' }]} onPress={() => void openFiles()}>
                <Text style={s.secondaryText}>Open files from this device</Text>
              </Pressable>
              <Text style={s.hint}>Pick the .srt or .vtt file together with the video for subtitles.</Text>
              {recent.length > 0 && (
                <View style={{ marginTop: 28 }}>
                  <View style={s.between}>
                    <Text style={s.section}>Recent links</Text>
                    <Pressable accessibilityRole="button" hitSlop={12} onPress={() => remember([])}><Text style={{ color: '#a09d96' }}>Clear</Text></Pressable>
                  </View>
                  {recent.map((url) => (
                    <Pressable key={url} accessibilityRole="button" style={s.recent} onPress={() => openLink(url)}>
                      <Text numberOfLines={1} style={{ color: '#a09d96', fontSize: 15 }}>{url.replace(/^https?:\/\//, '')}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      )}
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#0c0d10' },
  inner: { flexGrow: 1, justifyContent: 'center', padding: 24, width: '100%', maxWidth: 620, alignSelf: 'center' },
  brand: { color: '#ffb23e', fontSize: 17, fontWeight: '700', marginBottom: 36 },
  heading: { color: '#f3f1ec', fontSize: 38, lineHeight: 42, fontWeight: '700', letterSpacing: -1.2, marginBottom: 24 },
  field: { borderWidth: 1, borderColor: '#2c2e35', borderRadius: 18, backgroundColor: '#17181c', padding: 7 },
  input: { color: '#f3f1ec', fontSize: 16, paddingHorizontal: 12, paddingVertical: 14 },
  primary: { backgroundColor: '#ffb23e', borderRadius: 12, alignItems: 'center', paddingVertical: 14 },
  primaryText: { color: '#1d1203', fontWeight: '700', fontSize: 16 },
  problem: { color: '#ff9d8a', padding: 12, fontSize: 15 },
  secondary: { marginTop: 14, borderWidth: 1, borderColor: '#2c2e35', borderRadius: 18, alignItems: 'center', paddingVertical: 17 },
  secondaryText: { color: '#f3f1ec', fontWeight: '600', fontSize: 16 },
  hint: { color: '#a09d96', padding: 12, fontSize: 14, lineHeight: 20 },
  between: { flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 10 },
  section: { color: '#f3f1ec', fontWeight: '700' },
  recent: { borderTopWidth: 1, borderTopColor: '#2c2e35', paddingVertical: 14 },
});
