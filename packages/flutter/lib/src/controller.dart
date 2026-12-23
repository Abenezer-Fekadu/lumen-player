import 'dart:async';
import 'dart:math' as math;

import 'package:battery_plus/battery_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart';
import 'package:flutter/services.dart';
import 'package:video_player/video_player.dart';

import 'config.dart';
import 'media.dart';
import 'open.dart' if (dart.library.io) 'open_io.dart';
import 'subtitles.dart';

enum LumenStatus { idle, loading, ready, error }

enum LumenError { network, unsupported, unknown }

/// Where positions are remembered. Back it with shared_preferences, a database, or your server.
abstract interface class LumenStorage {
  Future<String?> get(String key);
  Future<void> set(String key, String value);
  Future<void> remove(String key);
}

/// Plays [MediaItem]s. Listeners hear about everything except time; use
/// [position] for that, so widgets don't rebuild several times a second.
class LumenController extends ChangeNotifier {
  LumenController({
    LumenConfig config = const LumenConfig(),
    this.storage,
    this.viewType = VideoViewType.textureView,
    this.transformItem,
    this.onProgress,
    this.onEnded,
  }) : _config = config,
       _fit = config.fit,
       _muted = config.muted {
    _watchBattery();
  }

  final LumenStorage? storage;

  /// `platformView` can lower power use and enable HDR on some Android devices, at the cost of overlay quirks.
  final VideoViewType viewType;

  /// Rewrites an item just before it loads, for example to sign its URL.
  final Future<MediaItem> Function(MediaItem item)? transformItem;

  /// Called about every five seconds of playback.
  final void Function(MediaItem item, Duration position, Duration duration)? onProgress;
  final void Function(MediaItem item)? onEnded;

  /// Moves only while the controls are visible.
  final ValueNotifier<Duration> position = ValueNotifier(Duration.zero);
  final ValueNotifier<List<String>> cues = ValueNotifier(const []);
  final ValueNotifier<bool> controlsVisible = ValueNotifier(true);
  final ValueNotifier<SkipMarker?> marker = ValueNotifier(null);

  LumenConfig _config;
  LumenConfig get config => _config;
  set config(LumenConfig value) {
    final fitChanged = value.fit != _config.fit;
    _config = value;
    if (fitChanged) _fit = value.fit;
    unawaited(_applyPower());
    notifyListeners();
  }

  VideoPlayerController? _video;
  VideoPlayerController? get video => _video;
  LumenStatus _status = LumenStatus.idle;
  LumenStatus get status => _status;
  LumenError? _error;
  LumenError? get error => _error;
  String? _errorDetail;
  String? get errorDetail => _errorDetail;

  List<MediaItem> _playlist = const [];
  List<MediaItem> get playlist => _playlist;
  int _index = -1;
  int get index => _index;
  MediaItem? _item;
  MediaItem? get item => _item;
  bool get hasNext => _index >= 0 && _index < _playlist.length - 1;
  bool get hasPrevious => _index > 0;

  /// What the viewer asked for; stays true while buffering.
  bool _wantsPlay = false;
  bool get wantsPlay => _wantsPlay;
  bool _started = false;
  bool get started => _started;
  bool _ended = false;
  bool get ended => _ended;
  bool _buffering = false;
  bool get buffering => _status == LumenStatus.loading ? _wantsPlay : _buffering;
  bool _muted;
  bool get muted => _muted;
  double _rate = 1;
  double get rate => _rate;
  BoxFit _fit;
  BoxFit get fit => _fit;
  bool _locked = false;
  bool get locked => _locked;

  Duration get duration => _video?.value.duration ?? Duration.zero;
  bool get isLive => _status == LumenStatus.ready && duration <= Duration.zero;

  List<VideoTrack> _qualities = const [];

  /// Available heights, highest first.
  List<VideoTrack> get qualities => _qualities;
  VideoTrack? _quality;

  /// The viewer's choice, or null for automatic.
  VideoTrack? get quality => _quality;
  List<VideoAudioTrack> _audioTracks = const [];
  List<VideoAudioTrack> get audioTracks => _audioTracks;
  String? _audioTrackId;
  String? get audioTrackId => _audioTrackId;
  List<TextTrack> _textTracks = const [];
  List<TextTrack> get textTracks => _textTracks;
  TextTrack? _textTrack;
  TextTrack? get textTrack => _textTrack;
  Duration _textOffset = Duration.zero;
  Duration get textOffset => _textOffset;
  double _textScale = 1;
  double get textScale => _textScale;

  bool _deviceLowPower = false;
  BatterySaver? _saverChoice;
  bool get powerSave => switch (_saverChoice ?? _config.batterySaver) {
    BatterySaver.on => true,
    BatterySaver.off => false,
    BatterySaver.auto => _deviceLowPower,
  };

  int _token = 0;
  bool _disposed = false, _endHandled = false;
  List<Cue> _cueList = const [];
  Duration _lastSaved = Duration.zero;
  Timer? _hideTimer, _batteryTimer;
  final Set<String> _holds = {};
  StreamSubscription<BatteryState>? _batterySub;

  // ---- loading ----

  Future<void> open(MediaItem item, {bool? autoplay}) => openAll([item], autoplay: autoplay);

  Future<void> openAll(List<MediaItem> items, {int index = 0, bool? autoplay, Duration? startTime}) async {
    if (items.isEmpty) return close();
    _save();
    final token = ++_token;
    final previous = _video;
    _reset();
    _playlist = List.unmodifiable(items);
    _index = index.clamp(0, items.length - 1);
    _item = _playlist[_index];
    _status = LumenStatus.loading;
    _wantsPlay = autoplay ?? _config.autoplay;
    poke();
    notifyListeners();
    unawaited(_release(previous));
    VideoPlayerController? video;
    try {
      var item = _item!;
      if (transformItem != null) item = await transformItem!(item);
      final start = startTime ?? item.startTime ?? await _recall(item);
      if (token != _token) return;
      _item = item;
      _textTracks = item.textTracks;
      _pickText();
      video = _open(item);
      _video = video;
      await video.initialize();
      if (token != _token) return;
      await video.setVolume(_muted ? 0 : 1);
      if (start > Duration.zero) await video.seekTo(start);
      if (token != _token) return;
      video.addListener(_onVideo);
      _status = LumenStatus.ready;
      position.value = start;
      notifyListeners();
      poke();
      unawaited(_loadTracks(video, token));
      if (_wantsPlay) await play();
    } catch (e) {
      if (token == _token) _fail(e);
    }
  }

  VideoPlayerController _open(MediaItem item) {
    final options = VideoPlayerOptions(allowBackgroundPlayback: _config.background);
    final src = item.src, uri = Uri.tryParse(item.src);
    if (src.startsWith('asset:')) {
      return VideoPlayerController.asset(src.substring(6), videoPlayerOptions: options, viewType: viewType);
    }
    switch (uri?.scheme) {
      case 'content':
        return VideoPlayerController.contentUri(uri!, videoPlayerOptions: options, viewType: viewType);
      case 'file':
        return openFile(uri!.toFilePath(), options, viewType);
      case 'http' || 'https' || 'blob':
        return VideoPlayerController.networkUrl(
          uri!,
          httpHeaders: item.headers,
          videoPlayerOptions: options,
          viewType: viewType,
          formatHint: switch (item.resolvedType) {
            SourceType.hls => VideoFormat.hls,
            SourceType.dash => VideoFormat.dash,
            SourceType.file => null,
          },
        );
      default:
        return openFile(src, options, viewType);
    }
  }

  void close() {
    _save();
    _token++;
    final previous = _video;
    _reset();
    _playlist = const [];
    _index = -1;
    _item = null;
    _status = LumenStatus.idle;
    controlsVisible.value = true;
    notifyListeners();
    unawaited(_release(previous));
  }

  void retry() {
    if (_index >= 0) unawaited(openAll(_playlist, index: _index, autoplay: true, startTime: _lastSaved));
  }

  void next() {
    if (hasNext) unawaited(openAll(_playlist, index: _index + 1, autoplay: true));
  }

  void previous() {
    if (hasPrevious) unawaited(openAll(_playlist, index: _index - 1, autoplay: true));
  }

  void _reset() {
    _video?.removeListener(_onVideo);
    _video = null;
    _error = null;
    _errorDetail = null;
    _wantsPlay = _started = _ended = _buffering = _endHandled = false;
    _qualities = const [];
    _quality = null;
    _audioTracks = const [];
    _audioTrackId = null;
    _textTracks = const [];
    _textTrack = null;
    _textOffset = Duration.zero;
    _cueList = const [];
    _lastSaved = Duration.zero;
    _seekingTo = null;
    position.value = Duration.zero;
    cues.value = const [];
    marker.value = null;
  }

  Future<void> _release(VideoPlayerController? video) async {
    try {
      await video?.dispose();
    } catch (_) {
      // Disposing a source that failed to open throws; it holds nothing to free.
    }
  }

  // ---- playback ----

  Future<void> play() async {
    if (_status == LumenStatus.idle || _status == LumenStatus.error) return;
    if (_ended) await seek(Duration.zero);
    _wantsPlay = true;
    notifyListeners();
    poke();
    await _video?.play();
    await _video?.setPlaybackSpeed(_rate);
  }

  Future<void> pause() async {
    _wantsPlay = false;
    notifyListeners();
    poke();
    await _video?.pause();
    _save();
  }

  void toggle() => unawaited(_wantsPlay ? pause() : play());

  Future<void> seek(Duration to) async {
    if (_status != LumenStatus.ready) return;
    if (to < Duration.zero) to = Duration.zero;
    if (duration > Duration.zero && to > duration) to = duration;
    _endHandled = _ended = false;
    position.value = to;
    _refresh(to);
    notifyListeners();
    _seekingTo = to;
    try {
      await _video?.seekTo(to);
    } finally {
      if (_seekingTo == to) _seekingTo = null;
    }
  }

  Duration? _seekingTo;

  /// [position] stands still while the controls are hidden, so ask the video, or the seek still in progress.
  void seekBy(Duration by) => unawaited(seek((_seekingTo ?? _video?.value.position ?? Duration.zero) + by));

  Future<void> setRate(double rate) async {
    _rate = rate;
    notifyListeners();
    await _video?.setPlaybackSpeed(rate);
  }

  /// Temporary speed for press-and-hold; null returns to the chosen speed.
  void boost(double? rate) => unawaited(_video?.setPlaybackSpeed(rate ?? _rate) ?? Future<void>.value());

  Future<void> setMuted(bool muted) async {
    _muted = muted;
    notifyListeners();
    await _video?.setVolume(muted ? 0 : 1);
  }

  void setFit(BoxFit fit) {
    _fit = fit;
    notifyListeners();
  }

  void setLocked(bool locked) {
    _locked = locked;
    notifyListeners();
    poke();
  }

  // ---- tracks ----

  Future<void> _loadTracks(VideoPlayerController video, int token) async {
    try {
      if (video.isAudioTrackSupportAvailable()) {
        final tracks = await video.getAudioTracks();
        if (token != _token) return;
        _audioTracks = tracks;
        _audioTrackId = tracks.where((t) => t.isSelected).firstOrNull?.id ?? tracks.firstOrNull?.id;
        final wanted = tracks.where((t) => _sameLanguage(t.language, _config.preferredAudioLanguage)).firstOrNull;
        if (wanted != null && wanted.id != _audioTrackId) await setAudioTrack(wanted.id);
      }
      if (video.isVideoTrackSupportAvailable()) {
        final best = <int, VideoTrack>{};
        for (final t in await video.getVideoTracks()) {
          final h = t.height ?? 0;
          if (h > 0 && (best[h]?.bitrate ?? -1) < (t.bitrate ?? 0)) best[h] = t;
        }
        if (token != _token) return;
        _qualities = best.values.toList()..sort((a, b) => b.height!.compareTo(a.height!));
        await _applyPower();
      }
    } catch (e) {
      debugPrint('lumen_player: tracks unavailable: $e');
    }
    if (token == _token) notifyListeners();
  }

  Future<void> setQuality(VideoTrack? track) async {
    _quality = track;
    notifyListeners();
    await _applyPower();
  }

  Future<void> setAudioTrack(String id) async {
    _audioTrackId = id;
    notifyListeners();
    await _video?.selectAudioTrack(id);
  }

  /// video_player has no "automatic, but at most this high". When a limit applies, the best
  /// rendition under it is used; without one, the platform adapts freely.
  Future<void> _applyPower() async {
    final video = _video;
    if (video == null || _qualities.length < 2) return;
    var limit = _config.maxHeight;
    if (powerSave) limit = math.min(limit ?? _config.saverMaxHeight, _config.saverMaxHeight);
    final capped = limit == null || _qualities.first.height! <= limit
        ? null
        : _qualities.firstWhere((q) => q.height! <= limit!, orElse: () => _qualities.last);
    try {
      await video.selectVideoTrack(_quality ?? capped);
    } catch (e) {
      debugPrint('lumen_player: quality not changed: $e');
    }
  }

  void addTextTrack(TextTrack track, {bool select = true}) {
    _textTracks = [..._textTracks, track];
    if (select) unawaited(setTextTrack(track));
    notifyListeners();
  }

  void _pickText() {
    final wanted =
        _textTracks.where((t) => _sameLanguage(t.language, _config.preferredTextLanguage)).firstOrNull ??
        _textTracks.where((t) => t.isDefault).firstOrNull;
    if (wanted != null) unawaited(setTextTrack(wanted));
  }

  Future<void> setTextTrack(TextTrack? track) async {
    final token = _token;
    _textTrack = track;
    _cueList = const [];
    cues.value = const [];
    notifyListeners();
    if (track == null) return;
    try {
      final text = track.content ?? (track.src == null ? '' : await _fetch(track.src!));
      if (token != _token || _textTrack != track) return;
      _cueList = parseCues(text);
      _refresh(position.value);
    } catch (_) {
      // A missing subtitle file must not stop the film; just show that none is on.
      if (token == _token && _textTrack == track) {
        _textTrack = null;
        notifyListeners();
      }
    }
  }

  Future<String> _fetch(String src) => NetworkAssetBundle(Uri.parse(src)).loadString(src, cache: false);

  void setTextOffset(Duration offset) {
    _textOffset = offset;
    _refresh(position.value);
    notifyListeners();
  }

  void setTextScale(double scale) {
    _textScale = scale.clamp(0.5, 2.5);
    notifyListeners();
  }

  // ---- visibility ----

  void poke() {
    _hideTimer?.cancel();
    if (_disposed) return;
    if (!controlsVisible.value) {
      position.value = _video?.value.position ?? position.value;
      controlsVisible.value = true;
    }
    _hideTimer = Timer(_config.hideDelay, hideControls);
  }

  void hideControls() {
    _hideTimer?.cancel();
    if (_wantsPlay && _status == LumenStatus.ready && _holds.isEmpty) controlsVisible.value = false;
  }

  /// Keeps the controls up while something (a menu, a drag) needs them.
  void hold(String reason, bool on) {
    if (on ? _holds.add(reason) : _holds.remove(reason)) poke();
  }

  // ---- from the platform ----

  void _onVideo() {
    final v = _video?.value;
    if (v == null || _disposed) return;
    if (v.hasError) return _fail(v.errorDescription ?? '');
    var changed = false;
    if (v.isBuffering != _buffering) {
      _buffering = v.isBuffering;
      changed = true;
    }
    if (v.isPlaying && !_started) _started = changed = true;
    // Phone calls and media keys pause from outside.
    if (_started && !v.isBuffering && !v.isCompleted && !_endHandled && v.isPlaying != _wantsPlay && v.isPlaying != _lastPlaying) {
      _wantsPlay = v.isPlaying;
      changed = true;
      poke();
    }
    _lastPlaying = v.isPlaying;
    if (v.isCompleted && !_endHandled) return _onEnded();
    if (_seekingTo == null) {
      if (controlsVisible.value) position.value = v.position;
      _refresh(v.position);
    }
    if (v.isPlaying && (v.position - _lastSaved).abs() >= const Duration(seconds: 5)) _save();
    if (changed) notifyListeners();
  }

  bool _lastPlaying = false;

  void _onEnded() {
    final item = _item!;
    _endHandled = true;
    unawaited(_store((s) => s.remove(_key(item))));
    onEnded?.call(item);
    if (!identical(item, _item)) return;
    if (_config.loop) {
      unawaited(seek(Duration.zero).then((_) => play()));
    } else if (_config.autoNext && hasNext) {
      next();
    } else {
      _ended = true;
      _wantsPlay = false;
      notifyListeners();
      poke();
    }
  }

  void _fail(Object e) {
    final text = e is PlatformException ? '${e.code} ${e.message}' : '$e';
    final low = text.toLowerCase();
    _error = RegExp('network|connect|host|timed? ?out|offline|internet|http|response code|unreachable|source error').hasMatch(low)
        ? LumenError.network
        : RegExp('format|unsupported|not supported|decod|extractor|cannot open|renderer').hasMatch(low)
        ? LumenError.unsupported
        : LumenError.unknown;
    _errorDetail = text;
    _status = LumenStatus.error;
    _wantsPlay = _buffering = false;
    cues.value = const [];
    notifyListeners();
    poke();
  }

  void _refresh(Duration time) {
    marker.value = _item?.markers.where((m) => time >= m.start && time < m.end).firstOrNull;
    if (_cueList.isEmpty) return;
    final at = time - _textOffset;
    final lines = [
      for (final c in _cueList)
        if (c.start <= at && c.end > at) c.text,
    ];
    if (!listEquals(lines, cues.value)) cues.value = lines;
  }

  // ---- memory ----

  // Dart's String.hashCode may differ between runs, so use a fixed hash. It also keeps signed URLs out of storage.
  String _key(MediaItem item) {
    var h = 0x811c9dc5;
    for (final c in (item.id ?? item.src).codeUnits) {
      h = ((h ^ c) * 0x01000193) & 0xffffffff;
    }
    return 'lumen:pos:${item.id ?? h.toRadixString(36)}';
  }

  void _save() {
    final item = _item, v = _video?.value;
    if (item == null || v == null || !_started || _ended || v.duration <= Duration.zero) return;
    _lastSaved = v.position;
    onProgress?.call(item, v.position, v.duration);
    if (!_config.rememberPosition) return;
    final worth = v.position.inSeconds >= 10 && v.position < v.duration * 0.95;
    unawaited(_store((s) => worth ? s.set(_key(item), '${v.position.inSeconds}') : s.remove(_key(item))));
  }

  Future<Duration> _recall(MediaItem item) async {
    if (!_config.rememberPosition) return Duration.zero;
    String? saved;
    await _store((s) async => saved = await s.get(_key(item)));
    return Duration(seconds: int.tryParse(saved ?? '') ?? 0);
  }

  /// Storage can fail; playback must not care.
  Future<void> _store(Future<void> Function(LumenStorage) run) async {
    try {
      if (storage != null) await run(storage!);
    } catch (e) {
      debugPrint('lumen_player: not remembered: $e');
    }
  }

  // ---- battery ----

  Future<void> _watchBattery() async {
    final battery = Battery();
    Future<void> check() async {
      try {
        setDeviceLowPower(await battery.isInBatterySaveMode);
      } catch (_) {
        _batteryTimer?.cancel(); // not available here
      }
    }

    // There is no event for power-save mode, so look when charging changes and every few minutes.
    _batteryTimer = Timer.periodic(const Duration(minutes: 3), (_) => check());
    _batterySub = battery.onBatteryStateChanged.listen((_) => check(), onError: (_) {});
    await check();
  }

  /// The viewer's own choice; it wins over [LumenConfig.batterySaver].
  void setBatterySaver(bool on) {
    _saverChoice = on ? BatterySaver.on : BatterySaver.off;
    unawaited(_applyPower());
    notifyListeners();
  }

  void setDeviceLowPower(bool low) {
    if (_disposed || low == _deviceLowPower) return;
    _deviceLowPower = low;
    unawaited(_applyPower());
    notifyListeners();
  }

  @override
  void dispose() {
    _save();
    _token++;
    _hideTimer?.cancel();
    _batteryTimer?.cancel();
    unawaited(_batterySub?.cancel());
    _video?.removeListener(_onVideo);
    unawaited(_release(_video));
    _video = null;
    _disposed = true;
    for (final n in [position, cues, controlsVisible, marker]) {
      n.dispose();
    }
    super.dispose();
  }

  @override
  void notifyListeners() {
    if (!_disposed) super.notifyListeners();
  }
}

bool _sameLanguage(String? a, String? b) => a != null && b != null && a.toLowerCase().split('-').first == b.toLowerCase().split('-').first;
