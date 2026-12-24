import { Pressable, ScrollView, Text, View } from 'react-native';
import { Points } from './News';
import { c, Glyph, Primary, Sheet, Tile, ui } from './ui';
import { version, type Updates } from './updates';

/** The same unit on both sides, so that one can see it grow. */
const loaded = (part: number, all: number) => `${(part * all / 1e6).toFixed(1)} of ${(all / 1e6).toFixed(1)} MB`;
const size = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

/** What is new, the progress of the download, and what went wrong. */
export function UpdateSheet({ up, onClose }: { up: Updates; onClose: () => void }) {
  const { release, stage } = up;
  const text = { idle: '', checking: 'Looking for a new version…', latest: 'You have the newest version.', found: '', loading: !release || up.part >= 1 ? 'Checking the file…' : up.part > 0 ? 'Downloading' : 'Starting the download…', ready: 'Android takes it from here. The app closes for a moment.', failed: up.problem }[stage];
  const button = stage === 'checking' || stage === 'loading' ? null : release ? { found: `Update now, ${size(release.size)}`, ready: 'Install', failed: 'Try again' }[stage as 'found'] : 'Check now';
  return (
    <Sheet title={release ? `Version ${release.version} is here` : 'Updates'} onClose={onClose} lead={<Tile icon="up" color={c.accent} size={46} />}>
      <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 14 }}>
        <Text style={ui.text}>{`You have version ${version}.`}</Text>
        {!!release?.news.length && (
          <ScrollView nestedScrollEnabled style={{ maxHeight: 300 }} contentContainerStyle={{ gap: 14 }}>
            {release.news.map((n) => (
              <View key={n.version} style={{ gap: 10 }}>
                <Text accessibilityRole="header" style={{ color: c.accent, fontSize: 14, fontWeight: '700' }}>{release.news.length > 1 ? `New in ${n.version}` : 'What is new'}</Text>
                <Points lines={n.lines} />
              </View>
            ))}
          </ScrollView>
        )}
        {!!text && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
            <Text accessibilityLiveRegion="polite" style={[ui.text, { flexShrink: 1 }, stage === 'failed' && { color: c.bad }]}>{text}</Text>
            {stage === 'loading' && !!release?.size && <Text style={[ui.text, { color: c.ink, fontWeight: '600', fontVariant: ['tabular-nums'] }]}>{`${loaded(up.part, release.size)}  ·  ${Math.round(up.part * 100)}%`}</Text>}
          </View>
        )}
        {stage === 'loading' && <View accessible accessibilityRole="progressbar" accessibilityLabel="Download" accessibilityValue={{ min: 0, max: 100, now: Math.round(up.part * 100), text: release ? loaded(up.part, release.size) : undefined }} style={{ height: 8, borderRadius: 4, backgroundColor: c.line, overflow: 'hidden' }}><View style={{ height: 8, borderRadius: 4, backgroundColor: c.accent, width: `${up.part * 100}%` }} /></View>}
        {stage === 'latest' && <Glyph name="check" size={28} color={c.accent} />}
        {button && <Primary label={button} onPress={release ? up.get : up.check} />}
        {release && stage === 'found' && (
          <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [{ height: 44, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}><Text style={{ color: c.dim, fontSize: 16, fontWeight: '600' }}>Later</Text></Pressable>
        )}
      </View>
    </Sheet>
  );
}
