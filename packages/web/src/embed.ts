import { createPlayer, type MediaItem, type Player, type PlayerOptions } from './index.js';

/**
 * Runs the player inside an <iframe> or a native WebView and talks to the host in JSON:
 *
 *   host -> player   { "lumen": 1, "call": "load", "args": [{ "src": "…" }] }
 *   player -> host   { "lumen": 1, "event": "state", "data": { … } }
 *
 * Hosts can reach it with postMessage, or by running `LumenEmbed.receive(json)` in the WebView.
 */
const CALLS = [
  'load', 'unload', 'play', 'pause', 'toggle', 'seek', 'seekBy', 'setVolume', 'setRate', 'setQuality', 'setAudioTrack', 'setTextTrack',
  'addTextTrack', 'setFit', 'setPip', 'next', 'previous', 'goTo', 'retry', 'configure', 'setDeviceLowPower',
] as const;
type Call = (typeof CALLS)[number];

interface NativeHosts {
  /** Flutter's webview_flutter and Android's addJavascriptInterface. */
  LumenHost?: { postMessage(json: string): void };
  ReactNativeWebView?: { postMessage(json: string): void };
  webkit?: { messageHandlers?: { LumenHost?: { postMessage(json: string): void } } };
}

export interface EmbedOptions extends PlayerOptions {
  source?: MediaItem | MediaItem[];
  /** Origins allowed to control an iframe embed. Empty means only the page's own origin. */
  allowedOrigins?: string[];
}

export function startEmbed(target: Element | string, { source, allowedOrigins = [], ...options }: EmbedOptions = {}): Player {
  const player = createPlayer(target, options);
  const w = window as Window & NativeHosts;
  const native = w.LumenHost ?? w.webkit?.messageHandlers?.LumenHost ?? w.ReactNativeWebView;
  const origins = new Set([location.origin, ...allowedOrigins]);

  const send = (event: string, data?: unknown) => {
    const message = { lumen: 1, event, data };
    if (native) native.postMessage(JSON.stringify(message));
    else if (window.parent !== window) origins.forEach((o) => { if (o !== 'null') window.parent.postMessage(message, o); });
  };
  const receive = (input: unknown) => {
    let m: { lumen?: number; call?: Call; args?: unknown[] } | null;
    try { m = typeof input === 'string' ? JSON.parse(input) : (input as typeof m); } catch { return; }
    if (m?.lumen !== 1 || !m.call || !CALLS.includes(m.call)) return;
    (player[m.call] as (...args: unknown[]) => unknown)(...(m.args ?? []));
  };

  const onMessage = (e: MessageEvent) => { if (e.source === window.parent && origins.has(e.origin)) receive(e.data); };
  window.addEventListener('message', onMessage);
  (window as Window & { LumenEmbed?: unknown }).LumenEmbed = { player, receive };

  player.select((s) => ({
    status: s.status, playing: !s.paused, waiting: s.waiting, ended: s.ended, duration: s.duration, index: s.index, rate: s.rate,
    volume: s.volume, muted: s.muted, qualityId: s.qualityId, audioTrackId: s.audioTrackId, textTrackId: s.textTrackId, fullscreen: s.fullscreen, isLive: s.isLive,
  }), (s) => send('state', s));
  player.select((s) => ({ qualities: s.qualities, audioTracks: s.audioTracks, textTracks: s.textTracks }), (s) => send('tracks', s));
  // Whole seconds are enough for a host, and keep the bridge quiet.
  player.select((s) => Math.floor(s.currentTime), (time) => send('time', time));
  player.on('progress', (p) => send('progress', { id: p.item.id, src: p.item.src, time: p.time, duration: p.duration }));
  player.on('ended', (item) => send('ended', { id: item.id, src: item.src }));
  player.on('error', (e) => send('error', e));
  player.on('destroy', () => window.removeEventListener('message', onMessage));
  send('ready');
  if (source) void player.load(source);
  return player;
}
