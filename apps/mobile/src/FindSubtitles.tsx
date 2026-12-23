import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { parseTitle, subtitleLanguages, SubtitleError, type Player, type SubtitleProvider, type SubtitleResult } from '@lumen-player/react-native';
import { toItems } from './files';
import { base, type Entry } from './model';
import { Ask, c, Glyph, HeadThumb, Option, Sheet, Tile, ui } from './ui';

/** Finds and keeps subtitles for a video before it is opened. They are on when it plays. */
export function FindSubtitles({ entry, player, provider, onClose }: { entry: Entry; player: Player; provider: SubtitleProvider; onClose: () => void }) {
  const { labels } = player;
  const [language, setLanguage] = useState(player.config.preferredTextLanguage ?? 'en'), [choosing, setChoosing] = useState(false);
  // Every press searches, also for the same title: the last answer may have been a lost connection.
  const [asked, ask] = useState({ query: base(entry.name) });
  const [found, setFound] = useState<SubtitleResult[] | null>(null);
  const [note, setNote] = useState(''), [busy, setBusy] = useState(''), [done, setDone] = useState('');
  const turn = useRef(0), item = toItems([entry])[0];
  const wrong = (e: unknown) => labels.subtitleErrors[e instanceof SubtitleError ? e.code : 'network'];
  useEffect(() => {
    const mine = ++turn.current;
    setFound(null); setNote(''); setDone('');
    provider.search({ ...parseTitle(asked.query), language, item }).then(
      (list) => { if (mine === turn.current) { setFound(list); if (!list.length) setNote(labels.noSubtitles); } },
      (e: unknown) => { if (mine === turn.current) { setFound([]); setNote(wrong(e)); } });
    return () => { turn.current++; };
  }, [asked, language]); // eslint-disable-line react-hooks/exhaustive-deps
  const get = async (r: SubtitleResult) => {
    if (busy) return;
    setBusy(r.id); setNote('');
    try {
      await player.addSubtitleFor(item, { label: r.label, language: r.language, content: await provider.download(r) });
      setDone(r.id);
      setNote('Added. It is on when you play this video.');
    } catch (e) { setNote(wrong(e)); }
    setBusy('');
  };
  const name = subtitleLanguages.find(([code]) => code === language)?.[1] ?? language;
  if (choosing) return (
    <Sheet title="Language" onClose={onClose} onBack={() => setChoosing(false)}>
      {subtitleLanguages.map(([code, label]) => <Option key={code} label={label} selected={code === language} onPress={() => { setLanguage(code); setChoosing(false); }} />)}
    </Sheet>
  );
  return (
    <Sheet title="Find subtitles" onClose={onClose} lead={<HeadThumb uri={entry.thumb} icon="subtitles" />}>
      <Ask label="Title of the video" button="Search" value={asked.query} quiet busy={!found} onSubmit={(query) => ask({ query })} />
      <Pressable accessibilityRole="button" onPress={() => setChoosing(true)} style={({ pressed }) => [ui.option, pressed && { opacity: 0.6 }]}>
        <Tile icon="globe" /><Text style={{ color: c.ink, fontSize: 16, flex: 1 }}>Language</Text><Text style={{ color: c.dim, fontSize: 15 }}>{name}</Text><Glyph name="chevron" size={18} />
      </Pressable>
      {!found && <Text accessibilityLiveRegion="polite" style={[ui.text, { paddingHorizontal: 14, paddingVertical: 8 }]}>{labels.searching}</Text>}
      {!!note && <Text accessibilityLiveRegion="polite" style={[ui.text, { paddingHorizontal: 14, paddingVertical: 8, color: done ? c.accent : c.dim }]}>{note}</Text>}
      {found?.length === 0 && note === labels.noSubtitles && language !== 'en' && <Option icon="search" label={labels.searchIn.replace('{n}', 'English')} onPress={() => setLanguage('en')} />}
      {found?.map((r) => (
        <Pressable key={r.id} accessibilityRole="button" onPress={() => void get(r)} style={({ pressed }) => [ui.option, { backgroundColor: done === r.id ? c.raised : undefined }, pressed && { opacity: 0.6 }]}>
          <View style={{ flex: 1, gap: 2 }}><Text numberOfLines={2} style={{ color: c.ink, fontSize: 15, lineHeight: 20 }}>{r.label}</Text>{!!r.detail && <Text style={ui.detail}>{r.detail}</Text>}</View>
          {busy === r.id ? <ActivityIndicator size="small" color={c.accent} /> : done === r.id && <Glyph name="check" color={c.accent} size={20} />}
        </Pressable>
      ))}
    </Sheet>
  );
}
