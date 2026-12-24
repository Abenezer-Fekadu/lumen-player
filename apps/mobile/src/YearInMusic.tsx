import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { shareAsPicture, type PlayedSong, type Year } from '@lumen-player/react-native';
import type { Play } from './FileList';
import type { Entry } from './model';
import { Bar, c, Card, Chip, confirm, Glyph, Pills, Row, Tile, ui } from './ui';
import { themed } from './theme';

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const timeText = (seconds: number) => { const m = Math.round(seconds / 60); return m < 60 ? `${m} minute${m === 1 ? '' : 's'}` : `${Math.round(m / 60)} hour${Math.round(m / 60) === 1 ? '' : 's'}`; };
const times = (n: number) => `${n} time${n === 1 ? '' : 's'}`;
/** When most of it was played. */
export function partOfDay(hours: number[]): string {
  const parts: [string, number, number][] = [['in the morning', 5, 12], ['in the afternoon', 12, 17], ['in the evening', 17, 22], ['at night', 22, 29]];
  return parts.map(([name, from, to]) => { let n = 0; for (let h = from; h < to; h++) n += hours[h % 24]; return { name, n }; }).reduce((a, b) => (b.n > a.n ? b : a)).name;
}

/** Leads to the year, once there is something to see. */
export function YearRow({ year, onOpen }: { year: Year; onOpen: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [ui.notice, { marginBottom: 0 }, pressed && { backgroundColor: c.raised }]}>
      <Tile icon="audio" size={42} color={c.second} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>Your year in music</Text>
        <Text style={ui.detail}>{`${timeText(year.seconds)}, ${year.songs.length} song${year.songs.length === 1 ? '' : 's'} in ${year.year}`}</Text>
      </View>
      <Glyph name="chevron" size={18} />
    </Pressable>
  );
}

export function YearPage({ years, songs, play, onForget, onBack }: { /** The latest first. */ years: Year[]; songs: Entry[]; play: Play; onForget: (year: number) => void; onBack: () => void }) {
  const [at, setAt] = useState(years[0].year), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const year = years.find((y) => y.year === at) ?? years[0], top = year.songs.slice(0, 10);
  const known = useMemo(() => new Map(songs.map((e) => [e.id, e])), [songs]);
  const there = top.flatMap((s) => known.get(s.key) ?? []), most = Math.max(...year.months, 1), best = year.months.indexOf(Math.max(...year.months)), loudest = Math.max(year.artists[0]?.seconds ?? 1, 1);
  const began = new Date(year.since);
  const share = async () => {
    setBusy(true); setFailed(false);
    try {
      await shareAsPicture!({
        lines: [`My ${year.year} in music`, ...year.songs.slice(0, 5).map((s, i) => `${i + 1}  ${s.title}`)], title: `${timeText(year.seconds)} of music`,
        artist: year.artists[0] ? `Most of all ${year.artists[0].name}` : '', uri: known.get(year.songs[0].key)?.uri, colour: c.accent,
      });
    } catch { setFailed(true); }
    setBusy(false);
  };
  const row = (s: PlayedSong, i: number) => {
    const song = known.get(s.key);
    return <Row key={s.key} icon="audio" thumb={song?.thumb ?? ''} title={`${i + 1}. ${s.title}`} detail={[s.artist, times(s.plays)].filter(Boolean).join(' · ')} onPress={() => { if (song) play(there, song); }} />;
  };
  return (
    <>
      <Bar title="Your year in music" onBack={onBack} />
      <ScrollView contentContainerStyle={ui.list}>
        {years.length > 1 && <View style={{ paddingBottom: 12 }}><Pills options={Object.fromEntries(years.map((y) => [y.year, String(y.year)]))} on={(k) => Number(k) === year.year} press={(k) => setAt(Number(k))} /></View>}
        <View style={s.hero}>
          <Text style={s.big}>{timeText(year.seconds)}</Text>
          <Text style={s.under}>{`of music in ${year.year}, mostly ${partOfDay(year.hours)}`}</Text>
          <View style={{ flexDirection: 'row', gap: 28, paddingTop: 16 }}>
            {([[year.plays, 'played'], [year.songs.length, year.songs.length === 1 ? 'song' : 'songs'], [year.artists.length, year.artists.length === 1 ? 'artist' : 'artists']] as const).map(([n, name]) => (
              <View key={name}><Text style={s.number}>{n}</Text><Text style={s.name}>{name}</Text></View>
            ))}
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10, paddingTop: 14 }}>
          {there.length > 0 && <Chip main icon="play" label="Play my top songs" onPress={() => play(there, there[0])} />}
          {!!shareAsPicture && (busy ? <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={c.accent} /></View> : <Chip icon="share" label="Share" onPress={() => void share()} />)}
        </View>
        {failed && <Text style={ui.problem}>The picture could not be made.</Text>}
        <View style={{ paddingTop: 20 }}><Text accessibilityRole="header" style={[ui.headingText, { paddingBottom: 8 }]}>Top songs</Text>{top.map(row)}</View>
        {year.artists.length > 0 && (
          <Card title="Top artists">
            <View style={{ padding: 16, gap: 14 }}>
              {year.artists.slice(0, 5).map((a) => (
                <View key={a.name} accessible accessibilityLabel={`${a.name}, ${timeText(a.seconds)}`} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', gap: 10 }}><Text numberOfLines={1} style={{ flex: 1, color: c.ink, fontSize: 15.5, fontWeight: '600' }}>{a.name}</Text><Text style={ui.detail}>{timeText(a.seconds)}</Text></View>
                  <View style={s.groove}><View style={[s.bar, { width: `${Math.max(2, (a.seconds / loudest) * 100)}%` }]} /></View>
                </View>
              ))}
            </View>
          </Card>
        )}
        <Card title="Month by month">
          <View style={{ padding: 16, paddingBottom: 12, gap: 12 }}>
            <Text style={ui.detail}>{`${months[best]} was your month: ${timeText(year.months[best])}.`}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 110, gap: 5 }}>
              {year.months.map((n, i) => (
                <View key={i} accessible accessibilityLabel={`${months[i]}, ${timeText(n)}`} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                  <View style={{ alignSelf: 'stretch', height: n ? Math.max(4, (n / most) * 86) : 2, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: i === best ? c.accent : n ? c.dim : c.line }} />
                  <Text maxFontSizeMultiplier={1} style={{ color: i === best ? c.ink : c.dim, fontSize: 11 }}>{months[i][0]}</Text>
                </View>
              ))}
            </View>
          </View>
        </Card>
        <Text style={s.note}>{`Counted on this phone since ${began.getDate()} ${months[began.getMonth()]}, and never sent anywhere. A song counts once you heard half a minute of it. Settings, Privacy can turn this off.`}</Text>
        <Pressable accessibilityRole="button" onPress={() => confirm(`Forget ${year.year}?`, 'The songs and hours counted for this year are deleted. Your music and your history stay.', 'Forget', () => { onForget(year.year); if (years.length < 2) onBack(); else setAt(years.find((y) => y !== year)!.year); })} style={{ alignSelf: 'center', padding: 14 }}>
          <Text style={{ color: c.bad, fontSize: 15, fontWeight: '600' }}>{`Forget ${year.year}`}</Text>
        </Pressable>
      </ScrollView>
    </>
  );
}

const s = themed(() => StyleSheet.create({
  hero: { padding: 22, borderRadius: 24, backgroundColor: c.panel, borderWidth: 1, borderColor: c.line },
  big: { color: c.accent, fontSize: 40, fontWeight: '800', letterSpacing: -1 },
  under: { color: c.ink, fontSize: 16, paddingTop: 2 },
  number: { color: c.ink, fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  name: { color: c.dim, fontSize: 13.5 },
  groove: { height: 8, borderRadius: 4, backgroundColor: c.raised, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4, backgroundColor: c.second },
  note: { color: c.dim, fontSize: 14, lineHeight: 20, paddingHorizontal: 16, paddingTop: 16 },
}));
