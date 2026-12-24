import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, Text, View } from 'react-native';
import { hasLock, hasPrivate, hide, lockSettings, privateFiles, dropPrivate, show, stopMoving, unlock, veil } from './device';
import { FileList, type Actions, type Play } from './FileList';
import type { Entry } from './model';
import { useTools } from './tools';
import { Bar, c, confirm, Empty, Option, Sheet, Tile, ui } from './ui';

/** Away for longer than this, and the folder asks again. Shorter ones are questions of Android itself. */
const AWAY = 15_000;

interface Move { name: string; into: boolean; part: number }
export interface Secret {
  open: boolean; files: Entry[] | null; move: Move | null; problem: '' | 'none' | 'full' | 'failed'; clear: () => void;
  enter: () => void; leave: () => void;
  /** `then` runs once the file is private. */
  take: (e: Entry, then: () => void) => void;
  giveBack: (e: Entry, then: () => void) => void;
  drop: (e: Entry) => void;
}

/** Files that only this app can see, behind the lock of the phone. `playing`: one of them is on. */
export function useSecret(playing: boolean, pause: () => void, close: () => void): Secret {
  const [open, setOpen] = useState(false), [files, setFiles] = useState<Entry[] | null>(null), [move, setMove] = useState<Move | null>(null), [problem, setProblem] = useState<Secret['problem']>('');
  const read = useCallback(async () => { try { setFiles(await privateFiles()); } catch { setProblem('failed'); } }, []);
  const leave = useCallback(() => { setOpen(false); setFiles(null); }, []);
  const latest = useRef({ playing, pause, close, busy: false });
  latest.current = { playing, pause, close, busy: !!move };
  useEffect(() => { if (hasPrivate) veil(open || playing); }, [open, playing]);
  useEffect(() => {
    if (!hasPrivate) return;
    let left = 0;
    const sub = AppState.addEventListener('change', (s) => {
      const now = latest.current;
      if (s === 'background') { left = Date.now(); if (now.playing) now.pause(); return; }
      if (s !== 'active' || !left) return;
      const long = Date.now() - left > AWAY;
      left = 0;
      if (!long || now.busy) return;
      if (now.playing) now.close();
      leave();
    });
    return () => sub.remove();
  }, [leave]);
  const asking = useRef(false);
  const enter = () => void (async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const answer = await unlock();
      if (answer === 'none') setProblem('none');
      if (answer !== 'open') return;
      setOpen(true);
      await read();
    } catch { setProblem('failed'); } finally { asking.current = false; }
  })();
  const run = (e: Entry, into: boolean, then: () => void) => {
    setMove({ name: e.name, into, part: 0 });
    void (async () => {
      try {
        if (await (into ? hide : show)(e, (part) => setMove((m) => m && { ...m, part }))) then();
      } catch (x) { setProblem(/\bfull\b/.test(String(x)) ? 'full' : 'failed'); }
      setMove(null);
      if (!into) await read();
    })();
  };
  return {
    open, files, move, problem, clear: () => setProblem(''), enter, leave,
    take: (e, then) => void (async () => {
      try { if (await hasLock()) run(e, true, then); else setProblem('none'); } catch { setProblem('failed'); }
    })(),
    giveBack: (e, then) => run(e, false, then),
    drop: (e) => void dropPrivate(e).then(read, () => setProblem('failed')),
  };
}

export function PrivateFolder({ secret, play, more, onChanged }: { secret: Secret; play: Play; more: Actions; onChanged: () => void }) {
  const tools = useTools(), files = secret.files;
  const actions: Actions = {
    ...more, secret: true, hide: undefined, tone: undefined,
    remove: (e) => confirm(`Delete “${e.name}”?`, 'It is removed from this phone for good.', 'Delete', () => secret.drop(e)),
  };
  return (
    <>
      <Bar title="Private" onBack={secret.leave} search={tools.search} filter={{ on: tools.filtered, open: tools.open }} />
      {!files ? <ActivityIndicator color={c.accent} style={{ margin: 40 }} /> : (
        <FileList entries={files} tools={tools} seen={NOTHING} play={play} forget={() => {}} more={actions} words={['file', 'files']}
          empty={<Empty icons={['file', 'lock', 'audio']} title="Only for you" text="Open the menu of a video or song and choose “Move to the private folder”. It leaves your gallery and every other app, and is here behind the lock of your phone." />}
          extra={(e, done) => <Option icon="folder" label="Move out of the private folder" onPress={() => { done(); secret.giveBack(e, onChanged); }} />} />
      )}
    </>
  );
}
const NOTHING = new Map();

/** How far a file is, and what went wrong. */
export function SecretSheets({ secret }: { secret: Secret }) {
  const { move, problem, clear } = secret;
  if (move) return (
    <Sheet title={move.into ? 'Moving it to the private folder' : 'Moving it back'} onClose={stopMoving} lead={<Tile icon="lock" color={c.accent} size={46} />}>
      <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 14 }}>
        <Text numberOfLines={2} style={ui.text}>{move.name}</Text>
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Moved" accessibilityValue={{ min: 0, max: 100, now: Math.round(move.part * 100) }} style={{ height: 6, borderRadius: 3, backgroundColor: c.raised, overflow: 'hidden' }}>
          <View style={{ width: `${Math.round(move.part * 100)}%`, height: '100%', backgroundColor: c.accent }} />
        </View>
        {move.part < 1 ? <Pressable accessibilityRole="button" onPress={stopMoving} style={({ pressed }) => [{ height: 44, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}><Text style={{ color: c.dim, fontSize: 16, fontWeight: '600' }}>Cancel</Text></Pressable>
          : <Text style={ui.text}>{move.into ? 'The private copy is safe. If Android asks to delete the file from its old place, allow it.' : 'Almost there.'}</Text>}
      </View>
    </Sheet>
  );
  if (!problem) return null;
  const words = {
    none: ['Lock your phone first', 'The private folder opens with the fingerprint, face or PIN of your phone, and this phone has none yet.'],
    full: ['Not enough space', 'For a moment the file is there twice. Free some space on your phone and try again. Nothing was changed.'],
    failed: ['That did not work', 'Your file is where it was. Please try again.'],
  }[problem];
  return (
    <Sheet title={words[0]} onClose={clear} lead={<Tile icon="lock" color={c.accent} size={46} />}>
      <Text style={[ui.text, { paddingHorizontal: 14, paddingBottom: 8 }]}>{words[1]}</Text>
      {problem === 'none' && <Option icon="settings" label="Open the security settings" onPress={() => { clear(); lockSettings(); }} />}
      <Option icon="close" label="Close" onPress={clear} />
    </Sheet>
  );
}
