import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { byName, type Entry } from './model';
import { Pills, Sheet, ui, type BarSearch } from './ui';
import { fields, layouts, qualityOf, useSizes, useView } from './view';
import type { Seen } from './FileList';

const sorts = { added: 'My order', modified: 'Newest first', name: 'Name', watched: 'Last watched', duration: 'Longest first', size: 'Largest first' } as const;
const watched = { all: 'All', new: 'Not watched', started: 'Started', finished: 'Watched' } as const;
const lengths = { all: 'Any length', short: 'Under 10 minutes', medium: '10 to 60 minutes', long: 'Over an hour' } as const;
const qualities = { all: 'Any quality', '4K': '4K', hd: '1080p or 1440p', sd: '720p or less' } as const;
type Sort = keyof typeof sorts;

/** Search, sorting and filters for one screen: the state, what the top bar needs, and the sheet to choose from. */
export function useTools(start: Sort = 'modified') {
  const [query, setQuery] = useState<string | null>(null), [open, setOpen] = useState(false);
  const [sort, setSort] = useState<Sort>(start), [state, setState] = useState<keyof typeof watched>('all'), [length, setLength] = useState<keyof typeof lengths>('all'), [quality, setQuality] = useState<keyof typeof qualities>('all');
  const view = useView();
  const filtered = state !== 'all' || length !== 'all' || quality !== 'all';
  const search: BarSearch = { value: query, set: setQuery };
  const match = (name: string) => !query || name.toLowerCase().includes(query.trim().toLowerCase());
  return {
    search, match, sort, state, length, quality, filtered, open: () => setOpen(true),
    clear: () => { setQuery(null); setState('all'); setLength('all'); setQuality('all'); },
    sheet: open && (
      <Sheet title="View and filter" onClose={() => setOpen(false)}>
        <View style={{ paddingHorizontal: 12, paddingBottom: 8, marginTop: -12 }}>
          <Text style={ui.group}>Show as</Text>
          <Pills options={layouts} on={(k) => view.layout === k} press={(layout) => view.set({ layout })} />
          <Text style={ui.group}>Details in the list</Text>
          <Pills many options={fields} on={(k) => view.fields.includes(k)} press={(k) => view.set({ fields: view.fields.includes(k) ? view.fields.filter((f) => f !== k) : [...view.fields, k] })} />
          <Text style={ui.group}>Sort by</Text>
          <Pills options={sorts} keys={(Object.keys(sorts) as Sort[]).filter((k) => k !== 'added' || start === 'added')} on={(k) => sort === k} press={setSort} />
          <Text style={ui.group}>Only show</Text>
          <Pills options={watched} on={(k) => state === k} press={(k) => setState(k)} />
          <Text style={ui.group}>Length</Text>
          <Pills options={lengths} on={(k) => length === k} press={(k) => setLength(k)} />
          <Text style={ui.group}>Quality</Text>
          <Pills options={qualities} keys={['all', '4K', 'hd', 'sd']} on={(k) => quality === k} press={setQuality} />
        </View>
      </Sheet>
    ),
  };
}
export type Tools = ReturnType<typeof useTools>;

export function useShown(entries: Entry[], tools: Tools, seen: Seen): Entry[] {
  const { sort, state, length, quality, search: { value: query } } = tools;
  const sizes = useSizes(entries, sort === 'size' && entries.some((e) => e.size === undefined));
  return useMemo(() => {
    const at = (e: Entry) => seen.get(e.id)?.at ?? 0;
    const by: Record<Sort, (a: Entry, b: Entry) => number> = {
      added: () => 0, size: (a, b) => (b.size ?? sizes?.get(b.id) ?? 0) - (a.size ?? sizes?.get(a.id) ?? 0), name: byName, modified: (a, b) => (b.modified ?? 0) - (a.modified ?? 0), duration: (a, b) => (b.duration ?? 0) - (a.duration ?? 0), watched: (a, b) => at(b) - at(a),
    };
    return entries.filter((e) => {
      const h = seen.get(e.id), min = (e.duration || h?.duration || 0) / 60, q = qualityOf(e);
      return tools.match(e.name)
        && (state === 'all' || (state === 'new' ? !h : state === 'finished' ? !!h?.finished : !!h && !h.finished))
        && (length === 'all' || (min > 0 && (length === 'short' ? min < 10 : length === 'medium' ? min >= 10 && min <= 60 : min > 60)))
        && (quality === 'all' || (!!q && (quality === '4K' ? q === '4K' : quality === 'hd' ? q === '1080p' || q === '1440p' : !/4K|1080p|1440p/.test(q))));
    }).sort(by[sort]);
  }, [entries, sort, state, length, quality, query, seen, sizes]); // eslint-disable-line react-hooks/exhaustive-deps
}
