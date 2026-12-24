import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui' show ImageByteFormat;

import 'package:battery_plus/battery_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/rendering.dart' show RenderRepaintBoundary;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart' show GlobalKey;
import 'package:screen_brightness/screen_brightness.dart';
import 'package:video_player/video_player.dart';

import 'config.dart';
import 'media.dart';
import 'open.dart' if (dart.library.io) 'open_io.dart';
import 'subtitle_search.dart';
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
    this.subtitleProvider,
    this.pickSubtitles,
    this.pickAudio,
    this.saveSubtitles,
    this.saveSnapshot,
    this.songActions = const [],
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

  /// Turns on searching for subtitles in the menu, for example [OpenSubtitles].
  final SubtitleProvider? subtitleProvider;

  /// Your own entries in the menu of a song, such as casting it or making it a ringtone.
  final List<LumenSongAction> songActions;

  /// These add menu entries for the viewer's own files. The player has no file picker of its own.
  final Future<List<TextTrack>> Function()? pickSubtitles;
  final Future<List<AudioFile>> Function()? pickAudio;
  final Future<void> Function(String name, String text)? saveSubtitles;

  /// Gets the picture on the screen as a PNG file when the viewer presses the camera button.
  final Future<void> Function(String name, Uint8List png)? saveSnapshot;

  /// Marks the picture in the player, so that it can be read back.
  final GlobalKey pictureKey = GlobalKey();

  /// Moves only while the controls are visible.
  final ValueNotifier<Duration> position = ValueNotifier(Duration.zero);
  final ValueNotifier<List<String>> cues = ValueNotifier(const []);

  /// The lines of [secondTrack] at this moment.
  final ValueNotifier<List<String>> secondCues = ValueNotifier(const []);
  final ValueNotifier<bool> controlsVisible = ValueNotifier(true);
  final ValueNotifier<SkipMarker?> marker = ValueNotifier(null);

  /// 0 to 1. These are the player's own volume, up to the level of the device, and the screen while the player is open.
  final ValueNotifier<double> volume = ValueNotifier(1);
  final ValueNotifier<double> brightness = ValueNotifier(1);

  /// A short message to show, such as "Paused by the sleep timer".
  final ValueNotifier<String?> notice = ValueNotifier(null);

  /// Changes whenever [history] does.
  final ValueNotifier<int> historyChanged = ValueNotifier(0);

  /// Counts up when a heart was given or taken back.
  final ValueNotifier<int> favouritesChanged = ValueNotifier(0);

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
  LumenFit _fit;
  LumenFit get fit => _fit;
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
  List<AudioFile> _audioFiles = const [];

  /// Separate audio files that can be played instead of the video's own sound.
  List<AudioFile> get audioFiles => _audioFiles;
  AudioFile? _audioFile;
  AudioFile? get audioFile => _audioFile;
  Duration _audioOffset = Duration.zero;
  Duration get audioOffset => _audioOffset;
  VideoPlayerController? _sound;
  bool _soundReady = false, _soundBusy = false;

  Marks _marks = const Marks();
  Marks get marks => _marks;
  List<SkipMarker> _markers = const [];
  List<SkipMarker> get markers => _markers;
  SkipMarker? _skipped;

  /// How long until playback pauses; [sleepAtEnd] waits for the end of the video.
  Duration? _sleep;
  Duration? get sleep => _sleep;
  bool _sleepAtEnd = false;
  bool get sleepAtEnd => _sleepAtEnd;
  bool _reconnecting = false;
  bool get reconnecting => _reconnecting;
  int _reconnects = 0;
  Duration _resumeAt = Duration.zero;

  /// False until the device has said how bright it is; some platforms never do.
  bool _canDim = false, _dimmed = false;
  bool get canDim => _canDim;

  SubtitleSearch _search = const SubtitleSearch();
  SubtitleSearch get subtitleSearch => _search;

  Duration _textOffset = Duration.zero;
  Duration get textOffset => _textOffset;

  /// Subtitles in another language, shown under the first.
  TextTrack? get secondTrack => _secondTrack;
  TextTrack? _secondTrack;
  List<Cue> _secondList = const [];
  Duration _secondOffset = Duration.zero;
  Duration get secondOffset => _secondOffset;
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
  Timer? _hideTimer, _batteryTimer, _sleepTimer, _retryTimer;
  final Set<String> _holds = {};
  StreamSubscription<BatteryState>? _batterySub;

  // ---- loading ----

  Future<void> open(MediaItem item, {bool? autoplay}) => openAll([item], autoplay: autoplay);

  Future<void> openAll(List<MediaItem> items, {int index = 0, bool? autoplay, Duration? startTime}) {
    _reconnects = 0;
    return _openAll(items, index: index, autoplay: autoplay, startTime: startTime);
  }

  /// Opens the same item again, with the tracks the viewer added and chose.
  Future<void> _reopen() async {
    final texts = _textTracks,
        text = _textTrack,
        second = _secondTrack,
        secondOffset = _secondOffset,
        textOffset = _textOffset,
        files = _audioFiles,
        file = _audioFile,
        offset = _audioOffset;
    final at = _resumeAt;
    final open = _openAll(_playlist, index: _index, autoplay: true, startTime: at);
    final token = _token;
    await open;
    if (token != _token) return;
    _textTracks = texts;
    _textOffset = textOffset;
    _secondOffset = secondOffset;
    _audioFiles = files;
    _audioOffset = offset;
    // Still not reachable: keep the choices for the next try.
    if (_status != LumenStatus.ready) {
      _textTrack = text;
      _secondTrack = second;
      _audioFile = file;
      return;
    }
    unawaited(setTextTrack(text));
    unawaited(setSecondTrack(second));
    if (file != null) unawaited(setAudioFile(file, offset: offset));
  }

  Future<void> _openAll(List<MediaItem> items, {required int index, bool? autoplay, Duration? startTime}) async {
    if (items.isEmpty) return close();
    _save();
    final token = ++_token;
    final previous = _video;
    _reset();
    if (!identical(items, _playlist)) {
      _playlist = List.unmodifiable(items);
      _ordered = null;
    }
    _index = index.clamp(0, items.length - 1);
    _item = _playlist[_index];
    _favourite = false;
    _status = LumenStatus.loading;
    _wantsPlay = autoplay ?? _config.autoplay;
    _reconnecting = _reconnects > 0;
    unawaited(_readBrightness());
    poke();
    notifyListeners();
    unawaited(_release(previous));
    VideoPlayerController? video;
    try {
      var item = _item!;
      if (transformItem != null) item = await transformItem!(item);
      final start = startTime ?? item.startTime ?? await _recall(item);
      final marks = await _readMarks(item), found = await _recallSubtitles(item);
      final id = _id(item), favourite = storage != null && (await favourites()).any((e) => e.key == id);
      if (token != _token) return;
      _item = item;
      _favourite = favourite;
      _marks = marks;
      _resumeAt = start;
      _textTracks = [...item.textTracks, ...found];
      _audioFiles = item.audioTracks;
      _pickText();
      video = _open(item);
      _video = video;
      await video.initialize();
      if (token != _token) return;
      _video = video;
      await _applyVolume();
      if (start > Duration.zero) await video.seekTo(start);
      if (token != _token) return;
      video.addListener(_onVideo);
      _status = LumenStatus.ready;
      _reconnecting = false;
      _markers = findMarkers(item, video.value.duration, _marks);
      position.value = start;
      notifyListeners();
      poke();
      unawaited(_loadTracks(video, token));
      if (_wantsPlay) await play();
    } catch (e) {
      if (token == _token) _fail(e);
    }
  }

  /// A second, silent player of the same file, to look up moments in. Null for streams in pieces, such as HLS.
  Future<VideoPlayerController?> openPreview() async {
    final item = _item;
    if (item == null || item.resolvedType != SourceType.file || powerSave) return null;
    final v = _open(item, mix: true);
    try {
      await v.initialize();
      await v.setVolume(0);
      return v;
    } catch (_) {
      unawaited(v.dispose());
      return null;
    }
  }

  VideoPlayerController _open(MediaItem item, {bool mix = false}) {
    final options = VideoPlayerOptions(allowBackgroundPlayback: _config.background, mixWithOthers: mix);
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
    _ordered = null;
    _index = -1;
    _item = null;
    _status = LumenStatus.idle;
    _reconnects = 0;
    setSleep(null);
    _restoreBrightness();
    controlsVisible.value = true;
    notifyListeners();
    unawaited(_release(previous));
  }

  void retry() {
    if (_index >= 0) unawaited(_reopen());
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
    _retryTimer?.cancel();
    _dropSound();
    _audioFiles = const [];
    _audioOffset = Duration.zero;
    _marks = const Marks();
    _markers = const [];
    _skipped = null;
    _reconnecting = false;
    _search = const SubtitleSearch();
    _error = null;
    _errorDetail = null;
    _wantsPlay = _started = _ended = _buffering = _endHandled = false;
    _qualities = const [];
    _quality = null;
    _audioTracks = const [];
    _audioTrackId = null;
    _textTracks = const [];
    _textTrack = null;
    _textOffset = _secondOffset = Duration.zero;
    _cueList = _secondList = const [];
    _secondTrack = null;
    _partStart = _partEnd = null;
    _lastSaved = Duration.zero;
    _seekingTo = null;
    position.value = Duration.zero;
    cues.value = secondCues.value = const [];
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
    await _video?.setPlaybackSpeed(_speed);
  }

  Future<void> pause() async {
    _wantsPlay = false;
    notifyListeners();
    poke();
    _syncSound();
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
      if (_soundReady) unawaited(_sound!.seekTo(_soundTime(to)));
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
    await _video?.setPlaybackSpeed(_speed);
    if (_soundReady) await _sound!.setPlaybackSpeed(_speed);
  }

  double get _speed => _rate * (repeats ? _partRate : 1);

  // ---- repeating a part ----

  Duration? _partStart, _partEnd;
  double _partRate = 1;

  /// The part that plays over and over, once it has both ends.
  Duration? get partStart => _partStart;
  Duration? get partEnd => _partEnd;

  /// How fast that part plays, next to [rate].
  double get partRate => _partRate;
  bool get repeats => _partStart != null && _partEnd != null;

  /// Marks an end of the part to repeat: now, unless told otherwise.
  void markPart({required bool start, Duration? at}) {
    if (isLive || duration <= Duration.zero) return;
    final time = at ?? _video?.value.position ?? Duration.zero;
    start ? _partStart = time : _partEnd = time;
    // An end before the start: the newer mark counts.
    if (repeats && _partEnd! - _partStart! < const Duration(milliseconds: 500)) start ? _partEnd = null : _partStart = null;
    _partChanged();
  }

  void setPartRate(double rate) {
    _partRate = rate.clamp(.25, 1);
    _partChanged();
  }

  void clearPart() {
    _partStart = _partEnd = null;
    _partChanged();
  }

  void _partChanged() {
    boost(null);
    notifyListeners();
    poke();
    _refresh(_video?.value.position ?? position.value);
  }

  /// Temporary speed for press-and-hold; null returns to the chosen speed.
  void boost(double? rate) {
    unawaited(_video?.setPlaybackSpeed(rate ?? _speed));
    if (_soundReady) unawaited(_sound!.setPlaybackSpeed(rate ?? _speed));
  }

  Future<void> setMuted(bool muted) async {
    _muted = muted;
    notifyListeners();
    await _applyVolume();
  }

  void setVolume(double value) {
    volume.value = value.clamp(0, 1);
    if (_muted) {
      _muted = false;
      notifyListeners();
    }
    unawaited(_applyVolume());
  }

  Future<void> _applyVolume() async {
    final level = _muted ? 0.0 : volume.value;
    await _video?.setVolume(_soundReady ? 0 : level);
    if (_soundReady) await _sound!.setVolume(level);
  }

  // ---- brightness ----

  Future<void> _readBrightness() async {
    if (_canDim) return;
    try {
      final now = await ScreenBrightness.instance.application;
      if (_disposed) return;
      brightness.value = now.clamp(0, 1);
      _canDim = true;
      notifyListeners();
    } catch (_) {
      // Not offered here, so the slider stays away.
    }
  }

  void setBrightness(double value) {
    if (!_canDim) return;
    _dimmed = true;
    brightness.value = value.clamp(0, 1);
    unawaited(ScreenBrightness.instance.setApplicationScreenBrightness(brightness.value).catchError((_) {}));
  }

  void _restoreBrightness() {
    if (!_dimmed) return;
    _dimmed = _canDim = false;
    unawaited(ScreenBrightness.instance.resetApplicationScreenBrightness().catchError((_) {}));
  }

  // ---- separate audio files ----

  void addAudioFile(AudioFile file, {bool select = true}) {
    _audioFiles = [..._audioFiles, file];
    notifyListeners();
    if (select) unawaited(setAudioFile(file));
  }

  /// Null returns to the video's own sound.
  Future<void> setAudioFile(AudioFile? file, {Duration? offset}) async {
    _dropSound();
    _audioFile = file;
    _audioOffset = offset ?? file?.offset ?? Duration.zero;
    notifyListeners();
    await _applyVolume();
    if (file == null) return;
    // Mixed, so that the system does not pause the picture when the sound starts.
    final sound = _open(MediaItem(file.src, headers: file.headers, type: SourceType.file), mix: true);
    _sound = sound;
    try {
      await sound.initialize();
      if (_sound != sound) return;
      _soundReady = true;
      await sound.setPlaybackSpeed(_speed);
      await sound.seekTo(_soundTime(_video?.value.position ?? Duration.zero));
      await _applyVolume();
      _syncSound();
    } catch (_) {
      if (_sound != sound) return;
      _dropSound();
      notice.value = _config.label('audioFailed');
      notifyListeners();
      await _applyVolume();
    }
  }

  void setAudioOffset(Duration offset) {
    _audioOffset = offset;
    notifyListeners();
    if (_soundReady) unawaited(_sound!.seekTo(_soundTime(_video?.value.position ?? Duration.zero)));
  }

  Duration _soundTime(Duration at) => at - _audioOffset < Duration.zero ? Duration.zero : at - _audioOffset;

  void _dropSound() {
    final old = _sound;
    _sound = null;
    _audioFile = null;
    _soundReady = _soundBusy = false;
    if (old != null) unawaited(_release(old));
  }

  /// Follows the picture: runs only while it does, and jumps when the two are audibly apart.
  void _syncSound() {
    final sound = _sound, v = _video?.value;
    if (sound == null || v == null || !_soundReady) return;
    final s = sound.value, at = v.position - _audioOffset;
    final go = _wantsPlay && v.isPlaying && !v.isBuffering && at >= Duration.zero && (s.duration <= Duration.zero || at < s.duration);
    if (go != s.isPlaying) unawaited(go ? sound.play() : sound.pause());
    if (!go || _soundBusy || _seekingTo != null || (s.position - at).abs() < const Duration(milliseconds: 250)) return;
    _soundBusy = true;
    unawaited(
      sound.seekTo(at).whenComplete(() async {
        // The reported time needs a moment to follow.
        await Future<void>.delayed(const Duration(seconds: 1));
        if (_sound == sound) _soundBusy = false;
      }),
    );
  }

  // ---- intro and outro ----

  String _marksKey(MediaItem item) => 'lumen:marks:${_hash(item.series ?? item.id ?? item.src)}';

  Future<Marks> _readMarks(MediaItem item) async {
    final j = await _json(_marksKey(item));
    if (j is! Map) return const Marks();
    Duration? read(String k) => j[k] is num ? seconds(j[k] as num) : null;
    return Marks(introStart: read('introStart'), introEnd: read('introEnd'), outro: read('outro'));
  }

  Duration get _now => _seekingTo ?? _video?.value.position ?? position.value;
  void markIntroStart() =>
      _mark(Marks(introStart: _now, introEnd: (_marks.introEnd ?? Duration.zero) > _now ? _marks.introEnd : null, outro: _marks.outro));
  void markIntroEnd() =>
      _mark(Marks(introStart: (_marks.introStart ?? _now) < _now ? _marks.introStart : null, introEnd: _now, outro: _marks.outro));
  void markOutro() => _mark(Marks(introStart: _marks.introStart, introEnd: _marks.introEnd, outro: duration - _now));
  void clearMarks() => _mark(const Marks());

  void _mark(Marks marks) {
    final item = _item;
    if (item == null || duration <= Duration.zero) return;
    _marks = marks;
    _markers = findMarkers(item, duration, marks);
    double? s(Duration? d) => d == null ? null : d.inMilliseconds / 1000;
    final json = jsonEncode({'introStart': ?s(marks.introStart), 'introEnd': ?s(marks.introEnd), 'outro': ?s(marks.outro)});
    if (incognito) return;
    unawaited(_store((x) => marks.isEmpty ? x.remove(_marksKey(item)) : x.set(_marksKey(item), json)));
    // Do not jump away from the moment that was just marked.
    _skipped = _markers.where((m) => _now >= m.start && _now <= m.end).firstOrNull;
    _refresh(_now);
    notifyListeners();
  }

  /// Jumps past the current intro or outro.
  void skipMarker() {
    final m = marker.value;
    if (m == null) return;
    if (m.kind == MarkerKind.credits && hasNext) return next();
    unawaited(seek(m.end));
  }

  bool? _autoSkipChoice;
  bool get autoSkip => _autoSkipChoice ?? _config.autoSkip;

  /// The viewer's own choice; it wins over [LumenConfig.autoSkip].
  void setAutoSkip(bool on) {
    _autoSkipChoice = on;
    _skipped = marker.value;
    notifyListeners();
  }

  LumenCover? _coverChoice;

  /// How the cover of a song looks. The viewer's own choice wins over [LumenAudio.cover].
  /// What is known about the open file, for people who want to know more: a name for the label, and the text.
  List<(String, String)> get details {
    final x = item;
    if (x == null) return const [];
    // Addresses can hold keys after the question mark, which are nobody's business.
    final place = x.src.split(RegExp('[?#]')).first,
        end = RegExp(r'\.(\w{2,4})$').firstMatch(place)?.group(1),
        size = video?.value.size ?? Size.zero;
    return [
      if (x.title != null) ('title', x.title!),
      if (x.subtitle != null) ('artist', x.subtitle!),
      if (duration > Duration.zero) ('length', formatTime(duration)),
      if (end != null) ('format', end.toUpperCase()),
      if (size.width > 0 && size.height > 0) ('picture', '${size.width.round()} × ${size.height.round()}'),
      ('location', place),
    ];
  }

  LumenCover get cover => _coverChoice ?? _config.audio.cover;
  set cover(LumenCover value) {
    _coverChoice = value;
    notifyListeners();
  }

  bool? _loopChoice;

  /// Plays the same item again and again. The viewer's own choice wins over [LumenConfig.loop].
  bool get loop => _loopChoice ?? _config.loop;
  set loop(bool value) {
    _loopChoice = value;
    notifyListeners();
  }

  /// Sound without a picture. While loading, the name of the file tells.
  bool get isAudio {
    final item = _item, video = _video;
    if (item == null) return false;
    if (_status == LumenStatus.ready && video != null) return video.value.size.isEmpty;
    return item.isAudio;
  }

  /// The list as it was, while it is shuffled.
  List<MediaItem>? _ordered;
  bool get shuffled => _ordered != null;

  /// Mixes what comes after the present item, or puts everything back in order. What plays goes on playing.
  set shuffled(bool on) {
    if (_index < 0 || on == shuffled) return;
    final now = _playlist[_index];
    if (on) {
      _ordered = _playlist;
      _playlist = List.unmodifiable([
        now,
        ...[..._playlist]
          ..removeAt(_index)
          ..shuffle(),
      ]);
      _index = 0;
    } else {
      _playlist = _ordered!;
      _ordered = null;
      _index = math.max(0, _playlist.indexWhere((x) => identical(x, now)));
    }
    notifyListeners();
  }

  bool? _ambientChoice;
  bool get ambient => (_ambientChoice ?? _config.ambient) && !powerSave;

  /// The viewer's own choice; it wins over [LumenConfig.ambient].
  void setAmbient(bool on) {
    _ambientChoice = on;
    notifyListeners();
  }

  /// Plays another item of the list.
  Future<void> goTo(int index) async {
    if (index >= 0 && index < _playlist.length && index != _index) await openAll(_playlist, index: index, autoplay: true);
  }

  // ---- sleep timer ----

  /// Pauses after a while, or at the end of the video. Null and false turn it off.
  void setSleep(Duration? after, {bool atEnd = false}) {
    _sleepTimer?.cancel();
    _sleep = after;
    _sleepAtEnd = atEnd;
    if (after != null) {
      _sleepTimer = Timer(after, () {
        _sleep = null;
        notice.value = _config.label('slept');
        unawaited(pause());
      });
    }
    notifyListeners();
  }

  // ---- finding subtitles ----

  /// Without a title, searches for the item that is playing.
  Future<void> searchSubtitles({String? title, String? language}) async {
    final provider = subtitleProvider, token = _token;
    if (provider == null) return;
    final lang = language ?? _search.language ?? _config.preferredTextLanguage ?? 'en';
    final text = title ?? _search.title ?? [_item?.title, if (_item?.subtitle != null) _item!.subtitle].nonNulls.join(' ');
    void show(SubtitleSearch s) {
      if (token != _token || _disposed) return;
      _search = s;
      notifyListeners();
    }

    if (provider.needsKey && !await provider.hasKey()) {
      return show(SubtitleSearch(status: SearchStatus.needsKey, title: text, language: lang));
    }
    if (text.trim().isEmpty) return show(SubtitleSearch(language: lang));
    final busy = SubtitleSearch(status: SearchStatus.searching, title: text, language: lang);
    show(busy);
    var next = busy;
    try {
      next = SubtitleSearch(status: SearchStatus.done, title: text, language: lang, results: await provider.search(parseTitle(text, lang)));
    } catch (e) {
      final problem = e is SubtitleException ? e.problem : SubtitleProblem.network;
      next = SubtitleSearch(
        status: provider.needsKey && problem == SubtitleProblem.key ? SearchStatus.needsKey : SearchStatus.failed,
        title: text,
        language: lang,
        problem: problem,
      );
    }
    if (identical(_search, busy)) show(next);
  }

  Future<void> saveSubtitleKey(String key) async {
    await subtitleProvider?.saveKey(key);
    await searchSubtitles();
  }

  /// Downloads a result, shows it, and keeps it for the next time this video plays.
  Future<void> downloadSubtitle(SubtitleResult result) async {
    final provider = subtitleProvider, token = _token, item = _item;
    if (provider == null || item == null || _search.busy != null) return;
    _search = _search.copy(busy: result.id);
    notifyListeners();
    SubtitleProblem? problem;
    try {
      final track = TextTrack(label: result.label, language: result.language ?? _search.language, content: await provider.download(result));
      if (token != _token || _disposed) return;
      addTextTrack(track);
      final all = [
        for (final e in await _savedSubtitles())
          if (e['item'] != _id(item) || e['label'] != track.label) e,
      ];
      all.insert(0, {'item': _id(item), 'label': track.label, 'language': track.language, 'content': track.content});
      if (!incognito) await _store((s) => s.set('lumen:subs', jsonEncode(all.take(20).toList())));
    } catch (e) {
      problem = e is SubtitleException ? e.problem : SubtitleProblem.network;
    }
    if (token != _token || _disposed) return;
    _search = _search.copy(problem: problem);
    notifyListeners();
  }

  Future<List<Map<String, dynamic>>> _savedSubtitles() async {
    final list = await _json('lumen:subs');
    return [
      for (final e in list is List ? list : const <Object?>[])
        if (e is Map) e.cast<String, dynamic>(),
    ];
  }

  Future<List<TextTrack>> _recallSubtitles(MediaItem item) async => [
    for (final e in await _savedSubtitles())
      if (e['item'] == _id(item))
        TextTrack(label: '${e['label']}', language: e['language'] as String?, content: '${e['content']}', isDefault: true),
  ];

  /// Hands the picture on the screen to [saveSnapshot], in the video's own size.
  Future<bool> snapshot() async {
    final v = _video, item = _item, box = pictureKey.currentContext?.findRenderObject();
    if (saveSnapshot == null || v == null || item == null || box is! RenderRepaintBoundary) return false;
    var saved = true;
    try {
      final picture = await box.toImage(pixelRatio: v.value.size.width / box.size.width);
      final png = await picture.toByteData(format: ImageByteFormat.png);
      picture.dispose();
      final name = (item.title ?? 'Video').replaceAll(RegExp(r'[\\/:*?"<>|\x00-\x1f]+'), ' ').trim();
      await saveSnapshot!('$name ${formatTime(position.value).replaceAll(':', '.')}.png', png!.buffer.asUint8List());
    } catch (e) {
      debugPrint('lumen_player: no picture: $e');
      saved = false;
    }
    if (!_disposed) notice.value = _config.label(saved ? 'snapshotSaved' : 'snapshotFailed');
    return saved;
  }

  /// Hands the shown subtitles to [saveSubtitles].
  Future<void> exportSubtitle() async {
    final track = _textTrack;
    if (track == null || saveSubtitles == null) return;
    try {
      final text = track.content ?? await _fetch(track.src!);
      final name = [_item?.title ?? track.label, ?track.language].join('.');
      await saveSubtitles!('$name.${text.trimLeft().startsWith('WEBVTT') ? 'vtt' : 'srt'}', text);
    } catch (_) {
      notice.value = _config.label('subtitleError.network');
    }
  }

  // ---- history ----

  /// What was watched, latest first. Use [readHistory] when there is no player yet.
  Future<List<HistoryEntry>> history() => readHistory(storage);

  static Future<List<HistoryEntry>> readHistory(LumenStorage? storage) async {
    try {
      final list = jsonDecode(await storage?.get('lumen:history') ?? '[]') as List;
      return [for (final e in list) HistoryEntry.fromJson((e as Map).cast<String, dynamic>())];
    } catch (_) {
      return const [];
    }
  }

  /// Forgets one video, or all of them, and where they stopped.
  Future<void> clearHistory([String? key]) => _change((list) async {
    for (final e in list.where((e) => key == null || e.key == key)) {
      await storage!.remove('lumen:pos:${e.key}');
    }
    return [...list.where((e) => key != null && e.key != key)];
  });

  // One change at a time: each one reads the list, then writes it.
  Future<void> _writing = Future.value();
  Future<void> _change(FutureOr<List<HistoryEntry>> Function(List<HistoryEntry>) change) => _writing = _writing.then((_) async {
    await _store((s) async => s.set('lumen:history', jsonEncode((await change(await history())).take(100).toList())));
    if (!_disposed) historyChanged.value++;
  });

  void _note(MediaItem item, Duration at, Duration total, {bool finished = false}) {
    // Opening something by mistake is not watching it.
    if (!_config.rememberHistory || _config.incognito || item.private || storage == null || (!finished && at.inSeconds < 5)) return;
    final e = HistoryEntry(
      key: _id(item),
      time: at,
      duration: total,
      at: DateTime.now(),
      title: item.title,
      subtitle: item.subtitle,
      poster: item.poster,
      ref: item.ref,
      finished: finished,
    );
    unawaited(_change((list) => [e, ...list.where((x) => x.key != e.key)]));
  }

  // ---- favourites ----

  /// The viewer gave this one a heart.
  bool get isFavourite => _favourite;
  bool _favourite = false;

  /// Nothing about what plays is written down: the viewer wants that, or it is private.
  bool get incognito => _config.incognito || (_item?.private ?? false);

  /// Hearts are remembered, so there are none without [storage] or in incognito mode.
  bool get canFavourite => storage != null && !incognito && _item != null;
  void toggleFavourite() {
    if (canFavourite) unawaited(setFavourite(_item!, !_favourite));
  }

  /// Gives a heart to anything, or takes it back, also while something else plays.
  Future<void> setFavourite(MediaItem item, bool on, {Duration? duration}) {
    final key = _id(item), here = _item != null && _id(_item!) == key;
    if (here) {
      _favourite = on;
      notifyListeners();
    }
    return _writing = _writing.then((_) async {
      final others = (await readFavourites(storage)).where((e) => e.key != key);
      final all = [
        if (on)
          HistoryEntry(
            key: key,
            time: Duration.zero,
            duration: duration ?? (here ? _video?.value.duration : null) ?? Duration.zero,
            at: DateTime.now(),
            title: item.title,
            subtitle: item.subtitle,
            poster: item.poster,
            ref: item.ref,
          ),
        ...others,
      ];
      await _store((s) async => s.set('lumen:favourites', jsonEncode(all)));
      if (!_disposed) favouritesChanged.value++;
    });
  }

  /// Everything with a heart, the latest first. [HistoryEntry.at] is when it got it.
  Future<List<HistoryEntry>> favourites() async {
    await _writing;
    return readFavourites(storage);
  }

  static Future<List<HistoryEntry>> readFavourites(LumenStorage? storage) async {
    try {
      final list = jsonDecode(await storage?.get('lumen:favourites') ?? '[]') as List;
      return [
        for (final e in list) HistoryEntry.fromJson({'time': 0, ...(e as Map).cast<String, dynamic>()}),
      ];
    } catch (_) {
      return const [];
    }
  }

  void setFit(LumenFit fit) {
    _fit = fit;
    notifyListeners();
  }

  /// The next picture size, and says which.
  void cycleFit() {
    setFit(_fit.next);
    notice.value = _config.label('fit.${_fit.id}');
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
    final token = _token, old = _textTrack;
    _textTrack = track;
    // Without the first there is no second, and one that becomes the first changes places with it.
    if (track == null || identical(track, _secondTrack)) unawaited(setSecondTrack(track == null || identical(old, track) ? null : old));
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

  /// Shows another subtitle file under the first, such as a translation.
  Future<void> setSecondTrack(TextTrack? track) async {
    if (track != null && identical(track, _textTrack)) return;
    final token = _token;
    _secondTrack = track;
    _secondList = const [];
    secondCues.value = const [];
    if (track == null) _secondOffset = Duration.zero;
    notifyListeners();
    if (track == null) return;
    try {
      final text = track.content ?? (track.src == null ? '' : await _fetch(track.src!));
      if (token != _token || _secondTrack != track) return;
      _secondList = parseCues(text);
      _refresh(position.value);
    } catch (_) {
      if (token == _token && _secondTrack == track) {
        _secondTrack = null;
        notifyListeners();
      }
    }
  }

  void setSecondOffset(Duration offset) {
    _secondOffset = offset;
    _refresh(position.value);
    notifyListeners();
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
      _resumeAt = v.position;
      if (controlsVisible.value) position.value = v.position;
      _refresh(v.position);
    }
    _syncSound();
    if (v.isPlaying && (v.position - _lastSaved).abs() >= const Duration(seconds: 5)) {
      _reconnects = 0; // it works again
      _save();
    }
    if (changed) notifyListeners();
  }

  bool _lastPlaying = false;

  void _onEnded() {
    final item = _item!;
    _endHandled = true;
    if (repeats) return unawaited(seek(_partStart!).then((_) => play()));
    if (!_config.incognito && !item.private) unawaited(_store((s) => s.remove(_key(item))));
    _note(item, duration, duration, finished: true);
    _syncSound();
    onEnded?.call(item);
    if (!identical(item, _item)) return;
    if (_sleepAtEnd) {
      setSleep(null);
      notice.value = _config.label('slept');
      _ended = true;
      _wantsPlay = false;
      notifyListeners();
      poke();
    } else if (loop) {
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
    // A link that never worked is an error; one that did is worth another try.
    if (_error == LumenError.network && (_status == LumenStatus.ready || _reconnects > 0) && _reconnects < _config.reconnect) {
      final wait = const [1, 3, 8, 15][_reconnects.clamp(0, 3)];
      _reconnects++;
      _reconnecting = true;
      _error = null;
      _status = LumenStatus.loading;
      _retryTimer?.cancel();
      _retryTimer = Timer(Duration(seconds: wait), () => unawaited(_reopen()));
      _syncSound();
      notifyListeners();
      return;
    }
    _reconnecting = false;
    _status = LumenStatus.error;
    _wantsPlay = _buffering = false;
    cues.value = secondCues.value = const [];
    notifyListeners();
    poke();
  }

  void _refresh(Duration time) {
    final now = _markers.where((m) => time >= m.start && time < m.end).firstOrNull;
    if (now != marker.value) marker.value = now;
    if (repeats && _wantsPlay && _seekingTo == null && time >= _partEnd!) {
      final to = _partStart!;
      scheduleMicrotask(() => unawaited(seek(to)));
    }
    // Once for each marker, so going back into an intro on purpose stays possible.
    if (now != null && autoSkip && _wantsPlay && _started && _seekingTo == null && _skipped != now) {
      _skipped = now;
      scheduleMicrotask(skipMarker);
    }
    void show(List<Cue> all, Duration at, ValueNotifier<List<String>> to) {
      if (all.isEmpty) return;
      final lines = [
        for (final c in all)
          if (c.start <= at && c.end > at) c.text,
      ];
      if (!listEquals(lines, to.value)) to.value = lines;
    }

    show(_cueList, time - _textOffset, cues);
    show(_secondList, time - _secondOffset, secondCues);
  }

  // ---- memory ----

  // Dart's String.hashCode may differ between runs, so use a fixed hash. It also keeps signed URLs out of storage.
  static String _hash(String text) {
    var h = 0x811c9dc5;
    for (final c in text.codeUnits) {
      h = ((h ^ c) * 0x01000193) & 0xffffffff;
    }
    return h.toRadixString(36);
  }

  static String _id(MediaItem item) => item.id ?? _hash(item.src);
  String _key(MediaItem item) => 'lumen:pos:${_id(item)}';

  Future<Object?> _json(String key) async {
    String? text;
    await _store((s) async => text = await s.get(key));
    try {
      return text == null ? null : jsonDecode(text!);
    } catch (_) {
      return null;
    }
  }

  void _save() {
    final item = _item, v = _video?.value;
    if (item == null || v == null || !_started || _ended || v.duration <= Duration.zero) return;
    _lastSaved = v.position;
    onProgress?.call(item, v.position, v.duration);
    if (v.position.inSeconds >= 5) _note(item, v.position, v.duration, finished: v.position >= v.duration * 0.95);
    if (!_config.rememberPosition || incognito) return;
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
    _sleepTimer?.cancel();
    _retryTimer?.cancel();
    _dropSound();
    _restoreBrightness();
    unawaited(_batterySub?.cancel());
    _video?.removeListener(_onVideo);
    unawaited(_release(_video));
    _video = null;
    _disposed = true;
    for (final n in <ChangeNotifier>[
      position,
      cues,
      secondCues,
      controlsVisible,
      marker,
      volume,
      brightness,
      notice,
      historyChanged,
      favouritesChanged,
    ]) {
      n.dispose();
    }
    super.dispose();
  }

  @override
  void notifyListeners() {
    if (!_disposed) super.notifyListeners();
  }
}

enum SearchStatus { idle, needsKey, searching, done, failed }

class SubtitleSearch {
  const SubtitleSearch({this.status = SearchStatus.idle, this.title, this.language, this.results = const [], this.problem, this.busy});
  final SearchStatus status;
  final String? title, language;
  final List<SubtitleResult> results;
  final SubtitleProblem? problem;

  /// The result being downloaded.
  final String? busy;
  SubtitleSearch copy({String? busy, SubtitleProblem? problem}) =>
      SubtitleSearch(status: status, title: title, language: language, results: results, busy: busy, problem: problem);
}

bool _sameLanguage(String? a, String? b) => a != null && b != null && a.toLowerCase().split('-').first == b.toLowerCase().split('-').first;
