import { useEffect, useRef } from 'react';
import { Animated, Text, View } from 'react-native';
import { ReleaseNotes } from './News';
import { c, Glyph, Primary, Sheet, ui, type Icon } from './ui';
import { version, type Updates } from './updates';

/** The same unit on both sides, so that one can see it grow. */
const loaded = (part: number, all: number) => `${(part * all / 1e6).toFixed(1)} of ${(all / 1e6).toFixed(1)} MB`;

/** Springs up with a small turn, just after the sheet around it. */
function Badge({ icon }: { icon: Icon }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(t, { toValue: 1, delay: 120, damping: 9, stiffness: 150, mass: 0.8, useNativeDriver: true }).start(); }, [t]);
  return (
    <Animated.View style={{ width: 50, height: 50, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent, transform: [{ rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['-50deg', '0deg'] }) }, { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }}>
      <Glyph name={icon} size={25} color={c.onAccent} />
    </Animated.View>
  );
}

/** Downloads and installs the new version. The download goes on wherever the viewer goes. */
export function UpdateButton({ up }: { up: Updates }) {
  const { release, stage, part, problem } = up;
  if (!release) return null;
  if (stage === 'loading') {
    const percent = Math.round(part * 100);
    return (
      <View style={{ gap: 11 }}>
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Download" accessibilityValue={{ min: 0, max: 100, now: percent, text: loaded(part, release.size) }} style={{ height: 8, borderRadius: 4, backgroundColor: c.line, overflow: 'hidden' }}>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: c.accent, width: `${part * 100}%` }} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
          <Text style={ui.text}>{part >= 1 ? 'Checking the download' : 'Downloading'}</Text>
          <Text style={[ui.text, { color: c.ink, fontWeight: '600', fontVariant: ['tabular-nums'] }]}>{`${loaded(part, release.size)}  ·  ${percent}%`}</Text>
        </View>
      </View>
    );
  }
  return (
    <View style={{ gap: 11 }}>
      {!!problem && <Text accessibilityLiveRegion="polite" style={[ui.text, { color: c.bad }]}>{problem}</Text>}
      {!problem && stage === 'ready' && <Text accessibilityLiveRegion="polite" style={ui.text}>Downloaded. The app closes for a moment while Android installs it.</Text>}
      <Primary label={stage === 'ready' ? 'Install' : problem ? 'Try again' : `Update (${Math.round(release.size / 1e6)} MB)`} onPress={up.get} />
    </View>
  );
}

/** A new version with its button, or, after an update, what it changed. */
export function UpdateSheet({ up }: { up: Updates }) {
  const { release, sheet } = up, fresh = sheet === 'changed', news = fresh ? up.changed : release?.news ?? [];
  if (!sheet || (!fresh && !release)) return null;
  return (
    <Sheet key={sheet} glow lead={<Badge icon={fresh ? 'check' : 'download'} />} onClose={up.close}
      title={fresh ? `Lumen is now ${version}` : `Lumen ${release!.version} is here`} about={fresh ? 'Here is what changed' : `You have ${version}`}
      foot={fresh ? <Primary label="Got it" onPress={up.close} /> : <UpdateButton up={up} />}>
      <View style={{ paddingHorizontal: 14, paddingTop: 6, paddingBottom: 8, gap: 28 }}>
        {news.map((n) => <ReleaseNotes key={n.version} note={n} date={up.dates[n.version]} />)}
      </View>
    </Sheet>
  );
}
