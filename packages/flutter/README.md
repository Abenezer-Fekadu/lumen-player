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

Call `controller.dispose()` when done. Your app needs `uses-material-design: true` for the icons and, on Android, the `INTERNET` permission. Pass a `LumenStorage` to remember positions, history and intro marks.

| Pass to `LumenController` | For |
| --- | --- |
| `storage` | Resume, the heart on the music screen (`favourites()`, `setFavourite()`), `history()`, `LumenController.readHistory(storage)`, intro and outro marks |
| `subtitleProvider: PublicSubtitles()` | Finding subtitles online, without an account or key. `OpenSubtitles(apiKey: …)` uses the official API instead |
| `pickSubtitles`, `pickAudio` | "Add subtitle file" and "Add audio file" in the menus |
| `saveSubtitles` | Saving a subtitle file |
| `songActions` | Your own entries in the menu of a song, such as casting it or making it a ringtone |
| `saveSnapshot` | The camera button. It hands over the present frame as a PNG |

Sound without a picture gets a screen of its own: the cover as a record or a flower that turns while it plays, or a rounded square, to choose right under it, strokes chasing each other around the edge, and shuffle, repeat and the list of what comes next. It follows what the viewer asked their device for about animations, unless you set `motion`. Set it with `LumenAudio(cover: LumenCover.flower, waves: true, motion: true)`, or in JSON with `{'audio': {'cover': 'flower'}}`. The same choices are on the controller: `controller.cover`, `controller.shuffled`, `controller.loop`.

`LumenMiniPlayer(controller: controller, onOpen: …)` is a small bar with the song and its buttons. Show it at the bottom of a page in place of `LumenPlayer`, with the same controller, and the music goes on while the listener looks around.

The [example](example/lib/main.dart) uses all of them. Separate audio files go in `MediaItem.audioTracks`. The example has no folder browser; the full file library is in the React Native and web apps.

`video_player` does not offer in-stream HLS subtitles, DRM or picture in picture, and this package has no casting or notification controls. List subtitles as separate files in `textTracks`.
