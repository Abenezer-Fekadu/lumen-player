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

/// Subtitles without an account or a key, from the public add-on services that also serve Stremio.
class PublicSubtitles extends SubtitleProvider {
  PublicSubtitles({
    this.catalogue = 'https://v3-cinemeta.strem.io',
    this.subtitles = 'https://opensubtitles-v3.strem.io',
    http.Client? client,
  }) : _client = client ?? http.Client();

  /// Finds a film or series by its name.
  final String catalogue;

  /// Lists the subtitles of a title.
  final String subtitles;
  final http.Client _client;
  final _links = <String, String>{};

  static const _codes = {
    'am': ['amh'], 'ar': ['ara'], 'bn': ['ben'], 'cs': ['cze', 'ces'], 'da': ['dan'], 'de': ['ger', 'deu'], 'el': ['ell', 'gre'], //
    'en': ['eng'], 'es': ['spa', 'spl', 'spn'], 'fa': ['per', 'fas'], 'fi': ['fin'], 'fr': ['fre', 'fra', 'frc'], 'he': ['heb'], //
    'hi': ['hin'], 'hu': ['hun'], 'id': ['ind'], 'it': ['ita'], 'ja': ['jpn'], 'ko': ['kor'], 'nl': ['dut', 'nld'], 'no': ['nor', 'nob'], //
    'pl': ['pol'], 'pt-br': ['pob', 'pt-br'], 'pt-pt': ['por'], 'ro': ['rum', 'ron'], 'ru': ['rus'], 'so': ['som'], 'sv': ['swe'], //
    'sw': ['swa'], 'th': ['tha'], 'tr': ['tur'], 'uk': ['ukr'], 'vi': ['vie'], 'zh-cn': ['chi', 'zho', 'zht', 'ze'],
  };

  Future<http.Response> _get(String url) async {
    final http.Response res;
    try {
      res = await _client.get(Uri.parse(url)).timeout(const Duration(seconds: 20));
    } catch (_) {
      throw const SubtitleException(SubtitleProblem.network);
    }
    if (res.statusCode == 429) throw const SubtitleException(SubtitleProblem.limit);
    if (res.statusCode != 200) throw const SubtitleException(SubtitleProblem.network);
    return res;
  }

  Future<List<Map<String, dynamic>>> _list(String url, String key) async {
    final res = await _get(url);
    try {
      return [
        for (final e in (jsonDecode(utf8.decode(res.bodyBytes)) as Map)[key] as List? ?? const []) (e as Map).cast<String, dynamic>(),
      ];
    } catch (_) {
      throw const SubtitleException(SubtitleProblem.network);
    }
  }

  @override
  Future<List<SubtitleResult>> search(SubtitleQuery q) async {
    final series = q.episode != null, kind = series ? 'series' : 'movie', season = q.season ?? 1;
    final metas = await _list('$catalogue/catalog/$kind/top/search=${Uri.encodeComponent(q.title)}.json', 'metas');
    String plain(Object? s) => '$s'.toLowerCase().replaceAll(RegExp(r'[^\p{L}\p{N}]+', unicode: true), ' ').trim();
    int score(Map<String, dynamic> m) =>
        (plain(m['name']) == plain(q.title) ? 2 : 0) + (q.year != null && '${m['releaseInfo']}'.startsWith('${q.year}') ? 3 : 0);
    // With a certain match, others would only be in the way.
    final sure = [
      for (final m in metas)
        if (score(m) >= (q.year == null ? 2 : 5)) m,
    ];
    // The service also answers with titles that only sound alike.
    bool alike(Map<String, dynamic> m) {
      final words = plain(q.title).split(' '), have = plain(m['name']).split(' ').toSet();
      return words.where(have.contains).length * 2 >= words.length;
    }

    final best = (sure.isEmpty ? metas.where(alike) : sure).take(3).toList();
    final lang = q.language.toLowerCase(), codes = _codes[lang] ?? _codes[lang.split('-').first] ?? [lang];
    final out = <SubtitleResult>[];
    Object? failed;
    for (final m in best) {
      final id = m['imdb_id'] ?? m['id'];
      final List<Map<String, dynamic>> all;
      try {
        all = await _list('$subtitles/subtitles/$kind/$id${series ? ':$season:${q.episode}' : ''}.json', 'subtitles');
      } catch (e) {
        failed = e;
        continue;
      }
      final mine = [
        for (final s in all)
          if (s['url'] is String && codes.contains('${s['lang']}'.toLowerCase())) s,
      ];
      final name = series
          ? '${m['name']} S${'$season'.padLeft(2, '0')}E${'${q.episode}'.padLeft(2, '0')}'
          : m['releaseInfo'] == null
          ? '${m['name']}'
          : '${m['name']} (${m['releaseInfo']})';
      final used = <String, int>{};
      for (final s in mine) {
        final file = '${s['subtitleFileName'] ?? s['movieReleaseName'] ?? ''}'.replaceFirst(RegExp(r'\.\w{3}$'), '').trim();
        final label = file.length > 5 ? file : name, times = used.update(label, (n) => n + 1, ifAbsent: () => 1);
        _links['${s['id']}'] = s['url'] as String;
        out.add(
          SubtitleResult(
            id: '${s['id']}',
            label: times > 1 ? '$label · $times' : label,
            language: q.language,
            detail: label == name ? subtitleLanguages[lang] ?? q.language : name,
          ),
        );
      }
    }
    if (out.isEmpty && failed != null) throw failed;
    return out;
  }

  @override
  Future<String> download(SubtitleResult result) async {
    final url = _links[result.id];
    if (url == null) throw const SubtitleException(SubtitleProblem.network);
    return utf8.decode((await _get(url)).bodyBytes, allowMalformed: true);
  }
}

/// Searches and downloads from opensubtitles.com, with an API key.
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
