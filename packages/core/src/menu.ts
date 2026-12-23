import type { Player } from './player';
import { fill } from './util';

/** Menus are described here once; each interface only decides how rows look. */
export type MenuPage = 'root' | 'quality' | 'speed' | 'subtitles' | 'audio';
export type MenuRow =
  | { kind: 'link'; id: string; label: string; value: string; page: MenuPage }
  | { kind: 'choice'; id: string; label: string; detail?: string; selected: boolean; select(): void }
  | { kind: 'toggle'; id: string; label: string; on: boolean; toggle(): void }
  | { kind: 'stepper'; id: string; label: string; value: string; decrease(): void; increase(): void };

export function menuTitle(player: Player, page: MenuPage): string {
  const l = player.labels;
  return { root: l.settings, quality: l.quality, speed: l.speed, subtitles: l.subtitles, audio: l.audio }[page];
}

const speedLabel = (player: Player, rate: number) => (rate === 1 ? player.labels.normal : `${rate}×`);

export function menuRows(player: Player, page: MenuPage): MenuRow[] {
  const s = player.getState();
  const { labels: l, controls: c, rates } = player.config;
  /** Native engines can only cap the quality, so say so. */
  const height = (h: number) => (player.engine.name === 'expo-video' ? fill(l.upTo, `${h}p`) : `${h}p`);

  switch (page) {
    case 'root': {
      const rows: MenuRow[] = [];
      const quality = s.qualities.find((q) => q.id === s.qualityId);
      if (c.quality && s.qualities.length > 1)
        rows.push({
          kind: 'link', id: 'quality', page: 'quality', label: l.quality,
          value: quality ? height(quality.height) : s.activeHeight ? `${l.auto} · ${s.activeHeight}p` : l.auto,
        });
      if (c.speed) rows.push({ kind: 'link', id: 'speed', page: 'speed', label: l.speed, value: speedLabel(player, s.rate) });
      if (c.audio && s.audioTracks.length > 1)
        rows.push({
          kind: 'link', id: 'audio', page: 'audio', label: l.audio,
          value: s.audioTracks.find((t) => t.id === s.audioTrackId)?.label ?? '',
        });
      if (c.subtitles && s.textTracks.length)
        rows.push({
          kind: 'link', id: 'subtitles', page: 'subtitles', label: l.subtitles,
          value: s.textTracks.find((t) => t.id === s.textTrackId)?.label ?? l.off,
        });
      rows.push({
        kind: 'toggle', id: 'saver', label: l.batterySaver, on: s.powerSave,
        toggle: () => player.configure({ power: { saver: s.powerSave ? 'off' : 'on' } }),
      });
      return rows;
    }
    case 'quality':
      return [
        { kind: 'choice', id: 'auto', label: l.auto, selected: s.qualityId === null, select: () => player.setQuality(null) },
        ...s.qualities.map((q): MenuRow => ({
          kind: 'choice', id: q.id, label: height(q.height), selected: q.id === s.qualityId,
          detail: q.bitrate ? `${(q.bitrate / 1e6).toFixed(1)} Mbps` : undefined, select: () => player.setQuality(q.id),
        })),
      ];
    case 'speed':
      return rates.map((r): MenuRow => ({
        kind: 'choice', id: String(r), label: speedLabel(player, r), selected: r === s.rate, select: () => player.setRate(r),
      }));
    case 'audio':
      return s.audioTracks.map((t): MenuRow => ({
        kind: 'choice', id: t.id, label: t.label, selected: t.id === s.audioTrackId, select: () => player.setAudioTrack(t.id),
      }));
    case 'subtitles': {
      const rows: MenuRow[] = [
        { kind: 'choice', id: 'off', label: l.off, selected: s.textTrackId === null, select: () => player.setTextTrack(null) },
        ...s.textTracks.map((t): MenuRow => ({
          kind: 'choice', id: t.id, label: t.label, selected: t.id === s.textTrackId, select: () => player.setTextTrack(t.id),
        })),
      ];
      if (s.textTrackId?.startsWith('ext:'))
        rows.push({
          kind: 'stepper', id: 'delay', label: l.subtitleDelay, value: `${s.textOffset > 0 ? '+' : ''}${s.textOffset.toFixed(2)} s`,
          decrease: () => player.setTextOffset(player.getState().textOffset - 0.25),
          increase: () => player.setTextOffset(player.getState().textOffset + 0.25),
        });
      if (s.textTrackId)
        rows.push({
          kind: 'stepper', id: 'size', label: l.subtitleSize, value: `${Math.round(s.textScale * 100)}%`,
          decrease: () => player.setTextScale(player.getState().textScale - 0.25),
          increase: () => player.setTextScale(player.getState().textScale + 0.25),
        });
      return rows;
    }
  }
}

/** The button to offer for the current marker, if any. */
export function markerAction(player: Player): { label: string; run(): void } | null {
  const { marker } = player.getState();
  if (!marker || !player.config.controls.skipMarkers) return null;
  const l = player.labels;
  if (marker.kind === 'credits' && player.hasNext) return { label: l.nextEpisode, run: () => player.next() };
  const label = { intro: l.skipIntro, recap: l.skipRecap, credits: l.skipCredits }[marker.kind];
  return { label, run: () => player.seek(marker.end) };
}
