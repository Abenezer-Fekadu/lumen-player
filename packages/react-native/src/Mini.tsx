import { icons, type Player } from '@lumen-player/core';
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { onPhone, useSong } from './Music';
import { Icon, isMusic, usePlayerState } from './VideoPlayer';

export interface MiniPlayerProps {
  player: Player;
  /** The viewer wants the whole screen again. */
  onOpen: () => void;
  /** The viewer is done listening. Stops the player if left out. */
  onClose?: () => void;
  /** Those of the page around it. Left out, they come from the theme of the player. */
  colors?: { background?: string; ink?: string; dim?: string; accent?: string; line?: string };
  style?: StyleProp<ViewStyle>;
}

/** Whether only sound plays, which needs no screen of its own to go on. */
export const isSound = (player: Player) => { const s = player.getState(); return s.status !== 'idle' && (s.audioOnly || isMusic(player)); };

/** What plays, in a small bar for the bottom of a page. Nothing is drawn while nothing is open. */
export function MiniPlayer({ player, onOpen, onClose, colors, style }: MiniPlayerProps) {
  const s = usePlayerState(player, (x) => ({ item: x.item, status: x.status, on: x.wantsPlay, ended: x.ended, many: x.playlist.length > 1, index: x.index, shuffled: x.shuffled, error: x.error, busy: x.status === 'loading' ? x.wantsPlay : x.waiting && x.wantsPlay }));
  const { theme } = player.config, { labels: l, incognito } = player, { song, cover: art } = useSong(player, s.item);
  const cover = incognito && !onPhone(art) ? undefined : art;
  const { background = '#1d1e23', ink = theme.foreground, dim = ink, accent = theme.accent, line = 'rgba(127,127,127,0.28)' } = colors ?? {};
  if (s.status === 'idle') return null;
  const broken = s.status === 'error' && s.error ? l.errors[s.error.code] : '';
  const button = (icon: string, label: string, run: () => void, { off = false, size = 26, colour = ink } = {}) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }} disabled={off} hitSlop={{ top: 8, bottom: 8 }} onPress={run} style={({ pressed }) => [m.button, { opacity: off ? 0.3 : pressed ? 0.5 : 1 }]}>
      <Icon path={icon} size={size} color={colour} />
    </Pressable>
  );
  return (
    <View testID="mini" style={[m.bar, { backgroundColor: background, borderColor: line }, style]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${l.nowPlaying}: ${[song.title, song.artist].filter(Boolean).join(', ')}`} onPress={onOpen} style={({ pressed }) => [m.what, pressed && { opacity: 0.7 }]}>
        <View style={[m.cover, { backgroundColor: line }]}>
          {cover ? <Image accessible={false} source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Icon path={icons.audio} size={22} color={accent} />}
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: ink, fontSize: 14.5, lineHeight: 19, fontWeight: '700' }}>{song.title}</Text>
          {!!(broken || song.artist) && <Text numberOfLines={1} style={{ color: dim, fontSize: 12.5, lineHeight: 17 }}>{broken || song.artist}</Text>}
        </View>
      </Pressable>
      {s.many && button(icons.previous, l.previous, () => player.previous(), { off: !player.hasPrevious })}
      {s.busy ? <View style={m.button}><ActivityIndicator color={ink} /></View>
        : button(icons[s.ended ? 'replay' : s.on && !broken ? 'pause' : 'play'], broken ? l.retry : s.ended ? l.replay : s.on ? l.pause : l.play, () => (broken ? player.retry() : player.toggle()), { size: 30 })}
      {s.many && button(icons.next, l.next, () => player.next(), { off: !player.hasNext })}
      {button(icons.close, l.close, onClose ?? (() => player.unload()), { size: 18, colour: dim })}
      <Progress player={player} accent={accent} line={line} />
    </View>
  );
}

/** Apart from the rest, so that only this is drawn when the time moves. */
function Progress({ player, accent, line }: { player: Player; accent: string; line: string }) {
  const part = usePlayerState(player, (s) => (s.duration > 0 ? Math.round(Math.min(1, s.currentTime / s.duration) * 200) / 2 : 0));
  return <View pointerEvents="none" style={[m.track, { backgroundColor: line }]}><View style={{ height: '100%', width: `${part}%`, backgroundColor: accent }} /></View>;
}

const m = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', height: 64, paddingLeft: 9, paddingRight: 4, borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  what: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 11, height: '100%' },
  cover: { width: 44, height: 44, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  button: { width: 38, height: 48, alignItems: 'center', justifyContent: 'center' },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3 },
});
