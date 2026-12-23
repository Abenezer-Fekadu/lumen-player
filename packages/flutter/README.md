# lumen_player

Lumen for Flutter, on AVPlayer (iOS) and Media3 ExoPlayer (Android) through `video_player`. See the [main README](../../README.md) for all options.

```dart
final controller = LumenController(
  config: LumenConfig.fromJson({'autoplay': true, 'theme': {'accent': '#6fd3ff'}}),
);
controller.open(const MediaItem('https://example.com/film.m3u8', id: 'film-1', title: 'Film'));

LumenPlayer(controller: controller);                  // inside a page, 16:9
LumenPlayer(controller: controller, fullPage: true);  // fills its own page
```

Call `controller.dispose()` when done. Your app needs `uses-material-design: true` for the icons and, on Android, the `INTERNET` permission. Pass a `LumenStorage` to remember positions.

`video_player` does not offer in-stream HLS subtitles, DRM or picture in picture. List subtitles as separate files in `textTracks`.
