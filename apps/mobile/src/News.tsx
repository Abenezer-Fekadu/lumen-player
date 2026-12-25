import { Text, View } from 'react-native';
import all from './notes.json';
import { pointOf, type Note } from './release';
import { c, Card, Primary, ui } from './ui';
import { version, type Updates } from './updates';

/** What changed in a version, point by point. */
export const Points = ({ lines }: { lines: string[] }) => (
  <View style={{ gap: 14 }}>
    {lines.map((line) => {
      const { lead, rest } = pointOf(line);
      return (
        <View key={line} accessible style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, marginTop: 8, backgroundColor: c.accent }} />
          <View style={{ flex: 1, gap: 3 }}>
            {!!lead && <Text style={{ color: c.ink, fontSize: 15.5, lineHeight: 22, fontWeight: '700' }}>{lead}</Text>}
            <Text style={[ui.text, !lead && { color: c.ink }]}>{rest.map(({ text, bold }, i) => (bold ? <Text key={i} style={{ color: c.ink, fontWeight: '700' }}>{text}</Text> : text))}</Text>
          </View>
        </View>
      );
    })}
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
