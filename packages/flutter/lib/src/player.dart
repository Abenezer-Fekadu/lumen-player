import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:video_player/video_player.dart';

import 'controller.dart';
import 'media.dart';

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
        final leaveFull = widget.fullPage && full;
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
                  if (video != null && !size.isEmpty)
                    FittedBox(
                      fit: c.fit,
                      clipBehavior: Clip.hardEdge,
                      child: SizedBox(width: size.width, height: size.height, child: VideoPlayer(video)),
                    ),
                  if (!c.started && poster != null) Image.network(poster, fit: c.fit, errorBuilder: (_, _, _) => const SizedBox()),
                  // The video repaints on its own; keep that away from the controls.
                  RepaintBoundary(
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        _Cues(c),
                        if (widget.overlay != null) widget.overlay!,
                        _Gestures(c),
                        if (c.buffering) Center(child: CircularProgressIndicator(color: t.accent, strokeWidth: 4)),
                        if (c.status == LumenStatus.error)
                          _Error(widget, pad)
                        else if (c.status != LumenStatus.idle)
                          ValueListenableBuilder(
                            valueListenable: c.controlsVisible,
                            // Removed while hidden, so playing a film builds nothing.
                            builder: (context, visible, _) => AnimatedSwitcher(
                              duration: const Duration(milliseconds: 150),
                              child: !visible
                                  ? const SizedBox.shrink()
                                  : c.locked
                                  ? _Unlock(c, pad)
                                  : _Controls(widget, pad: pad, full: full, onFull: onFull, onMenu: openMenu),
                            ),
                          ),
                        if (!c.locked && c.status == LumenStatus.ready) _Skip(c, pad),
                        if (page != null) ...[
                          GestureDetector(
                            onTap: closeMenu,
                            child: const ColoredBox(color: Color(0x73000000)),
                          ),
                          Align(
                            alignment: Alignment.bottomCenter,
                            child: _Menu(c, page, pad: pad, onClose: closeMenu, key: ValueKey(page)),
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
  const _Controls(this.widget, {required this.pad, required this.full, required this.onFull, required this.onMenu});
  final void Function(String page) onMenu;
  final LumenPlayer widget;
  final EdgeInsets pad;
  final bool full;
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
              ...widget.topActions,
              if (on.lock) LumenButton(c, icon: Icons.lock_rounded, label: cfg.label('lock'), onPressed: () => c.setLocked(true)),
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
                if (on.seekButtons)
                  LumenButton(c, icon: skipIcon(true), label: cfg.label('back', cfg.seekStep), size: 40, onPressed: () => c.seekBy(-step)),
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
                if (on.seekButtons)
                  LumenButton(
                    c,
                    icon: skipIcon(false),
                    label: cfg.label('forward', cfg.seekStep),
                    size: 40,
                    onPressed: () => c.seekBy(step),
                  ),
                if (many)
                  LumenButton(c, icon: Icons.skip_next_rounded, label: cfg.label('next'), size: 32, onPressed: c.hasNext ? c.next : null),
              ],
            ),
          ),
        ),
        Positioned(
          left: pad.left + 8,
          right: pad.right + 8,
          bottom: pad.bottom + 2,
          child: _Timeline(
            c,
            trailing: [
              ...widget.bottomActions,
              if (on.subtitles && c.textTracks.isNotEmpty)
                LumenButton(
                  c,
                  icon: Icons.subtitles_rounded,
                  label: cfg.label('subtitles'),
                  active: c.textTrack != null,
                  onPressed: () => onMenu('subtitles'),
                ),
              if (on.settings) LumenButton(c, icon: Icons.tune_rounded, label: cfg.label('settings'), onPressed: () => onMenu('settings')),
              if (on.fit && full)
                LumenButton(
                  c,
                  icon: Icons.fit_screen_rounded,
                  label: cfg.label(c.fit == BoxFit.cover ? 'fitScreen' : 'fill'),
                  active: c.fit == BoxFit.cover,
                  onPressed: () => c.setFit(c.fit == BoxFit.cover ? BoxFit.contain : BoxFit.cover),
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

class _Timeline extends StatefulWidget {
  const _Timeline(this.c, {required this.trailing});
  final LumenController c;
  final List<Widget> trailing;
  @override
  State<_Timeline> createState() => _TimelineState();
}

class _TimelineState extends State<_Timeline> {
  double? _drag;
  LumenController get c => widget.c;

  @override
  void dispose() {
    // Deferred: releasing the hold shows the controls, which cannot happen during a build.
    if (_drag != null) scheduleMicrotask(() => c.hold('drag', false));
    super.dispose();
  }

  void _end(bool commit) {
    if (_drag == null) return;
    if (commit) unawaited(c.seek(c.duration * _drag!));
    setState(() => _drag = null);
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
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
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
                void move(double x) => setState(() => _drag = (x / box.maxWidth).clamp(0, 1));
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
                const SizedBox(width: 8),
                if (c.config.controls.time)
                  c.isLive
                      ? Row(
                          spacing: 7,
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
                        ),
                const Spacer(),
                ...widget.trailing,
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
  const _Gestures(this.c);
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
    child: _hint == null
        ? null
        : Align(
            alignment: _side,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 11),
              decoration: const ShapeDecoration(color: Color(0x99000000), shape: StadiumBorder()),
              child: Text(_hint!, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            ),
          ),
  );
}

class _Cues extends StatelessWidget {
  const _Cues(this.c);
  final LumenController c;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) => ListenableBuilder(
      listenable: Listenable.merge([c.cues, c.controlsVisible]),
      builder: (context, _) {
        if (c.cues.value.isEmpty) return const SizedBox();
        final t = c.config.theme, raised = c.controlsVisible.value && !c.locked;
        return Padding(
          padding: EdgeInsets.fromLTRB(box.maxWidth * .06, 0, box.maxWidth * .06, raised ? 92 * t.scale : box.maxHeight * .05),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.end,
            spacing: 3,
            children: [
              for (final line in c.cues.value)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 1),
                  decoration: BoxDecoration(color: t.cueBackground, borderRadius: BorderRadius.circular(5)),
                  child: Text(
                    line,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: t.cueColor,
                      height: 1.35,
                      fontWeight: FontWeight.w500,
                      fontSize: (box.maxHeight * .052).clamp(14, 30) * c.textScale,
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
  const _Skip(this.c, this.pad);
  final LumenController c;
  final EdgeInsets pad;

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
          padding: EdgeInsets.only(right: pad.right + 16, bottom: pad.bottom + 92 * t.scale),
          child: FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: t.foreground,
              foregroundColor: const Color(0xff111111),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(t.radius)),
            ),
            onPressed: next ? c.next : () => unawaited(c.seek(marker.end)),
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
  const _Menu(this.c, this.opener, {super.key, required this.pad, required this.onClose});
  final EdgeInsets pad;
  final VoidCallback onClose;
  final LumenController c;
  final String opener;
  @override
  State<_Menu> createState() => _MenuState();
}

class _MenuState extends State<_Menu> {
  late String page = widget.opener;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.c,
    builder: (context, _) {
      final c = widget.c, cfg = c.config, t = cfg.theme, on = cfg.controls;
      String speed(double r) => r == 1 ? cfg.label('normal') : '${_number(r)}×';
      String audio(VideoAudioTrack a) => a.label ?? a.language ?? a.id;
      final dim = t.foreground.withValues(alpha: .62);

      Widget link(String to, String value) => ListTile(
        title: Text(cfg.label(to)),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(value, style: TextStyle(color: dim, fontSize: 14)),
            const Icon(Icons.chevron_right_rounded),
          ],
        ),
        onTap: () => setState(() => page = to),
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
        'speed' => [for (final r in cfg.rates) choice(speed(r), c.rate == r, () => c.setRate(r))],
        'audio' => [for (final a in c.audioTracks) choice(audio(a), a.id == c.audioTrackId, () => c.setAudioTrack(a.id))],
        'subtitles' => [
          choice(cfg.label('off'), c.textTrack == null, () => c.setTextTrack(null)),
          for (final s in c.textTracks) choice(s.label, identical(s, c.textTrack), () => c.setTextTrack(s)),
          if (c.textTrack != null) ...[
            stepper(
              cfg.label('subtitleDelay'),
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
        ],
        _ => [
          if (on.quality && c.qualities.length > 1) link('quality', c.quality == null ? cfg.label('auto') : '${c.quality!.height}p'),
          if (on.speed) link('speed', speed(c.rate)),
          if (on.audio && c.audioTracks.length > 1)
            link('audio', audio(c.audioTracks.firstWhere((a) => a.id == c.audioTrackId, orElse: () => c.audioTracks.first))),
          if (on.subtitles && c.textTracks.isNotEmpty) link('subtitles', c.textTrack?.label ?? cfg.label('off')),
          SwitchListTile(
            title: Text(cfg.label('batterySaver')),
            value: c.powerSave,
            activeThumbColor: t.onAccent,
            activeTrackColor: t.accent,
            inactiveThumbColor: Colors.white,
            inactiveTrackColor: const Color(0x40ffffff),
            trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
            onChanged: c.setBatterySaver,
          ),
        ],
      };
      return ListTileTheme(
        textColor: t.foreground,
        iconColor: t.foreground,
        selectedColor: t.foreground,

        dense: true,
        child: Material(
          color: t.surface,
          clipBehavior: Clip.antiAlias,
          borderRadius: BorderRadius.vertical(top: Radius.circular(t.radius * 1.4)),
          child: IconTheme(
            data: IconThemeData(color: t.foreground),
            child: DefaultTextStyle.merge(
              style: TextStyle(color: t.foreground, fontFamily: t.fontFamily),
              child: Container(
                constraints: const BoxConstraints(maxWidth: 460),
                margin: const EdgeInsets.only(top: 24),
                padding: EdgeInsets.only(bottom: widget.pad.bottom + 6),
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
                            onPressed: () => setState(() => page = widget.opener),
                          ),
                        Expanded(
                          child: Text(cfg.label(page), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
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
                      child: ListView(shrinkWrap: true, padding: EdgeInsets.zero, children: rows),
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
