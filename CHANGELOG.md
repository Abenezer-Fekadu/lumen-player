# Changelog

The part for a version becomes the text of its release, which the app shows before it updates. The app carries all of it too: run `node tools/notes.mjs` after a change.

## 0.3.2

- The picture of a video comes from further into it, so episodes no longer all look the same, and black pictures are passed over.
- The app looks for a new version every time it starts, and asks whether to install it.
- An update shows what changed in every version since yours.
- What is new, on the About page, opens inside the app and works without a connection.

## 0.3.1

- Large videos open without a pause. The light around the picture used to read the whole file into memory.
- Held upright, the player shows the whole title, under the buttons.
- Subtitles no longer run into the time while the controls are open, and are not oversized upright.
- After turning the phone, the shading behind the controls covers the whole picture, and the brightness slider keeps clear of the time.

## 0.3.0

- Subtitles: pick the colour of the background and of the edge too, by colour instead of by name, with a preview in the player.
- The subtitle menu keeps the list of subtitles apart from size, delay, style, finding, adding and saving.
- The sound menu is laid out the same way, with the volume in it.
- Finding subtitles starts with the title of the file, also for videos opened from another app.
- Skip times from 3 to 90 seconds, and a different one for going back.
- Play and pause between the skip buttons at the bottom.
- The brightness and volume sliders are more see-through, and you choose how much.
- Customise the player from its own menu while you watch.
- A new About page, with links to the code, the versions and reporting a problem.

## 0.2.0

- Updates: the app finds new versions by itself and installs them with one tap.
- Play in the background, with controls in the notification and on the lock screen.
- Cast to Chromecast and DLNA televisions.
- Picture sizes: fit, fill, stretch, 16:9, 4:3, cinema and original.
- Preview while sliding, and a camera button that saves the picture on screen.
- Sleep timer and incognito mode.
- Subtitle font, colour, outline, background and position.
- A menu for every file, with details, watched marks and deleting.
- Rotation works, and the lists stay smooth with hundreds of videos.
- Settings in sections, with a search, and an About page.
- A new icon.
- New: an app for Linux, as a package for Manjaro and Arch and as an AppImage.
