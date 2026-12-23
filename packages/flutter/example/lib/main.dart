import 'package:file_selector/file_selector.dart';
import 'package:flutter/services.dart';
import 'package:lumen_player/lumen_player.dart';
import 'package:material_ui/material_ui.dart';

void main() => runApp(const ExampleApp());

class ExampleApp extends StatelessWidget {
  const ExampleApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    theme: ThemeData.dark().copyWith(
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

  void _play(MediaItem item) => Navigator.push(
    context,
    MaterialPageRoute<void>(builder: (_) => WatchPage(item)),
  );

  void _playLink() {
    final text = _link.text.trim(),
        uri = Uri.tryParse(text.contains('://') ? text : 'https://$text');
    if (text.isEmpty) return;
    if (uri == null || !uri.host.contains('.'))
      return setState(
        () => _problem = 'Use a link that starts with http:// or https://',
      );
    setState(() => _problem = null);
    _play(MediaItem('$uri', title: uri.pathSegments.lastOrNull ?? uri.host));
  }

  Future<void> _openFile() async {
    final files = await openFiles();
    final video = files
        .where(
          (f) =>
              !RegExp(r'\.(srt|vtt)$', caseSensitive: false).hasMatch(f.name),
        )
        .firstOrNull;
    if (video == null) return;
    final tracks = [
      for (final f in files)
        if (f != video)
          TextTrack(
            label: f.name,
            content: await f.readAsString(),
            isDefault: true,
          ),
    ];
    if (mounted)
      _play(MediaItem(video.path, title: video.name, textTracks: tracks));
  }

  @override
  void dispose() {
    _link.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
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
              FilledButton(
                onPressed: _playLink,
                child: const Text('Play link'),
              ),
              OutlinedButton(
                onPressed: _openFile,
                child: const Text('Open files from this device'),
              ),
            ],
          ),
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
