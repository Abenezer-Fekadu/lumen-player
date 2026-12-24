import type { IconName } from './icons';
import type { MediaItem, Speaker } from './types';

/** Bluetooth only says that something plays music, so what it is has to come from its name. */
export function speakerIcon({ kind, name }: Speaker): IconName {
  if (kind === 'phone') return 'handset';
  if (kind !== 'bluetooth' && kind !== 'speaker') return kind;
  if (/buds|pods|ear|head|\b(wh|wf|xm\d)|freebuds|airdots|tour|beats (studio|solo|fit|flex)|quietcomfort|\bqc\b/i.test(name)) return 'headphones';
  if (/\bcar\b|\bauto\b|carkit|toyota|hyundai|suzuki|honda|\bkia\b|\bbmw\b|ford|nissan|volkswagen|mercedes/i.test(name)) return 'car';
  if (/\btv\b|bravia|soundbar/i.test(name)) return 'tv';
  if (kind === 'speaker' || /speaker|jbl|boom|sound|flip|charge|marshall|sonos|echo|nest|homepod/i.test(name)) return 'speaker';
  return 'bluetooth';
}

/** Known before the file is open. */
export const isSong = (item: MediaItem) => !!item.sound || /\.(mp3|m4a|aac|flac|og[ga]|opus|wav)([?#]|$)/i.test(item.src);
