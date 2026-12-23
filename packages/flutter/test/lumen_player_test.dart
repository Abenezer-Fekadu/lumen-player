import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lumen_player/lumen_player.dart';
import 'package:material_ui/material_ui.dart';
import 'package:video_player_platform_interface/video_player_platform_interface.dart' as p;

/// Behaves like a device player with a 100 second film; time moves with the test clock.
class FakePlatform extends p.VideoPlayerPlatform {
  final calls = <String>[];
  final streams = <int, StreamController<p.VideoEvent>>{};
  final at = <int, Duration>{};
  final sources = <p.DataSource>[];
  String? failWith;
  int _next = 0;
  bool playing = false;

  @override
  Future<void> init() async {}
  @override
  Future<void> setMixWithOthers(bool v) async {}
  @override
  Future<int?> createWithOptions(p.VideoCreationOptions options) async {
    final id = _next++;
    sources.add(options.dataSource);
    at[id] = Duration.zero;
    streams[id] = StreamController(
      onListen: () => failWith != null
          ? streams[id]!.addError(PlatformException(code: 'VideoError', message: failWith))
          : streams[id]!.add(
              p.VideoEvent(eventType: p.VideoEventType.initialized, duration: const Duration(seconds: 100), size: const Size(1920, 1080)),
            ),
    );
    return id;
  }

  @override
  Stream<p.VideoEvent> videoEventsFor(int id) => streams[id]!.stream;
  @override
  Future<void> play(int id) async {
    playing = true;
    calls.add('play');
  }

  @override
  Future<void> pause(int id) async {
    playing = false;
    calls.add('pause');
  }

  @override
  Future<Duration> getPosition(int id) async => at[id] = at[id]! + (playing ? const Duration(milliseconds: 100) : Duration.zero);
  @override
  Future<void> seekTo(int id, Duration to) async {
    at[id] = to;
    calls.add('seek ${to.inSeconds}');
  }

  @override
  Future<void> setLooping(int id, bool v) async {}
  @override
  Future<void> setVolume(int id, double v) async => calls.add('volume $v');
  @override
  Future<void> setPlaybackSpeed(int id, double v) async => calls.add('speed $v');
  @override
  Future<void> setPreventsDisplaySleepDuringVideoPlayback(int id, bool v) async {}
  @override
  Future<void> dispose(int id) async => calls.add('dispose $id');
  @override
  bool isAudioTrackSupportAvailable() => true;
  @override
  Future<List<p.VideoAudioTrack>> getAudioTracks(int id) async => const [
    p.VideoAudioTrack(id: 'a0', label: 'English', language: 'en', isSelected: true),
    p.VideoAudioTrack(id: 'a1', label: 'Amharic', language: 'am', isSelected: false),
  ];
  @override
  Future<void> selectAudioTrack(int id, String track) async => calls.add('audio $track');
  @override
  bool isVideoTrackSupportAvailable() => true;
  @override
  Future<List<p.VideoTrack>> getVideoTracks(int id) async => const [
    p.VideoTrack(id: 'v0', isSelected: false, height: 480, bitrate: 1000000),
    p.VideoTrack(id: 'v1', isSelected: false, height: 720, bitrate: 2500000),
    p.VideoTrack(id: 'v2', isSelected: false, height: 1080, bitrate: 5000000),
  ];
  @override
  Future<void> selectVideoTrack(int id, p.VideoTrack? t) async => calls.add('quality ${t?.height}');
  @override
  Widget buildViewWithOptions(p.VideoViewOptions options) => const DecoratedBox(
    decoration: BoxDecoration(gradient: LinearGradient(colors: [Color(0xff24506b), Color(0xffc97b4a)])),
  );
}

class MemoryStorage implements LumenStorage {
  MemoryStorage([Map<String, String>? data]) : data = data ?? {};
  final Map<String, String> data;
  @override
  Future<String?> get(String key) async => data[key];
  @override
  Future<void> set(String key, String value) async => data[key] = value;
  @override
  Future<void> remove(String key) async => data.remove(key);
}

const film = MediaItem('https://example.com/film.m3u8', id: 'film', title: 'The Long Way North', subtitle: 'Episode 1');

void main() {
  late FakePlatform platform;
  setUp(() {
    p.VideoPlayerPlatform.instance = platform = FakePlatform();
    final messenger = TestWidgetsFlutterBinding.ensureInitialized().defaultBinaryMessenger;
    messenger.setMockStreamHandler(const EventChannel('dev.fluttercommunity.plus/charging'), MockStreamHandler.inline(onListen: (_, _) {}));
    messenger.setMockMethodCallHandler(const MethodChannel('dev.fluttercommunity.plus/battery'), (_) async => false);
  });

  Future<LumenController> start(
    WidgetTester t, {
    LumenConfig config = const LumenConfig(),
    LumenStorage? storage,
    List<MediaItem> items = const [film],
  }) async {
    t.view.physicalSize = const Size(1688, 780);
    t.view.devicePixelRatio = 2;
    addTearDown(t.view.reset);
    final c = LumenController(config: config, storage: storage);
    await t.pumpWidget(
      WidgetsApp(
        color: const Color(0xff000000),
        debugShowCheckedModeBanner: false,
        pageRouteBuilder: <T>(s, b) => PageRouteBuilder<T>(settings: s, pageBuilder: (x, _, _) => b(x)),
        home: LumenPlayer(controller: c, fullPage: true, onClose: () {}),
      ),
    );
    unawaited(c.openAll(items, autoplay: true));
    for (var i = 0; i < 6; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    return c;
  }

  // Closing a stream finishes outside the test clock.
  Future<void> settle(WidgetTester t) async {
    for (var i = 0; i < 3; i++) {
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 5)));
      await t.pump(const Duration(milliseconds: 100));
    }
  }

  Future<void> finish(WidgetTester t, LumenController c) async {
    await t.pumpWidget(const SizedBox());
    c.dispose();
    await settle(t);
  }

  test('reads the shared JSON config', () {
    final c = LumenConfig.fromJson({
      'theme': {'accent': '#6fd3ff', 'radius': 4},
      'controls': {'lock': false},
      'seekStep': 30,
      'fit': 'cover',
      'power': {'saver': 'on', 'maxHeight': 1080},
      'subtitles': {'background': 'rgba(0,0,0,0.5)'},
      'labels': {
        'play': 'Jouer',
        'errors': {'network': 'Hors ligne'},
      },
      'keyboard': true,
    });
    expect(c.theme.accent, const Color(0xff6fd3ff));
    expect((c.theme.cueBackground.a * 255).round(), 128);
    expect(
      [c.controls.lock, c.controls.title, c.seekStep, c.maxHeight, c.label('play'), c.label('pause'), c.label('error.network')],
      [false, true, 30, 1080, 'Jouer', 'Pause', 'Hors ligne'],
    );
  });

  test('reads media items and detects types', () {
    final m = MediaItem.fromJson({
      'src': 'https://a.b/x.mpd?t=1',
      'markers': [
        {'kind': 'intro', 'start': 1.5, 'end': 9},
      ],
      'textTracks': [
        {'label': 'English', 'src': 'https://a.b/en.vtt', 'default': true},
      ],
    });
    expect(
      [m.resolvedType, m.markers!.single.start, m.textTracks.single.isDefault],
      [SourceType.dash, const Duration(milliseconds: 1500), true],
    );
  });

  test('parses SRT', () {
    final cues = parseCues('1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hi</i> &amp; bye');
    expect([cues.single.text, cues.single.start], ['Hi & bye', const Duration(milliseconds: 1500)]);
  });

  testWidgets('plays, hides its controls, and builds nothing while hidden', (t) async {
    final c = await start(t);
    expect([c.status, c.wantsPlay, c.started], [LumenStatus.ready, true, true]);
    expect(find.text('The Long Way North'), findsOneWidget);
    await t.pump(const Duration(seconds: 3));
    await t.pump(const Duration(milliseconds: 200));
    await t.pump(const Duration(milliseconds: 200));
    expect(find.text('The Long Way North'), findsNothing);
    var builds = 0;
    debugOnRebuildDirtyWidget = (_, _) => builds++;
    for (var i = 0; i < 20; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    debugOnRebuildDirtyWidget = null;
    expect(builds, 0);
    await t.tapAt(const Offset(420, 100));
    await t.pump(const Duration(milliseconds: 200));
    expect(find.text('The Long Way North'), findsOneWidget);
    await finish(t, c);
    expect(platform.calls, contains('dispose 0'));
  });

  testWidgets('buttons, double tap and scrubbing', (t) async {
    final c = await start(t);
    await t.tap(find.byTooltip('Forward 10 seconds'));
    await t.pump();
    expect(platform.calls.last, 'seek 10');
    await t.tapAt(const Offset(760, 120));
    await t.pump(const Duration(milliseconds: 60));
    await t.tapAt(const Offset(760, 120));
    await t.pump(const Duration(milliseconds: 60));
    expect(platform.calls.where((x) => x.startsWith('seek')).last, 'seek 20');
    c.poke();
    await t.pump(const Duration(milliseconds: 200));
    await t.tap(find.byTooltip('Pause'));
    await t.pump(const Duration(milliseconds: 700));
    expect([c.wantsPlay, platform.playing], [false, false]);
    final bar = t.getRect(find.bySemanticsLabel('Seek'));
    await t.dragFrom(Offset(bar.left + bar.width * .2, bar.center.dy), Offset(bar.width * .5, 0));
    await t.pump();
    expect(c.position.value.inSeconds, inInclusiveRange(65, 75));
    await finish(t, c);
  });

  testWidgets('settings menu changes quality, speed and audio', (t) async {
    final c = await start(t);
    await t.tap(find.byTooltip('Settings'));
    await t.pump(const Duration(milliseconds: 300));
    await t.pump(const Duration(seconds: 5));
    expect(c.controlsVisible.value, isTrue, reason: 'controls hid behind an open menu');
    await t.tap(find.text('Quality'));
    await t.pump(const Duration(milliseconds: 300));
    await t.tap(find.text('480p'));
    await t.pump();
    expect(platform.calls.last, 'quality 480');
    await t.tapAt(const Offset(20, 20));
    await t.pump(const Duration(milliseconds: 300));
    expect(find.text('Quality'), findsNothing);
    await c.setAudioTrack('a1');
    await c.setRate(1.5);
    expect(platform.calls, containsAll(['audio a1', 'speed 1.5']));
    await finish(t, c);
  });

  testWidgets('battery saver limits quality until the viewer chooses', (t) async {
    final c = await start(t);
    expect(platform.calls.lastWhere((x) => x.startsWith('quality')), 'quality null');
    c.setDeviceLowPower(true);
    await t.pump();
    expect(platform.calls.last, 'quality 720');
    await c.setQuality(c.qualities.first);
    expect(platform.calls.last, 'quality 1080');
    await finish(t, c);
  });

  testWidgets('resumes, shows subtitles and preferred audio', (t) async {
    final storage = MemoryStorage({'lumen:pos:film': '42'});
    final c = await start(
      t,
      storage: storage,
      config: const LumenConfig(preferredAudioLanguage: 'am'),
      items: const [
        MediaItem(
          'https://example.com/film.m3u8',
          id: 'film',
          textTracks: [
            TextTrack(label: 'English', language: 'en', isDefault: true, content: '1\n00:00:40,000 --> 00:00:50,000\nHello there'),
          ],
        ),
      ],
    );
    expect(platform.calls, containsAll(['seek 42', 'audio a1']));
    expect(find.text('Hello there'), findsOneWidget);
    await c.seek(const Duration(seconds: 60));
    await t.pump(const Duration(milliseconds: 200));
    expect(find.text('Hello there'), findsNothing);
    await c.pause();
    expect(storage.data['lumen:pos:film'], '60');
    await finish(t, c);
  });

  testWidgets('moves on at the end and stops after the last item', (t) async {
    final c = await start(t, items: const [film, MediaItem('/videos/two.mp4')]);
    platform.streams[0]!.add(p.VideoEvent(eventType: p.VideoEventType.completed));
    for (var i = 0; i < 6; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    expect([c.index, c.wantsPlay], [1, true]);
    expect(platform.sources.last.sourceType, p.DataSourceType.file);
    platform.streams[1]!.add(p.VideoEvent(eventType: p.VideoEventType.completed));
    await t.pump(const Duration(milliseconds: 100));
    await t.pump(const Duration(milliseconds: 100));
    expect([c.index, c.ended, c.wantsPlay], [1, true, false]);
    expect(find.byTooltip('Watch again'), findsOneWidget);
    await finish(t, c);
  });

  testWidgets('shows a readable error and recovers', (t) async {
    platform.failWith = 'Unable to connect to host';
    final c = await start(t);
    expect(c.error, LumenError.network);
    expect(find.textContaining('could not be reached'), findsOneWidget);
    platform.failWith = null;
    await t.tap(find.text('Try again'));
    for (var i = 0; i < 6; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    expect(c.status, LumenStatus.ready);
    await finish(t, c);
  });

  testWidgets('switching quickly keeps only the last video', (t) async {
    final c = await start(t);
    unawaited(c.open(const MediaItem('https://a.b/1.mp4'), autoplay: true));
    unawaited(c.open(const MediaItem('https://a.b/2.mp4'), autoplay: true));
    for (var i = 0; i < 8; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    await settle(t);
    expect([c.item!.src, c.status], ['https://a.b/2.mp4', LumenStatus.ready]);
    expect(platform.calls.where((x) => x.startsWith('dispose')).length, platform.sources.length - 1);
    await finish(t, c);
  });

  test('has no platform-only imports in the shared code', () {
    for (final f in Directory('lib').listSync(recursive: true).whereType<File>()) {
      if (!f.path.endsWith('open_io.dart')) expect(f.readAsStringSync(), isNot(contains("import 'dart:io'")));
    }
  });
}
