# Changelog

The part for a version becomes the text of its release, which the app shows before it updates. The app carries all of it too: run `node tools/notes.mjs` after a change.

## 0.13.0

- **Updating is nicer:** Lumen tells you about a new version **once**, instead of every time you open it. After that, a dot on the settings button shows that it waits. The download goes on when you close its window, and nothing is installed in the middle of a video.
- **What changed, after each update:** the first time you open a new version, it shows what is new in it.
- **Everything about versions in one place:** under **About** you see which version you have and whether there is a newer one, with one button to check or update. The **release notes** now have dates, and the **privacy policy** is there too. On the web and Linux it is under **Privacy** in the settings.

## 0.12.0

- **A heart on the widget:** add the song that plays to your **favourites**, or take it out again, without opening Lumen. The heart is there when you next open the app, and in the car.
- **A sleep timer on the widget:** press the **moon** to stop the music in **15, 30 or 60 minutes**, and once more to turn it off. The widget says when it stops. If you open Lumen in the meantime, the timer goes on there. The moon needs a widget that is **four columns wide**, and two rows high on most phones.
- **Songs from the widget count too:** what you hear from the widget or in the car, without opening Lumen, now shows in your **history** and your **year in music**. It is added when you next open the app. Nothing is kept in **incognito mode**.
- **Your sound everywhere:** the **equaliser**, volume boost, even loudness, skipping silence, mono and the other audio settings now also work when music plays without the app. Only **crossfade** still needs the app.

## 0.11.0

- **Music goes on when you leave it:** press back or close, and the song shrinks to a bar above the tabs instead of stopping. It has the cover, the name, and buttons for back, play and next. Tap it to open the music screen again, or press **✕** when you really want it to stop. It is there in the web and Linux apps too. Private songs still close at once.
- **A better widget:** press play and the music starts **without opening Lumen**. **Shuffle** plays all your songs. Make the widget taller to see your last songs and play one with a tap. It takes its colour from the cover. When you open Lumen, it goes on with the same song at the same place. Videos still open the app, because they need its screen.
- **Release notes that are easy to read:** what is new stands out in bold, with the details under it.

## 0.10.0

- **Private folder:** choose **Move to the private folder** in the menu of a video or song. You find it again under Folders. It disappears from your lists, your gallery and other apps, and opens only with your fingerprint, face or the lock of your phone. It leaves no history, and the lock screen only says **Private video**. **Move back** puts it where it was. Move your files back before you ever remove Lumen, because they live inside the app.
- **Play from your computer:** the Network tab finds computers and media servers on your Wi-Fi, such as shared folders of Windows, Mac or Linux, and Plex or Jellyfin with DLNA. Browse them like folders on the phone, with subtitles, and go on where you stopped. Passwords are encrypted on your phone.
- **Music in the car:** Android Auto shows your songs, favourites, playlists, artists and albums, also while the app is closed. Say "play Tizita on Lumen", shuffle, or press play to go on with the last song. Lumen does not come from the Play Store, so first turn on **Unknown sources** in the developer settings of Android Auto.

## 0.9.0

- **Two subtitles at once, such as Amharic with English under it:** in the subtitles menu, choose **Second subtitles**. It has a colour of its own in the settings, and the same two languages come back with the next video. Both have to be files or found with **Find subtitles**, because a video shows only one of those inside it.
- **Repeat a part:** choose **Repeat a part** in the menu, press **Start here**, and **End here** when it is over. It plays again and again, at half speed if you like. Good for learning a language, a song or a dance. It works for music too.
- **Share a part:** press the share icon next to the part you marked, and it becomes a short video or sound file for WhatsApp, Telegram or any other app. On Android.
- When a phone takes the video decoder away in the middle of a film, the app goes on by itself where it was, instead of stopping with an error.

## 0.8.0

- **A widget for the home screen:** the cover, the song, and buttons for play, next, previous and the heart, in the colours of your theme. Add it in Settings, Appearance. Make it bigger or smaller by its edges. When nothing plays, one tap goes on with the last song.
- **Favourites:** tap the heart on the music screen, or in the menu of any song or video. They have a list of their own on the Playlists tab.
- **Share lyrics as a picture:** open the lyrics on the whole screen, press **Share lines** or hold a line, and tap the lines you want. The picture takes the colours of the cover.
- **Your year in music:** hours, top songs, top artists and your busiest month, on the History tab. It is counted on your phone only and never sent anywhere. Settings, Privacy can turn it off, and one tap forgets it.
- **Fixed:** the buttons on an empty Playlists tab and **Allow access** were squeezed into thin bars without words.

## 0.7.0

- **Lyrics stand in a card under the player:** scroll down to follow them. One button makes them fill the screen, another makes them small again. The card only shows when there are lyrics.
- **Lyrics out of time?** Move them earlier or later with − and +, half a second at a time. Hold a button to go on. It is kept for that song.
- **Better at finding the right lyrics, above all for Amharic songs:** titles in ፊደል are understood, and so are different spellings such as Tizita and Tezeta. Lyrics are only shown by themselves when title, artist and length fit. Otherwise you choose.
- **Lyrics are looked for when a song starts.** Settings, Audio can turn that off, and in incognito mode it only happens when you open them.
- **Crossfade:** one song goes over into the next, for 2 to 12 seconds. Settings, Audio.
- **All songs play about equally loud, so that you need not reach for the volume.** This is on from the start.
- **Play sound on:** choose between this phone, headphones, Bluetooth speakers, USB and TV, each with its own icon. In the menu of the player.
- **Details, in the menus of the player and of every file:** format, size, sound and picture quality, album, year, where the file is and more.
- Updates show how much has been downloaded, such as 12.4 of 28.3 MB.
- A new icon for lyrics.

## 0.6.1

- The cover of a song is now a record from the start, and it turns faster, so that you can see it. It keeps turning in battery saver.
- **The strokes around the cover chase each other along the edge and jump with the beat.** They rise one after the other when you play and lie down the same way when you pause, while the cover steps back a little.
- **Fixed:** the record could jump backwards when paused.
- **Disc, rounded or flower:** choose right under the cover, while the song plays.
- Lyrics, sleep timer, repeat or the list of songs, and the menu are back in a row at the bottom of the music screen.
- Going back to the picture of a video is an icon at the top again.
- If animations are off on your phone, the cover rests. **Turning and moving** in the menu of the song can change that.

## 0.6.0

- **Audio channels:** **Left ear only** and **Right ear only** now really silence the other ear. Before, the same sound went to both ears, so on earphones hardly anything changed. Songs recorded in mono follow the choice too. Playing one side of a recording in both ears is a choice of its own.
- **The music screen is new:** the cover as a record, a rounded square or a flower, with strokes all around its edge that move with the music, and stay visible in quiet parts. The record and the flower turn while it plays, and everything comes to rest when it stops. The background moves slowly in the colours of the cover, or in colours that suit the kind of music.
- **Music has a list of its own next to Videos.** A song plays with all the others after it, and you can see that list, jump to a song, shuffle and repeat.
- **The music screen shows only what you need:** shuffle, back, play, next, repeat and the list of songs. Everything else is in one menu: the cover, lyrics, sleep timer, casting to a TV, the sound settings, and using the song as ringtone, notification or alarm sound. The file menu in the list sets a ringtone too.
- **Pictures taken out of a video look like real covers on the music screen:** without black bars, on the part where something is to be seen, and with more light and colour when the picture is dark or dull.
- **Christmas in the app:** snow, a string of lights and snow on the bottom bar, from 1 December to 7 January. Never over a video. Settings, Appearance turns it off, or keeps it all year.
- **App icon:** choose between Classic, Gold, Aurora and Pearl under Settings, Appearance.
- **Fixed:** the play button could show "watch again" or "paused" right after opening a file on a slow phone, while it was playing.
- **The web and desktop players have the music screen, with shuffle and repeat.** So does the Flutter package.

## 0.5.0

- **Bookmarks:** save a moment, give it a name, and go back to it from the list or the timeline. The History tab has a page with the bookmarks of all videos. Hold the bookmark button to save a moment at once.
- **Audio channels:** stereo, mono, only the left or the right side in both ears, or the sides swapped. In the player's audio menu, and in the settings under Audio.
- **Buttons:** choose for each one whether it is at the top, at the bottom or hidden, and show names under the icons. In the player under Settings > Buttons, and in the app's settings. There is a button for the speed too. Hold any button in the player to open these choices while the video goes on.
- **The settings in the player have a new design:** switches on top, then rows in groups with icons, words and values in line. Choices show all their answers at once.
- **Playlists:** the empty page shows what it is for, with Watch later, Favourites and Music to start from in one tap.
- **Held sideways, the controls use the whole width.** The camera no longer pushes them aside, and the phone's own buttons step out of the way until you swipe.
- The seconds stand in the middle of the skip buttons.
- **Casting:** when a TV refuses a file, the app tries other ways to hand it over before it gives up and the TV goes back to its home screen. If nothing works, it says why: the TV could not reach the phone, or cannot play that kind of file.

## 0.4.0

- **Music has a screen of its own:** the cover as a square or a turning disc, its colours behind it, and a few large buttons. Videos played as sound only use it too.
- **Lyrics:** one tap finds them, and timed ones follow the song. Tap a line to go there. They are kept for playing without a connection.
- **Finding subtitles:** Search looks again every time you press it, shows that it is searching, and gives up on a stalled connection instead of waiting for good. More file names are understood, and when your language has nothing you can search in English with one tap.
- **A new Audio page in the settings:** open videos as sound only, keep playing outside the app, skip silent parts, equaliser, extra volume, evening out loud and quiet parts, headphones, and what happens to the sound of other apps. The sound settings are in the player's audio menu too.
- **Share videos, music or links from other apps to Lumen and they play.** Several files become a playlist. Music files can be opened with Lumen too.
- With sound only, a button at the top of the player brings the picture back.
- Hide folders from the lists, from the folder's own menu or in the settings under Folders.
- Clear in the history has its own place above the list, away from search and settings.
- **The app opens on a plain dark screen.** The white picture with a grid is gone.

## 0.3.2

- The picture of a video comes from further into it, so episodes no longer all look the same, and black pictures are passed over.
- The app looks for a new version every time it starts, and asks whether to install it.
- An update shows what changed in every version since yours.
- What is new, on the About page, opens inside the app and works without a connection.

## 0.3.1

- **Large videos open without a pause.** The light around the picture used to read the whole file into memory.
- Held upright, the player shows the whole title, under the buttons.
- Subtitles no longer run into the time while the controls are open, and are not oversized upright.
- After turning the phone, the shading behind the controls covers the whole picture, and the brightness slider keeps clear of the time.

## 0.3.0

- **Subtitles:** pick the colour of the background and of the edge too, by colour instead of by name, with a preview in the player.
- The subtitle menu keeps the list of subtitles apart from size, delay, style, finding, adding and saving.
- The sound menu is laid out the same way, with the volume in it.
- Finding subtitles starts with the title of the file, also for videos opened from another app.
- Skip times from 3 to 90 seconds, and a different one for going back.
- Play and pause between the skip buttons at the bottom.
- The brightness and volume sliders are more see-through, and you choose how much.
- Customise the player from its own menu while you watch.
- A new About page, with links to the code, the versions and reporting a problem.

## 0.2.0

- **Updates:** the app finds new versions by itself and installs them with one tap.
- Play in the background, with controls in the notification and on the lock screen.
- Cast to Chromecast and DLNA televisions.
- **Picture sizes:** fit, fill, stretch, 16:9, 4:3, cinema and original.
- Preview while sliding, and a camera button that saves the picture on screen.
- Sleep timer and incognito mode.
- Subtitle font, colour, outline, background and position.
- A menu for every file, with details, watched marks and deleting.
- Rotation works, and the lists stay smooth with hundreds of videos.
- Settings in sections, with a search, and an About page.
- A new icon.
- **New:** an app for Linux, as a package for Manjaro and Arch and as an AppImage.
