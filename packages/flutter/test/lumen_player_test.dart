import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:video_player/video_player.dart' show VideoPlayer;
import 'package:lumen_player/lumen_player.dart';
import 'package:material_ui/material_ui.dart';
import 'package:video_player_platform_interface/video_player_platform_interface.dart' as p;

/// Behaves like a device player with a 100 second film; time moves with the test clock.
class FakePlatform extends p.VideoPlayerPlatform {
  final calls = <String>[];
  final streams = <int, StreamController<p.VideoEvent>>{};
  final at = <int, Duration>{};
  final running = <int>{};
  final levels = <int, double>{};
  final mixed = <int, bool>{};
  bool _mix = false;
  final sources = <p.DataSource>[];

  /// Empty for sound.
  Size size = const Size(1920, 1080);
  String? failWith;
  int _next = 0;
  bool playing = false;

  @override
  Future<void> init() async {}
  @override
  Future<void> setMixWithOthers(bool v) async => _mix = v;
  @override
  Future<int?> createWithOptions(p.VideoCreationOptions options) async {
    final id = _next++;
    sources.add(options.dataSource);
    mixed[id] = _mix;
    at[id] = Duration.zero;
    streams[id] = StreamController(
      onListen: () => failWith != null
          ? streams[id]!.addError(PlatformException(code: 'VideoError', message: failWith))
          : streams[id]!.add(p.VideoEvent(eventType: p.VideoEventType.initialized, duration: const Duration(seconds: 100), size: size)),
    );
    return id;
  }

  @override
  Stream<p.VideoEvent> videoEventsFor(int id) => streams[id]!.stream;
  @override
  Future<void> play(int id) async {
    if (id == 0) playing = true;
    running.add(id);
    calls.add('play');
  }

  @override
  Future<void> pause(int id) async {
    if (id == 0) playing = false;
    running.remove(id);
    calls.add('pause');
  }

  @override
  Future<Duration> getPosition(int id) async =>
      at[id] = at[id]! + (playing || running.contains(id) ? const Duration(milliseconds: 100) : Duration.zero);
  @override
  Future<void> seekTo(int id, Duration to) async {
    at[id] = to;
    calls.add('seek ${to.inSeconds}');
  }

  @override
  Future<void> setLooping(int id, bool v) async {}
  @override
  Future<void> setVolume(int id, double v) async {
    levels[id] = v;
    calls.add('volume $v');
  }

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
  final screen = <String>[];
  setUp(() {
    p.VideoPlayerPlatform.instance = platform = FakePlatform();
    final messenger = TestWidgetsFlutterBinding.ensureInitialized().defaultBinaryMessenger;
    messenger.setMockStreamHandler(const EventChannel('dev.fluttercommunity.plus/charging'), MockStreamHandler.inline(onListen: (_, _) {}));
    messenger.setMockMethodCallHandler(const MethodChannel('dev.fluttercommunity.plus/battery'), (_) async => false);
    screen.clear();
    messenger.setMockMethodCallHandler(const MethodChannel('github.com/aaassseee/screen_brightness'), (call) async {
      screen.add('${call.method} ${(call.arguments as Map?)?['brightness'] ?? ''}'.trim());
      return call.method.startsWith('get') ? .6 : null;
    });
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
    expect(c.fit, LumenFit.cover);
    expect(LumenConfig.fromJson({'fit': '21:9', 'incognito': true, 'background': 'pip'}).fit, LumenFit.cinema);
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
    expect(find.byTooltip('Pause'), findsNWidgets(2)); // in the middle, and between the skip buttons
    await t.tap(find.byTooltip('Pause').last);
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
    expect(find.byTooltip('Watch again'), findsNWidgets(2));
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

  Future<void> wait(WidgetTester t, [int tenths = 6]) async {
    for (var i = 0; i < tenths; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
  }

  testWidgets('swipes the left side for brightness and the right for volume', (t) async {
    final c = await start(t);
    expect(find.bySemanticsLabel('Brightness'), findsOneWidget);
    final rail = t.getRect(find.bySemanticsLabel('Volume'));
    await t.tapAt(rail.center);
    await wait(t, 2);
    expect(c.volume.value, closeTo(.5, .1), reason: 'touching the slider sets it');
    await t.dragFrom(rail.center, const Offset(0, -150));
    await wait(t, 2);
    expect(c.volume.value, 1);
    expect(c.controlsVisible.value, isTrue);
    await t.pump(const Duration(seconds: 4));
    await wait(t, 3);
    expect(c.brightness.value, .6);
    await t.dragFrom(const Offset(200, 300), const Offset(0, -80));
    await wait(t, 2);
    expect(c.brightness.value, inInclusiveRange(.7, .95));
    expect(screen.where((x) => x.startsWith('set')), isNotEmpty);
    await t.dragFrom(const Offset(700, 100), const Offset(0, 130));
    await wait(t, 2);
    expect(c.volume.value, inInclusiveRange(.4, .7));
    expect(platform.levels[0], c.volume.value);
    expect(c.controlsVisible.value, isFalse, reason: 'a swipe is not a tap');
    c.close();
    await t.pump();
    expect(screen.last, startsWith('reset'));
    await finish(t, c);
  });

  testWidgets('plays a separate audio file along with the picture', (t) async {
    final c = await start(
      t,
      items: const [
        MediaItem(
          'https://example.com/film.mp4',
          id: 'film',
          audioTracks: [AudioFile(label: 'አማርኛ', src: 'https://example.com/am.mp3')],
        ),
      ],
    );
    await c.seek(const Duration(seconds: 30));
    await t.tap(find.byTooltip('Audio'));
    await wait(t, 3);
    await t.tap(find.text('አማርኛ'));
    await wait(t);
    expect([platform.levels[0], platform.levels[1], platform.mixed[0], platform.mixed[1]], [0, 1, false, true]);
    expect(platform.running, {0, 1});
    expect((platform.at[1]! - platform.at[0]!).abs().inMilliseconds, lessThan(400));
    await c.pause();
    await wait(t, 2);
    expect(platform.running, isEmpty);
    await c.setAudioFile(null);
    await settle(t);
    expect(platform.levels[0], 1);
    expect(platform.calls, contains('dispose 1'));
    await finish(t, c);
  });

  testWidgets('marks an outro, keeps it for the series, and skips by itself', (t) async {
    final storage = MemoryStorage();
    final c = await start(
      t,
      storage: storage,
      items: const [MediaItem('/a/1.mp4', series: 'show')],
    );
    await c.seek(const Duration(seconds: 20));
    c.markIntroEnd();
    await c.seek(const Duration(seconds: 90));
    c.markOutro();
    await finish(t, c);
    p.VideoPlayerPlatform.instance = platform = FakePlatform();
    final d = await start(
      t,
      storage: storage,
      config: const LumenConfig(autoSkip: true),
      items: const [MediaItem('/a/2.mp4', series: 'show')],
    );
    expect(
      d.markers.map((m) => (m.kind, m.start.inSeconds, m.end.inSeconds)),
      [(MarkerKind.credits, 90, 100), (MarkerKind.intro, 0, 20)].reversed,
    );
    expect(platform.calls, contains('seek 20'));
    await d.seek(const Duration(seconds: 5));
    await wait(t);
    expect(platform.calls.last, 'seek 5', reason: 'going back into the intro is allowed');
    expect(find.text('Skip intro'), findsOneWidget);
    await finish(t, d);
  });

  test('finds intros by chapter name', () {
    const item = MediaItem(
      'a',
      chapters: [Chapter(Duration.zero, 'Opening'), Chapter(Duration(seconds: 9), 'Part 1'), Chapter(Duration(seconds: 90), 'End Credits')],
    );
    expect(findMarkers(item, const Duration(seconds: 100), const Marks()).map((m) => (m.kind, m.end.inSeconds)), [
      (MarkerKind.intro, 9),
      (MarkerKind.credits, 100),
    ]);
  });

  testWidgets('keeps a history', (t) async {
    final storage = MemoryStorage(), c = await start(t, storage: storage);
    await c.seek(const Duration(seconds: 40));
    await wait(t, 2);
    await c.pause();
    await wait(t, 2);
    final e = (await c.history()).single;
    expect([e.key, e.time.inSeconds, e.title, e.finished], ['film', 40, 'The Long Way North', false]);
    expect(e.describe(), 'Stopped at 0:40 of 1:40, just now');
    await c.clearHistory('film');
    expect(await c.history(), isEmpty);
    expect(storage.data.containsKey('lumen:pos:film'), isFalse);
    await finish(t, c);
  });

  testWidgets('leaves no trace of something private', (t) async {
    final storage = MemoryStorage(), c = await start(t, storage: storage);
    storage.data.clear();
    await c.open(MediaItem.fromJson(const {'src': 'https://x/secret.mp4', 'id': 'secret', 'title': 'Secret', 'private': true}));
    await wait(t, 2);
    expect([c.incognito, c.canFavourite], [true, false]);
    await c.seek(const Duration(seconds: 40));
    await wait(t, 2);
    await c.pause();
    await wait(t, 2);
    expect(await c.history(), isEmpty);
    expect('${storage.data}'.toLowerCase(), isNot(contains('secret')));
    await finish(t, c);
  });

  testWidgets('remembers what got a heart', (t) async {
    final storage = MemoryStorage(), c = await start(t, storage: storage);
    expect(c.isFavourite, isFalse);
    c.toggleFavourite();
    expect(c.isFavourite, isTrue);
    await c.setFavourite(const MediaItem('https://x/b.mp3', id: 'b', title: 'B'), true);
    expect((await c.favourites()).map((e) => e.key), ['b', 'film']);
    expect((await c.favourites()).last.title, 'The Long Way North');
    await finish(t, c);
    final again = await start(t, storage: storage);
    expect(again.isFavourite, isTrue);
    again.toggleFavourite();
    expect((await again.favourites()).map((e) => e.key), ['b']);
    await finish(t, again);
  });

  testWidgets('reconnects where it stopped', (t) async {
    final c = await start(t);
    await c.seek(const Duration(seconds: 33));
    await wait(t, 2);
    platform.failWith = 'Unable to connect to host';
    platform.streams[0]!.addError(PlatformException(code: 'VideoError', message: 'Unable to connect to host'));
    await wait(t, 2);
    expect([c.status, c.reconnecting], [LumenStatus.loading, true]);
    expect(find.textContaining('Trying again'), findsOneWidget);
    await t.pump(const Duration(seconds: 1));
    await wait(t);
    expect(c.reconnecting, isTrue, reason: 'still offline');
    platform.failWith = null;
    await t.pump(const Duration(seconds: 3));
    await wait(t);
    expect([c.status, c.wantsPlay, c.reconnecting], [LumenStatus.ready, true, false]);
    expect(platform.calls.lastWhere((x) => x.startsWith('seek')), 'seek 33');
    await finish(t, c);
  });

  testWidgets('sleep timer pauses', (t) async {
    final c = await start(t);
    c.setSleep(const Duration(minutes: 15));
    for (var i = 0; i < 16; i++) {
      await t.pump(const Duration(minutes: 1));
    }
    expect([c.wantsPlay, c.sleep], [false, null]);
    expect(find.text('Paused by the sleep timer'), findsNothing); // gone again by now
    await finish(t, c);
  });

  testWidgets('repeats a part', (t) async {
    final c = await start(t);
    await c.seek(const Duration(seconds: 20));
    await wait(t, 2);
    c.markPart(start: true, at: const Duration(seconds: 20));
    await t.pump();
    expect(find.text('From 0:20'), findsOneWidget);
    await t.tap(find.text('End here'));
    await t.pump();
    c.markPart(start: true, at: const Duration(seconds: 20));
    c.markPart(start: false, at: const Duration(seconds: 24));
    c.setPartRate(.5);
    await t.pump();
    expect(find.text('0:20 – 0:24 · 0.5×'), findsOneWidget);
    expect(platform.calls.last, contains('0.5'));
    platform.calls.clear();
    await c.seek(const Duration(seconds: 25));
    await wait(t, 3);
    expect(platform.calls, contains('seek 20'));
    c.markPart(start: true, at: const Duration(seconds: 30)); // behind the end: a new part
    expect([c.partStart?.inSeconds, c.partEnd], [30, null]);
    c.clearPart();
    await t.pump();
    expect(find.textContaining("0:30"), findsNothing);
    expect(c.repeats, isFalse);
    await finish(t, c);
  });

  testWidgets('shows two subtitles at once', (t) async {
    final c = await start(
      t,
      items: const [
        MediaItem(
          'https://example.com/film.mp4',
          id: 'film',
          textTracks: [
            TextTrack(label: 'Amharic', language: 'am', isDefault: true, content: '1\n00:00:10,000 --> 00:00:20,000\nሰላም'),
            TextTrack(label: 'English', language: 'en', content: '1\n00:00:12,000 --> 00:00:20,000\nHello'),
          ],
        ),
      ],
    );
    final [am, en] = c.textTracks;
    await c.setSecondTrack(am); // already the first
    expect(c.secondTrack, isNull);
    await c.setSecondTrack(en);
    await c.seek(const Duration(seconds: 11));
    await wait(t, 2);
    expect(
      [c.cues.value, c.secondCues.value],
      [
        ['ሰላም'],
        <String>[],
      ],
    );
    c.setSecondOffset(const Duration(seconds: -2));
    await t.pump();
    expect(find.text('Hello'), findsOneWidget);
    await c.setTextTrack(en);
    await t.pump();
    expect([c.textTrack, c.secondTrack], [en, am]);
    await c.setTextTrack(null);
    expect([c.secondTrack, c.secondCues.value], [null, <String>[]]);
    await finish(t, c);
  });

  testWidgets('finds, uses and remembers subtitles', (t) async {
    final asked = <String>[];
    final client = MockClient((r) async {
      asked.add('${r.url.query} ${r.headers['Api-Key']}');
      if (r.url.path.endsWith('/file')) return http.Response('1\n00:00:00,000 --> 00:01:39,000\nFound it', 200);
      if (r.headers['Api-Key'] != 'good') return http.Response('{}', 403);
      if (r.url.path.endsWith('/download')) return http.Response('{"link":"https://example.com/file"}', 200);
      return http.Response(
        '{"data":[{"attributes":{"language":"am","release":"Some.Show","download_count":12,"files":[{"file_id":5}]}}]}',
        200,
      );
    });
    final storage = MemoryStorage();
    t.view.physicalSize = const Size(1688, 780);
    final c = LumenController(
      storage: storage,
      subtitleProvider: OpenSubtitles(storage: storage, client: client),
    );
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(body: LumenPlayer(controller: c, fullPage: true)),
      ),
    );
    t.view.physicalSize = const Size(1688, 1500);
    t.view.devicePixelRatio = 2;
    addTearDown(t.view.reset);
    const item = MediaItem('/v/x.mkv', title: 'Some.Show.S01E02.1080p.mkv');
    unawaited(c.open(item, autoplay: true));
    await wait(t);
    await t.tap(find.byTooltip('Subtitles'));
    await wait(t, 3);
    await t.tap(find.text('Find subtitles online'));
    await wait(t, 3);
    for (final key in ['bad', 'good']) {
      await t.enterText(find.byType(TextField), key);
      await t.tap(find.text('Save key'));
      await wait(t, 3);
      if (key == 'bad') expect(find.textContaining('did not accept the key'), findsOneWidget);
    }
    expect(asked.last, 'episode_number=2&languages=en&order_by=download_count&query=some+show&season_number=1 good');
    await t.tap(find.text('Some.Show'));
    await wait(t, 3);
    expect(c.cues.value, ['Found it']);
    unawaited(c.open(item, autoplay: true));
    await wait(t);
    expect(c.cues.value, ['Found it']);
    await finish(t, c);
  });

  test('finds subtitles without a key', () async {
    final asked = <String>[];
    final p = PublicSubtitles(
      client: MockClient((r) async {
        asked.add('${r.url}');
        return http.Response(
          r.url.path.contains('/catalog/')
              ? '{"metas":[{"id":"tt9","name":"Some Show Again"},{"id":"tt1","name":"Some Show"}]}'
              : r.url.host == 'dl'
              ? 'text'
              : '{"subtitles":[{"id":"1","url":"https://dl/1","lang":"eng"},{"id":2,"url":"https://dl/2","lang":"amh"}]}',
          200,
        );
      }),
    );
    expect(p.needsKey, false);
    final found = await p.search(parseTitle('Some.Show.S01E02.1080p.mkv', 'am'));
    expect(asked, [
      'https://v3-cinemeta.strem.io/catalog/series/top/search=Some%20Show.json',
      'https://opensubtitles-v3.strem.io/subtitles/series/tt1:1:2.json',
    ]);
    expect(found.single.label, 'Some Show S01E02');
    expect(await p.download(found.single), 'text');
    expect(asked.last, 'https://dl/2');
  });

  testWidgets('opens another episode from the list while playing', (t) async {
    final c = LumenController();
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(body: LumenPlayer(controller: c, fullPage: true)),
      ),
    );
    unawaited(c.openAll([for (var i = 1; i < 4; i++) MediaItem('/v/$i.mkv', title: 'Show E$i')], autoplay: true));
    await wait(t);
    await t.tap(find.byTooltip('Episodes'));
    await wait(t, 3);
    expect(find.text('Now playing'), findsOneWidget);
    await t.tap(find.text('Show E3'));
    await wait(t);
    expect(c.index, 2);
    expect(find.text('Now playing'), findsNothing);
    expect(c.ambient, true);
    c.setBatterySaver(true);
    expect(c.ambient, false);
    await finish(t, c);
  });

  testWidgets('goes through the picture sizes', (t) async {
    final c = await start(t);
    double ratio() {
      final box = t.renderObject<RenderBox>(find.byType(VideoPlayer));
      final r = MatrixUtils.transformRect(box.getTransformTo(null), Offset.zero & box.size);
      return r.width / r.height;
    }

    final seen = <String>[];
    for (final fit in LumenFit.values) {
      c.poke();
      await wait(t, 1);
      expect(c.fit, fit);
      expect(find.byTooltip('Picture size: ${c.config.label('fit.${fit.id}')}'), findsOneWidget);
      if (fit.ratio != null) expect(ratio(), closeTo(fit.ratio!, .02));
      await t.tap(find.byIcon(fit.icon));
      await wait(t, 1);
      seen.add(c.notice.value ?? '');
    }
    expect(seen, ['Crop to fill', 'Stretch', '16:9', '4:3', '21:9', 'Original size', 'Best fit']);
    await finish(t, c);
  });

  testWidgets('shows the moment under the finger', (t) async {
    final c = await start(t, items: const [MediaItem('https://a.b/film.mp4')]);
    c.poke();
    await wait(t, 1);
    final line = find.byWidgetPredicate(
      (w) => w is Semantics && w.properties.slider == true && w.properties.label == c.config.label('seek'),
    );
    final g = await t.startGesture(t.getCenter(line));
    await g.moveBy(const Offset(40, 0));
    await g.moveBy(const Offset(40, 0));
    await wait(t, 2);
    expect(find.byKey(const ValueKey('preview')), findsOneWidget);
    expect(find.byType(VideoPlayer), findsNWidgets(2));
    await g.up();
    await wait(t, 2);
    expect(find.byKey(const ValueKey('preview')), findsNothing);
    expect(find.byType(VideoPlayer), findsOneWidget);
    await finish(t, c);
  });

  testWidgets('hands over the picture on the screen', (t) async {
    String? name;
    var size = 0;
    final c = LumenController(
      saveSnapshot: (n, png) async {
        name = n;
        size = png.length;
      },
    );
    await t.pumpWidget(
      WidgetsApp(
        color: const Color(0xff000000),
        pageRouteBuilder: <T>(s, b) => PageRouteBuilder<T>(settings: s, pageBuilder: (x, _, _) => b(x)),
        home: LumenPlayer(controller: c, fullPage: true),
      ),
    );
    unawaited(c.openAll(const [film], autoplay: true));
    await wait(t, 1);
    expect(find.byTooltip('Save this picture'), findsOneWidget);
    expect(await t.runAsync(c.snapshot), isTrue);
    expect([name!.startsWith('The Long Way North 0.'), name!.endsWith('.png'), size > 1000], everyElement(isTrue));
    expect(c.notice.value, 'Picture saved');
    await finish(t, c);
  });

  testWidgets('music goes on in a small bar', (t) async {
    platform.size = Size.zero;
    final c = LumenController();
    var small = false;
    t.view.physicalSize = const Size(780, 1688);
    t.view.devicePixelRatio = 2;
    addTearDown(t.view.reset);
    await t.pumpWidget(
      WidgetsApp(
        color: const Color(0xff000000),
        pageRouteBuilder: <T>(s, b) => PageRouteBuilder<T>(settings: s, pageBuilder: (x, _, _) => b(x)),
        home: StatefulBuilder(
          builder: (_, set) => small
              ? Align(alignment: Alignment.bottomCenter, child: LumenMiniPlayer(controller: c, onOpen: () => set(() => small = false)))
              : LumenPlayer(controller: c, fullPage: true, onClose: () => set(() => small = true)),
        ),
      ),
    );
    unawaited(c.openAll(const [MediaItem('/music/a.mp3', title: 'Tizita', subtitle: 'Mulatu'), MediaItem('/music/b.mp3', title: 'Blue Nile')], autoplay: true));
    await wait(t);
    await t.tap(find.byTooltip('Close'));
    await wait(t);
    expect(find.byType(LumenPlayer), findsNothing);
    final at = c.position.value;
    await wait(t, 8);
    expect(c.position.value, greaterThan(at), reason: 'it goes on');
    expect(find.text('Mulatu'), findsOneWidget);
    await t.tap(find.byTooltip('Next'));
    await wait(t);
    expect(find.text('Blue Nile'), findsOneWidget);
    await t.tap(find.byTooltip('Pause'));
    await wait(t);
    expect(c.wantsPlay, isFalse);
    await t.tap(find.text('Blue Nile'));
    await wait(t);
    expect([find.byType(LumenPlayer).evaluate().length, c.index], [1, 1]);
    await t.tap(find.byTooltip('Close'));
    await wait(t);
    await t.tap(find.byTooltip('Close'));
    await wait(t);
    expect([c.status, find.text('Blue Nile').evaluate().length], [LumenStatus.idle, 0]);
    await finish(t, c);
  });

  testWidgets('music has a screen of its own', (t) async {
    platform.size = Size.zero;
    const songs = [
      MediaItem('/music/a.mp3', title: 'Tizita', subtitle: 'Mulatu'),
      MediaItem('/music/b.mp3', title: 'Blue Nile'),
      MediaItem('/music/c.flac', title: 'Morning Rain'),
    ];
    MediaItem? chosen;
    final c = LumenController(
      config: LumenConfig.fromJson(const {
        'audio': {'cover': 'disc'},
      }),
      songActions: [LumenSongAction(label: 'Set as ringtone', onSelected: (x) => chosen = x)],
    );
    t.view.physicalSize = const Size(780, 1688);
    t.view.devicePixelRatio = 2;
    addTearDown(t.view.reset);
    await t.pumpWidget(
      WidgetsApp(
        color: const Color(0xff000000),
        debugShowCheckedModeBanner: false,
        pageRouteBuilder: <T>(s, b) => PageRouteBuilder<T>(settings: s, pageBuilder: (x, _, _) => b(x)),
        home: LumenPlayer(controller: c, fullPage: true, onClose: () {}),
      ),
    );
    unawaited(c.openAll(songs, autoplay: true));
    await wait(t);
    double angle() {
      final m = t.widget<Transform>(find.descendant(of: find.byKey(const ValueKey('cover-disc')), matching: find.byType(Transform)).first);
      return m.transform.storage[1];
    }

    expect(find.text('Mulatu'), findsOneWidget);
    expect(find.byKey(const ValueKey('cover-disc')), findsOneWidget);
    final before = angle();
    await t.pump(const Duration(milliseconds: 500));
    expect(angle(), isNot(before), reason: 'it turns');
    expect(c.position.value, greaterThan(Duration.zero));
    await t.tap(find.byTooltip('Pause'));
    await wait(t, 12);
    final rest = angle();
    await t.pump(const Duration(milliseconds: 500));
    expect(angle(), rest, reason: 'and rests with the sound');
    expect(find.byTooltip('Sleep timer'), findsOneWidget);
    await t.tap(find.byTooltip('Flower'));
    await wait(t, 6);
    expect(find.byKey(const ValueKey('cover-flower')), findsOneWidget);
    // Mixed, and back in order, without touching what plays.
    c.goTo(1);
    await wait(t);
    await t.tap(find.byTooltip('Shuffle'));
    expect([c.index, c.item!.title, c.playlist.length, c.shuffled], [0, 'Blue Nile', 3, true]);
    c.next();
    await wait(t);
    expect([c.index, c.shuffled], [1, true]);
    c.previous();
    await wait(t);
    await t.tap(find.byTooltip('Shuffle'));
    expect([c.index, c.playlist.map((x) => x.title)], [1, songs.map((x) => x.title)]);
    await t.pump();
    await t.tap(find.byTooltip('More'));
    await wait(t);
    await t.tap(find.text('Set as ringtone'));
    expect(chosen!.title, 'Blue Nile');
    await wait(t);
    await t.tap(find.byTooltip('Up next'));
    await wait(t);
    await t.tap(find.text('Morning Rain'));
    await wait(t);
    expect(c.index, 2);
    // On its side, and small inside a page.
    for (final size in const [Size(1688, 780), Size(720, 405)]) {
      t.view.physicalSize = size;
      await wait(t);
      expect(t.takeException(), isNull, reason: '$size');
    }
    await finish(t, c);
  });

  testWidgets('fits a narrow phone', (t) async {
    final c = await start(t);
    t.view.physicalSize = const Size(640, 1200);
    c.poke();
    await wait(t, 3);
    expect(t.takeException(), isNull);
    expect(find.byTooltip('Forward 10 seconds'), findsOneWidget);
    await finish(t, c);
  });

  test('has no platform-only imports in the shared code', () {
    for (final f in Directory('lib').listSync(recursive: true).whereType<File>()) {
      if (!f.path.endsWith('open_io.dart')) expect(f.readAsStringSync(), isNot(contains("import 'dart:io'")));
    }
  });
}
