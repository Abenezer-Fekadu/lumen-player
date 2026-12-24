import 'package:material_ui/material_ui.dart';

enum BatterySaver { auto, on, off }

/// Ways to put the picture on the screen, in the order the button goes through them.
enum LumenFit {
  contain('contain', Icons.fit_screen_rounded),
  cover('cover', Icons.crop_free_rounded),
  fill('fill', Icons.open_in_full_rounded),
  wide('16:9', Icons.crop_16_9_rounded, 16 / 9),
  classic('4:3', Icons.crop_3_2_rounded, 4 / 3),
  cinema('21:9', Icons.crop_7_5_rounded, 21 / 9),
  original('original', Icons.crop_original_rounded);

  const LumenFit(this.id, this.icon, [this.ratio]);

  /// The name in the JSON that all Lumen players share.
  final String id;
  final IconData icon;

  /// The shape the picture is forced into, if any.
  final double? ratio;
  LumenFit get next => values[(index + 1) % values.length];
}

/// How the cover of a song looks: a rounded square, a record or a flower. The last two turn while it plays.
enum LumenCover { square, disc, flower }

/// Playing sound without a picture.
class LumenAudio {
  const LumenAudio({this.cover = LumenCover.disc, this.waves = true, this.motion});
  factory LumenAudio.fromJson(Map<String, dynamic> j) => LumenAudio(
    cover: LumenCover.values.asNameMap()[j['cover']] ?? LumenCover.disc,
    waves: j['waves'] as bool? ?? true,
    motion: j['motion'] is bool
        ? j['motion'] as bool
        : switch (j['motion']) {
            'always' => true,
            'never' => false,
            _ => null,
          },
  );
  final LumenCover cover;

  /// Lines around the cover that move while it plays.
  final bool waves;

  /// Whether the cover turns and the lines move. Without a value it follows what the viewer asked their device for.
  final bool? motion;
}

enum CueEdge { none, shadow, outline }

/// Every option has a default. [LumenConfig.fromJson] reads the same JSON the
/// web and React Native players use, and ignores options that don't apply here.
class LumenConfig {
  const LumenConfig({
    this.autoplay = false,
    this.loop = false,
    this.muted = false,
    this.rates = const [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2],
    this.seekStep = 10,
    this.fit = LumenFit.contain,
    this.incognito = false,
    this.autoNext = true,
    this.preferredAudioLanguage,
    this.preferredTextLanguage,
    this.rememberPosition = true,
    this.rememberHistory = true,
    this.autoSkip = false,
    this.ambient = true,
    this.reconnect = 4,
    this.swipeBrightness = true,
    this.swipeVolume = true,
    this.seekButtonsAtBottom = true,
    this.background = false,
    this.hideDelay = const Duration(seconds: 3),
    this.doubleTapSeek = true,
    this.longPressRate = 2,
    this.controls = const LumenControls(),
    this.audio = const LumenAudio(),
    this.theme = const LumenTheme(),
    this.labels = const {},
    this.batterySaver = BatterySaver.auto,
    this.maxHeight,
    this.saverMaxHeight = 720,
  });

  factory LumenConfig.fromJson(Map<String, dynamic> j) {
    Map<String, dynamic> group(String k) => (j[k] as Map?)?.cast<String, dynamic>() ?? const {};
    const d = LumenConfig();
    final power = group('power'), gestures = group('gestures');
    return LumenConfig(
      autoplay: j['autoplay'] as bool? ?? d.autoplay,
      loop: j['loop'] as bool? ?? d.loop,
      muted: j['muted'] as bool? ?? d.muted,
      rates: [for (final r in j['rates'] as List? ?? d.rates) (r as num).toDouble()],
      seekStep: (j['seekStep'] as num?)?.toInt() ?? d.seekStep,
      fit: LumenFit.values.firstWhere((f) => f.id == j['fit'], orElse: () => d.fit),
      incognito: j['incognito'] as bool? ?? d.incognito,
      autoNext: j['autoNext'] as bool? ?? d.autoNext,
      preferredAudioLanguage: j['preferredAudioLanguage'] as String?,
      preferredTextLanguage: j['preferredTextLanguage'] as String?,
      rememberPosition: group('remember')['position'] as bool? ?? d.rememberPosition,
      rememberHistory: group('remember')['history'] as bool? ?? d.rememberHistory,
      autoSkip: j['autoSkip'] as bool? ?? d.autoSkip,
      ambient: j['ambient'] as bool? ?? d.ambient,
      reconnect: (j['reconnect'] as num?)?.toInt() ?? d.reconnect,
      swipeBrightness: gestures['brightness'] as bool? ?? d.swipeBrightness,
      swipeVolume: gestures['volume'] as bool? ?? d.swipeVolume,
      seekButtonsAtBottom: group('layout')['seekButtons'] != 'center',
      background: j['background'] == null ? d.background : j['background'] == true,
      hideDelay: Duration(milliseconds: (j['hideDelay'] as num?)?.toInt() ?? d.hideDelay.inMilliseconds),
      doubleTapSeek: gestures['doubleTapSeek'] as bool? ?? d.doubleTapSeek,
      longPressRate: (gestures['longPressRate'] as num?)?.toDouble() ?? d.longPressRate,
      controls: LumenControls.fromJson(group('controls')),
      audio: LumenAudio.fromJson(group('audio')),
      theme: LumenTheme.fromJson(group('theme'), group('subtitles')),
      labels: {
        for (final e in group('labels').entries)
          if (e.value is String) e.key: e.value as String,
        for (final e in (group('labels')['errors'] as Map? ?? const {}).entries) 'error.${e.key}': '${e.value}',
      },
      batterySaver: BatterySaver.values.byName(power['saver'] as String? ?? 'auto'),
      maxHeight: (power['maxHeight'] as num?)?.toInt(),
      saverMaxHeight: (power['saverMaxHeight'] as num?)?.toInt() ?? d.saverMaxHeight,
    );
  }

  final bool autoplay, loop, muted, autoNext, rememberPosition, rememberHistory, background, doubleTapSeek;

  /// Skips intros and outros without asking. Viewers can change it in the menu.
  final bool autoSkip;

  /// Nothing is remembered while this is on. What was kept before stays.
  final bool incognito;

  /// Soft light around the picture, from the poster or the accent colour. Off while saving battery.
  final bool ambient;

  /// How often to try again after the connection drops during playback.
  final int reconnect;

  /// Swiping up and down on the left and right half, when the player fills the screen.
  final bool swipeBrightness, swipeVolume;

  /// False puts the skip buttons next to the play button in the middle.
  final bool seekButtonsAtBottom;
  final List<double> rates;
  final int seekStep;
  final LumenFit fit;
  final String? preferredAudioLanguage, preferredTextLanguage;
  final Duration hideDelay;

  /// Speed while a finger is held down; 0 turns it off.
  final double longPressRate;
  final LumenControls controls;
  final LumenAudio audio;
  final LumenTheme theme;

  /// Overrides for [defaultLabels], for translation.
  final Map<String, String> labels;
  final BatterySaver batterySaver;

  /// Highest quality to use unless the viewer picks one.
  final int? maxHeight;
  final int saverMaxHeight;

  String label(String key, [Object? n]) => (labels[key] ?? defaultLabels[key] ?? key).replaceAll('{n}', '$n');

  static const defaultLabels = {
    'play': 'Play',
    'pause': 'Pause',
    'replay': 'Watch again',
    'back': 'Back {n} seconds',
    'forward': 'Forward {n} seconds',
    'subtitles': 'Subtitles',
    'second': 'Second subtitles',
    'secondHint': 'For two languages at once: add or find subtitles in the other language too, then choose them here.',
    'off': 'Off',
    'settings': 'Settings',
    'quality': 'Quality',
    'auto': 'Auto',
    'speed': 'Speed',
    'part': 'Repeat a part',
    'startHere': 'Start here',
    'endHere': 'End here',
    'partSpeed': 'Speed of this part',
    'partStop': 'Stop repeating',
    'partFrom': 'From {n}',
    'partUntil': 'Until {n}',
    'normal': 'Normal',
    'audio': 'Audio',
    'fullscreen': 'Full screen',
    'exitFullscreen': 'Exit full screen',
    'fit': 'Picture size',
    'fit.contain': 'Best fit',
    'fit.cover': 'Crop to fill',
    'fit.fill': 'Stretch',
    'fit.16:9': '16:9',
    'fit.4:3': '4:3',
    'fit.21:9': '21:9',
    'fit.original': 'Original size',
    'incognito': 'Incognito',
    'snapshot': 'Save this picture',
    'snapshotSaved': 'Picture saved',
    'snapshotFailed': 'This picture could not be saved',
    'lock': 'Lock controls',
    'unlock': 'Unlock controls',
    'next': 'Next',
    'previous': 'Previous',
    'skipIntro': 'Skip intro',
    'skipRecap': 'Skip recap',
    'skipCredits': 'Skip outro',
    'nextEpisode': 'Next episode',
    'episodes': 'Episodes',
    'nowPlaying': 'Now playing',
    'ambient': 'Ambient light',
    'batterySaver': 'Battery saver',
    'brightness': 'Brightness',
    'volume': 'Volume',
    'delay': 'Delay',
    'originalAudio': 'Original audio',
    'upNext': 'Up next',
    'favourite': 'Add to favourites',
    'unfavourite': 'Remove from favourites',
    'shuffle': 'Shuffle',
    'repeat': 'Repeat',
    'more': 'More',
    'song': 'More',
    'details': 'Details',
    'details.title': 'Title',
    'details.artist': 'Artist',
    'details.length': 'Length',
    'details.format': 'Format',
    'details.picture': 'Picture',
    'details.location': 'Location',
    'lookOfCover': 'Cover',
    'cover.square': 'Rounded',
    'cover.disc': 'Disc',
    'cover.flower': 'Flower',
    'addAudio': 'Add audio file',
    'audioFailed': 'That audio file could not be played.',
    'markers': 'Intro and outro',
    'autoSkip': 'Skip automatically',
    'introStart': 'Intro starts here',
    'introEnd': 'Intro ends here',
    'outroStart': 'Outro starts here',
    'clearMarks': 'Remove my marks',
    'markersHint': 'Move to the right moment, then mark it. Marks are kept for every video in the same folder or series.',
    'sleep': 'Sleep timer',
    'sleepEnd': 'End of this video',
    'minutes': '{n} minutes',
    'slept': 'Paused by the sleep timer',
    'reconnecting': 'Connection lost. Trying again…',
    'subtitleSearch': 'Find subtitles online',
    'addSubtitles': 'Add subtitle file',
    'saveSubtitles': 'Save subtitle file',
    'subtitleLanguage': 'Language',
    'title': 'Title',
    'search': 'Search',
    'searching': 'Searching…',
    'noSubtitles': 'Nothing found. Try a shorter title or another language.',
    'saveKey': 'Save key',
    'subtitleError.key': 'The subtitle service did not accept the key. Check it and try again.',
    'subtitleError.limit': 'The daily download limit is reached. Try again tomorrow.',
    'subtitleError.network': 'The service could not be reached. Check your connection.',
    'subtitleSize': 'Size',
    'live': 'Live',
    'retry': 'Try again',
    'close': 'Close',
    'backToMenu': 'Back',
    'seek': 'Seek',
    'error.network': 'The video could not be reached. Check the link or your connection.',
    'error.unsupported': 'This device cannot play this video format.',
    'error.unknown': 'Something went wrong while playing this video.',
  };
}

class LumenControls {
  const LumenControls({
    this.title = true,
    this.seekButtons = true,
    this.time = true,
    this.subtitles = true,
    this.settings = true,
    this.speed = true,
    this.part = true,
    this.quality = true,
    this.audio = true,
    this.fullscreen = true,
    this.fit = true,
    this.lock = true,
    this.playlist = true,
    this.skipMarkers = true,
    this.editMarkers = true,
    this.sideSliders = true,
    this.brightness = true,
    this.volume = true,
    this.sleep = true,
    this.preview = true,
    this.snapshot = true,
    this.episodes = true,
  });
  factory LumenControls.fromJson(Map<String, dynamic> j) {
    bool on(String k) => j[k] as bool? ?? true;
    return LumenControls(
      title: on('title'),
      seekButtons: on('seekButtons'),
      time: on('time'),
      subtitles: on('subtitles'),
      settings: on('settings'),
      speed: on('speed'),
      part: on('part'),
      quality: on('quality'),
      audio: on('audio'),
      fullscreen: on('fullscreen'),
      fit: on('fit'),
      lock: on('lock'),
      playlist: on('playlist'),
      skipMarkers: on('skipMarkers'),
      editMarkers: on('editMarkers'),
      sideSliders: on('sideSliders'),
      brightness: on('brightness'),
      volume: on('volume'),
      sleep: on('sleep'),
      preview: on('preview'),
      snapshot: on('snapshot'),
      episodes: on('episodes'),
    );
  }
  final bool title, seekButtons, time, subtitles, settings, speed, part, quality, audio, fullscreen, fit, lock, playlist, skipMarkers;
  final bool editMarkers, sideSliders, brightness, volume, sleep, episodes;

  /// A picture of the moment under the finger while the timeline is dragged.
  final bool preview;

  /// A camera button that saves the present picture. Needs `saveSnapshot` on the controller.
  final bool snapshot;
}

class LumenTheme {
  const LumenTheme({
    this.accent = const Color(0xffffb23e),
    this.onAccent = const Color(0xff1d1203),
    this.foreground = Colors.white,
    this.surface = const Color(0xff17181c),
    this.backdrop = Colors.black,
    this.radius = 12,
    this.scale = 1,
    this.fontFamily,
    this.cueColor = Colors.white,
    this.cueSecondColor = const Color(0xffffe066),
    this.cueBackground = const Color(0x9e000000),
    this.cueBold = false,
    this.cueEdge = CueEdge.none,
    this.cuePosition = 0.05,
    this.cueFont,
  });
  factory LumenTheme.fromJson(Map<String, dynamic> j, [Map<String, dynamic> cues = const {}]) {
    const d = LumenTheme();
    return LumenTheme(
      accent: _color(j['accent']) ?? d.accent,
      onAccent: _color(j['onAccent']) ?? d.onAccent,
      foreground: _color(j['foreground']) ?? d.foreground,
      surface: _color(j['surface']) ?? d.surface,
      backdrop: _color(j['backdrop']) ?? d.backdrop,
      radius: (j['radius'] as num?)?.toDouble() ?? d.radius,
      scale: (j['scale'] as num?)?.toDouble() ?? d.scale,
      fontFamily: j['fontFamily'] as String?,
      cueColor: _color(cues['color']) ?? d.cueColor,
      cueSecondColor: _color(cues['secondColor']) ?? d.cueSecondColor,
      cueBackground: _color(cues['background']) ?? d.cueBackground,
      cueBold: cues['bold'] as bool? ?? d.cueBold,
      cueEdge: CueEdge.values.asNameMap()[cues['edge']] ?? d.cueEdge,
      cuePosition: (cues['position'] as num?)?.toDouble() ?? d.cuePosition,
      cueFont: const {'serif': 'serif', 'mono': 'monospace', 'condensed': 'sans-serif-condensed'}[cues['font']],
    );
  }
  final Color accent, onAccent, foreground, surface, backdrop, cueColor, cueSecondColor, cueBackground;
  final bool cueBold;
  final CueEdge cueEdge;

  /// Space under the subtitles, as a part of the player's height.
  final double cuePosition;
  final String? cueFont;
  final double radius, scale;
  final String? fontFamily;
}

/// Understands `#rgb`, `#rrggbb`, `#rrggbbaa` and `rgb[a](…)`.
Color? _color(Object? value) {
  if (value is! String) return null;
  var hex = value.replaceFirst('#', '');
  if (value.startsWith('#')) {
    if (hex.length == 3) hex = hex.split('').map((c) => '$c$c').join();
    if (hex.length == 6) hex += 'ff';
    final n = hex.length == 8 ? int.tryParse(hex, radix: 16) : null;
    return n == null ? null : Color(((n & 0xff) << 24) | (n >> 8));
  }
  final parts = RegExp(r'[\d.]+').allMatches(value).map((m) => double.parse(m[0]!)).toList();
  if (!value.startsWith('rgb') || parts.length < 3) return null;
  return Color.fromRGBO(parts[0].round(), parts[1].round(), parts[2].round(), parts.length > 3 ? parts[3] : 1);
}
