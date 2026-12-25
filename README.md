# Lumen Player

A video player for links and local files. Use it as a finished app, or put it inside your own web, React Native, Flutter or native app. One configuration format works everywhere.

**[Website, downloads and guide](https://lumen-hoshi-web.vercel.app/lumen/)**

| You are building with | Use | Plays with |
| --- | --- | --- |
| Any website or web framework | `packages/web` | The browser's `<video>`, with [hls.js](https://github.com/video-dev/hls.js) and [dash.js](https://github.com/Dash-Industry-Forum/dash.js) loaded only when needed |
| React Native / Expo | `packages/react-native` | AVPlayer, Media3 ExoPlayer (via [expo-video](https://docs.expo.dev/versions/latest/sdk/video/)) |
| Flutter | `packages/flutter` | AVPlayer, Media3 ExoPlayer (via [video_player](https://pub.dev/packages/video_player)) |
| Ionic, Capacitor, .NET MAUI, Kotlin, Swift | `lumen-embed.html` in a WebView | Same as web |

`packages/core` holds the shared logic for web and React Native: state, playlists, resume, subtitles, power policy and plugins. The apps are in `apps/web`, `apps/mobile` and `packages/flutter/example`.

## How it looks

<p align="center">
  <img src="docs/screenshots/landscape.webp" width="98%" alt="The player held sideways, with all its controls">
</p>
<p align="center">
  <img src="docs/screenshots/videos.webp" width="24%" alt="All videos with pictures, length, quality and size">
  <img src="docs/screenshots/player.webp" width="24%" alt="The player held upright">
  <img src="docs/screenshots/subtitles.webp" width="24%" alt="Colours and style of the subtitles">
  <img src="docs/screenshots/episodes.webp" width="24%" alt="Choosing the next episode while playing">
</p>
<p align="center">
  <img src="docs/screenshots/folders.webp" width="24%" alt="Videos folder by folder">
  <img src="docs/screenshots/history.webp" width="24%" alt="History, with where each video stopped">
  <img src="docs/screenshots/themes.webp" width="24%" alt="The nine themes">
  <img src="docs/screenshots/light.webp" width="24%" alt="The list of videos in the light theme">
</p>

The videos in the pictures are made up. Images for an app store are in [`docs/play-store`](docs/play-store).

## Run it

```sh
npm install
npm run dev                                  # web app
npm run build -w lumen-web-app               # also writes apps/web/dist/lumen-player.html, which opens without a server
npm run build && npm run android -w lumen-mobile-app   # or: ios (needs a Mac with Xcode)
cd packages/flutter/example && flutter run   # Flutter example
```

The mobile app contains native code, so it runs as its own build and not inside Expo Go. It has five tabs: all videos on the phone, folders, network links, playlists and history. Search, view and filter options, and settings are at the top. The menu of a file plays it as sound only, finds subtitles, adds it to a playlist, marks it as watched, shows information or deletes it.

Public videos to test with:

- `https://storage.googleapis.com/shaka-demo-assets/angel-one-hls/hls.m3u8` (HLS, several languages and subtitles)
- `https://storage.googleapis.com/exoplayer-test-media-0/BigBuckBunny_320x180.mp4` (MP4)
- `https://storage.googleapis.com/shaka-demo-assets/sintel/dash.mpd` (DASH, web and Android)

## Use it

**Web**

```js
import { createPlayer } from '@lumen-player/web';

const player = createPlayer('#video', { theme: { accent: '#6fd3ff' }, seekStep: 15 });
player.load({ src: 'https://example.com/film.m3u8', title: 'Film', poster: 'poster.jpg' });
```

or as an element: `<lumen-player src="film.mp4" video-title="Film"></lumen-player>`. For files chosen by the viewer, use `openFiles(player, input.files)`.

**React Native**

```tsx
import { VideoPlayer, usePlayer } from '@lumen-player/react-native';

const player = usePlayer({ autoplay: true });
useEffect(() => { player.load('https://example.com/film.m3u8'); }, [player]);
return <VideoPlayer player={player} />;   // presentation="screen" when it fills the screen
```

**Flutter**: see [packages/flutter](packages/flutter/README.md).

**Anything with a WebView**: ship `packages/web/dist/lumen-embed.html` with your app. Set `window.LumenOptions` before it loads, run `LumenEmbed.receive('{"lumen":1,"call":"load","args":[{"src":"…"}]}')` to control it, and expose an object named `LumenHost` with `postMessage(json)` to hear `ready`, `state`, `tracks`, `time`, `progress`, `ended` and `error`. In an iframe, use `postMessage` and list the parent's origin in the page's `lumen-origins` tag.

The packages are not published. Install them from this workspace, or publish them under your own scope.

## Media items

```js
{
  src, id, title, subtitle, poster, headers, startTime,
  type: 'hls' | 'dash' | 'file',                          // detected when left out
  textTracks: [{ label: 'English', language: 'en', src: 'en.vtt', default: true }],   // .srt works too
  audioTracks: [{ label: 'Commentary', language: 'en', src: 'commentary.mp3' }],     // played along with the picture
  chapters: [{ start: 0, title: 'Opening' }],           // chapters named "Intro", "Credits" etc. become markers
  markers: [{ kind: 'intro', start: 30, end: 95 }, { kind: 'credits', start: 2700, end: 2790 }],
  series: 'my-show',                                      // viewers' own intro marks are shared within a series
  ref: '…',                                               // whatever your app needs to open it again from the history
  thumbnails: 'storyboard.vtt',                           // a sheet of seek previews; not needed for plain files. Web and React Native
  drm: { type: 'widevine', licenseServer: '…' },          // web and React Native
  private: true,                                          // plays as in incognito mode: no history, and the lock screen does not name it
}
```

Give each item a stable `id` so "continue watching" survives changing links. Pass an array to `load` for a playlist; a `credits` marker then offers the next episode.

## Options

All are optional and can be changed while playing with `player.configure({ … })`. The full list with defaults is in [`config.ts`](packages/core/src/config.ts).

| Option | What it does |
| --- | --- |
| `theme` | `accent`, `onAccent`, `foreground`, `surface`, `backdrop`, `radius`, `scale`, `fontFamily` |
| `controls` | Turn each control on or off: `seekButtons`, `subtitles`, `quality`, `pip`, `lock`, … |
| `labels` | Every word on screen, for translation |
| `layout.seekButtons` | `'bottom'` (default) or `'center'` |
| `layout.buttons` | Where each button stands: `{ bookmarks: 'bottom', pip: 'off' }`. `'top'`, `'bottom'` or `'off'`, which leaves it in the menu |
| `layout.buttonLabels` | Names under the icons. The words are in `labels.short` |
| `layout.sliderShade` | How dark it is behind the brightness and volume sliders, 0 to 1. Default 0.3 |
| `gestures` | Double-tap to skip, hold to speed up, swipe on the left for brightness and on the right for volume |
| `autoSkip` | Skip intros, recaps and outros without asking |
| `ambient` | Soft light in the colours of the video in the empty bars. Off while saving battery. On phones the colours come from a still of a local file every 10 seconds, or from the poster or accent colour for streams and in Flutter |
| `reconnect` | How often to try again when the connection drops |
| `audio` | Music and sound only: `cover` (`square`, `disc` or `flower`), `waves` (sound waves around it), `motion` (`auto` follows the device, `always`, `never`), `lyrics` (look for them when a song starts), `only`, `background`, and on Android `crossfade` (seconds from one song into the next, 0 is off), `normalise` (all songs on the device about equally loud), `channels` (`stereo`, `mono`, `left` or `right` for one ear only, `swap`, `leftBoth` or `rightBoth` for one side in both ears), `equaliser`, `boost`, `level`, `skipSilence`, `unplug`, `others` |
| `subtitleProvider`, `files` | Online subtitle search, and picking or saving files. See below |
| `seekStep`, `seekBackStep`, `rates`, `hideDelay`, `keyboard` | Behaviour |
| `fit` | `'contain'`, `'cover'`, `'fill'`, `'16:9'`, `'4:3'`, `'21:9'` or `'original'`. The button goes through them, and `player.cycleFit()` does the same |
| `preferredAudioLanguage`, `preferredTextLanguage` | Chosen automatically when available |
| `remember`, `storage` | Resume position, history and preferences; `storage` can be your own server |
| `background` | What happens when the app is left: `true` plays on, `'pip'` shrinks to a small window, `false` pauses (mobile) |
| `rotation` | `'auto'` turns to landscape in full screen for wide videos, `'system'` follows the phone, or `'landscape'` / `'portrait'` (React Native) |
| `subtitles` | `color`, `background`, `backgroundOpacity`, `edge`, `edgeColor`, `font`, `bold`, `scale`, `position` |
| `incognito` | Nothing is remembered while it is on. What was kept before stays |
| `power` | See below |
| `plugins` | See below (web and React Native) |

## Episodes and themes

- **Episodes**: load a list, `player.load([first, second, …])`, and a button in the player opens it. Give items a `picture` for the previews. `episodesOf(list, current, name, folder)` finds the other episodes of a show by file name, in order.
- **Themes**: `themes` holds nine colour sets for a whole app, light and dark. `playerColours(getTheme('ocean'))` gives the matching player theme for `player.configure({ theme })`.

## History, intro marks and subtitles

- **History**: `await player.history()` lists what was watched and where it stopped, `historyLabel(entry)` puts that in words, and `player.clearHistory(key?)` forgets one or all. Listen to `historychange` to refresh a list.
- **Favourites**: a heart on the music screen and in the menus. `player.toggleFavourite()`, `setFavourite(item, on)` and `await player.favourites()` do the same from your app, and `getState().favourite` is about the present item. Needs `storage`; turn it off with `controls.favourites`.
- **Year in music**: with `remember: { plays: true }`, songs (items with `sound`) and the time they are heard are counted on the device. `await player.listened(2026)` gives hours, top songs, top artists, months and hours of the day.
- **Home screen widget** (Android, React Native): what plays, with its cover, buttons, a heart, a sleep timer and, when it is tall enough, the last songs. With `app.lumen.media.CarService` declared too (`apps/mobile/plugins/car.js`), it plays and shuffles the songs of the phone without opening the app. Declare the receiver `app.lumen.media.LumenWidget` in your manifest, as `apps/mobile/plugins/widget.js` does, and see `widget` in `@lumen-player/react-native` for its colours and for going on after the app was closed.
- **Computers and media servers at home** (Android, React Native): `homeNetwork` looks for them (`search()`), says what a typed address is (`look(address)`), lists folders (`list(home, path)`) and gives the player an address for a file (`address(home, path)`), which only works inside the app. Where to keep the passwords is up to your app; Lumen's own app encrypts them with a key of the phone. If your app forbids `http` links, allow them for `127.0.0.1`.
- **Android Auto** (React Native): drivers look through the music on the phone, also by voice, with the app closed too. Declare the service `app.lumen.media.CarService` as `apps/mobile/plugins/car.js` does, and pass favourites and playlists with `car.keep(shelves, hiddenFolders)`. Without that declaration nothing changes. `car.follow(player)` lets music that plays without the app, from the car or the widget, follow the player's audio settings (all but crossfade) and incognito mode. What was heard that way comes from `await car.heard()`; give it to `player.addListened(…)` for the history and the year in music. The widget has a heart and a sleep timer for that music too: `keep` it a shelf with the id `hearts`, and give what comes from `await car.hearts()` to `player.setFavourite(…)`. `apps/mobile/App.tsx` does all of this.
- **Music in a small bar**: when the viewer leaves the player and `isSound(player)` says that only sound plays, draw `<MiniPlayer player onOpen />` at the bottom of your page instead of `<VideoPlayer>` (React Native), or `LumenMiniPlayer` (Flutter). The music goes on, because the player is not the component that shows it. On the web, hide `<lumen-player>` and draw your own; `apps/web/src/main.ts` does that.
- **Private items**: `private: true` on a media item plays it as in incognito mode. The app builds its private folder on it.
- **Lyrics as a picture** (Android, React Native): viewers pick up to six lines and share them.
- **Bookmarks**: viewers save moments of a video, name them, and find them on the timeline. `player.addBookmark(time?, name?)`, `removeBookmark(time)` and `nameBookmark(time, name)` do the same, `getState().bookmarks` has those of the present video and `await player.allBookmarks()` those of all. Turn it off with `controls.bookmarks`.
- **Repeat a part**: `player.markPart('start' | 'end', time?)`, `movePart('end', 0.5)`, `setPartRate(0.5)` and `clearPart()`, or the menu. `getState().part` has both ends. Off with `controls.part: false`. In React Native on Android `player.shareClip()` makes a file of that part and opens the share sheet;
- **Two subtitles at once**: `player.setSecondTrack(id)` with one of `player.secondTracks`, which are the subtitles that come as files. `subtitles.secondColor` sets their colour;
- **Skip intro and outro**: buttons come from `markers`, from chapter names, or from what viewers mark themselves under Settings > Intro and outro.
- **Online subtitles**: `subtitleProvider: publicSubtitles()` finds subtitles from [OpenSubtitles](https://www.opensubtitles.com) by the title of the video, without an account or key. It uses two public services of Stremio, which sees the titles that are searched; pass your own `catalogue` and `subtitles` addresses for other add-ons of the same protocol. `openSubtitles({ apiKey })` uses the official API instead, which needs a key. Downloaded subtitles are kept for the video and can be saved as a file. Any other service works if it implements `SubtitleProvider`.
- **Lyrics** (React Native): `lyricsProvider: lrclib()` finds the words of a song on [LRCLIB](https://lrclib.net), without an account or key, when a song starts (`audio.lyrics: false`: once the viewer opens them). Lyrics that may belong to another song are only offered, not shown. Names in Ethiopic writing are understood. Timed lyrics follow the song. The name of the song and the artist are sent there. Any object with `search(song)` can take its place, and `parseLyrics` reads LRC files.
- **Settings screens**: `settingGroups` describes every option a viewer may change, in sections, so an app can draw its own settings with `getSetting` and `withSetting`.

## Notification, casting and previews

- **Notification and lock screen** (Android, React Native): title, picture, play, skip, next and previous. The picture is the item's `poster`, or a frame of a local file. iOS shows Apple's own controls. On the web the browser's media controls are used.
- **Casting** (Android, React Native): the cast button lists Chromecasts and TVs that speak DLNA on the same Wi-Fi. The TV loads links itself; files on the phone are served to it by the app, only while casting and under an address with a random part. Android asks for no extra permission. Subtitles are sent to Chromecasts, not to DLNA TVs. When a Chromecast refuses a file, it is offered once more under another name and then over DLNA, if the TV has that. If nothing works, the player says whether the TV could not reach the phone or could not play the format. In browsers the button opens the browser's own list of screens, where it has one.
- **Pictures**: the camera button saves the present frame in the video's own size: on Android under Pictures/Lumen, in browsers as a download, in Flutter through `saveSnapshot`. Not offered on iOS yet. Browsers refuse it for links whose server does not allow other sites to read the video, and protected (DRM) video cannot be saved anywhere.
- **Previews**: dragging the timeline shows the moment under the finger. Files are looked up directly; HLS and DASH streams need `thumbnails`. Turn it off with `controls.preview`.

## Plugins

```js
const signedUrls = {
  name: 'signed-urls',
  setup({ player, transformItem }) {
    transformItem(async (item) => ({ ...item, src: await sign(item.src) }));
    player.addControl({ id: 'share', label: 'Share', icon: '<svg path data>', onPress: share });
    return player.on('progress', ({ item, time }) => saveToServer(item.id, time));
  },
};
```

To play through something else (libVLC, ...), implement the `MediaEngine` interface from the core. To draw your own interface, pass `ui: false` on web, or use `usePlayerState` in React Native.

## Speed and battery

- Video is decoded by the platform's own player, which uses the hardware decoder when the device has one for that format.
- While controls are hidden the interface does nothing: no DOM changes on web, no widget builds in Flutter, and the React Native controls are removed. The first two are checked by tests.
- Automatic quality never exceeds what the player's size can show (web), or `power.maxHeight`.
- `power.saver: 'auto'` limits quality to 720p when the phone is in low-power mode, or a browser reports 20% battery or less.
- No blur effects over video, a true black background for OLED screens, and the screen is kept on only during playback.
- hls.js and dash.js are separate files, fetched only for streams that need them.

H.264, HEVC and AV1 differ by device: a format without hardware support uses much more battery. For your own catalogue, offer H.264 plus HEVC or AV1 and let the player choose.

## Limits

- **MKV and AVI** play on Android where the device has the codecs. Browsers and iOS mostly cannot play them. That would need a libVLC engine.
- **Web pages are not videos.** YouTube or Netflix links do not work; use direct `.mp4`, `.m3u8` or `.mpd` links. Browsers also require the video's server to allow cross-origin requests for HLS and DASH.
- **iPhone browsers** can only go full screen with Apple's own controls.
- **Brightness** on web dims the picture only. A browser cannot change the screen. The volume slider sets the phone's media volume on Android with React Native. Elsewhere it changes the player's own volume, up to the level set on the device.
- **Separate audio files** are played by a second player and kept in step with the picture, which uses more battery than a track inside the video.
- **Computers at home** (Android, React Native): shared folders over SMB 2, which Windows, macOS and Samba speak, and DLNA media servers. The old SMB 1 is not supported, nor folders that insist on encryption. Nothing is ever written there. SMB has been tested against Samba and DLNA against MiniDLNA, not against Windows or a Mac.
- **Android Auto** (React Native) has been tested with a program that asks as a car does, not in a car. Android Auto shows apps that do not come from the Play Store only after "Unknown sources" is turned on in its developer settings. What the car plays by itself is not in the history.
- **Private files** live inside the app. They are gone when the app is removed, unless it is told to keep its data, and are not in backups.
- **Quality choice on React Native** is an upper limit, not an exact pick.
- **Casting** has been tested against a simulated TV only, not against a real Chromecast or television.
- **Ringtones** can be set on Android only, from files on the phone. An app using the React Native package needs the permission `android.permission.WRITE_SETTINGS`, which the viewer allows on a page of the system.
- **Sound waves** follow the real sound on Android. On the web, in Flutter and on iOS they move calmly instead.
- **Crossfade and equal loudness** work on Android with React Native only. The choice of speakers works there, and in browsers that tell the names of speakers, as the Linux app does.
- **Flutter** has no lyrics, choice of speakers, audio channels or ringtones (`songActions` adds your own entries to the menu of a song), no casting, notification controls, in-stream HLS subtitles, DRM, picture in picture or plugins; saver mode fixes one quality instead of adapting below a limit.
- **DRM** settings are passed to the engines but have not been tested against a licence server.

## Releases and updates

To publish a version, raise `version` in `apps/mobile/app.json`, write what is new in `CHANGELOG.md`, run `node tools/notes.mjs` to put it in the app, and push to `main`. The workflow in `.github/workflows/release.yml` tests and builds it, and makes a [release](https://github.com/Abenezer-Fekadu/lumen-player/releases) with the Android app (64-bit phones), the Linux app and the single-file web player.

The Android app looks at the newest release every time it starts, asks whether to update, shows what is new since the installed version, and downloads and installs it after a tap. This can be turned off, and there is a check by hand under Settings, Updates. The repository has to be public for that: the app holds no GitHub password.

Android only accepts an update signed with the key of the installed app. The key is not in this repository. The workflow reads it from two repository secrets (Settings, Secrets and variables, Actions): `LUMEN_KEYSTORE_BASE64` and `LUMEN_KEYSTORE_PASSWORD`. Keep a copy: without it, nobody can update without uninstalling first.

The Linux app is the web player in an Electron window (`apps/desktop`). It opens videos from the file manager or the command line with the subtitles next to them, and updates itself from the same releases. On Manjaro and Arch:

```sh
sudo pacman -U lumen-player-linux-x64.pacman
# or, without installing
chmod +x lumen-player-linux-x86_64.AppImage && ./lumen-player-linux-x86_64.AppImage
```

It plays what Chromium plays: MP4, WebM and most MKV files with H.264, VP9 or AV1. H.265 depends on the graphics card.

### Google Play

The same workflow makes a second Android app for Google Play, as an `.aab` for all kinds of phones. Google Play updates apps itself and does not accept ones that do, so this one is built with `LUMEN_STORE=play`: `app.config.js` takes `extra.updates` away, and the permissions, the Updates page and the code in `apps/mobile/modules/updater` stay out. Leave `extra.updates` in `app.json`, or the app from GitHub stops updating.

The file is under Artifacts on the page of the workflow run. For a version that is already on GitHub, start the workflow by hand and tick the box for Google Play. Upload the first one in the Play Console yourself, and give Google the key of the app from GitHub when it asks about signing. Otherwise nobody can go from one to the other without uninstalling.

After that, uploads can go by themselves: add the JSON key of a Google service account that may make releases of this app as the secret `PLAY_SERVICE_ACCOUNT_JSON`. Each version then waits as a draft in the internal test, or in the track named by the variable `PLAY_TRACK` (`alpha` is the closed test). Nothing is published until you send it off in the Play Console.

The icons are drawn by `node tools/make-icons.mjs`.

## Tests

```sh
npm test              # core logic
npm run test:e2e      # web player and embed in Chromium, on generated streams (needs ffmpeg and Playwright)
npm run typecheck
cd packages/flutter && flutter test
```

Licensed under MIT. The engines keep their own licences: hls.js Apache-2.0, dash.js BSD-3-Clause, expo-video MIT, video_player BSD-3-Clause.
