import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import type { ImageStyle, StyleProp } from 'react-native';
import { media } from './media';

/** Where the small pictures of videos are kept, or '' for videos that have none. */
const known = new Map<string, string>();
const own = (uri: string) => !!media && /^(content|file):/.test(uri);

/**
 * The address of a small picture for a video or an image, or undefined while it is made. On Android the pictures of
 * videos are made two at a time, latest first, and kept as files. A video itself must never go to an image view, which
 * would read the whole film into memory.
 */
export function useStill(uri: string | undefined): [src: string | undefined, forget: () => void] {
  const [made, setMade] = useState<{ uri: string; src: string } | null>(null), [again, setAgain] = useState(0);
  const src = !uri || !own(uri) ? uri : made?.uri === uri ? made.src : known.get(uri);
  useEffect(() => {
    if (!uri || src !== undefined) return;
    let live = true, asked = false;
    const timer = setTimeout(() => {
      asked = true;
      media!.thumb(uri).then((path) => {
        // Null is for one that was given up on, perhaps by another row with the same video.
        if (path === null) { if (live) { asked = false; setAgain((n) => n + 1); } return; }
        known.set(uri, path);
        if (live) { asked = false; setMade({ uri, src: path }); }
      }, () => {});
    }, 120);
    return () => { live = false; clearTimeout(timer); if (asked) media!.dropThumb(uri); };
  }, [uri, src, again]);
  return [src || undefined, () => { if (uri && known.delete(uri)) setMade(null); }];
}

/** A small picture of a video or an image, for lists. Rows that fly past ask for nothing, so a long list of large videos stays smooth. */
export function Still({ uri, style }: { uri: string; style?: StyleProp<ImageStyle> }) {
  const [src, forget] = useStill(uri);
  // Stays in place while it waits, so that a list can reuse it.
  return <Image source={src ? { uri: src } : null} style={style} contentFit="cover" recyclingKey={uri} cachePolicy={own(uri) ? 'memory' : 'memory-disk'} accessible={false} onError={forget} />;
}
