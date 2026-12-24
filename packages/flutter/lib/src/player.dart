import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' show ImageFilter, TileMode;

import 'package:flutter/scheduler.dart' show Ticker;
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:video_player/video_player.dart';

import 'config.dart';
import 'controller.dart';
import 'media.dart';
import 'subtitle_search.dart';

part 'music.dart';

/// The video with its controls.
///
/// Leave [fullPage] off for a player inside a page: it takes 16:9 and opens full screen on top of your app.
/// Turn it on when the player already fills its own page; the full-screen button then only turns the device.
class LumenPlayer extends StatefulWidget {
  const LumenPlayer({
    super.key,
    required this.controller,
    this.fullPage = false,
    this.onClose,
    this.topActions = const [],
    this.bottomActions = const [],
    this.overlay,
  });

  final LumenController controller;
  final bool fullPage;

  /// Shows a back arrow in the top bar.
  final VoidCallback? onClose;

  /// Your own buttons; [LumenButton] matches the built-in ones.
  final List<Widget> topActions, bottomActions;

  /// Drawn between the video and the controls.
  final Widget? overlay;

  @override
  State<LumenPlayer> createState() => _LumenPlayerState();
}

class _LumenPlayerState extends State<LumenPlayer> {
  bool _full = false;
  final ValueNotifier<String?> _menu = ValueNotifier(null);
  LumenController get c => widget.controller;

  Future<void> _turn(bool on) async {
    final size = c.video?.value.size ?? Size.zero;
    await SystemChrome.setEnabledSystemUIMode(on ? SystemUiMode.immersiveSticky : SystemUiMode.edgeToEdge);
    await SystemChrome.setPreferredOrientations(
      on && size.width >= size.height ? [DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight] : const [],
    );
  }

  Future<void> _toggleFull() async {
    if (_full) {
      if (widget.fullPage) {
        setState(() => _full = false);
        await _turn(false);
      }
      return;
    }
    setState(() => _full = true);
    unawaited(_turn(true));
    if (widget.fullPage) return;
    await Navigator.of(context, rootNavigator: true).push(
      PageRouteBuilder<void>(
        transitionDuration: Duration.zero,
        reverseTransitionDuration: Duration.zero,
        pageBuilder: (context, _, _) => Scaffold(
          backgroundColor: c.config.theme.backdrop,
          body: _Surface(widget, menu: _menu, full: true, edge: true, onFull: () => Navigator.of(context).pop()),
        ),
      ),
    );
    if (mounted) setState(() => _full = false);
    await _turn(false);
  }

  @override
  void dispose() {
    if (_full) unawaited(_turn(false));
    _menu.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.fullPage) {
      return _Surface(widget, menu: _menu, full: _full, edge: true, onFull: _toggleFull);
    }
    return AspectRatio(
      aspectRatio: 16 / 9,
      child: _full
          ? ColoredBox(color: c.config.theme.backdrop)
          : _Surface(widget, menu: _menu, full: false, edge: false, onFull: _toggleFull),
    );
  }
}

class _Surface extends StatelessWidget {
  const _Surface(this.widget, {required this.menu, required this.full, required this.edge, required this.onFull});
  final LumenPlayer widget;
  final ValueNotifier<String?> menu;
  final bool full, edge;
  final VoidCallback onFull;

  @override
  Widget build(BuildContext context) {
    final c = widget.controller;
    void openMenu(String page) {
      menu.value = page;
      c.hold('menu', true);
    }

    void closeMenu() {
      menu.value = null;
      c.hold('menu', false);
    }

    return ListenableBuilder(
      listenable: Listenable.merge([c, menu]),
      builder: (context, _) {
        final t = c.config.theme, video = c.video, size = video?.value.size ?? Size.zero;
        final poster = c.item?.poster;
        final pad = edge ? MediaQuery.paddingOf(context) : EdgeInsets.zero;
        final page = c.status == LumenStatus.ready ? menu.value : null;
        final leaveFull = widget.fullPage && full, music = c.isAudio && c.status != LumenStatus.error;
        return PopScope(
          canPop: page == null && !leaveFull,
          onPopInvokedWithResult: (popped, _) {
            if (popped) return;
            if (page != null) {
              closeMenu();
            } else {
              onFull();
            }
          },
          child: DefaultTextStyle(
            style: TextStyle(color: t.foreground, fontFamily: t.fontFamily, fontSize: 14 * t.scale, decoration: TextDecoration.none),
            child: Material(
              color: t.backdrop,
              textStyle: TextStyle(color: t.foreground, fontFamily: t.fontFamily, fontSize: 14 * t.scale),
              clipBehavior: Clip.hardEdge,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  if (!music && c.ambient && c.fit == LumenFit.contain && video != null && !size.isEmpty) _Ambient(c),
                  if (video != null && !size.isEmpty) _Picture(c.fit, size, RepaintBoundary(key: c.pictureKey, child: VideoPlayer(video))),
                  if (!music && !c.started && poster != null)
                    Image.network(
                      poster,
                      fit: c.fit == LumenFit.cover ? BoxFit.cover : BoxFit.contain,
                      errorBuilder: (_, _, _) => const SizedBox(),
                    ),
                  // The video repaints on its own; keep that away from the controls.
                  RepaintBoundary(
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        _Cues(c),
                        if (widget.overlay != null) widget.overlay!,
                        if (music) _Music(widget, pad: pad, onMenu: openMenu) else _Gestures(c, edge: edge, pad: pad),
                        if (c.buffering && !music) Center(child: CircularProgressIndicator(color: t.accent, strokeWidth: 4)),
                        if (c.status == LumenStatus.error)
                          _Error(widget, pad)
                        else if (c.status != LumenStatus.idle && !music)
                          ValueListenableBuilder(
                            valueListenable: c.controlsVisible,
                            // Removed while hidden, so playing a film builds nothing.
                            builder: (context, visible, _) => AnimatedSwitcher(
                              duration: const Duration(milliseconds: 150),
                              child: !visible
                                  ? const SizedBox.shrink()
                                  : c.locked
                                  ? _Unlock(c, pad)
                                  : _Controls(widget, edge: edge, pad: pad, full: full, onFull: onFull, onMenu: openMenu),
                            ),
                          ),
                        _Notice(c, pad),
                        if (!c.locked && c.status == LumenStatus.ready) _Skip(c, pad, edge),
                        if (page != null) ...[
                          GestureDetector(
                            onTap: closeMenu,
                            child: const ColoredBox(color: Color(0x73000000)),
                          ),
                          Align(
                            alignment: Alignment.bottomCenter,
                            child: Padding(
                              padding: EdgeInsets.fromLTRB(10, 24, 10, math.max(MediaQuery.viewInsetsOf(context).bottom, pad.bottom) + 10),
                              child: _Menu(c, page, onClose: closeMenu, key: ValueKey(page)),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

/// Drawn once per video, so it costs nothing while playing.
class _Ambient extends StatelessWidget {
  const _Ambient(this.c);
  final LumenController c;

  @override
  Widget build(BuildContext context) {
    final poster = c.item?.poster;
    final glow = DecoratedBox(
      decoration: BoxDecoration(
        gradient: RadialGradient(
          radius: .9,
          colors: [c.config.theme.accent.withValues(alpha: .5), c.config.theme.accent.withValues(alpha: 0)],
        ),
      ),
    );
    return ExcludeSemantics(
      child: RepaintBoundary(
        child: poster == null
            ? glow
            : ImageFiltered(
                imageFilter: ImageFilter.blur(sigmaX: 40, sigmaY: 40, tileMode: TileMode.mirror),
                child: Image.network(
                  poster,
                  fit: BoxFit.cover,
                  cacheWidth: 64,
                  color: const Color(0x59000000),
                  colorBlendMode: BlendMode.darken,
                  errorBuilder: (_, _, _) => glow,
                ),
              ),
      ),
    );
  }
}

/// A round icon button in the player's style, for your own actions too.
class LumenButton extends StatelessWidget {
  const LumenButton(
    this.controller, {
    super.key,
    required this.icon,
    required this.label,
    required this.onPressed,
    this.size = 24,
    this.active = false,
  });
  final LumenController controller;
  final IconData icon;
  final String label;
  final VoidCallback? onPressed;
  final double size;
  final bool active;

  @override
  Widget build(BuildContext context) {
    final t = controller.config.theme;
    return IconButton(
      tooltip: label,
      isSelected: active,
      iconSize: size * t.scale,
      color: active ? t.accent : t.foreground,
      disabledColor: t.foreground.withValues(alpha: 0.35),
      onPressed: onPressed == null
          ? null
          : () {
              onPressed!();
              controller.poke();
            },
      icon: Icon(icon),
    );
  }
}

class _Controls extends StatelessWidget {
  const _Controls(this.widget, {required this.edge, required this.pad, required this.full, required this.onFull, required this.onMenu});
  final void Function(String page) onMenu;
  final LumenPlayer widget;
  final EdgeInsets pad;
  final bool full, edge;
  final VoidCallback onFull;

  @override
  Widget build(BuildContext context) {
    final c = widget.controller, cfg = c.config, on = cfg.controls, t = cfg.theme;
    final step = Duration(seconds: cfg.seekStep), many = on.playlist && c.playlist.length > 1;
    final playIcon = c.ended
        ? Icons.replay_rounded
        : c.wantsPlay
        ? Icons.pause_rounded
        : Icons.play_arrow_rounded;
    final playLabel = cfg.label(
      c.ended
          ? 'replay'
          : c.wantsPlay
          ? 'pause'
          : 'play',
    );
    IconData skipIcon(bool back) => switch (cfg.seekStep) {
      5 => back ? Icons.replay_5_rounded : Icons.forward_5_rounded,
      10 => back ? Icons.replay_10_rounded : Icons.forward_10_rounded,
      30 => back ? Icons.replay_30_rounded : Icons.forward_30_rounded,
      _ => back ? Icons.fast_rewind_rounded : Icons.fast_forward_rounded,
    };
    final low = cfg.seekButtonsAtBottom;
    Widget skip(bool back, double size) => LumenButton(
      c,
      icon: skipIcon(back),
      label: cfg.label(back ? 'back' : 'forward', cfg.seekStep),
      size: size,
      onPressed: () => c.seekBy(back ? -step : step),
    );
    return Stack(
      children: [
        // Must not take taps: those belong to the gesture layer below.
        const Positioned.fill(
          child: IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  stops: [0, .3, .6, 1],
                  colors: [Color(0x99000000), Color(0x33000000), Color(0x33000000), Color(0xcc000000)],
                ),
              ),
            ),
          ),
        ),
        Positioned(
          top: pad.top + 4,
          left: pad.left + 8,
          right: pad.right + 8,
          child: Row(
            children: [
              if (widget.onClose != null && !(full && !widget.fullPage))
                LumenButton(c, icon: Icons.arrow_back_rounded, label: cfg.label('close'), onPressed: widget.onClose),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (on.title && c.item?.title != null)
                        Text(
                          c.item!.title!,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 17 * t.scale, fontWeight: FontWeight.w700),
                        ),
                      if (on.title && c.item?.subtitle != null)
                        Text(
                          c.item!.subtitle!,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 13 * t.scale, color: t.foreground.withValues(alpha: .72)),
                        ),
                    ],
                  ),
                ),
              ),
              if (cfg.incognito)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  child: Icon(Icons.visibility_off_rounded, size: 20 * t.scale, color: t.accent, semanticLabel: cfg.label('incognito')),
                ),
              if (on.snapshot && c.saveSnapshot != null)
                LumenButton(c, icon: Icons.photo_camera_rounded, label: cfg.label('snapshot'), onPressed: () => unawaited(c.snapshot())),
              if (on.episodes && c.playlist.length > 1)
                LumenButton(c, icon: Icons.playlist_play_rounded, label: cfg.label('episodes'), onPressed: () => onMenu('episodes')),
              if (on.settings)
                LumenButton(c, icon: Icons.settings_rounded, label: cfg.label('settings'), onPressed: () => onMenu('settings')),
              ...widget.topActions,
            ],
          ),
        ),
        Center(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              spacing: 12,
              children: [
                if (many)
                  LumenButton(
                    c,
                    icon: Icons.skip_previous_rounded,
                    label: cfg.label('previous'),
                    size: 32,
                    onPressed: c.hasPrevious ? c.previous : null,
                  ),
                if (on.seekButtons && !low) skip(true, 40),
                Visibility.maintain(
                  visible: !c.buffering,
                  child: c.started
                      ? LumenButton(c, icon: playIcon, label: playLabel, size: 60, onPressed: c.toggle)
                      : IconButton.filled(
                          tooltip: playLabel,
                          iconSize: 44 * t.scale,
                          padding: const EdgeInsets.all(16),
                          style: IconButton.styleFrom(backgroundColor: t.accent, foregroundColor: t.onAccent),
                          onPressed: c.toggle,
                          icon: Icon(playIcon),
                        ),
                ),
                if (on.seekButtons && !low) skip(false, 40),
                if (many)
                  LumenButton(c, icon: Icons.skip_next_rounded, label: cfg.label('next'), size: 32, onPressed: c.hasNext ? c.next : null),
              ],
            ),
          ),
        ),
        if (edge && on.sideSliders) ...[_Rail(c, left: true, pad: pad), _Rail(c, left: false, pad: pad)],
        Positioned(
          left: pad.left + 8,
          right: pad.right + 8,
          bottom: pad.bottom + 2,
          child: _Timeline(
            c,
            leading: [
              if (on.seekButtons && low) ...[
                skip(true, 28),
                LumenButton(c, icon: playIcon, label: playLabel, size: 30, onPressed: c.toggle),
                skip(false, 28),
              ],
            ],
            trailing: [
              ...widget.bottomActions,
              if (_offersSubtitles(c))
                LumenButton(
                  c,
                  icon: Icons.subtitles_rounded,
                  label: cfg.label('subtitles'),
                  active: c.textTrack != null,
                  onPressed: () => onMenu('subtitles'),
                ),
              if (_offersAudio(c))
                LumenButton(c, icon: Icons.music_note_rounded, label: cfg.label('audio'), onPressed: () => onMenu('audio')),
              if (on.lock) LumenButton(c, icon: Icons.lock_rounded, label: cfg.label('lock'), onPressed: () => c.setLocked(true)),
              if (on.fit)
                LumenButton(
                  c,
                  icon: c.fit.icon,
                  label: '${cfg.label('fit')}: ${cfg.label('fit.${c.fit.id}')}',
                  active: c.fit != LumenFit.contain,
                  onPressed: c.cycleFit,
                ),
              if (on.fullscreen)
                LumenButton(
                  c,
                  icon: full ? Icons.fullscreen_exit_rounded : Icons.fullscreen_rounded,
                  label: cfg.label(full ? 'exitFullscreen' : 'fullscreen'),
                  onPressed: onFull,
                ),
            ],
          ),
        ),
      ],
    );
  }
}

bool _offersSubtitles(LumenController c) =>
    c.config.controls.subtitles && (c.textTracks.isNotEmpty || c.subtitleProvider != null || c.pickSubtitles != null);
bool _offersAudio(LumenController c) =>
    c.config.controls.audio && (c.audioTracks.length > 1 || c.audioFiles.isNotEmpty || c.pickAudio != null);

/// Brightness on the left, volume on the right.
class _Rail extends StatelessWidget {
  const _Rail(this.c, {required this.left, required this.pad});
  final LumenController c;
  final bool left;
  final EdgeInsets pad;

  static bool offered(LumenController c, bool left) => left ? c.canDim && c.config.controls.brightness : c.config.controls.volume;

  @override
  Widget build(BuildContext context) {
    if (!offered(c, left)) return const SizedBox();
    final t = c.config.theme, value = left ? c.brightness : c.volume;
    void set(double v) => left ? c.setBrightness(v) : c.setVolume(v);
    return Align(
      alignment: Alignment(left ? -1 : 1, 0), // level with the picture, also on an upright phone
      child: Padding(
        padding: EdgeInsets.only(left: pad.left + 6, right: pad.right + 6),
        child: FractionallySizedBox(
          heightFactor: .46,
          child: LayoutBuilder(
            builder: (context, box) {
              final height = box.maxHeight.clamp(0.0, 200.0), groove = height - 78;
              if (groove < 40) return const SizedBox();
              return ValueListenableBuilder(
                valueListenable: value,
                builder: (context, raw, _) {
                  final v = !left && c.muted ? 0.0 : raw;
                  void to(double y) => set((1 - (y - 34) / groove).clamp(0, 1).toDouble());
                  return Semantics(
                    slider: true,
                    label: c.config.label(left ? 'brightness' : 'volume'),
                    value: '${(v * 100).round()}%',
                    increasedValue: '${((v + .1).clamp(0, 1) * 100).round()}%',
                    decreasedValue: '${((v - .1).clamp(0, 1) * 100).round()}%',
                    onIncrease: () => set(v + .1),
                    onDecrease: () => set(v - .1),
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTapDown: (d) {
                        c.poke();
                        to(d.localPosition.dy);
                      },
                      onVerticalDragStart: (_) => c.hold('rail', true),
                      onVerticalDragUpdate: (d) => to(d.localPosition.dy),
                      onVerticalDragEnd: (_) => c.hold('rail', false),
                      onVerticalDragCancel: () => c.hold('rail', false),
                      child: Container(
                        width: 44,
                        height: height,
                        decoration: BoxDecoration(color: const Color(0x4d101114), borderRadius: BorderRadius.circular(22)),
                        child: Column(
                          children: [
                            SizedBox(
                              height: 34,
                              child: ExcludeSemantics(
                                child: Center(
                                  child: Text(
                                    '${(v * 100).round()}',
                                    style: TextStyle(color: t.foreground, fontSize: 12, fontWeight: FontWeight.w600),
                                  ),
                                ),
                              ),
                            ),
                            Container(
                              width: 4,
                              height: groove,
                              clipBehavior: Clip.antiAlias,
                              alignment: Alignment.bottomCenter,
                              decoration: BoxDecoration(color: const Color(0x48ffffff), borderRadius: BorderRadius.circular(4)),
                              child: SizedBox(
                                width: 4,
                                height: groove * v,
                                child: ColoredBox(color: t.foreground),
                              ),
                            ),
                            const SizedBox(height: 12),
                            Icon(
                              left
                                  ? Icons.light_mode_rounded
                                  : v == 0
                                  ? Icons.volume_off_rounded
                                  : Icons.volume_up_rounded,
                              size: 20,
                              color: t.foreground,
                            ),
                          ],
                        ),
                      ),
                    ),
                  );
                },
              );
            },
          ),
        ),
      ),
    );
  }
}

/// Short messages from the player.
class _Notice extends StatefulWidget {
  const _Notice(this.c, this.pad);
  final LumenController c;
  final EdgeInsets pad;
  @override
  State<_Notice> createState() => _NoticeState();
}

class _NoticeState extends State<_Notice> {
  Timer? _timer;
  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
    valueListenable: widget.c.notice,
    builder: (context, said, _) {
      _timer?.cancel();
      if (said != null) _timer = Timer(const Duration(milliseconds: 2400), () => widget.c.notice.value = null);
      final text = widget.c.reconnecting ? widget.c.config.label('reconnecting') : said;
      if (text == null) return const SizedBox();
      return Align(
        alignment: const Alignment(0, -.7),
        child: Semantics(liveRegion: true, child: _Pill(text)),
      );
    },
  );
}

class _Pill extends StatelessWidget {
  const _Pill(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 11),
    decoration: const ShapeDecoration(color: Color(0xb3000000), shape: StadiumBorder()),
    child: Text(text, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
  );
}

bool _offersPart(LumenController c) => c.config.controls.part && !c.isLive && c.duration > Duration.zero;

/// The times of the part to repeat, or null while none is marked.
String? _partText(LumenController c) {
  final from = c.partStart, to = c.partEnd;
  if (from == null && to == null) return null;
  if (from == null) return c.config.label('partUntil', formatTime(to!));
  if (to == null) return c.config.label('partFrom', formatTime(from));
  return '${formatTime(from)} – ${formatTime(to)}${c.partRate == 1 ? '' : ' · ${c.partRate}×'}';
}

/// What is being repeated, the mark that is still missing, and a way out.
class _PartNote extends StatelessWidget {
  const _PartNote(this.c);
  final LumenController c;

  @override
  Widget build(BuildContext context) {
    final text = _partText(c), t = c.config.theme;
    if (text == null) return const SizedBox();
    return Container(
      margin: const EdgeInsets.only(bottom: 4),
      padding: const EdgeInsets.only(left: 12),
      decoration: BoxDecoration(color: const Color(0x80000000), borderRadius: BorderRadius.circular(22)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 8,
        children: [
          Icon(Icons.repeat_rounded, size: 18, color: t.accent),
          Text(
            text,
            style: TextStyle(color: t.foreground, fontWeight: FontWeight.w600, fontFeatures: const [FontFeature.tabularFigures()]),
          ),
          if (!c.repeats)
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: t.accent, foregroundColor: t.onAccent, visualDensity: VisualDensity.compact),
              onPressed: () => c.markPart(start: c.partStart == null),
              child: Text(c.config.label(c.partStart == null ? 'startHere' : 'endHere')),
            ),
          IconButton(
            icon: Icon(Icons.close_rounded, size: 18, color: t.foreground),
            tooltip: c.config.label('partStop'),
            visualDensity: VisualDensity.compact,
            onPressed: c.clearPart,
          ),
        ],
      ),
    );
  }
}

class _Timeline extends StatefulWidget {
  const _Timeline(this.c, {required this.leading, required this.trailing});
  final LumenController c;
  final List<Widget> leading, trailing;
  @override
  State<_Timeline> createState() => _TimelineState();
}

class _TimelineState extends State<_Timeline> {
  double? _drag;
  LumenController get c => widget.c;

  VideoPlayerController? _film;
  int _dragId = 0;
  bool _looking = false, _seen = false;

  Future<void> _openPreview() async {
    final id = ++_dragId;
    if (!c.config.controls.preview) return;
    final film = await c.openPreview();
    if (film == null) return;
    if (id != _dragId || _drag == null || !mounted) return film.dispose();
    _film = film;
    unawaited(_look());
  }

  /// One moment at a time, and always the one under the finger by then.
  Future<void> _look() async {
    final film = _film;
    if (film == null || _looking) return;
    _looking = true;
    try {
      Duration? done;
      while (mounted && _film == film && _drag != null && c.duration * _drag! != done) {
        done = c.duration * _drag!;
        await film.seekTo(done);
        if (mounted && _film == film && !_seen) setState(() => _seen = true);
      }
    } catch (_) {
      // Only the picture is missing then.
    } finally {
      _looking = false;
    }
  }

  void _closePreview() {
    _dragId++;
    _seen = false;
    unawaited(_film?.dispose());
    _film = null;
  }

  @override
  void dispose() {
    // Deferred: releasing the hold shows the controls, which cannot happen during a build.
    if (_drag != null) scheduleMicrotask(() => c.hold('drag', false));
    _closePreview();
    super.dispose();
  }

  void _end(bool commit) {
    if (_drag == null) return;
    if (commit) unawaited(c.seek(c.duration * _drag!));
    setState(() => _drag = null);
    _closePreview();
    c.hold('drag', false);
  }

  @override
  Widget build(BuildContext context) {
    final t = c.config.theme, total = c.duration, long = total.inHours > 0;
    return ValueListenableBuilder(
      valueListenable: c.position,
      builder: (context, position, _) {
        final at = _drag == null ? position : total * _drag!;
        final ms = total.inMilliseconds;
        double part(Duration d) => ms <= 0 ? 0 : (d.inMilliseconds / ms).clamp(0, 1).toDouble();
        final buffered = c.video?.value.buffered.where((r) => r.start <= position && r.end >= position).firstOrNull?.end ?? position;
        final chapters = c.item?.chapters ?? const <Chapter>[];
        final chapter = _drag == null ? null : chapters.where((x) => x.start <= at).lastOrNull;
        final time = c.isLive
            ? Row(
                spacing: 7,
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.circle, size: 8, color: Color(0xffff4d4d)),
                  Text(c.config.label('live'), style: const TextStyle(fontWeight: FontWeight.w700)),
                ],
              )
            : Text.rich(
                TextSpan(
                  text: formatTime(at, hours: long),
                  children: [
                    TextSpan(
                      text: ' / ${formatTime(total, hours: long)}',
                      style: TextStyle(color: t.foreground.withValues(alpha: .65)),
                    ),
                  ],
                ),
                style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()]),
              );
        final above = widget.leading.isNotEmpty;
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Align(alignment: Alignment.centerLeft, child: _PartNote(c)),
            if (above && c.config.controls.time)
              Align(
                alignment: Alignment.centerLeft,
                child: Padding(padding: const EdgeInsets.only(left: 2), child: time),
              ),
            if (_drag != null && _seen && _film != null)
              Align(
                alignment: Alignment(_drag! * 2 - 1, 0),
                child: Container(
                  key: const ValueKey('preview'),
                  constraints: const BoxConstraints(maxWidth: 172, maxHeight: 124),
                  margin: const EdgeInsets.only(bottom: 6),
                  padding: const EdgeInsets.all(2),
                  decoration: BoxDecoration(color: t.foreground, borderRadius: BorderRadius.circular(10)),
                  child: AspectRatio(
                    aspectRatio: _film!.value.aspectRatio,
                    child: ClipRRect(borderRadius: BorderRadius.circular(8), child: VideoPlayer(_film!)),
                  ),
                ),
              ),
            if (_drag != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                decoration: BoxDecoration(color: t.surface, borderRadius: BorderRadius.circular(9)),
                child: Text(
                  '${chapter == null ? '' : '${chapter.title} · '}${formatTime(at, hours: long)}',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
            LayoutBuilder(
              builder: (context, box) {
                void move(double x) {
                  setState(() => _drag = (x / box.maxWidth).clamp(0, 1));
                  unawaited(_look());
                }

                return Semantics(
                  slider: true,
                  label: c.config.label('seek'),
                  value: formatTime(at, hours: long),
                  increasedValue: formatTime(at + Duration(seconds: c.config.seekStep), hours: long),
                  decreasedValue: formatTime(at - Duration(seconds: c.config.seekStep), hours: long),
                  onIncrease: () => c.seekBy(Duration(seconds: c.config.seekStep)),
                  onDecrease: () => c.seekBy(-Duration(seconds: c.config.seekStep)),
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTapUp: ms <= 0 ? null : (d) => unawaited(c.seek(total * (d.localPosition.dx / box.maxWidth).clamp(0, 1).toDouble())),
                    onHorizontalDragStart: ms <= 0
                        ? null
                        : (d) {
                            c.hold('drag', true);
                            move(d.localPosition.dx);
                            unawaited(_openPreview());
                          },
                    onHorizontalDragUpdate: ms <= 0 ? null : (d) => move(d.localPosition.dx),
                    onHorizontalDragEnd: (_) => _end(true),
                    onHorizontalDragCancel: () => _end(false),
                    child: CustomPaint(
                      size: Size(box.maxWidth, 30),
                      painter: _TrackPainter(
                        played: part(at),
                        buffered: part(buffered),
                        ticks: [
                          for (final x in chapters)
                            if (x.start > Duration.zero && x.start < total) part(x.start),
                        ],
                        accent: t.accent,
                        dragging: _drag != null,
                      ),
                    ),
                  ),
                );
              },
            ),
            Row(
              children: [
                ...widget.leading,
                if (!above && c.config.controls.time) time,
                // Shrinks rather than overflows when an app adds many buttons.
                Expanded(
                  child: Align(
                    alignment: Alignment.centerRight,
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Row(mainAxisSize: MainAxisSize.min, children: widget.trailing),
                    ),
                  ),
                ),
              ],
            ),
          ],
        );
      },
    );
  }
}

class _TrackPainter extends CustomPainter {
  const _TrackPainter({required this.played, required this.buffered, required this.ticks, required this.accent, required this.dragging});
  final double played, buffered;
  final List<double> ticks;
  final Color accent;
  final bool dragging;

  @override
  void paint(Canvas canvas, Size size) {
    final h = dragging ? 7.0 : 4.0, y = size.height / 2;
    void bar(double to, Color color) =>
        canvas.drawRRect(RRect.fromLTRBR(0, y - h / 2, size.width * to, y + h / 2, const Radius.circular(4)), Paint()..color = color);
    bar(1, const Color(0x42ffffff));
    bar(buffered, const Color(0x52ffffff));
    bar(played, accent);
    for (final x in ticks) {
      canvas.drawRect(Rect.fromCenter(center: Offset(size.width * x, y), width: 3, height: h), Paint()..color = const Color(0xbf000000));
    }
    canvas.drawCircle(Offset(size.width * played, y), dragging ? 10 : 7, Paint()..color = accent);
  }

  @override
  bool shouldRepaint(_TrackPainter old) =>
      played != old.played ||
      buffered != old.buffered ||
      dragging != old.dragging ||
      accent != old.accent ||
      ticks.length != old.ticks.length;
}

/// Tap for controls, double-tap a side to skip, hold to speed up.
class _Gestures extends StatefulWidget {
  const _Gestures(this.c, {required this.edge, required this.pad});
  final bool edge;
  final EdgeInsets pad;
  final LumenController c;
  @override
  State<_Gestures> createState() => _GesturesState();
}

class _GesturesState extends State<_Gestures> {
  String? _hint;
  Alignment _side = Alignment.center;
  DateTime _last = DateTime(0);
  int _taps = 0;
  bool _boosting = false;
  bool? _left;
  double _from = 0;
  Timer? _timer;
  LumenController get c => widget.c;

  @override
  void dispose() {
    _timer?.cancel();
    if (_boosting) c.boost(null);
    super.dispose();
  }

  void _tap(TapUpDetails d) {
    final x = d.localPosition.dx / (context.size?.width ?? 1), now = DateTime.now();
    final quick = now.difference(_last) < const Duration(milliseconds: 320);
    _last = now;
    if (!c.locked && c.config.doubleTapSeek && quick && (x < .38 || x > .62)) {
      final dir = x < .5 ? -1 : 1, step = c.config.seekStep;
      _taps++;
      c.seekBy(Duration(seconds: dir * step));
      setState(() {
        _hint = '${dir < 0 ? '−' : '+'}${_taps * step} s';
        _side = Alignment(dir * .7, 0);
      });
      _timer?.cancel();
      _timer = Timer(const Duration(milliseconds: 600), () => setState(() => _hint = null));
      return;
    }
    _taps = 0;
    if (c.controlsVisible.value) {
      c.hideControls();
    } else {
      c.poke();
    }
  }

  /// Only while the player fills the screen: inside a page, swipes scroll. The edges belong to the system.
  bool _maySwipe(DragStartDetails d) {
    final size = context.size ?? Size.zero, y = d.localPosition.dy / size.height, left = d.localPosition.dx < size.width / 2;
    if (c.locked || y < .08 || y > .94 || !_Rail.offered(c, left)) return false;
    return left ? c.config.swipeBrightness : c.config.swipeVolume;
  }

  void _swipeStart(DragStartDetails d) {
    if (!_maySwipe(d)) return;
    final left = d.localPosition.dx < context.size!.width / 2;
    _from = left
        ? c.brightness.value
        : c.muted
        ? 0
        : c.volume.value;
    setState(() => _left = left);
  }

  void _swipe(DragUpdateDetails d) {
    if (_left == null) return;
    _from = (_from - d.primaryDelta! / (context.size!.height * .7)).clamp(0, 1);
    _left! ? c.setBrightness(_from) : c.setVolume(_from);
  }

  void _swipeEnd() {
    if (_left != null) setState(() => _left = null);
  }

  void _hold(bool on) {
    final rate = c.config.longPressRate;
    if (on && (rate <= 0 || !c.wantsPlay || c.locked)) return;
    if (!on && !_boosting) return;
    _boosting = on;
    c.boost(on ? rate : null);
    setState(() {
      _hint = on ? '${_number(rate)}×' : null;
      _side = const Alignment(0, -.7);
    });
  }

  @override
  Widget build(BuildContext context) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    excludeFromSemantics: true,
    onTapUp: _tap,
    onLongPressStart: (_) => _hold(true),
    onLongPressEnd: (_) => _hold(false),
    onLongPressCancel: () => _hold(false),
    onVerticalDragStart: widget.edge ? _swipeStart : null,
    onVerticalDragUpdate: widget.edge ? _swipe : null,
    onVerticalDragEnd: widget.edge ? (_) => _swipeEnd() : null,
    onVerticalDragCancel: widget.edge ? _swipeEnd : null,
    child: _left != null
        ? _Rail(c, left: _left!, pad: widget.pad)
        : _hint == null
        ? null
        : Align(alignment: _side, child: _Pill(_hint!)),
  );
}

class _Picture extends StatelessWidget {
  const _Picture(this.fit, this.size, this.child);
  final LumenFit fit;
  final Size size;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    // Sizes are in physical pixels, so "original" shows each pixel of the video as one of the screen.
    final own = fit == LumenFit.original ? size / MediaQuery.devicePixelRatioOf(context) : size;
    final picture = SizedBox(width: own.width, height: own.height, child: child);
    if (fit.ratio case final ratio?) {
      return Center(
        child: AspectRatio(
          aspectRatio: ratio,
          child: FittedBox(fit: BoxFit.fill, child: picture),
        ),
      );
    }
    return FittedBox(
      fit: switch (fit) {
        LumenFit.cover => BoxFit.cover,
        LumenFit.fill => BoxFit.fill,
        LumenFit.original => BoxFit.scaleDown,
        _ => BoxFit.contain,
      },
      clipBehavior: Clip.hardEdge,
      child: picture,
    );
  }
}

class _Cues extends StatelessWidget {
  const _Cues(this.c);
  final LumenController c;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) => ListenableBuilder(
      listenable: Listenable.merge([c.cues, c.secondCues, c.controlsVisible]),
      builder: (context, _) {
        if (c.cues.value.isEmpty && c.secondCues.value.isEmpty) return const SizedBox();
        final t = c.config.theme, raised = c.controlsVisible.value && !c.locked;
        return Padding(
          padding: EdgeInsets.fromLTRB(
            box.maxWidth * .06,
            0,
            box.maxWidth * .06,
            math.max(raised ? 108 * t.scale : 0, box.maxHeight * t.cuePosition),
          ),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.end,
            spacing: 3,
            children: [
              for (final (line, second) in [for (final x in c.cues.value) (x, false), for (final x in c.secondCues.value) (x, true)])
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 1),
                  decoration: BoxDecoration(color: t.cueBackground, borderRadius: BorderRadius.circular(5)),
                  child: Text(
                    line,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: second ? t.cueSecondColor : t.cueColor,
                      height: 1.35,
                      fontFamily: t.cueFont,
                      fontWeight: t.cueBold ? FontWeight.w700 : FontWeight.w500,
                      shadows: switch (t.cueEdge) {
                        CueEdge.none => null,
                        CueEdge.shadow => const [Shadow(offset: Offset(1, 1.5), blurRadius: 4)],
                        CueEdge.outline => const [
                          Shadow(offset: Offset(-1.5, 0)),
                          Shadow(offset: Offset(1.5, 0)),
                          Shadow(offset: Offset(0, -1.5)),
                          Shadow(offset: Offset(0, 1.5)),
                          Shadow(offset: Offset(-1, -1)),
                          Shadow(offset: Offset(1, -1)),
                          Shadow(offset: Offset(-1, 1)),
                          Shadow(offset: Offset(1, 1)),
                        ],
                      },
                      fontSize: (box.maxHeight * .052).clamp(14, 30) * c.textScale * (second ? .84 : 1),
                    ),
                  ),
                ),
            ],
          ),
        );
      },
    ),
  );
}

class _Skip extends StatelessWidget {
  const _Skip(this.c, this.pad, this.edge);
  final LumenController c;
  final EdgeInsets pad;
  final bool edge;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
    valueListenable: c.marker,
    builder: (context, marker, _) {
      if (marker == null || !c.config.controls.skipMarkers) return const SizedBox();
      final t = c.config.theme, next = marker.kind == MarkerKind.credits && c.hasNext;
      final label = next
          ? 'nextEpisode'
          : switch (marker.kind) {
              MarkerKind.intro => 'skipIntro',
              MarkerKind.recap => 'skipRecap',
              MarkerKind.credits => 'skipCredits',
            };
      return Align(
        alignment: Alignment.bottomRight,
        child: Padding(
          padding: EdgeInsets.only(
            right: pad.right + (edge && c.config.controls.sideSliders ? 60 : 16),
            bottom: pad.bottom + 104 * t.scale,
          ),
          child: FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: t.foreground,
              foregroundColor: const Color(0xff111111),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(t.radius)),
            ),
            onPressed: c.skipMarker,
            child: Text(c.config.label(label)),
          ),
        ),
      );
    },
  );
}

class _Unlock extends StatelessWidget {
  const _Unlock(this.c, this.pad);
  final LumenController c;
  final EdgeInsets pad;
  @override
  Widget build(BuildContext context) => Align(
    alignment: Alignment.bottomCenter,
    child: Padding(
      padding: EdgeInsets.only(bottom: pad.bottom + 18),
      child: FilledButton.icon(
        style: FilledButton.styleFrom(
          backgroundColor: c.config.theme.surface,
          foregroundColor: c.config.theme.foreground,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(c.config.theme.radius)),
        ),
        onPressed: () => c.setLocked(false),
        icon: const Icon(Icons.lock_open_rounded),
        label: Text(c.config.label('unlock')),
      ),
    ),
  );
}

class _Error extends StatelessWidget {
  const _Error(this.widget, this.pad);
  final LumenPlayer widget;
  final EdgeInsets pad;
  @override
  Widget build(BuildContext context) {
    final c = widget.controller, t = c.config.theme;
    return ColoredBox(
      color: t.backdrop,
      child: Stack(
        children: [
          Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                spacing: 18,
                children: [
                  Semantics(
                    liveRegion: true,
                    child: Text(
                      c.config.label('error.${c.error!.name}'),
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 16),
                    ),
                  ),
                  FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: t.accent, foregroundColor: t.onAccent),
                    onPressed: c.retry,
                    child: Text(c.config.label('retry')),
                  ),
                ],
              ),
            ),
          ),
          if (widget.onClose != null)
            Positioned(
              top: pad.top + 4,
              left: pad.left + 8,
              child: LumenButton(c, icon: Icons.arrow_back_rounded, label: c.config.label('close'), onPressed: widget.onClose),
            ),
        ],
      ),
    );
  }
}

String _number(double n) => n == n.roundToDouble() ? '${n.round()}' : '$n';

class _Menu extends StatefulWidget {
  const _Menu(this.c, this.opener, {super.key, required this.onClose});
  final VoidCallback onClose;
  final LumenController c;
  final String opener;
  @override
  State<_Menu> createState() => _MenuState();
}

class _MenuState extends State<_Menu> {
  late String page = widget.opener;
  final _text = TextEditingController();
  bool _askingKey = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  /// The page that Back leads to.
  String get _parent => switch (page) {
    'subtitleSearch' || 'second' => 'subtitles',
    'subtitleLanguage' => 'subtitleSearch',
    'upNext' || 'settings' || 'sleep' || 'details' || 'part' => widget.opener == 'song' ? 'song' : 'settings',
    _ => 'settings',
  };

  void _go(String to) {
    setState(() => page = to);
    if (to == 'subtitleSearch' && widget.c.subtitleSearch.status == SearchStatus.idle) {
      unawaited(widget.c.searchSubtitles().then((_) => _fill()));
    }
  }

  void _fill() {
    if (!mounted) return;
    _askingKey = widget.c.subtitleSearch.status == SearchStatus.needsKey;
    _text.text = _askingKey ? '' : widget.c.subtitleSearch.title ?? '';
  }

  Future<void> _submit() async {
    final text = _text.text.trim();
    if (text.isEmpty) return;
    await (_askingKey ? widget.c.saveSubtitleKey(text) : widget.c.searchSubtitles(title: text));
    _fill();
  }

  Widget _field(BuildContext context, String label, String button) {
    final c = widget.c, t = c.config.theme;
    final field = Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
      child: Row(
        spacing: 8,
        children: [
          Expanded(
            child: TextField(
              controller: _text,
              autocorrect: false,
              textInputAction: TextInputAction.search,
              onSubmitted: (_) => _submit(),
              style: TextStyle(color: t.foreground, fontSize: 15),
              cursorColor: t.accent,
              decoration: InputDecoration(
                isDense: true,
                filled: true,
                fillColor: const Color(0x1affffff),
                labelText: label,
                labelStyle: TextStyle(color: t.foreground.withValues(alpha: .62)),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(t.radius * .7), borderSide: BorderSide.none),
              ),
            ),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: t.accent, foregroundColor: t.onAccent),
            onPressed: _submit,
            child: Text(button),
          ),
        ],
      ),
    );
    // Text fields need these; apps not built on Material may lack them.
    return Localizations.of<MaterialLocalizations>(context, MaterialLocalizations) != null
        ? field
        : Localizations.override(context: context, delegates: const [DefaultMaterialLocalizations.delegate], child: field);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.c,
    builder: (context, _) {
      final c = widget.c, cfg = c.config, t = cfg.theme, on = cfg.controls;
      String speed(double r) => r == 1 ? cfg.label('normal') : '${_number(r)}×';
      String audio(VideoAudioTrack a) => a.label ?? a.language ?? a.id;
      final dim = t.foreground.withValues(alpha: .62);

      Widget action(String text, VoidCallback run, [String value = '']) => ListTile(
        title: Text(text),
        trailing: value.isEmpty ? null : Text(value, style: TextStyle(color: dim, fontSize: 14)),
        onTap: run,
      );
      Widget note(String text) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
        child: Semantics(
          liveRegion: true,
          child: Text(text, style: TextStyle(color: dim, fontSize: 13.5, height: 1.4)),
        ),
      );
      Widget toggle(String text, bool value, ValueChanged<bool> change) => SwitchListTile(
        title: Text(text),
        value: value,
        activeThumbColor: t.onAccent,
        activeTrackColor: t.accent,
        inactiveThumbColor: Colors.white,
        inactiveTrackColor: const Color(0x40ffffff),
        trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
        onChanged: change,
      );
      String at(Duration? d) => d == null ? '' : formatTime(d);
      String language(String? code) => subtitleLanguages[code] ?? code ?? '';
      final find = c.subtitleSearch;
      Widget link(String to, String value) => ListTile(
        title: Text(cfg.label(to)),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(value, style: TextStyle(color: dim, fontSize: 14)),
            const Icon(Icons.chevron_right_rounded),
          ],
        ),
        onTap: () => _go(to),
      );
      Widget choice(String text, bool selected, VoidCallback pick, [String? detail]) => ListTile(
        selected: selected,
        leading: SizedBox(width: 22, child: selected ? Icon(Icons.check_rounded, color: t.accent) : null),
        title: Text(text),
        trailing: detail == null ? null : Text(detail, style: TextStyle(color: dim, fontSize: 14)),
        onTap: pick,
      );
      Widget stepper(String label, String value, VoidCallback less, VoidCallback more) => ListTile(
        title: Text(label),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            IconButton(tooltip: '$label −', onPressed: less, icon: const Icon(Icons.remove_rounded)),
            SizedBox(width: 66, child: Text(value, textAlign: TextAlign.center)),
            IconButton(tooltip: '$label +', onPressed: more, icon: const Icon(Icons.add_rounded)),
          ],
        ),
      );

      final sleep = !on.sleep
          ? null
          : link(
              'sleep',
              c.sleepAtEnd
                  ? cfg.label('sleepEnd')
                  : c.sleep == null
                  ? cfg.label('off')
                  : cfg.label('minutes', c.sleep!.inMinutes),
            );
      final rows = switch (page) {
        'quality' => [
          choice(cfg.label('auto'), c.quality == null, () => c.setQuality(null)),
          for (final q in c.qualities)
            choice(
              '${q.height}p',
              c.quality?.id == q.id,
              () => c.setQuality(q),
              q.bitrate == null ? null : '${(q.bitrate! / 1e6).toStringAsFixed(1)} Mbps',
            ),
        ],
        'part' => [
          for (final start in [true, false])
            action(cfg.label(start ? 'startHere' : 'endHere'), () {
              c.markPart(start: start);
              widget.onClose();
            }, (start ? c.partStart : c.partEnd) == null ? '' : formatTime((start ? c.partStart : c.partEnd)!)),
          if (c.repeats) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 2),
              child: Text(cfg.label('partSpeed'), style: TextStyle(color: dim)),
            ),
            for (final r in const [.5, .75, 1.0]) choice(speed(r), c.partRate == r, () => c.setPartRate(r)),
          ],
          if (_partText(c) != null)
            action(cfg.label('partStop'), () {
              c.clearPart();
              widget.onClose();
            }),
        ],
        'speed' => [for (final r in cfg.rates) choice(speed(r), c.rate == r, () => c.setRate(r))],
        'audio' => [
          if (c.audioTracks.length > 1)
            for (final a in c.audioTracks)
              choice(audio(a), c.audioFile == null && a.id == c.audioTrackId, () {
                if (c.audioFile != null) unawaited(c.setAudioFile(null));
                unawaited(c.setAudioTrack(a.id));
              })
          else
            choice(cfg.label('originalAudio'), c.audioFile == null, () => c.setAudioFile(null)),
          for (final f in c.audioFiles) choice(f.label, identical(f, c.audioFile), () => c.setAudioFile(f)),
          if (c.audioFile != null)
            stepper(
              cfg.label('delay'),
              '${(c.audioOffset.inMilliseconds / 1000).toStringAsFixed(2)} s',
              () => c.setAudioOffset(c.audioOffset - const Duration(milliseconds: 50)),
              () => c.setAudioOffset(c.audioOffset + const Duration(milliseconds: 50)),
            ),
          if (c.pickAudio != null)
            action(cfg.label('addAudio'), () async {
              final files = await c.pickAudio!();
              for (final (i, f) in files.indexed) {
                c.addAudioFile(f, select: i == 0);
              }
            }),
        ],
        'markers' => [
          toggle(cfg.label('autoSkip'), c.autoSkip, c.setAutoSkip),
          action(cfg.label('introStart'), c.markIntroStart, at(c.marks.introStart)),
          action(cfg.label('introEnd'), c.markIntroEnd, at(c.marks.introEnd)),
          action(cfg.label('outroStart'), c.markOutro, c.marks.outro == null ? '' : at(c.duration - c.marks.outro!)),
          if (!c.marks.isEmpty) action(cfg.label('clearMarks'), c.clearMarks),
          note(cfg.label('markersHint')),
        ],
        'details' => [
          for (final (name, value) in c.details)
            ListTile(
              dense: true,
              titleAlignment: ListTileTitleAlignment.top,
              leading: SizedBox(
                width: 76,
                child: Text(cfg.label('details.$name'), style: TextStyle(color: dim, fontSize: 14)),
              ),
              title: SelectableText(value),
            ),
        ],
        'song' => [
          for (final x in c.songActions)
            action(x.label, () {
              widget.onClose();
              if (c.item != null) x.onSelected(c.item!);
            }),
          if (c.playlist.length > 1) link('upNext', '${c.index + 1} / ${c.playlist.length}'),
          if (_offersPart(c)) link('part', _partText(c) ?? ''),
          ?sleep,
          link('details', ''),
          link('settings', ''),
        ],
        'episodes' || 'upNext' => [
          for (final (i, item) in c.playlist.indexed)
            ListTile(
              key: ValueKey(i),
              selected: i == c.index,
              selectedTileColor: t.accent.withValues(alpha: .17),
              leading: ClipRRect(
                borderRadius: BorderRadius.circular(t.radius * .7),
                child: Container(
                  width: 84,
                  height: 48,
                  color: const Color(0x17ffffff),
                  child: item.poster == null
                      ? Icon(item.isAudio ? Icons.music_note_rounded : Icons.movie_rounded, color: dim)
                      : Image.network(
                          item.poster!,
                          fit: BoxFit.cover,
                          cacheWidth: 168,
                          errorBuilder: (_, _, _) => Icon(Icons.movie_rounded, color: dim),
                        ),
                ),
              ),
              title: Text(item.title ?? '${i + 1}', maxLines: 2, overflow: TextOverflow.ellipsis),
              subtitle: i == c.index
                  ? Text(cfg.label('nowPlaying'), style: TextStyle(color: t.accent))
                  : item.subtitle == null
                  ? null
                  : Text(
                      item.subtitle!,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: dim),
                    ),
              onTap: () {
                widget.onClose();
                unawaited(c.goTo(i));
              },
            ),
        ],
        'sleep' => [
          choice(cfg.label('off'), c.sleep == null && !c.sleepAtEnd, () => c.setSleep(null)),
          for (final m in const [15, 30, 45, 60])
            choice(cfg.label('minutes', m), c.sleep?.inMinutes == m, () => c.setSleep(Duration(minutes: m))),
          choice(cfg.label('sleepEnd'), c.sleepAtEnd, () => c.setSleep(null, atEnd: true)),
        ],
        'subtitleLanguage' => [
          for (final e in subtitleLanguages.entries)
            choice(e.value, find.language == e.key, () {
              setState(() => page = 'subtitleSearch');
              unawaited(c.searchSubtitles(language: e.key));
            }),
        ],
        'subtitleSearch' => [
          if (find.status == SearchStatus.needsKey) ...[
            _field(context, c.subtitleProvider!.keyLabel, cfg.label('saveKey')),
            note(find.problem == null ? c.subtitleProvider!.keyHint : cfg.label('subtitleError.${find.problem!.name}')),
          ] else ...[
            _field(context, cfg.label('title'), cfg.label('search')),
            link('subtitleLanguage', language(find.language)),
            if (find.status == SearchStatus.searching) note(cfg.label('searching')),
            if (find.problem != null) note(cfg.label('subtitleError.${find.problem!.name}')),
            if (find.status == SearchStatus.done && find.results.isEmpty) note(cfg.label('noSubtitles')),
            for (final r in find.results)
              ListTile(
                leading: SizedBox(
                  width: 22,
                  child: find.busy == r.id
                      ? SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2, color: t.accent))
                      : c.textTrack?.label == r.label
                      ? Icon(Icons.check_rounded, color: t.accent)
                      : null,
                ),
                title: Text(r.label),
                subtitle: r.detail.isEmpty ? null : Text(r.detail, style: TextStyle(color: dim)),
                onTap: () => c.downloadSubtitle(r),
              ),
          ],
        ],
        'second' => [
          if (c.textTracks.length < 2) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: Text(cfg.label('secondHint'), style: TextStyle(color: dim)),
            ),
            if (c.subtitleProvider != null) link('subtitleSearch', ''),
          ] else ...[
            choice(cfg.label('off'), c.secondTrack == null, () => c.setSecondTrack(null)),
            for (final s in c.textTracks)
              if (!identical(s, c.textTrack)) choice(s.label, identical(s, c.secondTrack), () => c.setSecondTrack(s)),
            if (c.secondTrack != null)
              stepper(
                cfg.label('delay'),
                '${(c.secondOffset.inMilliseconds / 1000).toStringAsFixed(2)} s',
                () => c.setSecondOffset(c.secondOffset - const Duration(milliseconds: 250)),
                () => c.setSecondOffset(c.secondOffset + const Duration(milliseconds: 250)),
              ),
          ],
        ],
        'subtitles' => [
          choice(cfg.label('off'), c.textTrack == null, () => c.setTextTrack(null)),
          for (final s in c.textTracks) choice(s.label, identical(s, c.textTrack), () => c.setTextTrack(s)),
          if (c.textTrack != null) ...[
            stepper(
              cfg.label('delay'),
              '${(c.textOffset.inMilliseconds / 1000).toStringAsFixed(2)} s',
              () => c.setTextOffset(c.textOffset - const Duration(milliseconds: 250)),
              () => c.setTextOffset(c.textOffset + const Duration(milliseconds: 250)),
            ),
            stepper(
              cfg.label('subtitleSize'),
              '${(c.textScale * 100).round()}%',
              () => c.setTextScale(c.textScale - .25),
              () => c.setTextScale(c.textScale + .25),
            ),
          ],
          if (c.textTrack != null) link('second', c.secondTrack?.label ?? cfg.label('off')),
          if (c.subtitleProvider != null) link('subtitleSearch', ''),
          if (c.pickSubtitles != null)
            action(cfg.label('addSubtitles'), () async {
              for (final t in await c.pickSubtitles!()) {
                c.addTextTrack(t);
              }
            }),
          if (c.saveSubtitles != null && c.textTrack != null) action(cfg.label('saveSubtitles'), c.exportSubtitle),
        ],
        _ => [
          if (on.quality && c.qualities.length > 1) link('quality', c.quality == null ? cfg.label('auto') : '${c.quality!.height}p'),
          if (on.speed) link('speed', speed(c.rate)),
          if (_offersPart(c)) link('part', _partText(c) ?? ''),
          if (_offersAudio(c))
            link('audio', c.audioFile?.label ?? c.audioTracks.where((a) => a.id == c.audioTrackId).map(audio).firstOrNull ?? ''),
          if (_offersSubtitles(c)) link('subtitles', c.textTrack?.label ?? cfg.label('off')),
          if (on.editMarkers && !c.isLive) link('markers', ''),
          ?sleep,
          toggle(cfg.label('ambient'), c.ambient, c.setAmbient),
          toggle(cfg.label('batterySaver'), c.powerSave, c.setBatterySaver),
          if (widget.opener != 'song' && c.item != null) link('details', ''),
        ],
      };
      return ListTileTheme(
        textColor: t.foreground,
        iconColor: t.foreground,
        selectedColor: t.foreground,

        dense: true,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(t.radius)),
        child: Material(
          color: t.surface,
          clipBehavior: Clip.antiAlias,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(t.radius * 2),
            side: const BorderSide(color: Color(0x17ffffff)),
          ),
          child: IconTheme(
            data: IconThemeData(color: t.foreground),
            child: DefaultTextStyle.merge(
              style: TextStyle(color: t.foreground, fontFamily: t.fontFamily),
              child: Container(
                constraints: const BoxConstraints(maxWidth: 460),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Row(
                      children: [
                        if (page == widget.opener)
                          const SizedBox(width: 16, height: 48)
                        else
                          IconButton(
                            color: t.foreground,
                            tooltip: cfg.label('backToMenu'),
                            icon: const Icon(Icons.arrow_back_rounded),
                            onPressed: () => setState(() => page = _parent),
                          ),
                        Expanded(
                          child: Text(
                            cfg.label(page),
                            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 18, letterSpacing: -.3),
                          ),
                        ),
                        IconButton(
                          color: t.foreground,
                          tooltip: cfg.label('close'),
                          icon: const Icon(Icons.close_rounded),
                          onPressed: () => widget.onClose(),
                        ),
                      ],
                    ),
                    Flexible(
                      child: ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(8, 0, 8, 8), children: rows),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    },
  );
}
