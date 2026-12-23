import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getSetting, getTheme, settingGroups, themes, type AppTheme, type Player, type SettingField } from '@lumen-player/react-native';
import { VideoRow } from './FileList';
import type { Entry } from './model';
import { confirm, useBack } from './screens';
import { themed, useLook } from './theme';
import { c, Card, Glyph, IconButton, Option, Pills, Sheet, Tile, Toggle, ui } from './ui';
import { fields, layouts, useView } from './view';

/** Accents that can be read on a light page. */
const deep = ['#2f5fdd', '#ab441c', '#b3264f', '#7a3ddb', '#1d7044', '#14171f'];
const example: Entry = { id: 'example', ref: 'https://example', name: 'Your videos will look like this', duration: 2710, width: 1920, height: 1080, modified: Date.UTC(2024, 11, 24), size: 1_420_000_000, path: 'Movies/Trips/example.mp4', thumb: '' };

/** A tiny picture of the app in a theme's colours. */
const ThemeCard = ({ t, on, onPress }: { t: AppTheme; on: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole="radio" accessibilityLabel={`${t.name} theme`} accessibilityState={{ checked: on }} onPress={onPress} style={({ pressed }) => [s.theme, pressed && { opacity: 0.7 }]}>
    <View style={[s.mini, { backgroundColor: t.bg, borderColor: on ? c.accent : c.line }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><View style={[s.stroke, { width: 30, backgroundColor: t.ink }]} /><View style={[s.dot, { backgroundColor: t.second }]} /></View>
      {[34, 24].map((w) => <View key={w} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><View style={[s.pic, { backgroundColor: t.raised }]} /><View style={{ gap: 3 }}><View style={[s.stroke, { width: w, backgroundColor: t.ink, opacity: 0.8 }]} /><View style={[s.stroke, { width: w * 0.6, backgroundColor: t.dim }]} /></View></View>)}
      <View style={[s.foot, { backgroundColor: t.panel }]}><View style={[s.stroke, { width: 22, height: 7, backgroundColor: t.accent }]} /><View style={[s.dot, { backgroundColor: t.dim, opacity: 0.6 }]} /><View style={[s.dot, { backgroundColor: t.dim, opacity: 0.6 }]} /></View>
      {on && <View style={s.tick}><Glyph name="check" size={13} color={c.onAccent} /></View>}
    </View>
    <Text style={{ color: on ? c.accent : c.ink, fontSize: 13.5, fontWeight: on ? '700' : '500' }}>{t.name}</Text>
  </Pressable>
);

/** Draws the settings that the player describes as data, so new ones show up here by themselves. */
export function Settings({ player, onTheme, onChange, onReset, onClose, active }: {
  player: Player; onTheme: (id: string) => void; onChange: (path: string, value: unknown) => void; onReset: () => void; onClose: () => void; active: boolean;
}) {
  const [, redraw] = useState(0), { look } = useLook();
  const [choosing, setChoosing] = useState<Extract<SettingField, { type: 'select' }> | null>(null);
  const [section, setSection] = useState<string | null>(null), view = useView();
  const set = (path: string, value: unknown) => { onChange(path, value); redraw((n) => n + 1); };

  const control = (f: SettingField) => {
    const now = f.path === 'theme.accent' ? c.accent : getSetting(player.config, f.path);
    switch (f.type) {
      case 'toggle': return <Toggle label={f.label} on={now === true} onChange={(v) => set(f.path, v)} />;
      case 'select': return <View style={s.value}><Text numberOfLines={1} style={{ color: c.dim, fontSize: 15 }}>{f.options.find(([, v]) => v === now)?.[0] ?? String(now)}</Text><Glyph name="chevron" size={18} /></View>;
      case 'color': return (
        <View style={s.swatches}>{(f.path === 'theme.accent' ? [...new Set([getTheme(look.id).accent, ...(c.light ? deep : f.presets)])].slice(0, 7) : f.presets).map((p) => (
          <Pressable key={p} accessibilityRole="radio" accessibilityLabel={`${f.label} ${p}`} accessibilityState={{ checked: now === p }} onPress={() => set(f.path, p)} style={[s.swatch, { borderColor: now === p ? c.ink : 'transparent' }]}>
            <View style={[s.colour, { backgroundColor: p }]} />
          </Pressable>
        ))}</View>
      );
      case 'range': {
        const part = (Number(now) - f.min) / (f.max - f.min);
        const step = (d: number) => set(f.path, Math.min(f.max, Math.max(f.min, Math.round((Number(now) + d * f.step) * 100) / 100)));
        const less = () => step(-1), more = () => step(1);
        return (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 10 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${f.label}: less`} onPress={less} style={s.step}><Glyph name="minus" size={18} color={c.ink} /></Pressable>
            <View style={s.groove}><View style={{ height: 6, borderRadius: 3, backgroundColor: c.accent, width: `${part * 100}%` }} /></View>
            <Pressable accessibilityRole="button" accessibilityLabel={`${f.label}: more`} onPress={more} style={s.step}><Glyph name="plus" size={18} color={c.ink} /></Pressable>
          </View>
        );
      }
    }
  };
  const field = (f: SettingField, i: number) => {
    const line = i > 0 && { borderTopWidth: 1, borderTopColor: c.line }, now = getSetting(player.config, f.path);
    if (f.type === 'select') return (
      <Pressable key={f.path} accessibilityRole="button" accessibilityLabel={f.label} onPress={() => setChoosing(f)} style={({ pressed }) => [s.row, line, pressed && { backgroundColor: c.raised }]}><Text style={s.label}>{f.label}</Text>{control(f)}</Pressable>
    );
    if (f.type === 'toggle') return <View key={f.path} style={[s.row, line]}><Text style={s.label}>{f.label}</Text>{control(f)}</View>;
    return (
      <View key={f.path} style={[s.tall, line]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={s.label}>{f.label}</Text>{f.type === 'range' && <Text style={{ color: c.dim, fontSize: 15, fontVariant: ['tabular-nums'] }}>{f.max <= 3 ? `${Math.round(Number(now) * 100)}%` : String(now)}</Text>}</View>
        {control(f)}
      </View>
    );
  };

  const page = settingGroups.find((g) => g.title === section), theme = themes.find((t) => t.id === look.id) ?? themes[0];
  const back = () => { if (page) setSection(null); else onClose(); };
  useBack(active, 'settings', back);
  return (
    <>
      <View style={ui.bar}>
        <View style={{ marginLeft: -12 }}><IconButton icon="chevronLeft" label="Back" color={c.ink} size={26} onPress={back} /></View>
        <Text accessibilityRole="header" style={ui.barTitle}>{page?.title ?? 'Settings'}</Text>
      </View>
      <ScrollView key={section} contentContainerStyle={ui.list} keyboardShouldPersistTaps="handled">
        {!page && (
          <>
            <Card>
              {settingGroups.map((g, i) => (
                <Pressable key={g.title} accessibilityRole="button" onPress={() => setSection(g.title)} style={({ pressed }) => [s.section, i > 0 && { borderTopWidth: 1, borderTopColor: c.line }, pressed && { backgroundColor: c.raised }]}>
                  <Tile icon={g.title === 'Appearance' ? 'palette' : g.icon} color={i % 2 ? c.second : c.accent} size={42} />
                  <View style={{ flex: 1, gap: 1 }}><Text style={{ color: c.ink, fontSize: 16.5, fontWeight: '600' }}>{g.title}</Text><Text style={ui.detail}>{g.about}</Text></View>
                  {g.title === 'Appearance' && <View style={{ flexDirection: 'row' }}>{[theme.bg, c.accent, c.second].map((x, n) => <View key={n} style={[s.bead, { backgroundColor: x, marginLeft: n ? -7 : 0 }]} />)}</View>}
                  <Glyph name="chevron" size={18} />
                </Pressable>
              ))}
            </Card>
            <Card>
              <Pressable accessibilityRole="button" onPress={() => confirm('Reset all settings?', 'Your history and playlists stay.', 'Reset', () => { onReset(); redraw((n) => n + 1); })} style={({ pressed }) => [s.section, pressed && { backgroundColor: c.raised }]}>
                <Tile icon="replay" color={c.bad} size={42} /><Text style={{ color: c.bad, fontSize: 16.5, fontWeight: '600' }}>Reset all settings</Text>
              </Pressable>
            </Card>
          </>
        )}
        {page?.title === 'Appearance' && (
          <View style={{ paddingTop: 8 }}>
            <Text style={[ui.text, { paddingBottom: 12 }]}>A theme colours the whole app and the player.</Text>
            <View accessibilityRole="radiogroup" style={s.themes}>{themes.map((t) => <ThemeCard key={t.id} t={t} on={t.id === look.id} onPress={() => { onTheme(t.id); redraw((n) => n + 1); }} />)}</View>
          </View>
        )}
        {page && <Card title={page.title === 'Appearance' ? 'Player' : undefined}>{page.fields.map(field)}</Card>}
        {page?.title === 'Appearance' && (
          <Card title="Lists of videos">
            <View style={{ padding: 16, gap: 12 }}>
              <View pointerEvents="none" importantForAccessibility="no-hide-descendants" aria-hidden style={s.sample}><VideoRow entry={example} onPress={() => {}} /></View>
              <Pills options={layouts} on={(k) => view.layout === k} press={(layout) => view.set({ layout })} />
              <Text style={s.hint}>Details to show with each video</Text>
              <Pills many options={fields} on={(k) => view.fields.includes(k)} press={(k) => view.set({ fields: view.fields.includes(k) ? view.fields.filter((f) => f !== k) : [...view.fields, k] })} />
            </View>
          </Card>
        )}
        {page?.title === 'Subtitles' && <Text style={s.note}>Subtitles are searched on OpenSubtitles through its public service. No account or key is needed. The title of the video is sent there when you search.</Text>}
        {page?.title === 'Privacy' && (
          <>
            <Card><Option icon="close" danger label="Clear watch history" onPress={() => confirm('Clear watch history?', 'This also forgets where every video stopped.', 'Clear', () => void player.clearHistory())} /></Card>
            <Text style={s.note}>History, playlists and settings are stored only on this device.</Text>
          </>
        )}
      </ScrollView>
      {choosing && (
        <Sheet title={choosing.label} onClose={() => setChoosing(null)}>
          {choosing.options.map(([label, value]) => <Option key={label} label={label} selected={getSetting(player.config, choosing.path) === value} onPress={() => { set(choosing.path, value); setChoosing(null); }} />)}
        </Sheet>
      )}
    </>
  );
}

const s = themed(() => StyleSheet.create({
  section: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingHorizontal: 14, paddingVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 58, paddingHorizontal: 16 },
  tall: { paddingHorizontal: 16, paddingVertical: 15 },
  label: { color: c.ink, fontSize: 16, flexShrink: 1 },
  value: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, paddingTop: 10, marginLeft: -4 },
  swatch: { width: 40, height: 40, borderRadius: 20, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  colour: { width: 29, height: 29, borderRadius: 15, borderWidth: 1, borderColor: c.line },
  step: { width: 44, height: 44, borderRadius: 15, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
  groove: { flex: 1, height: 6, borderRadius: 3, backgroundColor: c.line, overflow: 'hidden' },
  hint: { color: c.dim, fontSize: 14, lineHeight: 20 },
  note: { color: c.dim, fontSize: 14, lineHeight: 20, paddingHorizontal: 16, paddingTop: 12 },
  sample: { backgroundColor: c.bg, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 4 },
  bead: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: c.panel },
  themes: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, columnGap: '3.5%' },
  theme: { width: '31%', alignItems: 'center', gap: 7 },
  mini: { width: '100%', height: 116, borderRadius: 18, borderWidth: 2.5, padding: 10, gap: 8, overflow: 'hidden' },
  stroke: { height: 4, borderRadius: 4 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pic: { width: 28, height: 18, borderRadius: 5 },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 8 },
  tick: { position: 'absolute', right: 7, top: 7, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
}));
