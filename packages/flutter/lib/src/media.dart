/// A subtitle file, given as a URL or as text. In-stream HLS subtitles are not
/// exposed by Flutter's video_player, so list them here as separate files.
class TextTrack {
  const TextTrack({required this.label, this.language, this.src, this.content, this.isDefault = false});
  factory TextTrack.fromJson(Map<String, dynamic> j) => TextTrack(
    label: j['label'] as String,
    language: j['language'] as String?,
    src: j['src'] as String?,
    content: j['content'] as String?,
    isDefault: j['default'] as bool? ?? false,
  );
  final String label;
  final String? language, src, content;
  final bool isDefault;
}

/// A separate audio file for a video, such as a dub or commentary. It plays along with the picture.
class AudioFile {
  const AudioFile({required this.label, required this.src, this.language, this.headers = const {}, this.offset = Duration.zero});
  factory AudioFile.fromJson(Map<String, dynamic> j) => AudioFile(
    label: j['label'] as String,
    src: j['src'] as String,
    language: j['language'] as String?,
    headers: (j['headers'] as Map?)?.cast<String, String>() ?? const {},
    offset: seconds(j['offset'] as num? ?? 0),
  );
  final String label, src;
  final String? language;
  final Map<String, String> headers;

  /// Positive when the sound should come later.
  final Duration offset;
}

class Chapter {
  const Chapter(this.start, this.title);
  final Duration start;
  final String title;
}

enum MarkerKind { intro, recap, credits }

/// A range the viewer can jump over.
class SkipMarker {
  const SkipMarker(this.kind, this.start, this.end);
  final MarkerKind kind;
  final Duration start, end;
}

final _markerNames = {
  MarkerKind.recap: RegExp(r'\b(recap|previously)\b', caseSensitive: false),
  MarkerKind.intro: RegExp(
    r'^(intro(duction)?|opening( (credits|titles|theme))?|title sequence|main titles?|op( ?\d+)?)$',
    caseSensitive: false,
  ),
  MarkerKind.credits: RegExp(r'^((end|closing) ?(credits|titles)|credits|outro|ending|ed( ?\d+)?)$', caseSensitive: false),
};

/// What a viewer marked. The outro is kept as time before the end, so it fits episodes of other lengths.
class Marks {
  const Marks({this.introStart, this.introEnd, this.outro});
  final Duration? introStart, introEnd, outro;
  bool get isEmpty => introStart == null && introEnd == null && outro == null;
}

/// The viewer's own marks win over the item's, which win over chapter names.
List<SkipMarker> findMarkers(MediaItem item, Duration duration, Marks marks) {
  final from = marks.introStart ?? Duration.zero, to = marks.introEnd, outro = marks.outro;
  final own = [
    if (to != null && to > from) SkipMarker(MarkerKind.intro, from, to),
    if (outro != null && outro > Duration.zero && duration > outro) SkipMarker(MarkerKind.credits, duration - outro, duration),
  ];
  final chapters = item.chapters;
  final given =
      item.markers ??
      [
        for (final (i, ch) in chapters.indexed)
          for (final e in _markerNames.entries)
            if (e.value.hasMatch(ch.title.trim())) SkipMarker(e.key, ch.start, i + 1 < chapters.length ? chapters[i + 1].start : duration),
      ].where((m) => m.end > m.start);
  return [...own, ...given.where((m) => !own.any((o) => o.kind == m.kind))];
}

/// Where a video was last stopped.
class HistoryEntry {
  const HistoryEntry({
    required this.key,
    required this.time,
    required this.duration,
    required this.at,
    this.title,
    this.subtitle,
    this.poster,
    this.ref,
    this.finished = false,
  });
  factory HistoryEntry.fromJson(Map<String, dynamic> j) => HistoryEntry(
    key: j['key'] as String,
    time: seconds(j['time'] as num),
    duration: seconds(j['duration'] as num),
    at: DateTime.fromMillisecondsSinceEpoch((j['at'] as num).toInt()),
    title: j['title'] as String?,
    subtitle: j['subtitle'] as String?,
    poster: j['poster'] as String?,
    ref: j['ref'] as String?,
    finished: j['finished'] as bool? ?? false,
  );
  Map<String, dynamic> toJson() => {
    'key': key,
    'time': time.inSeconds,
    'duration': duration.inSeconds,
    'at': at.millisecondsSinceEpoch,
    'title': ?title,
    'subtitle': ?subtitle,
    'poster': ?poster,
    'ref': ?ref,
    'finished': finished,
  };
  final String key;
  final Duration time, duration;
  final DateTime at;
  final String? title, subtitle, poster, ref;
  final bool finished;
  double get progress => finished || duration <= Duration.zero ? 1 : (time.inMilliseconds / duration.inMilliseconds).clamp(0, 1);

  /// "Stopped at 23:10 of 42:00, yesterday". Build your own text from the fields for other languages.
  String describe([DateTime? now]) {
    now ??= DateTime.now();
    String some(int n, String unit) => '$n $unit${n == 1 ? '' : 's'} ago';
    final gone = now.difference(at);
    final days = DateTime.utc(now.year, now.month, now.day).difference(DateTime.utc(at.year, at.month, at.day)).inDays;
    final when = gone.inMinutes < 1
        ? 'just now'
        : gone.inMinutes < 60
        ? some(gone.inMinutes, 'minute')
        : days == 0
        ? some(gone.inHours, 'hour')
        : days == 1
        ? 'yesterday'
        : days < 30
        ? some(days, 'day')
        : '${at.year}-${'${at.month}'.padLeft(2, '0')}-${'${at.day}'.padLeft(2, '0')}';
    return finished ? 'Watched $when' : 'Stopped at ${formatTime(time, hours: duration.inHours > 0)} of ${formatTime(duration)}, $when';
  }
}

/// An entry of your own in the menu of a song.
class LumenSongAction {
  const LumenSongAction({required this.label, required this.onSelected});
  final String label;
  final void Function(MediaItem item) onSelected;
}

enum SourceType { hls, dash, file }

class MediaItem {
  const MediaItem(
    this.src, {
    this.id,
    this.type,
    this.title,
    this.subtitle,
    this.poster,
    this.headers = const {},
    this.textTracks = const [],
    this.audioTracks = const [],
    this.series,
    this.ref,
    this.chapters = const [],
    this.markers,
    this.startTime,
    this.private = false,
  });

  /// Reads the same JSON as the web and React Native players.
  factory MediaItem.fromJson(Map<String, dynamic> j) {
    List<T> list<T>(String key, T Function(Map<String, dynamic>) read) => [
      for (final e in j[key] as List? ?? const []) read((e as Map).cast<String, dynamic>()),
    ];
    return MediaItem(
      j['src'] as String,
      id: j['id'] as String?,
      type: j['type'] == null ? null : SourceType.values.byName(j['type'] as String),
      title: j['title'] as String?,
      subtitle: j['subtitle'] as String?,
      poster: j['poster'] as String?,
      headers: (j['headers'] as Map?)?.cast<String, String>() ?? const {},
      textTracks: list('textTracks', TextTrack.fromJson),
      audioTracks: list('audioTracks', AudioFile.fromJson),
      series: j['series'] as String?,
      ref: j['ref'] as String?,
      chapters: list('chapters', (c) => Chapter(seconds(c['start'] as num), c['title'] as String)),
      markers: j['markers'] == null
          ? null
          : list(
              'markers',
              (m) => SkipMarker(MarkerKind.values.byName(m['kind'] as String), seconds(m['start'] as num), seconds(m['end'] as num)),
            ),
      startTime: j['startTime'] == null ? null : seconds(j['startTime'] as num),
      private: j['private'] as bool? ?? false,
    );
  }

  /// Plays as if incognito mode were on: it leaves no history.
  final bool private;

  /// `https://…`, `file://…`, `content://…`, `asset:path/in/bundle`, or a plain file path.
  final String src;

  /// Stable identity used to remember the position.
  final String? id;
  final SourceType? type;
  final String? title, subtitle, poster;
  final Map<String, String> headers;
  final List<TextTrack> textTracks;
  final List<AudioFile> audioTracks;

  /// Videos with the same series share the viewer's intro and outro marks.
  final String? series;

  /// Kept in the history, so your app can open the video again later.
  final String? ref;
  final List<Chapter> chapters;

  /// When left out, chapters named "Intro", "Credits" and so on are used.
  final List<SkipMarker>? markers;
  final Duration? startTime;

  /// Whether the name is that of a sound file.
  bool get isAudio => RegExp(r'\.(mp3|m4a|aac|flac|og[ga]|opus|wav)$', caseSensitive: false).hasMatch(src.split(RegExp('[?#]')).first);

  SourceType get resolvedType {
    if (type != null) return type!;
    final path = src.split(RegExp('[?#]')).first.toLowerCase();
    if (path.endsWith('.m3u8')) return SourceType.hls;
    if (path.endsWith('.mpd')) return SourceType.dash;
    if (RegExp(r'\.(mp4|m4v|webm|mkv|mov|avi|ts|3gp|mp3|m4a|aac|flac|og[ga]|opus|wav)$').hasMatch(path)) return SourceType.file;
    final rest = src.substring(path.length).toLowerCase();
    return rest.contains('m3u8')
        ? SourceType.hls
        : rest.contains('.mpd')
        ? SourceType.dash
        : SourceType.file;
  }
}

Duration seconds(num s) => Duration(milliseconds: (s * 1000).round());

String formatTime(Duration d, {bool? hours}) {
  if (d.isNegative) d = Duration.zero;
  String two(int n) => n.toString().padLeft(2, '0');
  final s = two(d.inSeconds % 60);
  return hours ?? d.inHours > 0 ? '${d.inHours}:${two(d.inMinutes % 60)}:$s' : '${d.inMinutes}:$s';
}
