package app.lumen.media

import android.app.Activity
import android.app.Application
import android.app.PendingIntent
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.media.AudioDeviceInfo
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.util.Size
import android.view.OrientationEventListener
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import androidx.annotation.OptIn
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.MediaSession
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.video.player.VideoPlayer
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

class ShownRecord : Record {
  @Field val title: String = ""
  @Field val artist: String = ""
  @Field val artwork: String = ""
  @Field val uri: String = ""
  @Field val next: Boolean = false
  @Field val previous: Boolean = false
  @Field val step: Int = 10
  @Field val stepBack: Int = 10
  @Field val key: String = ""
  @Field val liked: Boolean? = null
  @Field val sleepAt: Double? = null
}
class SoundRecord : Record {
  @Field val skipSilence: Boolean = false
  @Field val equaliser: String = "off"
  @Field val boost: Double = 0.0
  @Field val level: Boolean = false
  @Field val unplug: Boolean = true
  @Field val channels: String = "stereo"
}
class HomeRecord : Record {
  @Field val id: String = ""
  @Field val kind: String = "smb"
  @Field val name: String = ""
  @Field val host: String = ""
  @Field val user: String? = null
  @Field val password: String? = null
  fun home() = Home(id, kind, name, host, user.orEmpty(), password.orEmpty())
}

class CastRecord : Record {
  @Field val uri: String = ""
  @Field val type: String = "file"
  @Field val title: String = ""
  @Field val artwork: String = ""
  @Field val start: Double = 0.0
  @Field val text: String? = null
}

private const val TAKEN = "app.lumen.taken"

/** Playing on while the app is away, and sending videos to TVs. */
@OptIn(UnstableApi::class)
class MediaModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val main = Handler(Looper.getMainLooper())
  private val pictures = Executors.newSingleThreadExecutor()

  private val frames = Executors.newSingleThreadExecutor()
  private val lazyThumbs = lazy { Thumbs(context.applicationContext) }
  private val thumbs by lazyThumbs
  private var film: MediaMetadataRetriever? = null
  private var filmAt = ""

  private var local: LocalPlayer? = null
    set(value) { field = value; CarService.app = value }
  private var stay = false
  private var picture = true
  private var away = false
  private var session: MediaSession? = null
  private var shown: Shown? = null
  /** The picture for `drawn`, which is an address. */
  private var drawn = ""
  private var artwork: ByteArray? = null

  private val homes = Executors.newCachedThreadPool()
  private fun home(promise: Promise, run: () -> Any) = homes.execute {
    try { promise.resolve(run()) } catch (e: Throwable) { promise.reject(if (e is SmbException && e.denied) "HOME_DENIED" else if (e is SmbException && e.gone) "HOME_GONE" else "HOME_AWAY", e.message, e) }
  }

  private val tuners = HashMap<VideoPlayer, Tuner>()
  private val meter = Meter.shared
  private val loudness = lazy { Loudness(context.applicationContext) }
  private var speakers: Speakers? = null
  private var speaker: AudioDeviceInfo? = null
  private fun tuner(player: VideoPlayer) = tuners.getOrPut(player) { speaker?.let { player.player.setPreferredAudioDevice(it) }; Tuner(player.player) }
  private var cutter: Cutter? = null
  private var caster: Caster? = null
  private var onTv: RemotePlayer? = null
  private var tilt: OrientationEventListener? = null
  private var asked: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("LumenMedia")
    Events("shared", "command", "devices", "cast", "remote", "speakers", "resume", "clip", "home")

    OnNewIntent { intent -> if (sharing(intent)) { given = intent; sendEvent("shared", Bundle()) }; if (resuming(intent)) { again = intent; sendEvent("resume", Bundle()) } }
    Function("takeShared") { takeShared() }
    /** What the widget asks to go on with, once. */
    Function("takeResume") {
      pressed?.let { pressed = null; return@Function it }
      val intent = again ?: appContext.currentActivity?.intent
      again = null
      if (resuming(intent)) intent!!.let { it.putExtra(TAKEN, true); it.getStringExtra(RESUME) } else null
    }
    /** Draws lines of a song as a picture. Gives the address of the file, which `share` hands on. */
    AsyncFunction("lyricsCard") { lines: List<String>, title: String, artist: String, cover: String, colour: Int, promise: Promise ->
      val app = context.applicationContext
      pictures.execute {
        try {
          val card = Sharing.card(lines, title, artist, app.applicationInfo.loadLabel(app.packageManager).toString(), Sharing.picture(app, cover), colour)
          val file = File(Sharing.folder(app), "lyrics-${System.currentTimeMillis()}.png")
          file.outputStream().use { card.compress(Bitmap.CompressFormat.PNG, 100, it) }
          promise.resolve(Uri.fromFile(file).toString())
        } catch (e: Exception) { promise.reject("ERR_CARD", e.message ?: "It could not be drawn", e) }
      }
    }
    Function("share") { address: String, type: String ->
      val folder = Sharing.folder(context).canonicalFile
      val file = File(Uri.parse(address).path ?: return@Function).canonicalFile
      if (file.startsWith(folder) && file.isFile) appContext.currentActivity?.startActivity(Sharing.chooser(context, file, type))
      Unit
    }
    /** Cuts a part out of a video or song into a file for `share`. Null when it was stopped. */
    AsyncFunction("clip") { uri: String, from: Double, to: Double, name: String, sound: Boolean, promise: Promise ->
      val app = context.applicationContext
      main.post {
        val cutter = cutter ?: Cutter(app) { sendEvent("clip", Bundle().apply { putDouble("done", it) }) }.also { cutter = it }
        cutter.cut(uri, from, to, name, sound, { promise.reject("ERR_CLIP", it.message ?: "It could not be cut", it) }) { promise.resolve(it?.let { f -> Uri.fromFile(f).toString() }) }
      }
      Unit
    }
    Function("stopClip") { main.post { cutter?.stop() }; Unit }
    Function("canOfferWidget") { LumenWidget.offered(context.applicationContext) }
    Function("offerWidget") { LumenWidget.offer(context.applicationContext) }
    Function("paintWidget") { look: Map<String, String> -> LumenWidget.paint(context.applicationContext, look) }
    Function("keepWidget") { keys: List<String>, title: String, artist: String, songs: String -> LumenWidget.keep(context.applicationContext, keys, title, artist, songs) }
    Function("followAlone") { json: String -> val app = context.applicationContext; main.post { CarService.follow(app, json) }; Unit }
    AsyncFunction("heardAlone") { promise: Promise -> val app = context.applicationContext; main.post { CarService.heard(app) { promise.resolve(it) } } }
    AsyncFunction("lovedAlone") { promise: Promise -> val app = context.applicationContext; main.post { promise.resolve(CarService.loved(app)) } }
    /** What plays without the app, begun on the widget. */
    AsyncFunction("playsAlone") { promise: Promise -> main.post { promise.resolve(CarService.give()) } }

    OnCreate {
      home = context.applicationContext
      LumenWidget.refresh(context.applicationContext)
      LumenWidget.command = command
      LumenWidget.asked = chosen
      LumenWidget.wanted = { main.post { picturedFor = null; widget() } }
      (context.applicationContext as? Application)?.registerActivityLifecycleCallbacks(activities)
    }
    OnDestroy {
      if (LumenWidget.command === command) { LumenWidget.command = null; LumenWidget.wanted = null; LumenWidget.asked = null }
      (appContext.reactContext?.applicationContext as? Application)?.unregisterActivityLifecycleCallbacks(activities)
      main.post { close(); untuneAll(); local = null; caster?.release(); caster = null; cutter?.stop(); cutter = null; speakers?.close(); speakers = null }
      if (loudness.isInitialized()) loudness.value.close()
      frames.execute { closeFrames() }
      frames.shutdown()
      homes.shutdown()
      if (lazyThumbs.isInitialized()) thumbs.close()
    }

    Function("attach") { player: VideoPlayer, stay: Boolean -> main.post { attach(player, stay) }; Unit }
    Function("detach") { main.post { close(); untuneAll(); local = null }; Unit }
    Function("tune") { player: VideoPlayer, s: SoundRecord ->
      main.post { tuner(player).apply(Sound(s.skipSilence, s.equaliser, s.boost, s.level, s.unplug, s.channels)) }
      Unit
    }
    /** One player goes quiet while the other, still empty, will come up with its first sound. False when that cannot be done. */
    Function("crossfade") { from: VideoPlayer, to: VideoPlayer, seconds: Double ->
      if (tuners[from]?.works != true) return@Function false
      main.post {
        // What the app knows of the time may be a little old by now.
        val old = from.player
        val left = when {
          old.playbackState == Player.STATE_ENDED -> 0.0
          old.duration == C.TIME_UNSET -> seconds
          else -> ((old.duration - old.currentPosition) / 1000.0 / old.playbackParameters.speed).coerceIn(0.0, seconds)
        }
        tuners[from]?.channels?.fade(1f, 0f, left)
        tuner(to).channels.fade(0f, 1f, left)
        follow(to)
      }
      true
    }
    /** Brings a song on the phone to the loudness of all others. '' leaves the sound as it is. */
    Function("normalise") { player: VideoPlayer, uri: String ->
      main.post {
        val tuner = tuner(player)
        if (tuner.song == uri) return@post
        tuner.song = uri
        tuner.channels.level = 1f
        if (uri.isNotEmpty()) loudness.value.ask(uri) { main.post { if (tuner.song == uri) tuner.channels.level = it } }
      }
      Unit
    }
    Function("watchSpeakers") { on: Boolean ->
      main.post {
        speakers?.close()
        speakers = if (on) Speakers(context.applicationContext, main) { sendEvent("speakers", mapOf("all" to it)) } else null
      }
      Unit
    }
    Function("chooseSpeaker") { id: String? ->
      main.post { speaker = id?.let { speakers?.find(it) }; tuners.keys.forEach { it.player.setPreferredAudioDevice(speaker) } }
      Unit
    }
    Function("moreSpeakers") {
      runCatching { appContext.currentActivity?.startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) }
      Unit
    }
    /** Watches how this player sounds, for `levels`. */
    Function("watch") { player: VideoPlayer, on: Boolean ->
      main.post { tuners.forEach { (p, tuner) -> tuner.channels.meter = if (on && p === player) meter else null }; meter.clear() }
      Unit
    }
    /** The lines around the cover, which move with the sound. */
    View(WavesView::class) {
      Prop("edge") { view: WavesView, x: List<Double> -> view.edge = FloatArray(x.size) { x[it].toFloat() } }
      Prop("cover") { view: WavesView, x: Double -> view.cover = x.toFloat() }
      Prop("colour") { view: WavesView, x: Int -> view.colour = x }
      Prop("on") { view: WavesView, x: Boolean -> view.on = x }
      Prop("calm") { view: WavesView, x: Boolean -> view.calm = x }
    }
    Function("levels") { meter.now().map { it.toDouble() } }

    Function("canSetTone") { Tones(context).allowed() }
    /** The system's own page, where the viewer allows this app to change sounds. */
    Function("askTone") {
      appContext.currentActivity?.startActivity(Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:${context.packageName}")))
      Unit
    }
    AsyncFunction("setTone") { uri: String, title: String, kind: String, promise: Promise ->
      pictures.execute {
        try { Tones(context.applicationContext).set(Uri.parse(uri), title, kind); promise.resolve(null) } catch (e: Exception) { promise.reject("ERR_TONE", e.message ?: "It could not be set", e) }
      }
    }
    Function("setImmersive") { on: Boolean -> main.post { immerse(on) }; Unit }
    Function("untune") { player: VideoPlayer -> main.post { if ((session?.player as? LocalPlayer)?.exo === player.player) handOver(); tuners.remove(player)?.close() }; Unit }
    Function("show") { what: ShownRecord? -> main.post { show(what?.let { Shown(it.title, it.artist, it.artwork, it.uri, it.next, it.previous, it.step, it.stepBack, it.key, it.liked, it.sleepAt?.toLong()) }) }; Unit }
    Function("setPicture") { on: Boolean -> main.post { picture = on; applyPicture() }; Unit }
    AsyncFunction("waitForTurn") { wide: Boolean, promise: Promise -> main.post { waitForTurn(wide, promise) }; Unit }

    AsyncFunction("snapshot") { player: VideoPlayer, name: String, promise: Promise -> main.post { snapshot(player, name, promise) }; Unit }
    AsyncFunction("artwork") { uri: String, promise: Promise -> thumbs.artwork(uri) { promise.resolve(it) } }
    AsyncFunction("thumb") { uri: String, promise: Promise -> thumbs.ask(uri) { promise.resolve(it) } }
    /** What another app calls the file it hands over. */
    AsyncFunction("nameOf") { uri: String ->
      runCatching {
        context.contentResolver.query(Uri.parse(uri), arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
      }.getOrNull()
    }
    AsyncFunction("tags") { uri: String, promise: Promise -> pictures.execute { promise.resolve(runCatching { tags(Uri.parse(uri)) }.getOrDefault(emptyMap())) } }
    AsyncFunction("details") { uri: String, promise: Promise -> pictures.execute { promise.resolve(runCatching { details(context, Uri.parse(uri)) }.getOrDefault(emptyMap())) } }
    Function("dropThumb") { uri: String -> thumbs.drop(uri) }
    AsyncFunction("frame") { uri: String, headers: Map<String, String>, time: Double, size: Int, promise: Promise ->
      frames.execute { promise.resolve(runCatching { frame(uri, headers, time, size) }.getOrNull()) }
    }
    Function("endFrames") { frames.execute { closeFrames() }; Unit }

    /** Favourites, playlists and hidden folders, for the car. */
    Function("keepCar") { json: String -> val app = context.applicationContext; homes.execute { runCatching { CarService.keep(app, json) } }; Unit }
    // Computers and media servers at home, see Homes.kt.
    AsyncFunction("homeSearch") { promise: Promise ->
      homes.execute {
        val here = Caster.wifiAddress() ?: return@execute promise.resolve(false)
        runCatching { Homes.search(here) { sendEvent("home", Bundle().apply { putString("id", it.id); putString("kind", it.kind); putString("name", it.name); putString("host", it.host) }) } }
        promise.resolve(true)
      }
    }
    AsyncFunction("homeLook") { host: String, promise: Promise -> home(promise) { Homes.look(host).let { mapOf("id" to it.id, "kind" to it.kind, "name" to it.name, "host" to it.host) } } }
    AsyncFunction("homeList") { at: HomeRecord, path: String, promise: Promise ->
      home(promise) {
        JSONArray(Homes.list(at.home(), path).map {
          JSONObject().put("path", it.path).put("name", it.name).put("folder", it.folder).put("size", it.size).put("modified", it.modified).put("address", it.address).put("duration", it.duration)
            .put("width", it.width).put("height", it.height).put("sound", it.sound).put("artist", it.artist).put("captions", it.captions)
        }).toString()
      }
    }
    AsyncFunction("homeAddress") { at: HomeRecord, path: String, promise: Promise -> home(promise) { Homes.address(at.home(), path) } }
    AsyncFunction("homeText") { at: HomeRecord, path: String, promise: Promise -> home(promise) { Homes.text(at.home(), path) } }
    Function("homeForget") { id: String -> homes.execute { Homes.forget(id) }; Unit }
    Function("scan") { on: Boolean -> main.post { if (on || caster != null) caster().scan(on) }; Unit }
    Function("connect") { id: String -> main.post { caster().connect(id) }; Unit }
    Function("disconnect") { main.post { caster?.disconnect() }; Unit }
    Function("mirror") { mirror() }
    Function("castLoad") { it: CastRecord -> main.post { caster?.load(CastItem(it.uri, it.type, it.title, it.artwork, it.start, it.text)) }; Unit }
    Function("castText") { vtt: String? -> main.post { caster?.text(vtt) }; Unit }
    Function("castPlay") { main.post { caster?.play() }; Unit }
    Function("castPause") { main.post { caster?.pause() }; Unit }
    Function("castSeek") { time: Double -> main.post { caster?.seek(time) }; Unit }
    Function("castVolume") { level: Double -> main.post { caster?.volume(level) }; Unit }
  }

  // ---- sharing ----

  private var given: Intent? = null
  private var again: Intent? = null
  /** A song that was pressed on the widget while the app plays. */
  @Volatile private var pressed: String? = null
  private val chosen = { key: String -> pressed = key; sendEvent("resume", Bundle()) }
  private fun resuming(intent: Intent?) = runCatching { intent != null && intent.hasExtra(RESUME) && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0 && !intent.getBooleanExtra(TAKEN, false) }.getOrDefault(false)
  // What is inside was packed by another app, and may not even be readable.
  private fun sharing(intent: Intent?) = runCatching { intent != null && (intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE) &&
    // Coming back through the list of recent apps gives the old intent again.
    intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0 && !intent.getBooleanExtra(TAKEN, false) }.getOrDefault(false)

  @Suppress("DEPRECATION")
  private fun takeShared(): Map<String, Any?>? {
    val intent = given ?: appContext.currentActivity?.intent
    given = null
    if (!sharing(intent)) return null
    intent!!.putExtra(TAKEN, true)
    val files = runCatching {
      if (intent.action == Intent.ACTION_SEND) listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)) else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.filterNotNull()
    }.getOrNull() ?: emptyList()
    // Only what other apps may hand over: a file address could point into this app's own storage.
    return mapOf("files" to files.filter { it.scheme == "content" && it.authority?.startsWith(context.packageName) != true }.map { it.toString() }, "text" to intent.getStringExtra(Intent.EXTRA_TEXT))
  }

  private val command: (String) -> Unit = { sendEvent("command", Bundle().apply { putString("name", it) }) }

  private fun caster() = caster ?: Caster(context.applicationContext, { name, data -> sendEvent(name, data) }, ::castChanged).also { caster = it }

  // ---- playing on out of sight ----

  /**
   * Another player goes on for the present one. The notification stays with the old one until the new one plays: in
   * between, Android would take the app for finished, and one that is away may not start again.
   */
  private fun follow(video: VideoPlayer) {
    val next = LocalPlayer(video.player, command).also { it.shown = shown; it.metadata = local?.metadata ?: it.metadata }
    local = next
    video.player.setWakeMode(C.WAKE_MODE_NETWORK)
    video.player.addListener(object : Player.Listener {
      override fun onIsPlayingChanged(isPlaying: Boolean) { if (isPlaying) { video.player.removeListener(this); if (local === next) handOver() } }
    })
  }
  private fun handOver() { val next = local ?: return; if (caster?.on != true && session != null && session?.player !== next) { session?.player = next; update() } }

  private fun attach(video: VideoPlayer, stay: Boolean) {
    if (local?.exo !== video.player) {
      close()
      local = LocalPlayer(video.player, command)
      // The phone may sleep between two frames of sound otherwise.
      video.player.setWakeMode(C.WAKE_MODE_NETWORK)
    }
    this.stay = stay
    // Setting this the usual way also starts expo-video's own service, whose media session would get the buttons
    // of headphones and cannot go to the next video.
    try {
      VideoPlayer::class.java.getDeclaredField("staysActiveInBackground").apply { isAccessible = true }.setBoolean(video, stay)
    } catch (_: ReflectiveOperationException) { video.staysActiveInBackground = stay }
    if (stay) video.mediaSession.release()
    applyPicture()
  }

  /** Hides the system's bars, so that a video held sideways has the whole screen. A swipe from the edge shows them for a moment. */
  private fun immerse(on: Boolean) {
    val window = appContext.currentActivity?.window ?: return
    val bars = WindowCompat.getInsetsController(window, window.decorView)
    bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    if (on) bars.hide(WindowInsetsCompat.Type.navigationBars()) else bars.show(WindowInsetsCompat.Type.navigationBars())
  }

  private fun untuneAll() { tuners.values.forEach { it.close() }; tuners.clear() }

  private fun show(what: Shown?) {
    shown = what
    local?.shown = what
    onTv?.shown = what
    if (what == null) return close()
    draw(what)
    update()
    val player = current() ?: return
    val s = session ?: MediaSession.Builder(context, player).setId("lumen").setCallback(object : MediaSession.Callback {
      override fun onMediaButtonEvent(session: MediaSession, controllerInfo: MediaSession.ControllerInfo, intent: Intent) = CarService.button(intent)
    }).apply {
      context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
        setSessionActivity(PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      }
    }.build().also { session = it; PlaybackService.session = it }
    s.setMediaButtonPreferences(buttons(what))
    try {
      PlaybackService.running?.let { if (!it.isSessionAdded(s)) it.addSession(s) }
        ?: context.startService(Intent(context, PlaybackService::class.java))
    } catch (_: IllegalStateException) { /* the app went away in the meantime */ }
    widget()
  }

  // ---- the widget on the home screen ----

  /** The module outlives its React context for a moment. */
  private var home: Context? = null
  private var heard: Player? = null
  private var picturedFor: MediaMetadata? = null
  private val beat = object : Player.Listener {
    override fun onEvents(player: Player, events: Player.Events) { if (events.containsAny(Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED)) widget() }
  }
  private fun widget() {
    val app = home ?: return
    val player = session?.player
    if (player !== heard) { heard?.removeListener(beat); player?.addListener(beat); heard = player }
    val what = shown
    if (player == null || what == null) { picturedFor = null; return LumenWidget.show(app, null) }
    LumenWidget.show(app, Track(what.key, what.title, what.artist, LumenWidget.going(player), what.next, what.previous, what.liked, what.uri.takeIf { it.startsWith("content://media/external/audio/") }.orEmpty(), what.sleepAt))
    val data = local?.metadata ?: return
    if (data == picturedFor || what.key.isEmpty() || !LumenWidget.used(app)) return
    picturedFor = data
    // The session keeps the picture that it has loaded, so it is not fetched twice.
    val loading = session?.bitmapLoader?.loadBitmapFromMetadata(data)
    // A file is looked into first. Until then the old picture must not stand beside the new name.
    if (loading == null) return LumenWidget.cover(app, null)
    loading.addListener({ val picture = runCatching { loading.get() }.getOrNull(); main.post { if (picturedFor == data) LumenWidget.cover(app, picture) } }, { it.run() })
  }

  /** Skipping stands next to play when there is no other video to go to, and further out when there is. */
  private fun buttons(what: Shown): List<CommandButton> {
    val back = when (what.stepBack) {
      5 -> CommandButton.ICON_SKIP_BACK_5
      10 -> CommandButton.ICON_SKIP_BACK_10
      15 -> CommandButton.ICON_SKIP_BACK_15
      30 -> CommandButton.ICON_SKIP_BACK_30
      else -> CommandButton.ICON_SKIP_BACK
    }
    val forward = when (what.step) {
      5 -> CommandButton.ICON_SKIP_FORWARD_5
      10 -> CommandButton.ICON_SKIP_FORWARD_10
      15 -> CommandButton.ICON_SKIP_FORWARD_15
      30 -> CommandButton.ICON_SKIP_FORWARD_30
      else -> CommandButton.ICON_SKIP_FORWARD
    }
    fun button(icon: Int, name: String, command: Int, vararg slots: Int) =
      CommandButton.Builder(icon).setDisplayName(name).setPlayerCommand(command).setSlots(*slots).build()
    val alone = !what.next && !what.previous
    return listOf(
      if (alone) button(back, "Back ${what.stepBack} seconds", Player.COMMAND_SEEK_BACK, CommandButton.SLOT_BACK)
      else button(back, "Back ${what.stepBack} seconds", Player.COMMAND_SEEK_BACK, CommandButton.SLOT_BACK_SECONDARY, CommandButton.SLOT_OVERFLOW),
      if (alone) button(forward, "Forward ${what.step} seconds", Player.COMMAND_SEEK_FORWARD, CommandButton.SLOT_FORWARD)
      else button(forward, "Forward ${what.step} seconds", Player.COMMAND_SEEK_FORWARD, CommandButton.SLOT_FORWARD_SECONDARY, CommandButton.SLOT_OVERFLOW)
    )
  }

  private fun current(): Player? = if (caster?.on == true) onTv ?: RemotePlayer(caster!!, command).also { it.shown = shown; onTv = it } else local

  private fun update() {
    val what = shown ?: return
    val data = MediaMetadata.Builder().setTitle(what.title).setDisplayTitle(what.title).setArtist(what.artist.ifEmpty { null }).setMediaType(MediaMetadata.MEDIA_TYPE_VIDEO)
    if (what.artwork.isNotEmpty()) data.setArtworkUri(Uri.parse(what.artwork)) else artwork?.let { data.setArtworkData(it, MediaMetadata.PICTURE_TYPE_FRONT_COVER) }
    val metadata = data.build()
    local?.let { it.metadata = metadata; it.refresh() }
    onTv?.let { it.metadata = metadata; it.refresh() }
    if (session != null) widget()
  }

  /** Takes a picture out of a file on the phone. */
  private fun draw(what: Shown) {
    val from = if (what.artwork.isEmpty() && !what.uri.startsWith("http")) what.uri else ""
    if (from == drawn) return
    drawn = from
    artwork = null
    if (from.isEmpty()) return
    val app = context.applicationContext
    pictures.execute {
      val bytes = runCatching { still(app, Uri.parse(from)) }.getOrNull() ?: return@execute
      main.post { if (drawn == from) { artwork = bytes; update() } }
    }
  }
  private fun still(context: Context, uri: Uri): ByteArray? {
    runCatching { sceneOf(context, uri, 640) }.getOrNull()?.let { return jpeg(it) }
    // Music has no scenes, but often a cover.
    val file = MediaMetadataRetriever()
    try { file.setDataSource(context, uri); return file.embeddedPicture } finally { file.release() }
  }

  /** Reads the title and the cover out of a music file. Covers stay as files, the latest few dozen of them. */
  private fun tags(uri: Uri): Map<String, String> {
    val file = MediaMetadataRetriever()
    try {
      file.setDataSource(context, uri)
      val say = { key: Int -> file.extractMetadata(key)?.trim().orEmpty() }
      val cover = file.embeddedPicture?.let { bytes ->
        val folder = File(context.cacheDir, "lumen-covers").apply { mkdirs() }
        val name = MessageDigest.getInstance("SHA-1").digest(bytes).joinToString("") { "%02x".format(it) }
        val kept = File(folder, "$name.jpg")
        if (kept.exists()) kept.setLastModified(System.currentTimeMillis()) else {
          // Written whole or not at all.
          File(folder, "$name.part").apply { writeBytes(bytes); renameTo(kept) }
          folder.listFiles()?.sortedByDescending { it.lastModified() }?.drop(60)?.forEach { it.delete() }
        }
        Uri.fromFile(kept).toString()
      }
      return mapOf(
        "title" to say(MediaMetadataRetriever.METADATA_KEY_TITLE), "album" to say(MediaMetadataRetriever.METADATA_KEY_ALBUM), "cover" to cover.orEmpty(), "genre" to say(MediaMetadataRetriever.METADATA_KEY_GENRE).takeUnless { it.all(Char::isDigit) }.orEmpty(),
        "artist" to say(MediaMetadataRetriever.METADATA_KEY_ARTIST).ifEmpty { say(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST) }
      )
    } finally { file.release() }
  }

  // ---- saving the picture on the screen ----

  private fun snapshot(video: VideoPlayer, name: String, promise: Promise) {
    val size = video.player.videoSize
    val screen = appContext.currentActivity?.window?.decorView?.let(::picture)
    if (screen == null || size.width <= 0 || size.height <= 0) return promise.reject("ERR_SNAPSHOT", "There is no picture", null)
    // The surface holds the video in its own size, whatever size it is shown in.
    val into = Bitmap.createBitmap((size.width * size.pixelWidthHeightRatio).toInt(), size.height, Bitmap.Config.ARGB_8888)
    val keep = { frames.execute { runCatching { save(into, name) }.fold({ promise.resolve(null) }, { promise.reject("ERR_SNAPSHOT", it.message, it) }) } }
    try {
      if (screen is TextureView) { screen.getBitmap(into); keep() }
      else PixelCopy.request(screen as SurfaceView, into, { if (it == PixelCopy.SUCCESS) keep() else promise.reject("ERR_SNAPSHOT", "The picture is protected or gone ($it)", null) }, main)
    } catch (e: IllegalArgumentException) { promise.reject("ERR_SNAPSHOT", e.message, e) }
  }

  /** The largest video on the screen. */
  private fun picture(view: View): View? = when {
    !view.isShown -> null
    view is SurfaceView || view is TextureView -> view
    view is ViewGroup -> (0 until view.childCount).mapNotNull { picture(view.getChildAt(it)) }.maxByOrNull { it.width * it.height }
    else -> null
  }

  private fun save(picture: Bitmap, name: String) {
    val resolver = context.contentResolver
    val about = ContentValues().apply {
      put(MediaStore.Images.Media.DISPLAY_NAME, "$name.jpg")
      put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
      if (Build.VERSION.SDK_INT >= 29) { put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Lumen"); put(MediaStore.Images.Media.IS_PENDING, 1) }
    }
    val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, about) ?: throw IllegalStateException("The picture library did not answer")
    try {
      resolver.openOutputStream(uri)!!.use { picture.compress(Bitmap.CompressFormat.JPEG, 95, it) }
      if (Build.VERSION.SDK_INT >= 29) resolver.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) { resolver.delete(uri, null, null); throw e }
  }

  /** Opening a file takes longer than finding a picture in it, so it stays open while the timeline is dragged. */
  private fun frame(uri: String, headers: Map<String, String>, time: Double, size: Int): String? {
    val from = film?.takeIf { filmAt == uri } ?: run {
      closeFrames()
      MediaMetadataRetriever().also {
        try { if (uri.startsWith("http")) it.setDataSource(uri, headers) else it.setDataSource(context, Uri.parse(uri)) } catch (e: Exception) { it.release(); throw e }
        film = it
        filmAt = uri
      }
    }
    val at = (time * 1_000_000).toLong()
    // Whole pictures only: the ones in between have to be worked out from those, which is slow for large videos.
    val picture = (if (Build.VERSION.SDK_INT >= 27) from.getScaledFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, size, size) else from.getFrameAtTime(at)) ?: return null
    return "data:image/jpeg;base64," + Base64.encodeToString(jpeg(picture), Base64.NO_WRAP)
  }
  private fun closeFrames() { film?.release(); film = null; filmAt = "" }

  private fun jpeg(picture: Bitmap) = ByteArrayOutputStream().also { picture.compress(Bitmap.CompressFormat.JPEG, 85, it) }.toByteArray()

  private fun close() {
    session?.let { s ->
      PlaybackService.session = null
      PlaybackService.running?.let { if (it.isSessionAdded(s)) it.removeSession(s); it.stopSelf() }
      s.release()
    }
    session = null
    drawn = ""
    artwork = null
    widget()
  }

  /** Another screen took over, gave back, or says where it is. */
  private fun castChanged() {
    val player = current()
    if (player != null && session != null && session?.player !== player) { session?.player = player; update() } else onTv?.refresh()
    if (caster?.on != true) onTv = null
  }

  // ---- saving battery: nobody sees the picture of an app that is away ----

  private fun applyPicture() {
    val exo = local?.exo ?: return
    val off = !picture || (away && stay)
    val now = exo.trackSelectionParameters
    if (now.disabledTrackTypes.contains(C.TRACK_TYPE_VIDEO) != off) exo.trackSelectionParameters = now.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, off).build()
  }

  // A small window only pauses its activity; one that cannot be seen is stopped.
  private val activities = object : Application.ActivityLifecycleCallbacks {
    override fun onActivityStarted(activity: Activity) { if (activity === appContext.currentActivity || away) { away = false; applyPicture() } }
    override fun onActivityStopped(activity: Activity) { if (activity === appContext.currentActivity && !activity.isChangingConfigurations) { away = true; applyPicture() } }
    override fun onActivityCreated(activity: Activity, state: Bundle?) {}
    override fun onActivityResumed(activity: Activity) {}
    override fun onActivityPaused(activity: Activity) {}
    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) {}
    override fun onActivityDestroyed(activity: Activity) {}
  }

  // ---- turning ----

  /** After a button turned the picture, it follows the phone again once the phone is held to match. */
  private fun waitForTurn(wide: Boolean, promise: Promise) {
    asked?.resolve(false)
    tilt?.disable()
    asked = promise
    tilt = object : OrientationEventListener(context) {
      override fun onOrientationChanged(degrees: Int) {
        if (degrees == ORIENTATION_UNKNOWN) return
        val side = minOf(kotlin.math.abs(degrees - 90), kotlin.math.abs(degrees - 270)) < 25
        val up = degrees < 25 || degrees > 335
        if (if (wide) side else up) { disable(); tilt = null; asked = null; promise.resolve(true) }
      }
    }.also { it.enable() }
  }

  private fun mirror() {
    val from = appContext.currentActivity ?: return
    for (action in listOf("android.settings.CAST_SETTINGS", "com.samsung.wfd.LAUNCH_WFD_PICKER_DLG", Settings.ACTION_WIRELESS_SETTINGS)) {
      try { from.startActivity(Intent(action)); return } catch (_: Exception) { /* another phone calls it something else */ }
    }
  }
}
