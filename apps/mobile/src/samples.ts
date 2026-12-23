import type { MediaItem } from '@lumen-player/react-native';

/** Public test videos, for trying the player out. */
export const samples: { note: string; item: MediaItem }[] = [
  {
    note: 'Skip intro, 6 audio tracks, 4 subtitle languages. 1 minute.',
    item: {
      src: 'https://storage.googleapis.com/shaka-demo-assets/angel-one-hls/hls.m3u8', title: 'Angel One',
      markers: [{ kind: 'intro', start: 2, end: 12 }, { kind: 'credits', start: 50, end: 60 }],
      chapters: [{ start: 0, title: 'Opening' }, { start: 12, title: 'The bridge' }, { start: 50, title: 'Credits' }],
    },
  },
  { note: 'A plain MP4 file. 10 minutes.', item: { src: 'https://storage.googleapis.com/exoplayer-test-media-0/BigBuckBunny_320x180.mp4', title: 'Big Buck Bunny' } },
  { note: 'A film as a DASH stream. 15 minutes. Android only.', item: { src: 'https://storage.googleapis.com/shaka-demo-assets/sintel/dash.mpd', title: 'Sintel' } },
];
