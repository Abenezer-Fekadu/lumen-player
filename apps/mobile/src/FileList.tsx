import { memo, useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { RefreshControl, Text, View } from 'react-native';
import { factsOf, factTexts, formatTime, historyLabel, type HistoryEntry, type MediaFacts, type Tone } from '@lumen-player/react-native';
import { addressOf } from './device';
import { isHome } from './homes';
import { isAudio, sizeText, type Details, type Entry, type Near, type Place } from './model';
import { useShown, type Tools } from './tools';
import { infoOf, qualityOf, useInfo, useView, type Field } from './view';
import { useLook } from './theme';
import { c, HeadThumb, LongList, Option, Row, Sheet, TextButton, ui, useStable, type Tag } from './ui';

export type Play = (list: Entry[], entry: Entry, options?: { near?: Near[]; place?: Place; fromStart?: boolean; /** Seconds to begin at. */ at?: number; audioOnly?: boolean; /** Where the other episodes of a series may be, when the list is not an order of its own. */ pool?: Entry[] }) => void;
export type Seen = Map<string, HistoryEntry>;

const isLink = (e: Entry) => /^https?:/.test(e.ref);
/** Not on this phone, so it cannot be changed here. */
const isAway = (e: Entry) => isLink(e) || isHome(e.ref);

/** How each field looks, and its place in the row. */
const looks: Record<Field, Omit<Tag, 'text'>> = {
  quality: { kind: 'strong', line: 1, column: 54 }, format: { kind: 'second', line: 1, column: 44 }, resolution: { kind: 'outline', line: 1 },
  size: { kind: 'plain', icon: 'disk', line: 2, column: 66 }, date: { kind: 'plain', icon: 'calendar', line: 2 }, folder: { kind: 'plain', icon: 'folder', line: 3 },
};
const order: Field[] = ['quality', 'format', 'resolution', 'size', 'date', 'folder'];
// Making these for every row is slow.
const thisYear = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }), older = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });
const dateText = (at: number) => (new Date(at).getFullYear() === new Date().getFullYear() ? thisYear : older).format(at);

/** One video, with as much about it as the viewer asked for. Drawn again only when something about it changes. */
export const VideoRow = memo(function VideoRow({ entry, seen, checked, onPress, onMore }: { entry: Entry; seen?: HistoryEntry; checked?: boolean; onPress: (e: Entry) => void; onMore?: (e: Entry) => void }) {
  useLook();
  const { layout, fields } = useView(), info = useInfo(entry, fields.includes('size') || fields.includes('folder') || (!entry.modified && fields.includes('date')));
  const date = entry.modified || info?.modified, text: Record<Field, string | undefined | false> = {
    quality: qualityOf(entry), resolution: !!entry.width && !!entry.height && `${entry.width} × ${entry.height}`, size: !!info?.size && sizeText(info.size),
    date: !!date && dateText(date), format: /\.(\w{2,4})$/.exec(entry.name)?.[1].toUpperCase(), folder: info?.path.split('/').at(-2),
  };
  const compact = layout === 'compact';
  return (
    <Row icon={isLink(entry) ? 'globe' : entry.sound || isAudio(entry.name) ? 'audio' : 'file'} thumb={compact ? undefined : entry.thumb ?? ''} large={layout === 'large'} title={entry.title ?? entry.name}
      badge={!compact && entry.duration ? formatTime(entry.duration) : undefined} tags={[...(compact && entry.duration ? [{ text: formatTime(entry.duration), kind: 'plain' as const, icon: 'clock' as const, line: 2 as const, column: 52 }] : []), ...order.filter((f) => entry.title === undefined || f === 'format' || f === 'size').flatMap((f) => (fields.includes(f) && text[f] ? [{ ...looks[f], text: text[f] }] : []))]}
      note={entry.artist ?? (seen && historyLabel(seen))} entry={seen} checked={checked}
      onPress={() => onPress(entry)} action={onMore && { icon: 'more', label: `Details of ${entry.name}`, run: () => onMore(entry) }} />
  );
});

const NONE: Place[] = [];
/** Folders first, then videos with a preview, their length, and where each one stopped. */
export function FileList({ places = NONE, entries, near, place, tools, seen, play, onPlace, addTo, more, refresh, header, empty, extra, ordered, words: [one, many] = ['video', 'videos'] }: {
  places?: Place[]; entries: Entry[]; near?: Near[]; place?: Place; tools: Tools; seen: Seen; play: Play; onPlace?: (p: Place) => void;
  forget: (key: string) => void; more: Actions; addTo?: (entry: Entry) => void; refresh?: () => Promise<void>; header?: ReactElement; /** Words, or a whole picture, for a list without files. */ empty: ReactNode;
  /** The viewer chose this order, so it is played as it is. */
  ordered?: boolean;
  /** What the files are, for one and for more of them. */
  words?: [one: string, many: string];
  /** More choices for a file, shown with its details. */
  extra?: (entry: Entry, close: () => void) => ReactNode;
}) {
  const { look } = useLook();
  const [busy, setBusy] = useState(false), [about, setAbout] = useState<Entry | null>(null);
  const shown = useShown(entries, tools, seen), narrowed = tools.filtered || !!tools.search.value;
  const query = tools.search.value;
  const rows = useMemo((): (Place | Entry)[] => [...(tools.filtered ? [] : places.filter((p) => tools.match(p.name))), ...shown], [places, shown, tools.filtered, query]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = useStable((entry: Entry) => play(shown, entry, { near, place, pool: ordered ? undefined : entries })), into = useStable((p: Place) => onPlace?.(p));
  const draw = useCallback(({ item }: { item: Place | Entry }) => ('kind' in item
    ? <Row icon="folder" title={item.name} onPress={() => into(item)} />
    : <VideoRow entry={item} seen={seen.get(item.id)} onPress={start} onMore={setAbout} />), [seen, start, into, look]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <LongList data={rows} extraData={draw} keyExtractor={(x) => x.id} getItemType={(x) => ('kind' in x ? 'place' : 'video')}
        refreshControl={refresh && <RefreshControl refreshing={busy} tintColor={c.accent} colors={[c.accent]} onRefresh={() => { setBusy(true); void refresh().finally(() => setBusy(false)); }} />}
        ListHeaderComponent={(
          <>
            {header}
            {entries.length > 0 && (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 6 }}>
                <Text style={ui.text}>{narrowed ? `${shown.length} of ${entries.length} ${many}` : entries.length === 1 ? `1 ${one}` : `${entries.length} ${many}`}</Text>
                {narrowed && <TextButton label="Show all" onPress={tools.clear} />}
              </View>
            )}
          </>
        )}
        ListEmptyComponent={!narrowed && typeof empty !== 'string' ? <>{empty}</> : <Text style={[ui.text, { paddingVertical: 12 }]}>{narrowed ? 'Nothing here matches.' : empty}</Text>}
        renderItem={draw} />
      {tools.sheet}
      {about && (
        <About entry={about} seen={seen.get(about.id)} onClose={() => setAbout(null)} more={more} addTo={addTo} extra={extra?.(about, () => setAbout(null))}
          play={(how) => { setAbout(null); play(shown, about, { near, place, ...how, pool: ordered ? undefined : entries }); }} />
      )}
    </>
  );
}

/** What can be done with a file besides playing it. Kept short: the rest is in the player. */
export interface Actions {
  /** Which entry's subtitles to look for. */
  subtitles: (entry: Entry) => void;
  watched: (entry: Entry, on: boolean) => void;
  remove: (entry: Entry) => void;
  liked: (entry: Entry) => boolean;
  like: (entry: Entry, on: boolean) => void;
  /** Nothing about these files is written down, so what would do that is left out. */
  secret?: boolean;
  /** Moves a file into the private folder. Not everywhere. */
  hide?: (entry: Entry) => void;
  /** Makes a song a sound of the phone. Not everywhere. */
  tone?: (entry: Entry, kind: Tone) => void;
}

function About({ entry, seen, play, addTo, extra, more: act, onClose }: { addTo?: (entry: Entry) => void; extra?: ReactNode; entry: Entry; seen?: HistoryEntry; play: (how: { fromStart?: boolean; audioOnly?: boolean }) => void; more: Actions; onClose: () => void }) {
  const [more, setMore] = useState<Details | null>(null), [failed, setFailed] = useState(false), [facts, setFacts] = useState(false), [tones, setTones] = useState(false), [told, setTold] = useState<MediaFacts | null>(null);
  useEffect(() => { if (!facts || isAway(entry)) return; let on = true; addressOf(entry).then(factsOf).then((f) => { if (on) setTold(f); }, () => {}); return () => { on = false; }; }, [facts, entry]);
  const texts = factTexts(told ?? {}), inside = ([['Title', texts.title], ['Artist', texts.artist], ['Album', texts.album], ['Genre', texts.genre], ['Year', texts.year], ['Video', texts.video], ['Audio', texts.audio], ['Data rate', texts.bitrate]] as const).flatMap(([k, v]): [string, string][] => (v ? [[k, v]] : []));
  useEffect(() => { if (isLink(entry)) return; let on = true; infoOf(entry).then((d) => { if (on) setMore(d); }, () => { if (on) setFailed(true); }); return () => { on = false; }; }, [entry]);
  const list: [string, string | undefined | 0][] = [
    ['Length', entry.duration && formatTime(entry.duration)], ['Picture', entry.width && entry.height ? `${entry.width} × ${entry.height}, ${qualityOf(entry)}` : ''],
    ['Format', isLink(entry) ? '' : /\.(\w{2,4})$/.exec(entry.name)?.[1].toUpperCase()],
    ['Size', more?.size && sizeText(more.size)], ['Changed', (more?.modified || entry.modified) ? new Date((more?.modified || entry.modified)!).toLocaleString() : ''],
    ...inside.map(([k, v]): [string, string] => [k, v]), ['Watched', seen && historyLabel(seen)], ['Location', isLink(entry) ? entry.ref : more?.path],
  ];
  if (facts) return (
    <Sheet title="Details" onClose={onClose} onBack={() => setFacts(false)}>
      <Text selectable style={{ color: c.ink, fontSize: 16, fontWeight: '600', lineHeight: 22, paddingHorizontal: 14, paddingBottom: 10 }}>{entry.name}</Text>
      <View style={{ backgroundColor: c.raised, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8 }}>
        {list.map(([k, v]) => !!v && (
          <View key={k} style={{ flexDirection: 'row', gap: 14, paddingVertical: 6 }}>
            <Text style={[ui.text, { width: 76, fontSize: 14 }]}>{k}</Text><Text selectable style={[ui.text, { flex: 1, color: c.ink, fontSize: 14 }]}>{v}</Text>
          </View>
        ))}
      </View>
      {failed && <Text style={ui.problem}>This file could not be read. It may have been moved.</Text>}
    </Sheet>
  );
  if (tones) return (
    <Sheet title="Use this song as" onClose={onClose} onBack={() => setTones(false)}>
      {([['phone', 'Ringtone', 'ringtone'], ['bell', 'Notification sound', 'notification'], ['clock', 'Alarm sound', 'alarm']] as const).map(([icon, label, kind]) => <Option key={kind} icon={icon} label={label} onPress={() => { onClose(); act.tone!(entry, kind); }} />)}
    </Sheet>
  );
  const then = (run: () => void) => () => { onClose(); run(); }, audio = !!entry.sound || isAudio(entry.name);
  return (
    <Sheet title={entry.title ?? entry.name} onClose={onClose} lead={<HeadThumb uri={entry.thumb} icon={isLink(entry) ? 'globe' : audio ? 'audio' : 'file'} />}>
      <Option icon="play" label={seen && !seen.finished ? 'Continue' : 'Play'} onPress={() => play({})} />
      {seen && !seen.finished && <Option icon="replay" label="Play from the start" onPress={() => play({ fromStart: true })} />}
      {!audio && <Option icon="audio" label="Play as audio" onPress={() => play({ audioOnly: true })} />}
      {!audio && <Option icon="subtitles" label="Find subtitles" onPress={then(() => act.subtitles(entry))} />}
      {act.secret ? null : act.liked(entry) ? <Option icon="heart" label="Remove from favourites" onPress={then(() => act.like(entry, false))} /> : <Option icon="heartEmpty" label="Add to favourites" onPress={then(() => act.like(entry, true))} />}
      {addTo && <Option icon="list" label="Add to playlist" onPress={then(() => addTo(entry))} />}
      {audio && !isAway(entry) && act.tone && <Option icon="bell" label="Set as ringtone" onPress={() => setTones(true)} />}
      {!audio && !act.secret && <Option icon="check" label={seen?.finished ? 'Mark as not watched' : 'Mark as watched'} onPress={then(() => act.watched(entry, !seen?.finished))} />}
      {extra}
      {!isAway(entry) && act.hide && <Option icon="lock" label="Move to the private folder" onPress={then(() => act.hide!(entry))} />}
      <Option icon="info" label="Details" onPress={() => setFacts(true)} />
      {!isAway(entry) && <Option icon="trash" danger label="Delete" onPress={then(() => act.remove(entry))} />}
    </Sheet>
  );
}
