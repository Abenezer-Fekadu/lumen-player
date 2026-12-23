import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { getSetting, settingGroups, type Player, type SettingField, type SubtitleProvider } from '@lumen-player/react-native';
import { confirm, useBack } from './screens';
import { c, Glyph, Heading, IconButton, Option, Pills, Row, Sheet, TextButton, ui } from './ui';
import { fields, layouts, useView } from './view';

/** Draws the settings that the player describes as data, so new ones show up here by themselves. */
export function Settings({ player, subtitles, onChange, onReset, onClose, active }: {
  player: Player; subtitles: SubtitleProvider; onChange: (path: string, value: unknown) => void; onReset: () => void; onClose: () => void; active: boolean;
}) {
  const [, redraw] = useState(0);
  const [choosing, setChoosing] = useState<Extract<SettingField, { type: 'select' }> | null>(null);
  const [key, setKey] = useState(''), [section, setSection] = useState<string | null>(null), view = useView();
  const set = (path: string, value: unknown) => { onChange(path, value); redraw((n) => n + 1); };
  const saveKey = async () => { await subtitles.setup!.save(key); setKey(''); redraw((n) => n + 1); };

  const control = (f: SettingField) => {
    const now = getSetting(player.config, f.path);
    switch (f.type) {
      case 'toggle': return <Switch accessibilityLabel={f.label} value={now === true} onValueChange={(v) => set(f.path, v)} trackColor={{ true: c.accent, false: c.line }} thumbColor={c.ink} />;
      case 'select': return (
        <Pressable accessibilityRole="button" accessibilityLabel={f.label} onPress={() => setChoosing(f)} style={s.value}>
          <Text style={{ color: c.dim, fontSize: 15 }}>{f.options.find(([, v]) => v === now)?.[0] ?? String(now)}</Text><Glyph name="chevron" size={18} />
        </Pressable>
      );
      case 'color': return (
        <View style={{ flexDirection: 'row' }}>{f.presets.map((p) => (
          <Pressable key={p} accessibilityRole="radio" accessibilityLabel={`${f.label} ${p}`} accessibilityState={{ checked: now === p }} onPress={() => set(f.path, p)} style={s.swatch}>
            <View style={[s.dot, { backgroundColor: p }, now === p && { borderWidth: 3, borderColor: c.bg, outlineWidth: 2, outlineColor: c.ink }]} />
          </Pressable>
        ))}</View>
      );
      case 'range': {
        const step = (d: number) => set(f.path, Math.min(f.max, Math.max(f.min, Math.round((Number(now) + d * f.step) * 100) / 100)));
        return (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${f.label}: less`} onPress={() => step(-1)} style={s.step}><Text style={s.stepText}>−</Text></Pressable>
            <Text style={{ color: c.ink, minWidth: 40, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{f.max <= 3 ? `${Math.round(Number(now) * 100)}%` : String(now)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`${f.label}: more`} onPress={() => step(1)} style={s.step}><Text style={s.stepText}>+</Text></Pressable>
          </View>
        );
      }
    }
  };

  const page = settingGroups.find((g) => g.title === section);
  const back = () => { if (page) setSection(null); else onClose(); };
  useBack(active, back);
  return (
    <>
      <View style={ui.bar}>
        <View style={{ marginLeft: -12 }}><IconButton icon="chevronLeft" label="Back" color={c.ink} size={26} onPress={back} /></View>
        <Text accessibilityRole="header" style={ui.barTitle}>{page?.title ?? 'Settings'}</Text>
      </View>
      <ScrollView key={section} contentContainerStyle={ui.list} keyboardShouldPersistTaps="handled">
        {!page && settingGroups.map((g) => <Row key={g.title} icon={g.icon} title={g.title} detail={g.about} onPress={() => setSection(g.title)} />)}
        {!page && (
          <View style={{ gap: 20, paddingTop: 24, alignItems: 'flex-start' }}>
            <TextButton label="Reset all settings" onPress={() => confirm('Reset all settings?', 'Your history and playlists stay.', 'Reset', () => { onReset(); redraw((n) => n + 1); })} />
          </View>
        )}
        {page?.title === 'Appearance' && <Heading title="Player" />}
        {page?.fields.map((f) => <View key={f.path} style={s.row}><Text style={s.label}>{f.label}</Text>{control(f)}</View>)}
        {page?.title === 'Appearance' && (
          <>
            <Heading title="Lists of videos" />
            <Pills options={layouts} on={(k) => view.layout === k} press={(layout) => view.set({ layout })} />
            <Text style={[s.hint, { paddingVertical: 10 }]}>Details to show with each video</Text>
            <Pills many options={fields} on={(k) => view.fields.includes(k)} press={(k) => view.set({ fields: view.fields.includes(k) ? view.fields.filter((f) => f !== k) : [...view.fields, k] })} />
          </>
        )}
        {page?.title === 'Subtitles' && subtitles.setup && (
          <View style={{ gap: 8, paddingVertical: 12 }}>
            <Text style={s.label}>{subtitles.setup.label}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput value={key} onChangeText={setKey} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder={subtitles.setup.ready() ? 'Key saved' : 'Paste your key'} placeholderTextColor={c.dim} accessibilityLabel={subtitles.setup.label} style={ui.input} />
              <Pressable accessibilityRole="button" onPress={() => void saveKey()} style={ui.small}><Text style={ui.primaryText}>Save</Text></Pressable>
            </View>
            <Text style={s.hint}>{subtitles.setup.hint}</Text>
          </View>
        )}
        {page?.title === 'Privacy' && (
          <View style={{ gap: 20, paddingTop: 18, alignItems: 'flex-start' }}>
            <TextButton label="Clear watch history" onPress={() => confirm('Clear watch history?', 'This also forgets where every video stopped.', 'Clear', () => void player.clearHistory())} />
            <Text style={s.hint}>History, playlists, settings and your subtitle key are stored only on this device.</Text>
          </View>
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

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52, borderTopWidth: 1, borderTopColor: c.line },
  label: { color: c.ink, fontSize: 16, flexShrink: 1 },
  value: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48 },
  swatch: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 24, height: 24, borderRadius: 12 },
  step: { width: 40, height: 40, borderRadius: 12, backgroundColor: c.panel, alignItems: 'center', justifyContent: 'center' },
  stepText: { color: c.ink, fontSize: 20 },
  hint: { color: c.dim, fontSize: 14, lineHeight: 20 },
});
