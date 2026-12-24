import { useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { findSettings, getSetting, getTheme, matters, offered, settingGroups, settingParts, SubtitleText, themes, widget, type AppTheme, type Player, type SettingField, type SettingGroup, type Where } from '@lumen-player/react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { About } from './About';
import { News } from './News';
import { VideoRow } from './FileList';
import type { Entry } from './model';
import { FolderChoice } from './folders';
import { appIcon, setAppIcon } from './device';
import { festiveChoices, useFestive } from './season';
import { useBack, type Phone } from './screens';
import { themed, useLook } from './theme';
import { c, Card, confirm, Glyph, IconButton, Option, Pills, Sheet, Tile, Toggle, ui } from './ui';
import { version, type Updates } from './updates';
import { fields, layouts, useView } from './view';

/** Accents that can be read on a light page. */
const deep = ['#2f5fdd', '#ab441c', '#b3264f', '#7a3ddb', '#1d7044', '#14171f'];
const example: Entry = { id: 'example', ref: 'https://example', name: 'Your videos will look like this', duration: 2710, width: 1920, height: 1080, modified: Date.UTC(2024, 11, 24), size: 1_420_000_000, path: 'Movies/Trips/example.mp4', thumb: '' };

/** Puts the widget on the home screen. Not every phone lets an app offer that. */
function WidgetOffer() {
  const [can] = useState(widget.canOffer);
  if (!can) return null;
  return (
    <Card title="Widget">
      <Option icon="plus" label="Add to home screen" onPress={() => void widget.offer()} />
      <Text style={s.widget}>Shows what plays, with its cover and buttons, in the colours of your theme. Drag its edges to make it bigger.</Text>
    </Card>
  );
}
/** Looks of the app icon, see plugins/icons.js. */
const icons = [['black', 'Classic', require('../assets/icons/black.png')], ['gold', 'Gold', require('../assets/icons/gold.png')], ['aurora', 'Aurora', require('../assets/icons/aurora.png')], ['pearl', 'Pearl', require('../assets/icons/pearl.png')]] as [string, string, number][];
function IconChoice() {
  const [now, setNow] = useState(appIcon);
  if (now === null) return null;
  return (
    <Card title="App icon">
      <View accessibilityRole="radiogroup" style={s.icons}>{icons.map(([id, name, picture]) => (
        <Pressable key={id} accessibilityRole="radio" accessibilityLabel={`${name} icon`} accessibilityState={{ checked: now === id }} onPress={() => { setAppIcon(id); setNow(id); }} style={({ pressed }) => [{ alignItems: 'center', gap: 7 }, pressed && { opacity: 0.7 }]}>
          <View style={[s.iconRim, now === id && { borderColor: c.accent }]}><Image source={picture} style={s.appIcon} /></View>
          <Text style={{ color: now === id ? c.accent : c.ink, fontSize: 13, fontWeight: now === id ? '700' : '500' }}>{name}</Text>
        </Pressable>
      ))}</View>
      <Text style={[s.hint, { paddingHorizontal: 16, paddingBottom: 14 }]}>The home screen may take a few seconds to show it.</Text>
    </Card>
  );
}
function SeasonChoice() {
  const { choice, set } = useFestive();
  return (
    <Card title="Christmas">
      <View style={{ padding: 16, gap: 12 }}>
        <Pills options={festiveChoices} on={(k) => choice === k} press={set} />
        <Text style={s.hint}>Snow and lights in the lists of the app. In season is from 1 December to 7 January. It never snows on your videos.</Text>
      </View>
    </Card>
  );
}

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

/** The pages, by what they are about. */
const shelves: [title: string, pages: string[]][] = [['Player', ['Playback', 'Audio', 'Gestures', 'Buttons']], ['Look', ['Appearance', 'Subtitles']], ['Battery and privacy', ['Battery', 'Privacy']]];
const aboutLine = `Version ${version}, updates, libraries`, ABOUT = 'About', NEWS = 'What is new', FOLDERS = 'Folders';
const where: Where = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web';

/** Draws the settings that the player describes as data, so new ones show up here by themselves. */
export function Settings({ player, phone, onTheme, onChange, onReset, updates, onUpdates, onClose, active }: {
  player: Player; phone: Phone; onTheme: (id: string) => void; onChange: (path: string, value: unknown) => void; onReset: () => void; updates: Updates; onUpdates: () => void; onClose: () => void; active: boolean;
}) {
  const [, redraw] = useState(0), { look } = useLook();
  const [choosing, setChoosing] = useState<Extract<SettingField, { type: 'select' }> | null>(null);
  const [section, setSection] = useState<string | null>(null), view = useView();
  const [query, setQuery] = useState('');
  const set = (path: string, value: unknown) => { onChange(path, value); redraw((n) => n + 1); };

  const control = (f: SettingField) => {
    const now = f.path === 'theme.accent' ? c.accent : getSetting(player.config, f.path);
    switch (f.type) {
      case 'toggle': return <Toggle label={f.label} on={now === true} onChange={(v) => set(f.path, v)} />;
      case 'select': return <View style={s.value}><Text numberOfLines={1} style={{ color: c.dim, fontSize: 15 }}>{f.options.find(([, v]) => v === now)?.[0] ?? String(now)}</Text><Glyph name="chevron" size={18} /></View>;
      case 'color': return (
        <View style={s.swatches}>{(f.path === 'theme.accent' ? [...new Set([getTheme(look.id).accent, ...(c.light ? deep : f.presets)])].slice(0, 7) : f.presets).map((p) => (
          <Pressable key={p} accessibilityRole="radio" accessibilityLabel={`${f.label} ${(f.path === 'theme.accent' ? undefined : f.names?.[f.presets.indexOf(p)]) ?? p}`} accessibilityState={{ checked: now === p }} onPress={() => set(f.path, p)} style={[s.swatch, { borderColor: now === p ? c.ink : 'transparent' }]}>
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
    if (f.type === 'select' && f.chips) return (
      <View key={f.path} accessibilityRole="radiogroup" accessibilityLabel={f.label} style={[s.row, line]}>
        {f.icon && <Glyph name={f.icon} size={20} color={c.accent} />}<Text style={[s.label, { flex: 1 }]}>{f.label}</Text>
        <View style={s.parts}>{f.options.map(([label, value]) => (
          <Pressable key={label} accessibilityRole="radio" accessibilityLabel={`${f.label}: ${label}`} accessibilityState={{ checked: value === now }} onPress={() => set(f.path, value)} style={[s.part, value === now && { backgroundColor: c.accent }]}>
            <Text maxFontSizeMultiplier={1.15} style={{ color: value === now ? c.onAccent : c.dim, fontSize: 13, fontWeight: '600' }}>{label}</Text>
          </Pressable>
        ))}</View>
      </View>
    );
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
  const back = () => { if (section) setSection(section === NEWS ? ABOUT : null); else if (query) setQuery(''); else onClose(); };
  const found = findSettings(query, where), native = (f: SettingField) => offered(f, where);
  const works = (title: string) => settingGroups.some((g) => g.title === title && g.fields.some(native));
  const wanted = query.trim().toLowerCase();
  const looksFit = !!wanted && 'widget home screen app icon gold aurora pearl logo christmas snow lights season festive theme'.split(' ').some((w) => w.startsWith(wanted));
  const pages = wanted ? settingGroups.filter((g) => works(g.title) && `${g.title} ${g.about}`.toLowerCase().includes(wanted) || (g.title === 'Appearance' && looksFit)) : [];
  const foldersFit = !!wanted && 'folders hide hidden exclude show library whatsapp'.includes(wanted);
  const aboutFits = !!wanted && `${ABOUT} updates version libraries licences device github what is new release notes`.toLowerCase().includes(wanted);
  useBack(active, 'settings', back);
  const link = (g: SettingGroup, i: number) => (
    <Pressable key={g.title} accessibilityRole="button" onPress={() => setSection(g.title)} style={({ pressed }) => [s.section, i > 0 && s.line, pressed && { backgroundColor: c.raised }]}>
      <Tile icon={g.title === 'Appearance' ? 'palette' : g.icon} color={i % 2 ? c.second : c.accent} size={42} />
      <View style={{ flex: 1, gap: 1 }}><Text style={s.name}>{g.title}</Text><Text style={ui.detail}>{g.about}</Text></View>
      {g.title === 'Appearance' && <View style={{ flexDirection: 'row' }}>{[theme.bg, c.accent, c.second].map((x, n) => <View key={n} style={[s.bead, { backgroundColor: x, marginLeft: n ? -7 : 0 }]} />)}</View>}
      <Glyph name="chevron" size={18} />
    </Pressable>
  );
  const left = phone.folders.length - phone.albums.length;
  const foldersRow = (
    <Pressable key={FOLDERS} accessibilityRole="button" onPress={() => setSection(FOLDERS)} style={({ pressed }) => [s.section, pressed && { backgroundColor: c.raised }]}>
      <Tile icon="folder" size={42} />
      <View style={{ flex: 1, gap: 1 }}><Text style={s.name}>{FOLDERS}</Text><Text style={ui.detail}>{left ? `${left} hidden` : 'Choose which ones are listed'}</Text></View>
      <Glyph name="chevron" size={18} />
    </Pressable>
  );
  const aboutRow = (i: number) => (
    <Pressable key={ABOUT} accessibilityRole="button" onPress={() => setSection(ABOUT)} style={({ pressed }) => [s.section, i > 0 && s.line, pressed && { backgroundColor: c.raised }]}>
      <Tile icon="info" size={42} />
      <View style={{ flex: 1, gap: 1 }}><Text style={s.name}>{ABOUT}</Text><Text style={ui.detail}>{updates.release ? `Version ${updates.release.version} is here` : aboutLine}</Text></View>
      {updates.release && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.accent }} />}
      <Glyph name="chevron" size={18} />
    </Pressable>
  );
  return (
    <>
      <View style={ui.bar}>
        <View style={{ marginLeft: -12 }}><IconButton icon="chevronLeft" label="Back" color={c.ink} size={26} onPress={back} /></View>
        <Text accessibilityRole="header" style={ui.barTitle}>{section ?? 'Settings'}</Text>
      </View>
      {page?.title === 'Subtitles' && (
        // Stays in view, so that every change can be seen as it is made.
        <View style={s.preview} accessible accessibilityLabel="Example of a subtitle">
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs><LinearGradient id="scene" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#3b5f8a" /><Stop offset="0.5" stopColor="#c98a5b" /><Stop offset="1" stopColor="#f3d9a4" /></LinearGradient></Defs>
            <Rect width="100%" height="100%" fill="url(#scene)" />
          </Svg>
          <View style={{ paddingBottom: 6 + player.config.subtitles.position * 130 }}><SubtitleText config={player.config} size={17 * player.config.subtitles.scale}>This is how subtitles look</SubtitleText></View>
        </View>
      )}
      <ScrollView key={section} contentContainerStyle={ui.list} keyboardShouldPersistTaps="handled">
        {!section && (
          <>
            <View style={s.search}>
              <Glyph name="search" size={19} />
              <TextInput value={query} onChangeText={setQuery} placeholder="Search settings" placeholderTextColor={c.dim} accessibilityLabel="Search settings" autoCorrect={false} returnKeyType="search" style={ui.searchInput} />
              {!!query && <IconButton icon="close" label="Clear search" size={16} onPress={() => setQuery('')} />}
            </View>
            {!wanted && shelves.map(([title, names]) => <Card key={title} title={title}>{names.filter(works).map((name, i) => link(settingGroups.find((g) => g.title === name)!, i))}</Card>)}
            {!wanted ? <Card title="Library">{foldersRow}</Card> : foldersFit && <Card title="Library">{foldersRow}</Card>}
            {(pages.length > 0 || aboutFits) && <Card title="Pages">{pages.map(link)}{aboutFits && aboutRow(pages.length)}</Card>}
            {found.map((g) => <Card key={g.title} title={g.title}>{g.fields.map(field)}</Card>)}
            {!!wanted && !found.length && !pages.length && !aboutFits && <Text style={s.none}>{`No setting is called “${query.trim()}”.`}</Text>}
            {!wanted && <Card title="App">{aboutRow(0)}
              <Pressable accessibilityRole="button" onPress={() => confirm('Reset all settings?', 'Your history and playlists stay.', 'Reset', () => { onReset(); redraw((n) => n + 1); }, undefined, 'replay')} style={({ pressed }) => [s.section, s.line, pressed && { backgroundColor: c.raised }]}>
                <Tile icon="replay" color={c.bad} size={42} /><Text style={{ color: c.bad, fontSize: 16.5, fontWeight: '600' }}>Reset all settings</Text>
              </Pressable>
            </Card>}
          </>
        )}
        {page?.title === 'Appearance' && (
          <View style={{ paddingTop: 8 }}>
            <Text style={[ui.text, { paddingBottom: 12 }]}>A theme colours the whole app and the player.</Text>
            <View accessibilityRole="radiogroup" style={s.themes}>{themes.map((t) => <ThemeCard key={t.id} t={t} on={t.id === look.id} onPress={() => { onTheme(t.id); redraw((n) => n + 1); }} />)}</View>
            <IconChoice />
            <WidgetOffer />
            <SeasonChoice />
          </View>
        )}
        {section === FOLDERS && (
          <>
            <Card title="Folders to show"><FolderChoice phone={phone} /></Card>
            <Text style={s.note}>Videos in a folder that is switched off leave every list. The files stay on your phone.</Text>
          </>
        )}
        {section === ABOUT && <About updates={updates} onUpdates={onUpdates} onNews={() => setSection(NEWS)} />}
        {section === NEWS && <News updates={updates} onUpdates={onUpdates} />}
        {page && settingParts(page).map((part) => <Card key={part.title} title={part.title}>{part.fields.filter((f) => native(f) && matters(player.config, f)).map(field)}</Card>)}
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
        {page?.title === 'Audio' && <Text style={s.note}>With sound only the picture is not decoded, which saves battery. The button with a film frame at the top of the player brings it back. Silent parts are only left out while there is no picture.</Text>}
        {page?.title === 'Audio' && <Text style={s.note}>Lyrics come from LRCLIB, a free public service. The name of the song and its artist are sent there when a song starts, and the lyrics are then kept on this device. Turn off "Look for lyrics when a song starts" to send them only when you open the lyrics yourself. In incognito mode that is always so.</Text>}
        {page?.title === 'Subtitles' && <Text style={s.note}>Subtitles are searched on OpenSubtitles through its public service. No account or key is needed. The title of the video is sent there when you search.</Text>}
        {page?.title === 'Privacy' && (
          <>
            <Card><Option icon="trash" danger label="Clear watch history" onPress={() => confirm('Clear watch history?', 'This also forgets where every video stopped.', 'Clear', () => void player.clearHistory())} /></Card>
            <Text style={s.note}>In incognito mode the history, the place where a video stopped and your choices in the player are not written down. What was saved before stays.</Text>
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
  preview: { height: 150, marginHorizontal: 20, borderRadius: 22, overflow: 'hidden', justifyContent: 'flex-end', alignItems: 'center' },
  section: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingHorizontal: 14, paddingVertical: 10 },
  line: { borderTopWidth: 1, borderTopColor: c.line },
  name: { color: c.ink, fontSize: 16.5, fontWeight: '600' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, marginTop: 6, paddingLeft: 16, borderRadius: 18, backgroundColor: c.panel },
  none: { color: c.dim, fontSize: 15, textAlign: 'center', paddingTop: 40 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 58, paddingHorizontal: 16 },
  tall: { paddingHorizontal: 16, paddingVertical: 15 },
  label: { color: c.ink, fontSize: 16, flexShrink: 1 },
  parts: { flexDirection: 'row', padding: 3, borderRadius: 12, backgroundColor: c.raised },
  part: { height: 32, justifyContent: 'center', paddingHorizontal: 9, borderRadius: 9 },
  value: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 1, paddingTop: 10, marginLeft: -4 },
  swatch: { width: 40, height: 40, borderRadius: 20, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  colour: { width: 29, height: 29, borderRadius: 15, borderWidth: 1, borderColor: c.line },
  step: { width: 44, height: 44, borderRadius: 15, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
  groove: { flex: 1, height: 6, borderRadius: 3, backgroundColor: c.line, overflow: 'hidden' },
  hint: { color: c.dim, fontSize: 14, lineHeight: 20 },
  note: { color: c.dim, fontSize: 14, lineHeight: 20, paddingHorizontal: 16, paddingTop: 12 },
  icons: { flexDirection: 'row', justifyContent: 'space-between', padding: 16, paddingBottom: 12 },
  iconRim: { padding: 3, borderRadius: 21, borderWidth: 2.5, borderColor: 'transparent' }, appIcon: { width: 58, height: 58, borderRadius: 15 },
  sample: { backgroundColor: c.bg, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 4 },
  widget: { color: c.dim, fontSize: 14, lineHeight: 20, paddingHorizontal: 16, paddingBottom: 14 },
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
