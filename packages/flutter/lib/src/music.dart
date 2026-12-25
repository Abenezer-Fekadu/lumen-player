part of 'player.dart';

/// Points along the edge of a shape of size 1 around its middle, each with the way out as an angle.
const _petals = 8, _notch = 8.0, _round = 3.2, _corner = .13;
final double _out = _notch * math.cos(math.pi / _petals) - math.sqrt(_round * _round - math.pow(_notch * math.sin(math.pi / _petals), 2));
final double _tip = _out + _round;

({Offset at, double angle}) _edge(LumenCover shape, double part) {
  if (shape != LumenCover.square) {
    final a = 2 * math.pi * part, petal = 2 * math.pi / _petals, off = a % petal - petal / 2;
    final r = shape == LumenCover.disc
        ? .5
        : (_out * math.cos(off) + math.sqrt(_round * _round - math.pow(_out * math.sin(off), 2))) / _tip * .5;
    return (at: Offset(r * math.sin(a), -r * math.cos(a)), angle: a);
  }
  const side = 1 - 2 * _corner, arc = math.pi / 2 * _corner;
  final way = (part * 4 * (side + arc) + side / 2) % (4 * (side + arc)), quarter = way ~/ (side + arc), along = way % (side + arc);
  final angle = along <= side ? 0.0 : (along - side) / _corner, turn = quarter * math.pi / 2;
  final p = along <= side
      ? Offset(along - side / 2, -.5)
      : Offset(side / 2 + _corner * math.sin(angle), -side / 2 - _corner * math.cos(angle));
  return (at: Offset(p.dx * math.cos(turn) - p.dy * math.sin(turn), p.dx * math.sin(turn) + p.dy * math.cos(turn)), angle: angle + turn);
}

class _FlowerClip extends CustomClipper<Path> {
  const _FlowerClip();
  @override
  Path getClip(Size size) {
    final k = size.width / 2 / _tip, middle = size.center(Offset.zero);
    Offset at(int i) => middle + Offset.fromDirection(2 * math.pi * i / _petals - math.pi / 2, _notch * k);
    final path = Path()..moveTo(at(0).dx, at(0).dy);
    for (var i = 1; i <= _petals; i++) {
      path.arcToPoint(at(i), radius: Radius.circular(_round * k));
    }
    return path..close();
  }

  @override
  bool shouldReclip(_FlowerClip old) => false;
}

/// Lines around the cover that stand up while it plays and lie down when it stops.
class _WavePainter extends CustomPainter {
  _WavePainter(this.shape, this.color, this.reach, this.time, this.height) : super(repaint: Listenable.merge([time, height]));
  final LumenCover shape;
  final Color color;
  final double reach;
  final ValueNotifier<double> time;
  final Animation<double> height;

  @override
  void paint(Canvas canvas, Size size) {
    if (height.value == 0) return;
    const bars = 72;
    final pen = Paint()
      ..color = color
      ..strokeCap = StrokeCap.round
      ..strokeWidth = math.max(2.5, size.width * .011);
    final middle = size.center(Offset.zero), t = time.value;
    final beat = calm(0, t);
    for (var i = 0; i < bars; i++) {
      final e = _edge(shape, i / bars), fold = (i + .5) / bars * 4 % 1, band = (fold < .5 ? fold : 1 - fold) * 10;
      // Four crests chase each other along the edge, and jump with the beat.
      final crest = math.pow(.5 + .5 * math.cos(2 * math.pi * (i / bars * 4 - t * .7)), 2);
      final level = math.max(.34, calm(band, t) * .55 + beat * .45);
      // They rise and lie down one after the other along the edge.
      final stands = ((height.value * 1.3 - i / bars) / .3).clamp(0.0, 1.0);
      if (stands == 0) continue;
      final from = middle + e.at * size.width;
      final up = math.min(1, .14 + level * (.16 + .92 * crest) * (.9 + .16 * math.sin(t * 7 + band * 5.2))) * stands;
      canvas.drawLine(from, from + Offset(math.sin(e.angle), -math.cos(e.angle)) * reach * up, pen);
    }
  }

  static double calm(double band, double t) =>
      .36 + .2 * math.sin(t * (1.9 + band * .55) + band * 2) + .14 * math.sin(t * (4.1 - band * .4) + band);

  @override
  bool shouldRepaint(_WavePainter old) => old.shape != shape || old.color != color || old.reach != reach;
}

/// Playing sound without a picture: the cover, the song and a few large buttons.
class _Music extends StatefulWidget {
  const _Music(this.widget, {required this.pad, required this.onMenu});
  final LumenPlayer widget;
  final EdgeInsets pad;
  final void Function(String page) onMenu;
  @override
  State<_Music> createState() => _MusicState();
}

class _MusicState extends State<_Music> with TickerProviderStateMixin {
  LumenController get c => widget.widget.controller;
  final _time = ValueNotifier<double>(0);
  late final _height = AnimationController(vsync: this, duration: const Duration(milliseconds: 800));
  late final Ticker _ticker = createTicker(_tick);
  Duration _last = Duration.zero;
  double? _drag;
  bool _moving = false;

  /// It goes on from where it stood, and runs out slowly when it stops, like a record.
  void _tick(Duration now) {
    final step = (now - _last).inMicroseconds / 1e6;
    _last = now;
    _time.value += step * _height.value;
    if (!_moving && _height.value == 0) _ticker.stop();
  }

  void _follow() {
    final on =
        c.wantsPlay &&
        !c.ended &&
        !c.buffering &&
        c.status == LumenStatus.ready &&
        (c.config.audio.motion ?? !MediaQuery.disableAnimationsOf(context));
    if (on == _moving) return;
    _moving = on;
    if (on) {
      _height.forward();
      if (!_ticker.isActive) {
        _last = Duration.zero;
        _ticker.start();
      }
    } else {
      _height.reverse();
    }
  }

  @override
  void initState() {
    super.initState();
    c.addListener(_follow);
    // The time only moves while the controls are up, and here they always are.
    scheduleMicrotask(() => c.hold('music', true));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _follow();
  }

  @override
  void dispose() {
    c.removeListener(_follow);
    final gone = c;
    scheduleMicrotask(() => gone.hold('music', false));
    _ticker.dispose();
    _height.dispose();
    _time.dispose();
    super.dispose();
  }

  (Color, Color, Color) get _mood {
    var n = 7;
    for (final x in (c.item?.title ?? '').runes) {
      n = (n * 31 + x) & 0xffffff;
    }
    final hue = (n % 360).toDouble();
    Color of(double h, double s, double l) => HSLColor.fromAHSL(1, h % 360, s, l).toColor();
    return (of(hue, .42, .38), of(hue + 28, .46, .46), of(hue + 325, .36, .30));
  }

  Widget _picture(Widget Function() otherwise) {
    final poster = c.item?.poster;
    return poster == null ? otherwise() : Image.network(poster, fit: BoxFit.cover, errorBuilder: (_, _, _) => otherwise());
  }

  /// The picture with a touch of its colours, a soft edge and some light on it, which suits a plain frame of a video too.
  Widget _finished(Widget Function() otherwise) {
    if (c.item?.poster == null) return otherwise();
    final (a, b, d) = _mood;
    Widget over(Gradient gradient) => DecoratedBox(decoration: BoxDecoration(gradient: gradient));
    return Stack(
      fit: StackFit.expand,
      children: [
        _picture(otherwise),
        over(
          LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [b.withValues(alpha: .2), a.withValues(alpha: .02), d.withValues(alpha: .24)],
          ),
        ),
        over(const RadialGradient(radius: .72, stops: [.5, 1], colors: [Color(0x00000000), Color(0x47000000)])),
        over(
          const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            stops: [0, .4, .58],
            colors: [Color(0x3dffffff), Color(0x0affffff), Color(0x00ffffff)],
          ),
        ),
      ],
    );
  }

  Widget _turning(double seconds, Widget child) => ValueListenableBuilder(
    valueListenable: _time,
    child: RepaintBoundary(child: child),
    builder: (_, t, child) => Transform.rotate(angle: t / seconds * 2 * math.pi, child: child),
  );

  Widget _backdrop() {
    final (a, b, d) = _mood;
    Widget colours() => DecoratedBox(
      decoration: BoxDecoration(
        gradient: RadialGradient(center: const Alignment(-.4, -.45), radius: .8, colors: [a, a.withValues(alpha: 0)]),
      ),
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: RadialGradient(center: const Alignment(.5, .3), radius: .7, colors: [b, b.withValues(alpha: 0)]),
        ),
        child: DecoratedBox(
          decoration: BoxDecoration(
            gradient: RadialGradient(center: const Alignment(-.4, .6), radius: .6, colors: [d, d.withValues(alpha: 0)]),
          ),
          child: const SizedBox.expand(),
        ),
      ),
    );
    return ExcludeSemantics(
      child: LayoutBuilder(
        builder: (_, box) {
          final side = box.biggest.bottomRight(Offset.zero).distance * 1.08;
          return ClipRect(
            child: Stack(
              fit: StackFit.expand,
              children: [
                const ColoredBox(color: Color(0xff15161a)),
                OverflowBox(
                  maxWidth: side,
                  maxHeight: side,
                  minWidth: side,
                  minHeight: side,
                  child: _turning(
                    80,
                    c.item?.poster == null
                        ? colours()
                        : ImageFiltered(
                            imageFilter: ImageFilter.blur(sigmaX: 50, sigmaY: 50, tileMode: TileMode.mirror),
                            child: _picture(colours),
                          ),
                  ),
                ),
                const ColoredBox(color: Color(0x6b0c0c10)),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _cover(double room) {
    final (a, b, _) = _mood;
    final shape = c.cover, reach = room * .085, size = room - reach * 2;
    Widget note(Color color, double part) => ColoredBox(
      color: color,
      child: Center(
        child: Icon(Icons.music_note_rounded, size: size * part, color: const Color(0xd9ffffff)),
      ),
    );
    final face = switch (shape) {
      LumenCover.square => ClipRRect(borderRadius: BorderRadius.circular(size * _corner), child: _finished(() => note(a, .36))),
      LumenCover.flower => ClipPath(clipper: const _FlowerClip(), child: _finished(() => note(a, .36))),
      LumenCover.disc => DecoratedBox(
        decoration: const BoxDecoration(
          shape: BoxShape.circle,
          gradient: SweepGradient(colors: [Color(0xff111114), Color(0xff2b2b30), Color(0xff111114), Color(0xff2b2b30), Color(0xff111114)]),
        ),
        child: Stack(
          alignment: Alignment.center,
          children: [
            for (final k in const [.96, .9, .84, .78, .72])
              FractionallySizedBox(
                widthFactor: k,
                heightFactor: k,
                child: const DecoratedBox(
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    border: Border.fromBorderSide(BorderSide(color: Color(0x17ffffff))),
                  ),
                ),
              ),
            // The paper rim of the label.
            const FractionallySizedBox(
              widthFactor: .65,
              heightFactor: .65,
              child: DecoratedBox(
                decoration: BoxDecoration(shape: BoxShape.circle, color: Color(0xfff1e9dc)),
              ),
            ),
            FractionallySizedBox(
              widthFactor: .6,
              heightFactor: .6,
              child: ClipOval(
                child: SizedBox.expand(child: _finished(() => ColoredBox(color: b))),
              ),
            ),
            FractionallySizedBox(
              widthFactor: .09,
              heightFactor: .09,
              child: const DecoratedBox(
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: Color(0xff111114),
                  border: Border.fromBorderSide(BorderSide(color: Color(0xfff1e9dc), width: 2)),
                ),
              ),
            ),
          ],
        ),
      ),
    };
    final whole = Stack(
      fit: StackFit.expand,
      children: [
        if (c.config.audio.waves)
          CustomPaint(painter: _WavePainter(shape, c.config.theme.foreground.withValues(alpha: .85), reach, _time, _height)),
        face,
      ],
    );
    return ScaleTransition(
      // It comes closer when the music starts, and steps back when it stops.
      scale: Tween(begin: .92, end: 1.0).chain(CurveTween(curve: Curves.easeOutBack)).animate(_height),
      child: SizedBox.square(
        dimension: room,
        child: Center(
          child: SizedBox.square(
            key: ValueKey('cover-${shape.name}'),
            dimension: size,
            child: shape == LumenCover.square ? whole : _turning(shape == LumenCover.disc ? 9 : 18, whole),
          ),
        ),
      ),
    );
  }

  /// The looks to choose from, right under the cover.
  Widget _looks() {
    final ink = c.config.theme.foreground;
    return DecoratedBox(
      decoration: BoxDecoration(color: ink.withValues(alpha: .12), borderRadius: BorderRadius.circular(24)),
      child: Padding(
        padding: const EdgeInsets.all(4),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final (shape, icon) in const [
              (LumenCover.disc, Icons.album_rounded),
              (LumenCover.square, Icons.square_rounded),
              (LumenCover.flower, Icons.local_florist_rounded),
            ])
              IconButton(
                tooltip: c.config.label('cover.${shape.name}'),
                isSelected: c.cover == shape,
                iconSize: 20,
                constraints: const BoxConstraints.tightFor(width: 46, height: 36),
                padding: EdgeInsets.zero,
                style: IconButton.styleFrom(
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  foregroundColor: ink,
                  backgroundColor: c.cover == shape ? ink.withValues(alpha: .26) : null,
                ),
                onPressed: () => c.cover = shape,
                icon: Icon(icon, color: ink),
              ),
          ],
        ),
      ),
    );
  }

  Widget _seek() {
    final t = c.config.theme, total = c.duration;
    return ValueListenableBuilder(
      valueListenable: c.position,
      builder: (_, position, _) {
        final part = _drag ?? (total <= Duration.zero ? 0.0 : (position.inMilliseconds / total.inMilliseconds).clamp(0.0, 1.0));
        final style = TextStyle(color: t.foreground.withValues(alpha: .7), fontSize: 12.5 * t.scale);
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            _PartNote(c),
            SliderTheme(
              data: SliderThemeData(
                trackHeight: 4,
                thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 6.5),
                overlayShape: const RoundSliderOverlayShape(overlayRadius: 14),
                activeTrackColor: t.foreground,
                inactiveTrackColor: const Color(0x47ffffff),
                thumbColor: t.foreground,
                overlayColor: const Color(0x22ffffff),
              ),
              child: Semantics(
                label: c.config.label('seek'),
                child: Slider(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  value: part,
                  semanticFormatterCallback: (v) => formatTime(total * v),
                  onChanged: total <= Duration.zero ? null : (v) => setState(() => _drag = v),
                  onChangeEnd: (v) {
                    setState(() => _drag = null);
                    unawaited(c.seek(total * v));
                  },
                ),
              ),
            ),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(formatTime(_drag == null ? position : total * _drag!), style: style),
                Text(c.isLive ? c.config.label('live') : formatTime(total), style: style),
              ],
            ),
          ],
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final cfg = c.config, t = cfg.theme, on = cfg.controls, many = on.playlist && c.playlist.length > 1, pad = widget.pad;
    final step = Duration(seconds: cfg.seekStep);
    final play = c.ended
        ? ('replay', Icons.replay_rounded)
        : c.wantsPlay
        ? ('pause', Icons.pause_rounded)
        : ('play', Icons.play_arrow_rounded);
    Widget tool(IconData icon, String label, VoidCallback run, [bool active = false]) =>
        LumenButton(c, icon: icon, label: cfg.label(label), active: active, onPressed: run);
    final buttons = Row(
      mainAxisAlignment: MainAxisAlignment.center,
      spacing: 12,
      children: [
        if (many) tool(Icons.shuffle_rounded, 'shuffle', () => c.shuffled = !c.shuffled, c.shuffled),
        many
            ? LumenButton(
                c,
                icon: Icons.skip_previous_rounded,
                label: cfg.label('previous'),
                size: 36,
                onPressed: c.hasPrevious ? c.previous : null,
              )
            : LumenButton(
                c,
                icon: Icons.fast_rewind_rounded,
                label: cfg.label('back', cfg.seekStep),
                size: 32,
                onPressed: () => c.seekBy(-step),
              ),
        IconButton.filled(
          tooltip: cfg.label(play.$1),
          iconSize: 38 * t.scale,
          padding: const EdgeInsets.all(15),
          style: IconButton.styleFrom(backgroundColor: t.foreground, foregroundColor: const Color(0xff101114)),
          onPressed: c.toggle,
          icon: c.buffering
              ? SizedBox.square(
                  dimension: 38 * t.scale,
                  child: const Padding(
                    padding: EdgeInsets.all(4),
                    child: CircularProgressIndicator(color: Color(0xff101114), strokeWidth: 3),
                  ),
                )
              : Icon(play.$2),
        ),
        many
            ? LumenButton(c, icon: Icons.skip_next_rounded, label: cfg.label('next'), size: 36, onPressed: c.hasNext ? c.next : null)
            : LumenButton(
                c,
                icon: Icons.fast_forward_rounded,
                label: cfg.label('forward', cfg.seekStep),
                size: 32,
                onPressed: () => c.seekBy(step),
              ),
        if (many) tool(Icons.repeat_rounded, 'repeat', () => c.loop = !c.loop, c.loop),
      ],
    );
    // What is used now and then, in a quiet row under the rest.
    final tools = Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        if (on.sleep) tool(Icons.bedtime_rounded, 'sleep', () => widget.onMenu('sleep'), c.sleep != null || c.sleepAtEnd),
        many
            ? tool(Icons.queue_music_rounded, 'upNext', () => widget.onMenu('upNext'))
            : tool(Icons.repeat_rounded, 'repeat', () => c.loop = !c.loop, c.loop),
        if (on.settings) tool(Icons.more_vert_rounded, 'more', () => widget.onMenu('song')),
      ],
    );
    return Stack(
      fit: StackFit.expand,
      children: [
        _backdrop(),
        Padding(
          padding: pad + const EdgeInsets.symmetric(vertical: 6),
          child: LayoutBuilder(
            builder: (_, box) {
              final wide = box.maxWidth > box.maxHeight;
              // Small places inside a page show less, so that nothing is cut off.
              final small = box.maxHeight < 330,
                  room = wide
                      ? math.min(box.maxHeight - (small ? 60 : 140), box.maxWidth * .4)
                      : math.min(box.maxWidth - 32, box.maxHeight * .4);
              final cover = Column(
                mainAxisAlignment: MainAxisAlignment.center,
                spacing: wide ? 4 : 14,
                children: [_cover(math.max(room, 40)), if (!small) _looks()],
              );
              final song = Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: wide ? 4 : 14,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              c.item?.title ?? '',
                              maxLines: wide ? 1 : 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: (wide ? 19 : 24) * t.scale, fontWeight: FontWeight.w800, letterSpacing: -.3),
                            ),
                            if (c.item?.subtitle != null)
                              Text(
                                c.item!.subtitle!,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(color: t.foreground.withValues(alpha: .78), fontSize: (wide ? 14 : 16) * t.scale),
                              ),
                          ],
                        ),
                      ),
                      if (c.canFavourite)
                        tool(
                          c.isFavourite ? Icons.favorite_rounded : Icons.favorite_border_rounded,
                          c.isFavourite ? 'unfavourite' : 'favourite',
                          c.toggleFavourite,
                          c.isFavourite,
                        ),
                    ],
                  ),
                  _seek(),
                  FittedBox(fit: BoxFit.scaleDown, child: buttons),
                  if (!small) tools,
                ],
              );
              return Column(
                children: [
                  if (!small || on.settings || widget.widget.onClose != null || widget.widget.topActions.isNotEmpty)
                    Row(
                      children: [
                        SizedBox(
                          width: 48,
                          height: 48,
                          child: widget.widget.onClose == null
                              ? null
                              : LumenButton(
                                  c,
                                  icon: Icons.chevron_left_rounded,
                                  label: cfg.label('close'),
                                  onPressed: widget.widget.onClose,
                                ),
                        ),
                        Expanded(
                          child: Text(
                            cfg.label('nowPlaying') + (many ? '  ${c.index + 1} / ${c.playlist.length}' : ''),
                            textAlign: TextAlign.center,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 15 * t.scale, fontWeight: FontWeight.w700),
                          ),
                        ),
                        ...widget.widget.topActions,
                        if (small && many) tool(Icons.queue_music_rounded, 'upNext', () => widget.onMenu('upNext')),
                        if (small && on.settings) tool(Icons.more_vert_rounded, 'more', () => widget.onMenu('song')),
                      ],
                    ),
                  Expanded(
                    child: wide
                        ? Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 20),
                            child: Row(
                              spacing: 20,
                              children: [
                                Expanded(child: cover),
                                Expanded(
                                  child: Center(child: SingleChildScrollView(child: song)),
                                ),
                              ],
                            ),
                          )
                        : cover,
                  ),
                  if (!wide)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(24, 0, 24, 12),
                      child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 460), child: song),
                    ),
                ],
              );
            },
          ),
        ),
      ],
    );
  }
}

/// What plays, in a small bar for the bottom of a page, so that music goes on while the listener looks around.
/// Show it in place of [LumenPlayer], with the same controller. Draws nothing while nothing is open.
class LumenMiniPlayer extends StatelessWidget {
  const LumenMiniPlayer({super.key, required this.controller, required this.onOpen, this.onClose, this.background});
  final LumenController controller;

  /// The listener wants the whole screen again.
  final VoidCallback onOpen;

  /// The listener is done. Closes the controller if left out.
  final VoidCallback? onClose;
  final Color? background;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: controller,
    builder: (context, _) {
      final c = controller, item = c.item, cfg = c.config, t = cfg.theme, broken = c.error;
      if (c.status == LumenStatus.idle || item == null) return const SizedBox.shrink();
      final many = c.playlist.length > 1, below = broken != null ? cfg.label('error.${broken.name}') : item.subtitle;
      final (name, icon) = broken != null
          ? ('retry', Icons.play_arrow_rounded)
          : c.ended
          ? ('replay', Icons.replay_rounded)
          : c.wantsPlay
          ? ('pause', Icons.pause_rounded)
          : ('play', Icons.play_arrow_rounded);
      final note = ColoredBox(
        color: t.foreground.withValues(alpha: .12),
        child: Icon(Icons.music_note_rounded, color: t.accent),
      );
      final poster = item.poster;
      return Material(
        color: background ?? const Color(0xff1d1e23),
        borderRadius: BorderRadius.circular(18),
        clipBehavior: Clip.antiAlias,
        child: SizedBox(
          height: 64,
          child: Stack(
            children: [
              Row(
                children: [
                  Expanded(
                    child: Semantics(
                      button: true,
                      label: '${cfg.label('nowPlaying')}: ${item.title ?? ''}',
                      excludeSemantics: true,
                      onTap: onOpen,
                      child: InkWell(
                        onTap: onOpen,
                        child: Padding(
                          padding: const EdgeInsets.only(left: 10),
                          child: Row(
                            spacing: 11,
                            children: [
                              ClipRRect(
                                borderRadius: BorderRadius.circular(12),
                                child: SizedBox.square(
                                  dimension: 44,
                                  child: poster != null && poster.startsWith('http')
                                      ? Image.network(poster, fit: BoxFit.cover, errorBuilder: (_, _, _) => note)
                                      : note,
                                ),
                              ),
                              Expanded(
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      item.title ?? '',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(color: t.foreground, fontSize: 14.5, fontWeight: FontWeight.w700),
                                    ),
                                    if (below != null)
                                      Text(
                                        below,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(color: t.foreground.withValues(alpha: .7), fontSize: 12.5),
                                      ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                  if (many)
                    LumenButton(c, icon: Icons.skip_previous_rounded, label: cfg.label('previous'), onPressed: c.hasPrevious ? c.previous : null),
                  LumenButton(c, icon: icon, label: cfg.label(name), size: 30, onPressed: broken != null ? c.retry : c.toggle),
                  if (many) LumenButton(c, icon: Icons.skip_next_rounded, label: cfg.label('next'), onPressed: c.hasNext ? c.next : null),
                  LumenButton(c, icon: Icons.close_rounded, label: cfg.label('close'), size: 20, onPressed: onClose ?? c.close),
                ],
              ),
              Align(
                alignment: Alignment.bottomLeft,
                child: ValueListenableBuilder(
                  valueListenable: c.position,
                  builder: (_, at, _) => FractionallySizedBox(
                    widthFactor: c.duration > Duration.zero ? (at.inMilliseconds / c.duration.inMilliseconds).clamp(0.0, 1.0) : 0,
                    child: ColoredBox(color: t.accent, child: const SizedBox(height: 3, width: double.infinity)),
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    },
  );
}
