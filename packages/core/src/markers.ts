import type { Chapter, MediaItem, SkipMarker } from './types';

/** What a viewer marked. The outro is kept as seconds before the end, so it fits episodes of other lengths. */
export interface Marks { introStart?: number; introEnd?: number; outro?: number }

const names: [SkipMarker['kind'], RegExp][] = [
  ['recap', /\b(recap|previously)\b/i],
  ['intro', /^(intro(duction)?|opening( (credits|titles|theme))?|title sequence|main titles?|op( ?\d+)?)$/i],
  ['credits', /^((end|closing) ?(credits|titles)|credits|outro|ending|ed( ?\d+)?)$/i],
];

function fromChapters(chapters: Chapter[] = [], duration: number): SkipMarker[] {
  return chapters.flatMap((ch, i) => {
    const kind = names.find(([, re]) => re.test(ch.title.trim()))?.[0];
    const end = chapters[i + 1]?.start ?? duration;
    return kind && end > ch.start ? [{ kind, start: ch.start, end }] : [];
  });
}

/** The viewer's own marks win over the item's, which win over chapter names. */
export function findMarkers(item: MediaItem | null, duration: number, marks: Marks): SkipMarker[] {
  const own: SkipMarker[] = [];
  if (marks.introEnd !== undefined && marks.introEnd > (marks.introStart ?? 0)) own.push({ kind: 'intro', start: marks.introStart ?? 0, end: marks.introEnd });
  if (marks.outro && duration > marks.outro) own.push({ kind: 'credits', start: duration - marks.outro, end: duration });
  const given = item?.markers ?? fromChapters(item?.chapters, duration);
  return [...own, ...given.filter((m) => !own.some((o) => o.kind === m.kind))];
}
