class Cue {
  const Cue(this.start, this.end, this.text);
  final Duration start, end;
  final String text;
}

final _line = RegExp(r'(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})');
const _entities = {'&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': '\u00a0', '&quot;': '"', '&#39;': "'"};

/// Parses WebVTT and SRT into plain text cues.
List<Cue> parseCues(String input) {
  final cues = <Cue>[];
  final text = input.replaceFirst('\uFEFF', '').replaceAll(RegExp(r'\r\n?'), '\n');
  for (final block in text.split(RegExp(r'\n{2,}'))) {
    final lines = block.split('\n');
    final at = lines.indexWhere(_line.hasMatch);
    if (at < 0) continue;
    final m = _line.firstMatch(lines[at])!;
    Duration time(int i) => Duration(
      hours: int.parse(m[i] ?? '0'),
      minutes: int.parse(m[i + 1]!),
      seconds: int.parse(m[i + 2]!),
      milliseconds: int.parse(m[i + 3]!.padRight(3, '0')),
    );
    final body = lines
        .skip(at + 1)
        .join('\n')
        .replaceAll(RegExp(r'<[^>]*>|\{\\[^}]*\}'), '')
        .replaceAllMapped(RegExp('&(?:amp|lt|gt|nbsp|quot|#39);'), (e) => _entities[e[0]]!)
        .trim();
    final start = time(1), end = time(5);
    if (body.isNotEmpty && end > start) cues.add(Cue(start, end, body));
  }
  return cues..sort((a, b) => a.start.compareTo(b.start));
}
