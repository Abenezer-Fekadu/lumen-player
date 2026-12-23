import { memo, useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';
import { formatTime, historyLabel, type HistoryEntry } from '@lumen-player/react-native';
import { isAudio, sizeText, type Details, type Entry, type Near, type Place } from './model';
import { useShown, type Tools } from './tools';
import { infoOf, qualityOf, useInfo, useView, type Field } from './view';
import { c, Option, Row, Sheet, TextButton, ui, useStable } from './ui';

export type Play = (list: Entry[], entry: Entry, options?: { near?: Near[]; place?: Place; fromStart?: boolean }) => void;
export type Seen = Map<string, HistoryEntry>;

const isLink = (e: Entry) => /^https?:/.test(e.ref);

const dates = new Intl.DateTimeFormat(); // making one for every row is slow

/** One video, with as much about it as the viewer asked for. Drawn again only when something about it changes. */
export const VideoRow = memo(function VideoRow({ entry, seen, checked, onPress, onMore }: { entry: Entry; seen?: HistoryEntry; checked?: boolean; onPress: (e: Entry) => void; onMore?: (e: Entry) => void }) {
  const { layout, fields } = useView(), info = useInfo(entry, fields.includes('size') || fields.includes('folder') || (!entry.modified && fields.includes('date')));
  const date = entry.modified || info?.modified, text: Record<Field, string | undefined | false> = {
    quality: qualityOf(entry), resolution: !!entry.width && !!entry.height && `${entry.width} × ${entry.height}`, size: !!info?.size && sizeText(info.size),
    date: !!date && dates.format(date), format: /\.(\w{2,4})$/.exec(entry.name)?.[1].toUpperCase(), folder: info?.path.split('/').at(-2),
  };
  const compact = layout === 'compact';
  return (
    <Row icon={isLink(entry) ? 'globe' : isAudio(entry.name) ? 'audio' : 'file'} thumb={compact ? undefined : entry.thumb ?? ''} large={layout === 'large'} title={entry.name}
      badge={!compact && entry.duration ? formatTime(entry.duration) : undefined} detail={[compact && entry.duration ? formatTime(entry.duration) : '', ...(Object.keys(text) as Field[]).filter((f) => fields.includes(f)).map((f) => text[f])].filter(Boolean).join('\u00a0· ')}
      note={seen && historyLabel(seen)} entry={seen} checked={checked}
      onPress={() => onPress(entry)} action={onMore && { icon: 'more', label: `Details of ${entry.name}`, run: () => onMore(entry) }} />
  );
});

const NONE: Place[] = [];
/** Folders first, then videos with a preview, their length, and where each one stopped. */
export function FileList({ places = NONE, entries, near, place, tools, seen, play, onPlace, forget, addTo, refresh, header, empty, extra }: {
  places?: Place[]; entries: Entry[]; near?: Near[]; place?: Place; tools: Tools; seen: Seen; play: Play; onPlace?: (p: Place) => void;
  forget: (key: string) => void; addTo?: (entry: Entry) => void; refresh?: () => Promise<void>; header?: ReactElement; empty: string;
  /** More choices for a file, shown with its details. */
  extra?: (entry: Entry, close: () => void) => ReactNode;
}) {
  const [busy, setBusy] = useState(false), [about, setAbout] = useState<Entry | null>(null);
  const shown = useShown(entries, tools, seen), narrowed = tools.filtered || !!tools.search.value;
  const query = tools.search.value;
  const rows = useMemo((): (Place | Entry)[] => [...(tools.filtered ? [] : places.filter((p) => tools.match(p.name))), ...shown], [places, shown, tools.filtered, query]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = useStable((entry: Entry) => play(shown, entry, { near, place })), into = useStable((p: Place) => onPlace?.(p));
  const draw = useCallback(({ item }: { item: Place | Entry }) => ('kind' in item
    ? <Row icon="folder" title={item.name} onPress={() => into(item)} />
    : <VideoRow entry={item} seen={seen.get(item.id)} onPress={start} onMore={setAbout} />), [seen, start, into]);
  return (
    <>
      <FlatList data={rows} keyExtractor={(x) => x.id} contentContainerStyle={ui.list} keyboardShouldPersistTaps="handled" initialNumToRender={8} maxToRenderPerBatch={8} windowSize={5}
        refreshControl={refresh && <RefreshControl refreshing={busy} tintColor={c.accent} colors={[c.accent]} onRefresh={() => { setBusy(true); void refresh().finally(() => setBusy(false)); }} />}
        ListHeaderComponent={(
          <>
            {header}
            {entries.length > 0 && (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 6 }}>
                <Text style={ui.text}>{narrowed ? `${shown.length} of ${entries.length} videos` : entries.length === 1 ? '1 video' : `${entries.length} videos`}</Text>
                {narrowed && <TextButton label="Show all" onPress={tools.clear} />}
              </View>
            )}
          </>
        )}
        ListEmptyComponent={<Text style={[ui.text, { paddingVertical: 12 }]}>{narrowed ? 'Nothing here matches.' : empty}</Text>}
        renderItem={draw} />
      {tools.sheet}
      {about && (
        <About entry={about} seen={seen.get(about.id)} onClose={() => setAbout(null)} forget={forget} addTo={addTo} extra={extra?.(about, () => setAbout(null))}
          play={(fromStart) => { setAbout(null); play(shown, about, { near, place, fromStart }); }} />
      )}
    </>
  );
}

function About({ entry, seen, play, forget, addTo, extra, onClose }: { addTo?: (entry: Entry) => void; extra?: ReactNode; entry: Entry; seen?: HistoryEntry; play: (fromStart: boolean) => void; forget: (key: string) => void; onClose: () => void }) {
  const [more, setMore] = useState<Details | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => { if (isLink(entry)) return; let on = true; infoOf(entry).then((d) => { if (on) setMore(d); }, () => { if (on) setFailed(true); }); return () => { on = false; }; }, [entry]);
  const facts: [string, string | undefined | 0][] = [
    ['Length', entry.duration && formatTime(entry.duration)], ['Picture', entry.width && entry.height ? `${entry.width} × ${entry.height}, ${qualityOf(entry)}` : ''],
    ['Format', isLink(entry) ? '' : /\.(\w{2,4})$/.exec(entry.name)?.[1].toUpperCase()],
    ['Size', more?.size && sizeText(more.size)], ['Changed', (more?.modified || entry.modified) ? new Date((more?.modified || entry.modified)!).toLocaleString() : ''],
    ['Watched', seen && historyLabel(seen)], ['Location', isLink(entry) ? entry.ref : more?.path],
  ];
  return (
    <Sheet title={entry.name} onClose={onClose}>
      {facts.map(([k, v]) => !!v && (
        <Text key={k} selectable style={[ui.text, { paddingHorizontal: 14, paddingBottom: 6, color: c.ink }]}><Text style={{ color: c.dim }}>{k}  </Text>{v}</Text>
      ))}
      {failed && <Text style={ui.problem}>This file could not be read. It may have been moved.</Text>}
      <Option icon="play" label={seen && !seen.finished ? 'Continue' : 'Play'} onPress={() => play(false)} />
      {seen && <Option icon="replay" label="Play from the start" onPress={() => play(true)} />}
      {addTo && <Option icon="list" label="Add to playlist" onPress={() => { onClose(); addTo(entry); }} />}
      {extra}
      {seen && <Option icon="close" label="Forget where it stopped" onPress={() => { forget(seen.key); onClose(); }} />}
    </Sheet>
  );
}
