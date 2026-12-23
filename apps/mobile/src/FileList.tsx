import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { FlatList, RefreshControl, Text } from 'react-native';
import { formatTime, historyLabel, type HistoryEntry } from '@lumen-player/react-native';
import { details as readDetails } from './device';
import { byName, sizeText, type Details, type Entry, type Near, type Place } from './model';
import { c, Option, Row, Search, Sheet, ui } from './ui';

export type Play = (list: Entry[], entry: Entry, options?: { near?: Near[]; place?: Place; fromStart?: boolean }) => void;
export type Seen = Map<string, HistoryEntry>;

const sorts = { modified: 'Newest first', name: 'Name', watched: 'Last watched', duration: 'Longest first' } as const;
type Sort = keyof typeof sorts;
const quality = (e: Entry) => (e.width && e.height ? `${Math.min(e.width, e.height)}p` : '');
const meta = (e: Entry) => [quality(e), e.modified ? new Date(e.modified).toLocaleDateString() : ''].filter(Boolean).join(', ');

/** Folders first, then videos with a preview, their length, and where each one stopped. */
export function FileList({ places = [], entries, near, place, seen, play, onPlace, forget, refresh, header, empty }: {
  places?: Place[]; entries: Entry[]; near?: Near[]; place?: Place; seen: Seen; play: Play; onPlace?: (p: Place) => void;
  forget: (key: string) => void; refresh?: () => Promise<void>; header?: ReactElement; empty: string;
}) {
  const [query, setQuery] = useState(''), [sort, setSort] = useState<Sort>(place?.kind === 'folder' ? 'name' : 'modified');
  const [sorting, setSorting] = useState(false), [busy, setBusy] = useState(false), [about, setAbout] = useState<Entry | null>(null);
  const shown = useMemo(() => {
    const at = (e: Entry) => seen.get(e.id)?.at ?? 0;
    const by: Record<Sort, (a: Entry, b: Entry) => number> = {
      name: byName, modified: (a, b) => (b.modified ?? 0) - (a.modified ?? 0), duration: (a, b) => (b.duration ?? 0) - (a.duration ?? 0), watched: (a, b) => at(b) - at(a),
    };
    return entries.filter((e) => e.name.toLowerCase().includes(query.toLowerCase())).sort(by[sort]);
  }, [entries, query, sort, sort === 'watched' ? seen : null]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows: (Place | Entry)[] = [...places.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())), ...shown];
  return (
    <>
      <FlatList data={rows} keyExtractor={(x) => x.id} contentContainerStyle={ui.list} keyboardShouldPersistTaps="handled" initialNumToRender={10} windowSize={7}
        refreshControl={refresh && <RefreshControl refreshing={busy} tintColor={c.accent} colors={[c.accent]} onRefresh={() => { setBusy(true); void refresh().finally(() => setBusy(false)); }} />}
        ListHeaderComponent={(
          <>
            {header}
            {places.length + entries.length > 1 && (
              <Text style={[ui.text, { paddingBottom: 6 }]} onPress={() => setSorting(true)} accessibilityRole="button" accessibilityLabel={`Sort by: ${sorts[sort]}`}>
                {entries.length === 1 ? '1 video' : `${entries.length} videos`}, <Text style={{ color: c.ink }}>{sorts[sort].toLowerCase()} ▾</Text>
              </Text>
            )}
          </>
        )}
        ListEmptyComponent={<Text style={[ui.text, { paddingVertical: 12 }]}>{query ? 'Nothing here matches.' : empty}</Text>}
        renderItem={({ item }) => {
          if ('kind' in item) return <Row icon="folder" title={item.name} detail={item.count ? `${item.count} video${item.count === 1 ? '' : 's'}` : undefined} onPress={() => onPlace?.(item)} />;
          const entry = seen.get(item.id);
          return (
            <Row icon={item.thumb === '' && !item.duration ? 'audio' : 'file'} thumb={item.thumb ?? ''} title={item.name} badge={item.duration ? formatTime(item.duration) : undefined} detail={entry ? historyLabel(entry) : meta(item)} entry={entry}
              onPress={() => play(shown, item, { near, place })} action={{ icon: 'more', label: `Details of ${item.name}`, run: () => setAbout(item) }} />
          );
        }} />
      {places.length + entries.length > 6 && <Search value={query} onChange={setQuery} label={place ? 'Search this folder' : 'Search videos'} />}
      {sorting && (
        <Sheet title="Sort by" onClose={() => setSorting(false)}>
          {(Object.keys(sorts) as Sort[]).filter((k) => k !== 'duration' || entries.some((e) => e.duration)).map((k) => <Option key={k} label={sorts[k]} selected={sort === k} onPress={() => { setSort(k); setSorting(false); }} />)}
        </Sheet>
      )}
      {about && (
        <About entry={about} seen={seen.get(about.id)} onClose={() => setAbout(null)} forget={forget}
          play={(fromStart) => { setAbout(null); play(shown, about, { near, place, fromStart }); }} />
      )}
    </>
  );
}

function About({ entry, seen, play, forget, onClose }: { entry: Entry; seen?: HistoryEntry; play: (fromStart: boolean) => void; forget: (key: string) => void; onClose: () => void }) {
  const [more, setMore] = useState<Details | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => { let on = true; readDetails(entry).then((d) => { if (on) setMore(d); }, () => { if (on) setFailed(true); }); return () => { on = false; }; }, [entry]);
  const facts: [string, string | undefined | 0][] = [
    ['Length', entry.duration && formatTime(entry.duration)], ['Picture', entry.width && entry.height ? `${entry.width} × ${entry.height}` : ''],
    ['Size', more?.size && sizeText(more.size)], ['Changed', (more?.modified || entry.modified) ? new Date((more?.modified || entry.modified)!).toLocaleString() : ''],
    ['Watched', seen && historyLabel(seen)], ['Location', more?.path],
  ];
  return (
    <Sheet title={entry.name} onClose={onClose}>
      {facts.map(([k, v]) => !!v && (
        <Text key={k} selectable style={[ui.text, { paddingHorizontal: 14, paddingBottom: 6, color: c.ink }]}><Text style={{ color: c.dim }}>{k}  </Text>{v}</Text>
      ))}
      {failed && <Text style={ui.problem}>This file could not be read. It may have been moved.</Text>}
      <Option icon="play" label={seen && !seen.finished ? 'Continue' : 'Play'} onPress={() => play(false)} />
      {seen && <Option icon="replay" label="Play from the start" onPress={() => play(true)} />}
      {seen && <Option icon="close" label="Forget where it stopped" onPress={() => { forget(seen.key); onClose(); }} />}
    </Sheet>
  );
}
