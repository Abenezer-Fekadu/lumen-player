import 'package:material_ui/material_ui.dart';

enum BatterySaver { auto, on, off }

/// Every option has a default. [LumenConfig.fromJson] reads the same JSON the
/// web and React Native players use, and ignores options that don't apply here.
class LumenConfig {
  const LumenConfig({
    this.autoplay = false,
    this.loop = false,
    this.muted = false,
    this.rates = const [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2],
    this.seekStep = 10,
    this.fit = BoxFit.contain,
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
      fit: j['fit'] == 'cover' ? BoxFit.cover : BoxFit.contain,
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
      background: j['background'] as bool? ?? d.background,
      hideDelay: Duration(milliseconds: (j['hideDelay'] as num?)?.toInt() ?? d.hideDelay.inMilliseconds),
      doubleTapSeek: gestures['doubleTapSeek'] as bool? ?? d.doubleTapSeek,
      longPressRate: (gestures['longPressRate'] as num?)?.toDouble() ?? d.longPressRate,
      controls: LumenControls.fromJson(group('controls')),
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
  final BoxFit fit;
  final String? preferredAudioLanguage, preferredTextLanguage;
  final Duration hideDelay;

  /// Speed while a finger is held down; 0 turns it off.
  final double longPressRate;
  final LumenControls controls;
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
    'off': 'Off',
    'settings': 'Settings',
    'quality': 'Quality',
    'auto': 'Auto',
    'speed': 'Speed',
    'normal': 'Normal',
    'audio': 'Audio',
    'fullscreen': 'Full screen',
    'exitFullscreen': 'Exit full screen',
    'fill': 'Fill screen',
    'fitScreen': 'Fit to screen',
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
    'subtitleError.network': 'The subtitle service could not be reached.',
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
      episodes: on('episodes'),
    );
  }
  final bool title, seekButtons, time, subtitles, settings, speed, quality, audio, fullscreen, fit, lock, playlist, skipMarkers;
  final bool editMarkers, sideSliders, brightness, volume, sleep, episodes;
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
    this.cueBackground = const Color(0x9e000000),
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
      cueBackground: _color(cues['background']) ?? d.cueBackground,
    );
  }
  final Color accent, onAccent, foreground, surface, backdrop, cueColor, cueBackground;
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
