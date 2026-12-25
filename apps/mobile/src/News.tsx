import { useEffect } from 'react';
import { Text, View } from 'react-native';
import all from './notes.json';
import { newer, pointOf, type Note } from './release';
import { tint } from './theme';
import { c, Card, ui } from './ui';
import { UpdateButton } from './UpdateSheet';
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

/** One version under its number and date. */
export function ReleaseNotes({ note: { version: v, lines }, date }: { note: Note; date?: string }) {
  const label = newer(v, version) ? 'New' : v === version ? 'Installed' : '';
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text accessibilityRole="header" style={{ color: c.ink, fontSize: 21, fontWeight: '700', letterSpacing: -0.4 }}>{v}</Text>
        {!!label && <View style={{ borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: tint(c.accent, 0.16) }}><Text style={{ color: c.accent, fontSize: 12.5, fontWeight: '700' }}>{label}</Text></View>}
        <View style={{ flex: 1 }} />
        {!!date && <Text style={ui.detail}>{new Date(date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</Text>}
      </View>
      <Points lines={lines} />
    </View>
  );
}

/** What changed in every version. The notes up to the installed one come with the app, so they need no connection. */
export function News({ updates }: { updates: Updates }) {
  const next = updates.release;
  useEffect(() => { updates.check(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {[...(next?.news ?? []), ...(all as Note[]).filter((n) => !newer(n.version, version))].map((n) => (
        <Card key={n.version}><View style={{ padding: 18, gap: 18 }}>
          <ReleaseNotes note={n} date={updates.dates[n.version]} />
          {n.version === next?.version && <UpdateButton up={updates} />}
        </View></Card>
      ))}
    </>
  );
}
