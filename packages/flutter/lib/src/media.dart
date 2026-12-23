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
    this.chapters = const [],
    this.markers = const [],
    this.startTime,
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
      chapters: list('chapters', (c) => Chapter(seconds(c['start'] as num), c['title'] as String)),
      markers: list(
        'markers',
        (m) => SkipMarker(MarkerKind.values.byName(m['kind'] as String), seconds(m['start'] as num), seconds(m['end'] as num)),
      ),
      startTime: j['startTime'] == null ? null : seconds(j['startTime'] as num),
    );
  }

  /// `https://…`, `file://…`, `content://…`, `asset:path/in/bundle`, or a plain file path.
  final String src;

  /// Stable identity used to remember the position.
  final String? id;
  final SourceType? type;
  final String? title, subtitle, poster;
  final Map<String, String> headers;
  final List<TextTrack> textTracks;
  final List<Chapter> chapters;
  final List<SkipMarker> markers;
  final Duration? startTime;

  SourceType get resolvedType {
    if (type != null) return type!;
    final path = src.split(RegExp('[?#]')).first.toLowerCase();
    if (path.endsWith('.m3u8')) return SourceType.hls;
    if (path.endsWith('.mpd')) return SourceType.dash;
    if (RegExp(r'\.(mp4|m4v|webm|mkv|mov|avi|ts|3gp|mp3|m4a)$').hasMatch(path)) return SourceType.file;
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
