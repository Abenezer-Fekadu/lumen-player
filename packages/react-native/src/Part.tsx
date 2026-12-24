import { icons, partNote, type Player } from '@lumen-player/core';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, usePlayerState } from './VideoPlayer';

/** What is being repeated, the mark that is still missing, and a way out. Nothing while no part is marked. */
export function PartNote({ player, centred }: { player: Player; centred?: boolean }) {
  usePlayerState(player, (s) => [s.part, s.partRate, s.duration, s.clipping]);
  const note = partNote(player), { theme } = player.config;
  if (!note) return null;
  const text = { color: theme.foreground, fontFamily: theme.fontFamily ?? undefined, fontSize: 14 * theme.scale, fontWeight: '600' as const };
  return (
    <View style={[styles.note, centred && { alignSelf: 'center' }]}>
      <Icon path={icons.repeat} size={18} color={theme.accent} />
      <Text style={[text, { fontVariant: ['tabular-nums'] }]}>{note.text}</Text>
      {note.next && (
        <Pressable accessibilityRole="button" hitSlop={6} onPress={note.next.run} style={({ pressed }) => [styles.next, { backgroundColor: theme.accent }, pressed && { opacity: 0.7 }]}>
          <Text style={[text, { color: theme.onAccent }]}>{note.next.label}</Text>
        </Pressable>
      )}
      {note.share && (
        <Pressable accessibilityRole="button" accessibilityLabel={note.share.label} hitSlop={6} onPress={note.share.run} style={({ pressed }) => [styles.stop, pressed && { opacity: 0.6 }]}>
          <Icon path={icons.share} size={18} color={theme.foreground} />
        </Pressable>
      )}
      <Pressable accessibilityRole="button" accessibilityLabel={note.stop.label} hitSlop={6} onPress={note.stop.run} style={({ pressed }) => [styles.stop, pressed && { opacity: 0.6 }]}>
        <Icon path={icons.close} size={18} color={theme.foreground} />
      </Pressable>
    </View>
  );
}

/** The part on a timeline: a frame around it, or one mark while the other is missing. */
export function PartMark({ player }: { player: Player }) {
  const { part, duration } = usePlayerState(player, (s) => ({ part: s.part, duration: s.duration }));
  if (!part || !(duration > 0)) return null;
  const pct = (t: number) => `${Math.min(1, Math.max(0, t / duration)) * 100}%` as const, { start, end } = part, color = player.config.theme.foreground;
  return start !== null && end !== null
    ? <View testID="part" pointerEvents="none" style={[styles.frame, { left: pct(start), width: pct(end - start), borderColor: color }]} />
    : <View testID="part" pointerEvents="none" style={[styles.frame, { left: pct(start ?? end ?? 0), width: 3, marginLeft: -1.5, borderWidth: 0, backgroundColor: color }]} />;
}

const styles = StyleSheet.create({
  note: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingLeft: 12, paddingRight: 4, marginLeft: 6, marginBottom: 4, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.5)' },
  next: { height: 32, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 16 },
  stop: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  frame: { position: 'absolute', top: 8, height: 16, borderWidth: 2, borderRadius: 4 },
});
