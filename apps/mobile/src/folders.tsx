import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text, View } from 'react-native';
import type { Phone } from './screens';
import { c, Toggle, ui } from './ui';

const KEY = 'lumen:hidden-folders';
export async function readHidden(): Promise<string[]> {
  try { const list: unknown = JSON.parse(await AsyncStorage.getItem(KEY) ?? '[]'); return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []; } catch { return []; }
}
export const writeHidden = (ids: string[]) => void AsyncStorage.setItem(KEY, JSON.stringify(ids)).catch(() => {});

/** Every folder with videos, each with a switch. */
export function FolderChoice({ phone }: { phone: Phone }) {
  if (!phone.folders.length) return <Text style={[ui.text, { padding: 16 }]}>{phone.access === 'granted' ? 'No folder on this phone has videos.' : 'Allow access to your videos first, on the Videos page.'}</Text>;
  return phone.folders.map((p, i) => {
    const on = !phone.hidden.includes(p.id);
    return (
      <View key={p.id} style={[{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 66, paddingHorizontal: 16, paddingVertical: 10 }, i > 0 && { borderTopWidth: 1, borderTopColor: c.line }]}>
        <View style={{ flex: 1, gap: 2, opacity: on ? 1 : 0.55 }}>
          <Text numberOfLines={1} style={{ color: c.ink, fontSize: 16 }}>{p.name}</Text>
          <Text numberOfLines={1} style={ui.detail}>{`${p.count} video${p.count === 1 ? '' : 's'}${p.where ? ` in ${p.where}` : ''}`}</Text>
        </View>
        <Toggle label={`Show ${p.name}`} on={on} onChange={(show) => phone.hide(show ? phone.hidden.filter((id) => id !== p.id) : [...phone.hidden, p.id])} />
      </View>
    );
  });
}
