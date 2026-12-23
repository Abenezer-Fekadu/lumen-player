import 'dart:io';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/services.dart';
import 'package:lumen_player/lumen_player.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() => runApp(const ExampleApp());

/// Keeps positions, history and marks on the device.
class PrefsStorage implements LumenStorage {
  final _prefs = SharedPreferencesAsync();
  @override
  Future<String?> get(String key) => _prefs.getString(key);
  @override
  Future<void> set(String key, String value) => _prefs.setString(key, value);
  @override
  Future<void> remove(String key) => _prefs.remove(key);
}

final storage = PrefsStorage();

/// Public test videos.
final samples = [
  MediaItem.fromJson(const {
    'src': 'https://storage.googleapis.com/shaka-demo-assets/angel-one-hls/hls.m3u8',
    'title': 'Angel One',
    'subtitle': 'Skip intro and several languages. 1 minute.',
    'markers': [
      {'kind': 'intro', 'start': 2, 'end': 12},
      {'kind': 'credits', 'start': 50, 'end': 60},
    ],
  }),
  const MediaItem(
    'https://storage.googleapis.com/exoplayer-test-media-0/BigBuckBunny_320x180.mp4',
    title: 'Big Buck Bunny',
    subtitle: 'A plain MP4 file. 10 minutes.',
  ),
];

bool _ends(XFile f, String endings) =>
    RegExp('\\.($endings)\$', caseSensitive: false).hasMatch(f.name);
bool isSubtitle(XFile f) => _ends(f, 'srt|vtt');
bool isAudio(XFile f) => _ends(f, 'mp3|m4a|aac|flac|ogg|opus|wav|mka');
Future<TextTrack> textTrack(XFile f) async =>
    TextTrack(label: f.name, content: await f.readAsString(), isDefault: true);
AudioFile audioFile(XFile f) => AudioFile(label: f.name, src: f.path);

class ExampleApp extends StatelessWidget {
  const ExampleApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      colorScheme: ColorScheme.fromSeed(
        seedColor: const Color(0xffffb23e),
        brightness: Brightness.dark,
      ),
      scaffoldBackgroundColor: const Color(0xff0c0d10),
    ),
    home: const HomePage(),
  );
}

class HomePage extends StatefulWidget {
  const HomePage({super.key});
  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  final _link = TextEditingController();
  String? _problem;
  List<HistoryEntry> _history = const [];

  @override
  void initState() {
    super.initState();
    _read();
  }

  Future<void> _read() async {
    final list = await LumenController.readHistory(storage);
    if (mounted) setState(() => _history = list);
  }

  Future<void> _play(MediaItem item) async {
    await Navigator.push(
      context,
      MaterialPageRoute<void>(builder: (_) => WatchPage(item)),
    );
    await Future<void>.delayed(
      const Duration(milliseconds: 300),
    ); // the last position is still being written
    await _read();
  }

  void _again(HistoryEntry e) {
    final sample = samples
        .where((s) => s.src == e.ref || s.src == e.key)
        .firstOrNull;
    if (sample != null || e.ref != null) {
      _play(sample ?? MediaItem(e.ref!, ref: e.ref, title: e.title));
    } else {
      setState(
        () =>
            _problem = 'Open "${e.title}" again to continue where you stopped.',
      );
    }
  }

  void _playLink() {
    final text = _link.text.trim(),
        uri = Uri.tryParse(text.contains('://') ? text : 'https://$text');
    if (text.isEmpty) return;
    if (uri == null || !uri.host.contains('.')) {
      return setState(
        () => _problem = 'Use a link that starts with http:// or https://',
      );
    }
    setState(() => _problem = null);
    _play(
      MediaItem(
        '$uri',
        ref: '$uri',
        title: uri.pathSegments.lastOrNull ?? uri.host,
      ),
    );
  }

  /// A video, with any subtitle and audio files chosen along with it.
  Future<void> _openFile() async {
    final files = await openFiles();
    final video =
        files.where((f) => !isSubtitle(f) && !isAudio(f)).firstOrNull ??
        files.where(isAudio).firstOrNull;
    if (video == null) return;
    final item = MediaItem(
      video.path,
      id: '${video.name}:${await video.length()}',
      title: video.name,
      textTracks: [for (final f in files.where(isSubtitle)) await textTrack(f)],
      audioTracks: [
        for (final f in files.where((f) => isAudio(f) && f != video))
          audioFile(f),
      ],
    );
    if (mounted) await _play(item);
  }

  @override
  void dispose() {
    _link.dispose();
    super.dispose();
  }

  Widget _heading(String text) =>
      Text(text, style: const TextStyle(fontWeight: FontWeight.w700));

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 48, 24, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 14,
          children: [
            const Text(
              'What are you watching?',
              style: TextStyle(
                fontSize: 36,
                height: 1.1,
                fontWeight: FontWeight.w700,
              ),
            ),
            TextField(
              controller: _link,
              keyboardType: TextInputType.url,
              autocorrect: false,
              onSubmitted: (_) => _playLink(),
              decoration: InputDecoration(
                hintText: 'Paste a video link',
                errorText: _problem,
                border: const OutlineInputBorder(),
              ),
            ),
            FilledButton(onPressed: _playLink, child: const Text('Play link')),
            OutlinedButton(
              onPressed: _openFile,
              child: const Text('Open files from this device'),
            ),
            if (_history.isNotEmpty) _heading('Continue watching'),
            for (final e in _history.take(8))
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(
                  e.title ?? 'Video',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                subtitle: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 6,
                  children: [
                    Text(e.describe()),
                    LinearProgressIndicator(value: e.progress, minHeight: 3),
                  ],
                ),
                onTap: () => _again(e),
              ),
            _heading('Try a sample'),
            for (final s in samples)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.play_arrow_rounded),
                title: Text(s.title!),
                subtitle: Text(s.subtitle!),
                onTap: () => _play(s),
              ),
          ],
        ),
      ),
    ),
  );
}

class WatchPage extends StatefulWidget {
  const WatchPage(this.item, {super.key});
  final MediaItem item;
  @override
  State<WatchPage> createState() => _WatchPageState();
}

class _WatchPageState extends State<WatchPage> {
  // The same JSON works in the web and React Native players.
  late final _controller = LumenController(
    config: LumenConfig.fromJson({
      'autoplay': true,
      'theme': {'accent': '#ffb23e'},
    }),
    storage: storage,
    subtitleProvider: PublicSubtitles(),
    pickSubtitles: () async => [
      for (final f in (await openFiles()).where(isSubtitle)) await textTrack(f),
    ],
    pickAudio: () async => [
      for (final f in (await openFiles()).where(isAudio)) audioFile(f),
    ],
    saveSnapshot: (name, png) async {
      final folder = await getTemporaryDirectory();
      final file = await File('${folder.path}/$name').writeAsBytes(png);
      await SharePlus.instance.share(ShareParams(files: [XFile(file.path)]));
    },
    saveSubtitles: (name, text) async {
      final folder = await getTemporaryDirectory(),
          safe = name.replaceAll(RegExp(r'[/\\:*?"<>|]'), ' ');
      final file = await File('${folder.path}/$safe').writeAsString(text);
      await SharePlus.instance.share(ShareParams(files: [XFile(file.path)]));
    },
  )..open(widget.item);

  @override
  void initState() {
    super.initState();
    SystemChrome.setSystemUIOverlayStyle(SystemUiOverlayStyle.light);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.black,
    body: LumenPlayer(
      controller: _controller,
      fullPage: true,
      onClose: () => Navigator.pop(context),
    ),
  );
}
