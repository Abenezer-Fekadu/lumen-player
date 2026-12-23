import 'dart:convert';

import 'package:http/http.dart' as http;

import 'controller.dart';

/// Codes and own names, for the search page.
const subtitleLanguages = {
  'am': 'አማርኛ',
  'ar': 'العربية',
  'bn': 'বাংলা',
  'cs': 'Čeština',
  'da': 'Dansk',
  'de': 'Deutsch',
  'el': 'Ελληνικά',
  'en': 'English',
  'es': 'Español',
  'fa': 'فارسی',
  'fi': 'Suomi',
  'fr': 'Français',
  'he': 'עברית',
  'hi': 'हिन्दी',
  'hu': 'Magyar',
  'id': 'Indonesia',
  'it': 'Italiano',
  'ja': '日本語',
  'ko': '한국어',
  'nl': 'Nederlands',
  'no': 'Norsk',
  'pl': 'Polski',
  'pt-br': 'Português (Brasil)',
  'pt-pt': 'Português',
  'ro': 'Română',
  'ru': 'Русский',
  'so': 'Soomaali',
  'sv': 'Svenska',
  'sw': 'Kiswahili',
  'th': 'ไทย',
  'tr': 'Türkçe',
  'uk': 'Українська',
  'vi': 'Tiếng Việt',
  'zh-cn': '中文 (简体)',
};

enum SubtitleProblem { key, limit, network }

class SubtitleException implements Exception {
  const SubtitleException(this.problem);
  final SubtitleProblem problem;
}

class SubtitleQuery {
  const SubtitleQuery(this.title, {required this.language, this.season, this.episode, this.year});
  final String title, language;
  final int? season, episode, year;
}

class SubtitleResult {
  const SubtitleResult({required this.id, required this.label, this.language, this.detail = ''});
  final String id, label, detail;
  final String? language;
}

/// Where subtitles are searched. Implement it for your own service, or use [OpenSubtitles].
abstract class SubtitleProvider {
  const SubtitleProvider();
  Future<List<SubtitleResult>> search(SubtitleQuery query);

  /// The text of an SRT or WebVTT file.
  Future<String> download(SubtitleResult result);

  /// Set these when viewers have to bring their own key.
  bool get needsKey => false;
  String get keyLabel => '';
  String get keyHint => '';
  Future<bool> hasKey() async => true;
  Future<void> saveKey(String key) async {}
}

/// Searches and downloads from opensubtitles.com.
class OpenSubtitles extends SubtitleProvider {
  OpenSubtitles({
    String? apiKey,
    this.storage,
    this.appName = 'LumenPlayer v0.1',
    this.baseUrl = 'https://api.opensubtitles.com/api/v1',
    http.Client? client,
  }) : _own = apiKey == null,
       _key = apiKey,
       _client = client ?? http.Client();

  /// Keeps a key the viewer enters.
  final LumenStorage? storage;
  final String appName;

  /// For a proxy on your own server, which can also keep your key out of the app.
  final String baseUrl;
  final bool _own;
  final http.Client _client;
  String? _key;
  static const _store = 'lumen:opensubtitles';

  @override
  bool get needsKey => _own;
  @override
  String get keyLabel => 'OpenSubtitles API key';
  @override
  String get keyHint =>
      'Subtitles come from opensubtitles.com, which needs a free key. Create one there under your profile, API consumers. It stays on this device.';

  @override
  Future<bool> hasKey() async {
    try {
      _key ??= await storage?.get(_store);
    } catch (_) {
      // Ask again.
    }
    return _key?.isNotEmpty ?? false;
  }

  @override
  Future<void> saveKey(String key) async {
    _key = key.trim();
    await storage?.set(_store, _key!);
  }

  Future<Map<String, dynamic>> _call(Future<http.Response> Function(Map<String, String> headers) send) async {
    await hasKey();
    final http.Response res;
    try {
      res = await send({'Accept': 'application/json', 'Api-Key': _key ?? '', 'User-Agent': appName}).timeout(const Duration(seconds: 20));
    } catch (_) {
      throw const SubtitleException(SubtitleProblem.network);
    }
    if (res.statusCode == 401 || res.statusCode == 403) throw const SubtitleException(SubtitleProblem.key);
    if (res.statusCode == 406 || res.statusCode == 429) throw const SubtitleException(SubtitleProblem.limit);
    if (res.statusCode >= 300) throw const SubtitleException(SubtitleProblem.network);
    return (jsonDecode(utf8.decode(res.bodyBytes)) as Map).cast<String, dynamic>();
  }

  @override
  Future<List<SubtitleResult>> search(SubtitleQuery q) async {
    // The service redirects unless parameters are lower case and in alphabetical order.
    final params = {
      'episode_number': q.episode,
      'languages': q.language.toLowerCase(),
      'order_by': 'download_count',
      'query': q.title.toLowerCase(),
      'season_number': q.season,
      'year': q.year,
    };
    final query = [
      for (final e in params.entries)
        if (e.value != null) '${e.key}=${Uri.encodeQueryComponent('${e.value}')}',
    ].join('&');
    final json = await _call((h) => _client.get(Uri.parse('$baseUrl/subtitles?$query'), headers: h));
    return [
      for (final row in json['data'] as List? ?? const [])
        if ((row as Map)['attributes'] case final Map a when (a['files'] as List? ?? const []).isNotEmpty)
          SubtitleResult(
            id: '${((a['files'] as List).first as Map)['file_id']}',
            label: (a['release'] as String?)?.isNotEmpty ?? false ? a['release'] as String : q.title,
            language: a['language'] as String?,
            detail: [
              if (a['hearing_impaired'] == true) 'SDH',
              if (a['ai_translated'] == true || a['machine_translated'] == true) 'AI',
              if (a['download_count'] is num) '↓ ${a['download_count']}',
            ].join(' · '),
          ),
    ];
  }

  @override
  Future<String> download(SubtitleResult result) async {
    final json = await _call(
      (h) => _client.post(
        Uri.parse('$baseUrl/download'),
        headers: {...h, 'Content-Type': 'application/json'},
        body: jsonEncode({'file_id': int.parse(result.id), 'sub_format': 'srt'}),
      ),
    );
    final link = json['link'] as String?;
    if (link == null) throw const SubtitleException(SubtitleProblem.limit);
    try {
      final file = await _client.get(Uri.parse(link)).timeout(const Duration(seconds: 20));
      if (file.statusCode == 200) return utf8.decode(file.bodyBytes, allowMalformed: true);
    } catch (_) {
      // Reported below.
    }
    throw const SubtitleException(SubtitleProblem.network);
  }
}

/// Reads what a release-style name is about: `Some.Show.S01E02.1080p.WEB` is "Some Show", season 1, episode 2.
SubtitleQuery parseTitle(String name, String language) {
  RegExp re(String s) => RegExp(s, caseSensitive: false);
  final clean = name
      .replaceFirst(re(r'\.(mkv|mp4|avi|mov|webm|m4v|ts)$'), '')
      .replaceAll(RegExp('[._]+'), ' ')
      .replaceAll(RegExp(r'\[[^\]]*\]'), ' ')
      .trim();
  String tidy(String s) => s.replaceFirst(RegExp(r'[\s(-]+$'), '').replaceAll(RegExp(r'\s+'), ' ').trim();
  final show =
      re(r'^(.*?)[\s(-]*\bs(\d{1,2})\s*e(\d{1,3})\b').firstMatch(clean) ?? re(r'^(.*?)[\s(-]*\b(\d{1,2})x(\d{2,3})\b').firstMatch(clean);
  if (show != null && tidy(show[1]!).isNotEmpty) {
    return SubtitleQuery(tidy(show[1]!), language: language, season: int.parse(show[2]!), episode: int.parse(show[3]!));
  }
  final film = RegExp(r'^(.+?)[\s(]+((?:19|20)\d{2})\b').firstMatch(clean);
  if (film != null) return SubtitleQuery(tidy(film[1]!), language: language, year: int.parse(film[2]!));
  final short = tidy(
    clean.replaceFirst(re(r'\b(2160p|1080p|720p|480p|4k|web(-?dl|rip)?|blu-?ray|bdrip|hdtv|x26[45]|h ?26[45]|hevc)\b.*$'), ''),
  );
  return SubtitleQuery(short.isEmpty ? clean : short, language: language);
}
