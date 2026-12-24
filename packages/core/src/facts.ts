import type { MediaFacts } from './types';

export type FactName = 'title' | 'artist' | 'album' | 'genre' | 'year' | 'length' | 'format' | 'size' | 'picture' | 'video' | 'audio' | 'bitrate' | 'changed' | 'location';

const codecs: Record<string, string> = {
  avc: 'H.264', hevc: 'H.265', 'x-vnd.on2.vp8': 'VP8', 'x-vnd.on2.vp9': 'VP9', av01: 'AV1', 'mp4v-es': 'MPEG-4', '3gpp': 'H.263', 'dolby-vision': 'Dolby Vision',
  'mp4a-latm': 'AAC', mpeg: 'MP3', flac: 'FLAC', opus: 'Opus', vorbis: 'Vorbis', ac3: 'Dolby Digital', eac3: 'Dolby Digital Plus', 'eac3-joc': 'Dolby Atmos', ac4: 'Dolby AC-4', 'vnd.dts': 'DTS', 'vnd.dts.hd': 'DTS-HD', raw: 'PCM', alac: 'ALAC', 'amr-wb': 'AMR', '3gpp-audio': 'AMR',
};
const codec = (mime: string) => { const kind = mime.replace(/^(video|audio)\//, '').toLowerCase(); return codecs[mime.startsWith('audio/') && kind === '3gpp' ? '3gpp-audio' : kind] ?? kind.toUpperCase(); };
export const bytesText = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

/** The facts that come from inside a file, as people read them. */
export function factTexts(f: MediaFacts): Partial<Record<FactName, string>> {
  const join = (...parts: (string | false | undefined | 0)[]) => parts.filter(Boolean).join(' · ') || undefined;
  return {
    title: f.title, artist: f.artist, album: f.album, genre: f.genre, year: f.year, size: f.size ? bytesText(f.size) : undefined,
    picture: f.width && f.height ? `${f.width} × ${f.height}` : undefined,
    video: join(f.videoCodec && codec(f.videoCodec), f.frameRate && `${Math.round(f.frameRate * 100) / 100} fps`),
    audio: join(f.audioCodec && codec(f.audioCodec), f.sampleRate && `${f.sampleRate / 1000} kHz`, f.channels && (f.channels === 1 ? 'Mono' : f.channels === 2 ? 'Stereo' : f.channels === 6 ? '5.1' : f.channels === 8 ? '7.1' : `${f.channels} channels`)),
    bitrate: f.bitrate ? (f.bitrate >= 1e6 ? `${(f.bitrate / 1e6).toFixed(1)} Mbps` : `${Math.round(f.bitrate / 1e3)} kbps`) : undefined,
    changed: f.modified ? new Date(f.modified).toLocaleString() : undefined, location: f.path,
  };
}
