import { Text, View } from 'react-native';
import all from './notes.json';
import type { Note } from './release';
import { c, Card, Primary, ui } from './ui';
import { version, type Updates } from './updates';

/** What changed in a version, point by point. */
export const Points = ({ lines }: { lines: string[] }) => (
  <View style={{ gap: 10 }}>
    {lines.map((line) => (
      <View key={line} style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ width: 6, height: 6, borderRadius: 3, marginTop: 8, backgroundColor: c.accent }} />
        <Text style={[ui.text, { color: c.ink, flex: 1 }]}>{line}</Text>
      </View>
    ))}
  </View>
);

/** The release notes. Those of the installed version and before come with the app, so they need no connection. */
export function News({ updates, onUpdates }: { updates: Updates; onUpdates: () => void }) {
  const next = updates.release, card = ({ version: v, lines }: Note, about?: string) => (
    <Card key={v} title={`Version ${v}${about ? `, ${about}` : ''}`}><View style={{ padding: 16 }}><Points lines={lines} /></View></Card>
  );
  return (
    <>
      {next?.news.map((n) => card(n, 'not installed yet'))}
      {next && <View style={{ paddingTop: 14 }}><Primary label={`Update to version ${next.version}`} onPress={onUpdates} /></View>}
      {(all as Note[]).map((n) => card(n, n.version === version ? 'installed' : undefined))}
    </>
  );
}
