package app.lumen.media

import android.app.NotificationManager
import android.app.PendingIntent
import android.Manifest
import android.content.ComponentName
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.MediaStore.Audio.Media
import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaController
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.LibraryParams
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSession.ControllerInfo
import androidx.media3.session.MediaSession.MediaItemsWithStartPosition
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import androidx.media3.session.SessionToken
import app.lumen.volume.R
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import java.io.File
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

data class CarSong(val uri: String, val title: String, val artist: String = "", val album: String = "", val albumId: String = "", val folder: String = "")
/** The settings that also hold while the app is away. `hidden` is incognito mode. */
data class Ways(val sound: Sound = Sound(false, "off", 0.0, false, true), val normalise: Boolean = false, val mix: Boolean = false, val notes: Boolean = false, val hidden: Boolean = false, /** Whether there are favourites, and a sleep timer. */ val hearts: Boolean = false, val sleep: Boolean = false) {
  companion object {
    fun from(json: String): Ways = runCatching {
      val all = JSONObject(json)
      Ways(
        Sound(all.optBoolean("skipSilence"), all.optString("equaliser", "off"), all.optDouble("boost", 0.0), all.optBoolean("level"), all.optBoolean("unplug", true), all.optString("channels", "stereo")),
        all.optBoolean("normalise"), all.optBoolean("mix"), all.optBoolean("notes"), all.optBoolean("hidden"), all.optBoolean("hearts"), all.optBoolean("sleep")
      )
    }.getOrDefault(Ways())
  }
}
/** A list that the app made: favourites, or a playlist. */
data class CarShelf(val id: String, val title: String, val songs: List<String>)

/** What a car shows: lists of songs, and lists of those lists. Knows nothing of Android, so that it can be tested. */
class CarLibrary(all: List<CarSong>, shelves: List<CarShelf>, hidden: Set<String> = emptySet()) {
  class Place(val id: String, val title: String, val about: String = "")

  private val songs = all.filter { it.folder !in hidden }.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.title })
  private val byUri = songs.associateBy { it.uri }
  private val shelves = shelves.map { it to it.songs.mapNotNull(byUri::get) }.filter { it.second.isNotEmpty() }
  val empty get() = songs.isEmpty()

  val top: List<Place> get() = if (empty) emptyList() else
    listOf(Place(SONGS, "Songs", count(songs.size))) + shelves.map { (s, inside) -> Place("shelf/${s.id}", s.title, count(inside.size)) } + listOf(Place(ARTISTS, "Artists"), Place(ALBUMS, "Albums"))

  /** Null when it holds songs, or is not known. */
  fun places(id: String): List<Place>? = when (id) {
    ROOT -> top
    ARTISTS -> groups({ it.artist }, { it.artist }, "artist/")
    ALBUMS -> groups({ it.albumId.ifEmpty { it.album } }, { it.album }, "album/")
    else -> null
  }
  private fun groups(key: (CarSong) -> String, name: (CarSong) -> String, before: String) =
    songs.filter { key(it).isNotEmpty() && name(it).isNotEmpty() }.groupBy(key).map { (k, inside) -> Place(before + k, name(inside[0]), count(inside.size)) }.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.title })

  fun songs(id: String): List<CarSong>? = when {
    id == SONGS -> songs
    id.startsWith("artist/") -> songs.filter { it.artist == id.drop(7) }.ifEmpty { null }
    id.startsWith("album/") -> songs.filter { it.albumId.ifEmpty { it.album } == id.drop(6) }.ifEmpty { null }
    id.startsWith("shelf/") -> shelves.firstOrNull { it.first.id == id.drop(6) }?.second
    id.startsWith("search/") -> search(id.drop(7))
    else -> null
  }
  /** What to play for a song that was chosen in a list, and where to begin: the whole list. */
  fun queue(id: String): Pair<List<CarSong>, Int>? {
    val list = id.substringBefore(IN)
    val uri = id.substringAfter(IN, "")
    val inside = songs(list) ?: return byUri[uri]?.let { listOf(it) to 0 }
    val at = inside.indexOfFirst { it.uri == uri }
    return if (at >= 0) inside to at else if (uri.isEmpty()) inside to 0 else null
  }
  fun song(id: String) = byUri[id.substringAfter(IN)]

  /** Said by the driver: every word has to be in the title, the artist or the album. The best fit comes first. */
  fun search(text: String): List<CarSong> {
    val words = text.lowercase().split(Regex("[^\\p{L}\\p{M}\\p{N}]+")).filter { it.isNotEmpty() && it != "by" }
    if (words.isEmpty()) return songs
    return songs.filter { s -> "${s.title} ${s.artist} ${s.album}".lowercase().let { all -> words.all { it in all } } }
      .sortedByDescending { s -> val t = s.title.lowercase(); if (t == text.trim().lowercase()) 2 else if (t.startsWith(words[0])) 1 else 0 }
  }
  private fun count(n: Int) = "$n song${if (n == 1) "" else "s"}"

  companion object {
    const val ROOT = "root"; const val SONGS = "songs"; const val ARTISTS = "artists"; const val ALBUMS = "albums"
    /** Between a list and a song in it. No address has it. */
    const val IN = "\n"
    fun id(list: String, song: CarSong) = list + IN + song.uri

    fun shelves(json: String): Pair<List<CarShelf>, Set<String>> = runCatching {
      val all = JSONObject(json)
      fun texts(a: JSONArray) = (0 until a.length()).map { a.getString(it) }
      val list = all.getJSONArray("shelves")
      (0 until list.length()).map { list.getJSONObject(it) }.map { CarShelf(it.getString("id"), it.getString("title"), texts(it.getJSONArray("songs"))) } to texts(all.getJSONArray("hidden")).toSet()
    }.getOrDefault(emptyList<CarShelf>() to emptySet())
  }
}

/**
 * Music for Android Auto: the driver looks through the songs of the phone and plays them, also when the app itself is not open.
 * An app that wants this declares the service in its manifest, see plugins/car.js of the Lumen app. While the app itself
 * plays, the car controls that. The one that began last goes on.
 */
@OptIn(UnstableApi::class)
class CarService : MediaLibraryService() {
  private lateinit var car: ExoPlayer
  private var session: MediaLibrarySession? = null
  private val work = MoreExecutors.listeningDecorator(Executors.newSingleThreadExecutor())
  private var library: CarLibrary? = null
  private lateinit var tuner: Tuner
  private val loudness = lazy { Loudness(applicationContext) }
  private var ways = Ways()
  private val diary = Diary(SystemClock::elapsedRealtime, System::currentTimeMillis) { if (ways.notes) DiaryFile.add(applicationContext, it) }
  private var length = 0L
  private val store by lazy { getSharedPreferences("lumen-car", Context.MODE_PRIVATE) }

  private val appBegins = object : Player.Listener {
    // It also says that it plays after a hitch. By then the car may have paused it.
    override fun onIsPlayingChanged(isPlaying: Boolean) { if (isPlaying && app?.playWhenReady == true) turnTo(app) }
  }
  /** Everything as the viewer set it in the app. */
  private fun follow(next: Ways) {
    note() // what was heard until now belongs to the settings until now
    ways = next
    tuner.apply(next.sound)
    car.setAudioAttributes(MUSIC, !next.mix)
    even()
    tell()
  }
  /** Brings the song to the loudness of all others, when that is wanted. */
  private fun even() {
    val uri = if (ways.normalise) car.currentMediaItem?.mediaId?.substringAfter(CarLibrary.IN).orEmpty() else ""
    if (tuner.song == uri) return
    tuner.song = uri
    tuner.channels.level = 1f
    if (uri.isNotEmpty()) loudness.value.ask(uri) { main.post { if (tuner.song == uri) tuner.channels.level = it } }
  }
  private fun measure() { if (car.duration != C.TIME_UNSET) length = car.duration }
  private fun note() = diary.note(car.currentPosition, length)
  /** Now and then, so that little is lost if Android ends the app. */
  private val noting = object : Runnable { override fun run() { note(); main.postDelayed(this, 60_000) } }

  /** Null until they are read. */
  private var hearts: Hearts? = null
  private fun readHearts() = work.execute {
    val known = CarLibrary.shelves(runCatching { shelfFile(this).readText() }.getOrDefault("{}")).first.firstOrNull { it.id == Hearts.SHELF }?.songs.orEmpty().toSet()
    main.post { hearts = Hearts(known, Hearts.changes(store.getString("loved", "").orEmpty())); tell() }
  }
  /** Gives the song that plays a heart, or takes it back. The app hears of it when it opens. */
  private fun like() {
    val now = car.currentMediaItem ?: return
    val new = (hearts?.takeIf { ways.hearts } ?: return).toggle(now.mediaId.substringAfter(CarLibrary.IN), now.mediaMetadata.title?.toString().orEmpty(), now.mediaMetadata.artist?.toString().orEmpty(), length / 1000.0, System.currentTimeMillis())
    hearts = new
    store.edit().putString("loved", new.json()).apply()
    work.execute { library = null }
    tell()
  }

  /** The sleep timer, in minutes. While music plays the phone stays awake for it. */
  private var sleep = 0
  private var sleepEnd = 0L
  private var sleepAt = 0L
  private val rest = Runnable { if (car.playWhenReady) car.pause(); sleepIn(0) }
  private fun sleepIn(minutes: Int) {
    main.removeCallbacks(rest)
    sleep = minutes
    sleepEnd = SystemClock.elapsedRealtime() + minutes * 60_000L
    sleepAt = if (minutes == 0) 0 else System.currentTimeMillis() + minutes * 60_000L
    if (minutes > 0) main.postDelayed(rest, minutes * 60_000L)
    tell()
  }

  /** The widget began it, not a car. Then the app takes over when it opens. */
  private var small = false
  private fun tell() {
    val now = car.currentMediaItem
    if (now == null || (session?.player !== car && !car.playWhenReady)) return LumenWidget.showAlone(this, null)
    val data = now.mediaMetadata
    val uri = now.mediaId.substringAfter(CarLibrary.IN)
    LumenWidget.showAlone(this, Track(if (ways.hidden) "" else "media:$uri", data.title?.toString().orEmpty(), data.artist?.toString().orEmpty(), LumenWidget.going(car), car.hasNextMediaItem(), car.hasPreviousMediaItem(), hearts?.takeIf { ways.hearts }?.has(uri), uri, sleepAt.takeIf { ways.sleep }))
  }
  private fun begin(id: String, position: Long, shuffled: Boolean, failed: () -> Unit) {
    val found = work.submit(Callable { queue(id, position) ?: queue(CarLibrary.SONGS) ?: throw UnsupportedOperationException("No songs") })
    found.addListener({
      val what = runCatching { found.get() }.getOrNull() ?: return@addListener failed()
      if (session == null) return@addListener
      turnTo(car)
      small = true
      car.shuffleModeEnabled = shuffled
      car.setMediaItems(what.mediaItems, if (shuffled) what.mediaItems.indices.random() else what.startIndex, what.startPositionMs)
      car.prepare()
      car.play()
    }, mainExecutorCompat())
  }

  private var followed: Player? = null
  /** The player of the app is a new one, or gone. */
  private fun follow() {
    if (followed === app) return
    followed?.removeListener(appBegins)
    followed = app
    app?.addListener(appBegins)
    val s = session ?: return
    if (app?.isPlaying == true && app?.playWhenReady == true || (app != null && s.player !== car)) turnTo(app) else if (app == null) turnTo(car)
  }
  private fun turnTo(next: Player?) {
    val s = session ?: return
    if (next == null || s.player === next) return
    if (next !== car) { remember(); car.pause(); sleepIn(0) } else app?.pause()
    s.player = next
    tell()
    s.setMediaButtonPreferences(buttons())
    // The app has a notification of its own. One of this service may still be on its way, with its picture.
    main.removeCallbacks(clear)
    if (next !== car) { clear.run(); main.postDelayed(clear, 3000) }
  }
  private val main = Handler(Looper.getMainLooper())
  /** Only the notification: to stop the service here could hit the start that the next song from the car needs, and Android ends the app for that. It stops an idle one by itself. */
  private val clear = Runnable { if (session?.player !== car) { stopForeground(STOP_FOREGROUND_REMOVE); getSystemService(NotificationManager::class.java).cancel(NOTE) } }

  override fun onCreate() {
    super.onCreate()
    setMediaNotificationProvider(DefaultMediaNotificationProvider.Builder(this).setNotificationId(NOTE).build().apply { setSmallIcon(R.drawable.lumen_play) })
    car = ExoPlayer.Builder(this)
      .setAudioAttributes(MUSIC, true)
      .setHandleAudioBecomingNoisy(true).setWakeMode(C.WAKE_MODE_LOCAL).build()
    car.addListener(object : Player.Listener {
      override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
        if (old.mediaItem?.mediaId != new.mediaItem?.mediaId) diary.note(old.positionMs, length, reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION)
        else diary.moved(old.positionMs, new.positionMs)
      }
      override fun onMediaItemTransition(item: MediaItem?, reason: Int) {
        // The next song is often read before it begins.
        length = 0
        measure()
        diary.open(item?.mediaId?.substringAfter(CarLibrary.IN).orEmpty(), item?.mediaMetadata?.title?.toString().orEmpty(), item?.mediaMetadata?.artist?.toString().orEmpty(), car.currentPosition)
        even()
        remember()
      }
      override fun onPlaybackStateChanged(state: Int) {
        measure()
        if (state == Player.STATE_ENDED) diary.note(length, length, true)
      }
      override fun onIsPlayingChanged(isPlaying: Boolean) {
        measure()
        main.removeCallbacks(noting)
        if (isPlaying) main.postDelayed(noting, 60_000)
      }
      // Not for each hitch: writing holds up the buttons of the widget.
      override fun onPlayWhenReadyChanged(on: Boolean, reason: Int) {
        if (!on) { note(); remember() }
        // It ran out during a break, when the phone may have been asleep.
        else if (sleep > 0 && SystemClock.elapsedRealtime() >= sleepEnd) sleepIn(0)
      }
      override fun onShuffleModeEnabledChanged(on: Boolean) { session?.setMediaButtonPreferences(buttons()) }
      override fun onTimelineChanged(timeline: Timeline, reason: Int) = measure()
      override fun onEvents(player: Player, events: Player.Events) { if (events.containsAny(Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_MEDIA_METADATA_CHANGED, Player.EVENT_TIMELINE_CHANGED)) tell() }
      // One bad file does not end the music.
      override fun onPlayerError(error: PlaybackException) { if (car.hasNextMediaItem()) { car.seekToNextMediaItem(); car.prepare() } }
    })
    tuner = Tuner(car)
    session = MediaLibrarySession.Builder(this, car, Answers()).setId("lumen-car").setMediaButtonPreferences(buttons()).apply {
      packageManager.getLaunchIntentForPackage(packageName)?.let { setSessionActivity(PendingIntent.getActivity(this@CarService, 1, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)) }
    }.build()
    running = this
    follow()
    follow(ways(this))
    readHearts()
  }

  override fun onGetSession(controllerInfo: ControllerInfo): MediaLibrarySession? = session

  /** What the app plays has its own notification. */
  override fun onUpdateNotification(session: MediaSession, startInForegroundRequired: Boolean) {
    if (session.player === car) super.onUpdateNotification(session, startInForegroundRequired)
  }

  override fun onDestroy() {
    running = null
    main.removeCallbacks(clear)
    main.removeCallbacks(noting)
    main.removeCallbacks(rest)
    note()
    remember()
    LumenWidget.showAlone(this, null)
    followed?.removeListener(appBegins)
    session?.release()
    session = null
    tuner.close()
    if (loudness.isInitialized()) loudness.value.close()
    car.release()
    work.shutdown()
    super.onDestroy()
  }

  private fun buttons() = if (session?.player.let { it != null && it !== car }) emptyList() else listOf(
    CommandButton.Builder(if (car.shuffleModeEnabled) CommandButton.ICON_SHUFFLE_ON else CommandButton.ICON_SHUFFLE_OFF).setDisplayName("Shuffle").setSessionCommand(SHUFFLE).build()
  )

  // ---- the songs ----

  /** Read again whenever someone looks from the top, so that new songs show up. */
  private fun library(fresh: Boolean = false): CarLibrary = library.takeIf { !fresh } ?: run {
    val (shelves, hidden) = CarLibrary.shelves(runCatching { shelfFile(this).readText() }.getOrDefault("{}"))
    CarLibrary(songs(), Hearts(changed = Hearts.changes(store.getString("loved", "").orEmpty())).into(shelves), hidden).also { library = it }
  }
  @Suppress("DEPRECATION")
  private fun songs(): List<CarSong> {
    val columns = arrayOf(Media._ID, Media.TITLE, Media.ARTIST, Media.ALBUM, Media.ALBUM_ID, Media.BUCKET_ID)
    val found = ArrayList<CarSong>()
    contentResolver.query(
      Media.EXTERNAL_CONTENT_URI, columns,
      "${Media.IS_RINGTONE} = 0 AND ${Media.IS_NOTIFICATION} = 0 AND ${Media.IS_ALARM} = 0 AND (${Media.DURATION} IS NULL OR ${Media.DURATION} >= 10000)", null, null
    )?.use {
      fun text(at: Int) = it.getString(at).orEmpty().takeUnless { t -> t == android.provider.MediaStore.UNKNOWN_STRING }.orEmpty()
      while (it.moveToNext()) found.add(CarSong(ContentUris.withAppendedId(Media.EXTERNAL_CONTENT_URI, it.getLong(0)).toString(), text(1), text(2), text(3), text(4), text(5)))
    }
    return found
  }

  private fun item(place: CarLibrary.Place) = MediaItem.Builder().setMediaId(place.id).setMediaMetadata(
    MediaMetadata.Builder().setTitle(place.title).setSubtitle(place.about.ifEmpty { null }).setIsBrowsable(true).setIsPlayable(false).setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED).build()
  ).build()
  private fun item(list: String, song: CarSong) = MediaItem.Builder().setMediaId(CarLibrary.id(list, song)).setUri(song.uri).setMediaMetadata(
    MediaMetadata.Builder().setTitle(song.title).setArtist(song.artist.ifEmpty { null }).setAlbumTitle(song.album.ifEmpty { null }).setIsBrowsable(false).setIsPlayable(true).setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC).build()
  ).build()

  private fun queue(id: String, position: Long = C.TIME_UNSET): MediaItemsWithStartPosition? {
    val (songs, at) = library().queue(id) ?: return null
    if (songs.isEmpty()) return null
    val list = id.substringBefore(CarLibrary.IN)
    return MediaItemsWithStartPosition(songs.map { item(list, it) }, at, position)
  }

  /** Where the music stopped, for the next drive. */
  private fun remember() {
    val now = car.currentMediaItem ?: return
    if (ways.hidden) return
    // What was all but over begins again.
    LumenWidget.stopped(this, now.mediaId.substringAfter(CarLibrary.IN), car.currentPosition.takeUnless { car.duration != C.TIME_UNSET && it > car.duration - 10000 } ?: 0)
    store.edit().putString("song", now.mediaId).putLong("at", car.currentPosition).putBoolean("shuffle", car.shuffleModeEnabled).apply()
  }

  // ---- what the car asks ----

  /** Android checks that a name belongs to who asks. Others could learn which songs are on the phone. */
  private fun welcome(who: ControllerInfo) = who.isTrusted || who.packageName == packageName || who.packageName in CARS

  private inner class Answers : MediaLibrarySession.Callback {
    override fun onConnect(session: MediaSession, controller: ControllerInfo): MediaSession.ConnectionResult {
      if (!welcome(controller)) return MediaSession.ConnectionResult.reject()
      return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
        .setAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS.buildUpon().add(SHUFFLE).build()).build()
    }

    override fun onGetLibraryRoot(session: MediaLibrarySession, browser: ControllerInfo, params: LibraryParams?): ListenableFuture<LibraryResult<MediaItem>> {
      // The system asks this way for something to offer after a restart. That is not what this is for.
      if (params?.isRecent == true) return Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_NOT_SUPPORTED))
      return Futures.immediateFuture(LibraryResult.ofItem(item(CarLibrary.Place(CarLibrary.ROOT, "Lumen")), null))
    }

    override fun onGetChildren(session: MediaLibrarySession, browser: ControllerInfo, parentId: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
      work.submit(Callable {
        val all = try { library(parentId == CarLibrary.ROOT) } catch (_: SecurityException) { null }
        if (all == null) LibraryResult.ofError(SessionError(SessionError.ERROR_SESSION_SETUP_REQUIRED, "Open Lumen on your phone once, look under Music, and let it see your songs."))
        else (all.places(parentId)?.let { p -> p.part(page, pageSize).map(::item) } ?: all.songs(parentId)?.let { s -> s.part(page, pageSize).map { item(parentId, it) } })
          ?.let { LibraryResult.ofItemList(it, params) } ?: LibraryResult.ofError(SessionError.ERROR_BAD_VALUE)
      })

    override fun onGetItem(session: MediaLibrarySession, browser: ControllerInfo, mediaId: String): ListenableFuture<LibraryResult<MediaItem>> = work.submit(Callable {
      runCatching { library().song(mediaId) }.getOrNull()?.let { LibraryResult.ofItem(item(mediaId.substringBefore(CarLibrary.IN), it), null) } ?: LibraryResult.ofError(SessionError.ERROR_BAD_VALUE)
    })

    override fun onSearch(session: MediaLibrarySession, browser: ControllerInfo, query: String, params: LibraryParams?): ListenableFuture<LibraryResult<Void>> {
      work.execute { val n = runCatching { library().search(query).size }.getOrDefault(0); mainExecutorCompat().execute { this@CarService.session?.notifySearchResultChanged(browser, query, n, params) } }
      return Futures.immediateFuture(LibraryResult.ofVoid())
    }
    override fun onGetSearchResult(session: MediaLibrarySession, browser: ControllerInfo, query: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
      work.submit(Callable { LibraryResult.ofItemList(runCatching { library().search(query) }.getOrDefault(emptyList()).part(page, pageSize).map { item("search/$query", it) }, params) })

    /** A song was chosen, or asked for by voice. It plays with the list it stands in. */
    override fun onSetMediaItems(session: MediaSession, controller: ControllerInfo, items: MutableList<MediaItem>, startIndex: Int, startPositionMs: Long): ListenableFuture<MediaItemsWithStartPosition> {
      val said = items.singleOrNull()?.requestMetadata?.searchQuery
      val found = work.submit(Callable {
        when {
          said != null -> queue("search/$said")
          items.size == 1 -> queue(items[0].mediaId, startPositionMs)
          // Only our own songs, never an address that somebody else thought of.
          else -> MediaItemsWithStartPosition(items.mapNotNull { i -> library().song(i.mediaId)?.let { item(i.mediaId.substringBefore(CarLibrary.IN), it) } }, startIndex, startPositionMs)
        }?.takeIf { it.mediaItems.isNotEmpty() } ?: throw UnsupportedOperationException("Nothing like that is on the phone")
      })
      return Futures.transform(found, { it: MediaItemsWithStartPosition ->
        turnTo(car)
        small = false
        // "Play something" is no wish for the same first song each time.
        if (said != null && said.isBlank()) { car.shuffleModeEnabled = true; MediaItemsWithStartPosition(it.mediaItems, it.mediaItems.indices.random(), C.TIME_UNSET) } else it
      }, mainExecutorCompat())
    }
    override fun onAddMediaItems(session: MediaSession, controller: ControllerInfo, items: MutableList<MediaItem>): ListenableFuture<MutableList<MediaItem>> =
      // The app keeps a list of its own.
      if (session.player !== car) Futures.immediateFailedFuture(UnsupportedOperationException()) else work.submit(Callable { items.mapNotNull { i -> library().song(i.mediaId)?.let { item(i.mediaId.substringBefore(CarLibrary.IN), it) } }.toMutableList() })

    /** Play was pressed before anything was chosen. */
    override fun onPlaybackResumption(session: MediaSession, controller: ControllerInfo, isForPlayback: Boolean): ListenableFuture<MediaItemsWithStartPosition> {
      val found = work.submit(Callable { store.getString("song", null)?.let { queue(it, store.getLong("at", 0)) } ?: queue(CarLibrary.SONGS) ?: throw UnsupportedOperationException("No songs") })
      return Futures.transform(found, { it: MediaItemsWithStartPosition -> if (isForPlayback) car.shuffleModeEnabled = store.getBoolean("shuffle", false); it }, mainExecutorCompat())
    }

    override fun onCustomCommand(session: MediaSession, controller: ControllerInfo, command: SessionCommand, args: Bundle): ListenableFuture<SessionResult> {
      if (command.customAction == SHUFFLE.customAction) car.shuffleModeEnabled = !car.shuffleModeEnabled
      return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
    }
  }

  companion object {
    /** Not the number that the app uses for its own. */
    private const val NOTE = 1002
    private val MUSIC = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build()
    private val SHUFFLE = SessionCommand("app.lumen.car.SHUFFLE", Bundle.EMPTY)
    private val CARS = setOf("com.google.android.projection.gearhead", "com.google.android.carassistant", "com.google.android.googlequicksearchbox", "com.android.car.media", "com.google.android.apps.automotive.templates.host", "com.android.systemui")
    private var running: CarService? = null
    /** What the app itself plays with. Only on the main thread. */
    var app: Player? = null
      set(value) { field = value; running?.follow() }

    /** Whether music can play without the app: it declares this service, and may read the songs. */
    fun offered(context: Context) = runCatching {
      context.packageManager.getServiceInfo(ComponentName(context, CarService::class.java), 0)
      context.checkSelfPermission(if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
    }.getOrDefault(false)

    /**
     * Plays without opening the app, for a button on the home screen. The service is held on to until it plays: from then on it
     * keeps itself. Starting it outright would end the app where there is nothing to play.
     */
    fun begin(context: Context, id: String, position: Long, shuffled: Boolean) {
      val app = context.applicationContext
      if (!offered(app)) return LumenWidget.open(app, null)
      val main = Handler(Looper.getMainLooper())
      val held = MediaController.Builder(app, SessionToken(app, ComponentName(app, CarService::class.java))).buildAsync()
      held.addListener({
        val here = running
        val failed = { LumenWidget.open(app, null) }
        if (here == null || runCatching { held.get() }.isFailure) failed() else here.begin(id, position, shuffled, failed)
      }, { main.post(it) })
      main.postDelayed({ MediaController.releaseFuture(held) }, 15000)
    }
    /** A button of the widget, for what plays without the app. False when nothing does. */
    fun press(what: String): Boolean {
      val on = running?.car?.takeIf { it.mediaItemCount > 0 } ?: return false
      when (what) {
        "next" -> on.seekToNextMediaItem()
        "previous" -> on.seekToPrevious()
        "like" -> running!!.like()
        "sleep" -> running!!.sleepIn(nextSleep(running!!.sleep))
        "play" -> if (LumenWidget.going(on)) on.pause() else { running!!.turnTo(on); if (on.playbackState == Player.STATE_ENDED) on.seekTo(0); on.prepare(); on.play() }
        else -> return false
      }
      return true
    }
    private fun ways(context: Context) = Ways.from(context.getSharedPreferences("lumen-car", Context.MODE_PRIVATE).getString("ways", "").orEmpty())
    /** How the viewer wants music to play, for when the app is away. Only on the main thread. */
    fun follow(context: Context, json: String) {
      val store = context.getSharedPreferences("lumen-car", Context.MODE_PRIVATE)
      if (store.getString("ways", "") == json) return
      store.edit().putString("ways", json).apply()
      running?.follow(Ways.from(json))
    }
    /** What was heard while the app was away, as a list. Each part is given once. Only on the main thread. */
    fun heard(context: Context, done: (String) -> Unit) { running?.note(); DiaryFile.take(context.applicationContext, done) }

    /** The hearts given and taken back while the app was away, as a list. Each is given once. Only on the main thread. */
    fun loved(context: Context): String {
      val store = context.getSharedPreferences("lumen-car", Context.MODE_PRIVATE)
      val changes = store.getString("loved", "").orEmpty()
      if (changes.isEmpty()) return "[]"
      store.edit().remove("loved").apply()
      running?.let { it.hearts = it.hearts?.taken() }
      return changes
    }

    /** What the widget began and still plays, for the app to go on with. Null when a car plays. */
    fun give(): Bundle? = running?.takeIf { it.small && it.car.playWhenReady && it.session?.player === it.car }?.car?.let { on ->
      val uri = on.currentMediaItem?.mediaId?.substringAfter(CarLibrary.IN) ?: return null
      Bundle().apply { putString("uri", uri); putDouble("at", on.currentPosition / 1000.0); putBoolean("shuffled", on.shuffleModeEnabled); putDouble("sleep", running!!.let { if (it.sleep > 0) maxOf(0.1, (it.sleepEnd - SystemClock.elapsedRealtime()) / 60_000.0) else 0.0 }) }
    }

    /** A headset may ask the app while the car was the last to play. False when that is not so. */
    fun button(intent: Intent): Boolean {
      val on = running?.takeIf { it.session?.player === it.car && it.car.mediaItemCount > 0 }?.car ?: return false
      @Suppress("DEPRECATION") val key = intent.getParcelableExtra<KeyEvent>(Intent.EXTRA_KEY_EVENT) ?: return false
      if (key.action == KeyEvent.ACTION_DOWN && key.repeatCount == 0) when (key.keyCode) {
        KeyEvent.KEYCODE_MEDIA_PAUSE, KeyEvent.KEYCODE_MEDIA_STOP -> on.pause()
        KeyEvent.KEYCODE_MEDIA_PLAY -> on.play()
        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_HEADSETHOOK -> if (on.playWhenReady) on.pause() else on.play()
        KeyEvent.KEYCODE_MEDIA_NEXT -> on.seekToNext()
        KeyEvent.KEYCODE_MEDIA_PREVIOUS -> on.seekToPrevious()
        else -> return false
      }
      return true
    }

    private fun shelfFile(context: Context) = File(context.filesDir, "lumen-car.json")
    /** Favourites, playlists and hidden folders, as the app knows them. */
    fun keep(context: Context, json: String) {
      val file = shelfFile(context)
      val part = File(context.filesDir, "lumen-car.part")
      part.writeText(json)
      part.renameTo(file)
      running?.let { it.work.execute { it.library = null }; it.main.post { if (running === it) it.readHearts() } }
    }
    private fun <T> List<T>.part(page: Int, size: Int): List<T> = (page.toLong() * size).let { from -> if (from >= this.size) emptyList() else subList(from.toInt(), minOf(from + size, this.size.toLong()).toInt()) }
  }
}
