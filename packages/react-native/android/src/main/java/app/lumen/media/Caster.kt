package app.lumen.media

import android.content.Context
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.webkit.MimeTypeMap
import androidx.mediarouter.media.MediaRouteSelector
import androidx.mediarouter.media.MediaRouter
import com.google.android.gms.cast.CastMediaControlIntent
import com.google.android.gms.cast.MediaError
import com.google.android.gms.cast.MediaInfo
import com.google.android.gms.cast.MediaLoadRequestData
import com.google.android.gms.cast.MediaMetadata
import com.google.android.gms.cast.MediaSeekOptions
import com.google.android.gms.cast.MediaStatus
import com.google.android.gms.cast.MediaTrack
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastOptions
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.OptionsProvider
import com.google.android.gms.cast.framework.SessionManagerListener
import com.google.android.gms.cast.framework.SessionProvider
import com.google.android.gms.cast.framework.media.CastMediaOptions
import com.google.android.gms.cast.framework.media.RemoteMediaClient
import com.google.android.gms.common.images.WebImage
import java.io.File
import java.io.FileInputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.util.concurrent.Executors

/** Google's own player on the Chromecast, so nothing has to be registered. The notification is ours. */
class CastOptionsProvider : OptionsProvider {
  override fun getCastOptions(context: Context): CastOptions = CastOptions.Builder()
    .setReceiverApplicationId(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID)
    .setCastMediaOptions(CastMediaOptions.Builder().setNotificationOptions(null).setMediaSessionEnabled(false).build())
    .setResumeSavedSession(false).setEnableReconnectionService(false).setStopReceiverApplicationWhenEndingSession(true)
    .build()

  override fun getAdditionalSessionProviders(context: Context): List<SessionProvider>? = null
}

data class Remote(val time: Double = 0.0, val duration: Double = 0.0, val paused: Boolean = true, val waiting: Boolean = true, val ended: Boolean = false, val failed: Boolean = false, /** `network` when the TV never came for the file, else `format`. */ val reason: String = "", val code: Int = 0)

/** What to call a file when the TV refused it under its own name. Receivers judge by the name, while most can read what is inside. */
internal fun namesFor(mime: String): List<String> = if (mime.startsWith("video/") && mime != "video/mp4") listOf(mime, "video/mp4") else listOf(mime)
data class CastItem(val uri: String, val type: String, val title: String, val artwork: String, val start: Double, val text: String?)

/** Finds TVs, and plays on the chosen one. Everything here happens on the main thread, except talking to DLNA devices. */
class Caster(private val context: Context, private val emit: (String, Bundle) -> Unit, private val changed: () -> Unit) {
  private val main = Handler(Looper.getMainLooper())
  private val network = Executors.newSingleThreadExecutor()
  private val searching = Executors.newSingleThreadExecutor()
  private val selector = MediaRouteSelector.Builder().addControlCategory(CastMediaControlIntent.categoryForCast(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID)).build()
  private var google: CastContext? = null
  private var renderers = linkedMapOf<String, Renderer>()
  @Volatile private var scanning = false

  /** The device in use: one of the two. */
  private var session: CastSession? = null
  private var renderer: Renderer? = null
  private var name = ""
  val on get() = session != null || renderer != null
  var remote = Remote()
    private set

  private var item: CastItem? = null
  private var playing = false
  private var begun = false
  private var server: FileServer? = null
  private var wake: PowerManager.WakeLock? = null
  private var wifi: WifiManager.WifiLock? = null
  /** Grows with every item, so that late answers about an earlier one are ignored. */
  private var turn = 0
  /** How often the present item was refused. */
  private var refused = 0
  private var error: MediaError? = null
  private val errors = object : RemoteMediaClient.Callback() { override fun onMediaError(e: MediaError) { error = e } }

  // ---- finding devices ----

  private val routes = object : MediaRouter.Callback() {
    override fun onRouteAdded(router: MediaRouter, route: MediaRouter.RouteInfo) = publish()
    override fun onRouteRemoved(router: MediaRouter, route: MediaRouter.RouteInfo) = publish()
    override fun onRouteChanged(router: MediaRouter, route: MediaRouter.RouteInfo) = publish()
  }

  /** Phones without Google's services still have DLNA. */
  private fun withGoogle(run: (CastContext) -> Unit) {
    google?.let { return run(it) }
    try {
      CastContext.getSharedInstance(context, context.mainExecutorCompat()).addOnSuccessListener {
        if (google == null) { google = it; it.sessionManager.addSessionManagerListener(sessions, CastSession::class.java) }
        run(it)
      }
    } catch (_: Exception) { /* not on this phone */ }
  }

  fun scan(want: Boolean) {
    if (want == scanning) return
    scanning = want
    if (!want) { MediaRouter.getInstance(context).removeCallback(routes); return }
    withGoogle { if (scanning) { MediaRouter.getInstance(context).addCallback(selector, routes, MediaRouter.CALLBACK_FLAG_REQUEST_DISCOVERY); publish() } }
    searching.execute {
      while (scanning) {
        val seen = linkedMapOf<String, Renderer>()
        try {
          wifiAddress()?.let { here ->
            val asked = mutableSetOf<String>()
            Dlna.search(here) { location -> if (asked.add(location)) runCatching { Dlna.describe(location) }.getOrNull()?.let { seen[it.id] = it; main.post { renderers[it.id] = it; publish() } } }
          }
        } catch (_: Exception) { /* no network */ }
        main.post { if (scanning) { renderers = seen; publish() } }
        Thread.sleep(2000)
      }
    }
  }

  private fun publish() {
    val cast = if (google == null) emptyList() else MediaRouter.getInstance(context).routes.filter { !it.isDefault && it.matchesSelector(selector) }
    val names = cast.map { it.name }.toSet()
    val all = cast.map { device("cast:${it.id}", it.name, "Chromecast") } +
      // A TV can offer both; Chromecast plays more.
      renderers.values.filter { it.name !in names }.map { device("dlna:${it.id}", it.name, it.maker.ifEmpty { "DLNA" }) }
    emit("devices", Bundle().apply { putParcelableArray("devices", all.toTypedArray()) })
  }
  private fun device(id: String, name: String, about: String) = Bundle().apply { putString("id", id); putString("name", name); putString("about", about) }

  // ---- connecting ----

  fun connect(id: String) {
    if (on) disconnect()
    if (id.startsWith("cast:")) {
      val route = MediaRouter.getInstance(context).routes.firstOrNull { it.id == id.drop(5) } ?: return
      name = route.name
      tell("connecting")
      route.select()
    } else {
      val found = renderers[id.drop(5)] ?: return
      name = found.name
      tell("connecting")
      network.execute {
        val works = runCatching { found.state() }.isSuccess
        main.post { if (works) { renderer = found; started() } else tell("off", failed = true) }
      }
    }
  }

  private val sessions = object : SessionManagerListener<CastSession> {
    override fun onSessionStarted(s: CastSession, id: String) { session = s; s.remoteMediaClient?.registerCallback(errors); s.castDevice?.friendlyName?.let { name = it }; started() }
    override fun onSessionStartFailed(s: CastSession, error: Int) = tell("off", failed = true)
    override fun onSessionEnded(s: CastSession, error: Int) { if (session != null) { session = null; ended() } }
    override fun onSessionStarting(s: CastSession) {}
    override fun onSessionEnding(s: CastSession) {}
    override fun onSessionResuming(s: CastSession, id: String) {}
    override fun onSessionResumed(s: CastSession, wasSuspended: Boolean) {}
    override fun onSessionResumeFailed(s: CastSession, error: Int) {}
    override fun onSessionSuspended(s: CastSession, reason: Int) {}
  }

  private fun started() {
    remote = Remote()
    tell("on")
    changed()
    main.removeCallbacks(tick)
    main.postDelayed(tick, 1000)
  }

  /** The TV stopped by itself, or was told to. */
  private fun ended() {
    turn++
    main.removeCallbacksAndMessages(null)
    item = null
    server?.close(); server = null
    wake?.let { if (it.isHeld) it.release() }; wake = null
    wifi?.let { if (it.isHeld) it.release() }; wifi = null
    tell("off")
    changed()
  }

  fun disconnect() {
    val old = renderer
    if (old != null) { renderer = null; network.execute { runCatching { old.stop() } }; ended() }
    // While connecting there is no session yet.
    else if (session == null) { google?.sessionManager?.endCurrentSession(true); tell("off") }
    else google?.sessionManager?.endCurrentSession(true)
  }

  private fun tell(status: String, failed: Boolean = false) =
    emit("cast", Bundle().apply { putString("status", status); putString("device", if (status == "off") null else name); putBoolean("failed", failed) })

  // ---- playing ----

  fun load(next: CastItem) {
    item = next
    begun = false
    refused = 0
    remote = Remote(time = next.start, paused = !playing)
    send(next)
  }

  fun text(vtt: String?) {
    val now = item ?: return
    if (vtt == now.text || session == null) return
    // Subtitles belong to what is loaded. A new video may be on its way, which brings its own.
    val at = turn
    main.postDelayed({ if (at == turn) item?.let { send(it.copy(text = vtt, start = remote.time).also { n -> item = n }) } }, 700)
  }

  private fun send(what: CastItem) {
    val mine = ++turn
    error = null
    network.execute {
      try {
        val (address, mime) = reachable(what)
        val text = what.text?.toByteArray()?.let { bytes -> serve().share(Shared("text/vtt; charset=utf-8", bytes.size.toLong()) { from -> bytes.inputStream().apply { skip(from) } }, "vtt") }
        main.post { if (mine == turn) session?.let { google(it, what, address, namesFor(mime), text) } }
        val tv = renderer ?: return@execute
        runCatching { tv.stop() } // some refuse a new video while one plays
        tv.load(address, mime, what.title)
        tv.play()
        if (what.start > 1) {
          // Seeking only works once it plays.
          for (i in 0 until 20) { if (mine != turn || tv.state() == "PLAYING") break; Thread.sleep(500) }
          if (mine == turn) runCatching { tv.seek(what.start) }
        }
        if (mine == turn && !playing) runCatching { tv.pause() }
        main.post { if (mine == turn) begun = true }
      } catch (e: Exception) { main.post { if (mine == turn) failed() } }
    }
  }

  private fun google(s: CastSession, what: CastItem, address: String, names: List<String>, text: String?) {
    val client = s.remoteMediaClient ?: return failed()
    val mime = names[refused.coerceAtMost(names.lastIndex)]
    tries = names.size
    val about = MediaMetadata(if (mime.startsWith("audio")) MediaMetadata.MEDIA_TYPE_MUSIC_TRACK else MediaMetadata.MEDIA_TYPE_MOVIE)
    about.putString(MediaMetadata.KEY_TITLE, what.title)
    if (what.artwork.startsWith("http")) about.addImage(WebImage(Uri.parse(what.artwork)))
    val info = MediaInfo.Builder(address).setStreamType(MediaInfo.STREAM_TYPE_BUFFERED).setContentType(mime).setMetadata(about)
    if (text != null) info.setMediaTracks(listOf(MediaTrack.Builder(1, MediaTrack.TYPE_TEXT).setSubtype(MediaTrack.SUBTYPE_SUBTITLES).setContentId(text).setContentType("text/vtt").setName("Subtitles").setLanguage("en").build()))
    val request = MediaLoadRequestData.Builder().setMediaInfo(info.build()).setAutoplay(playing).setCurrentTime((what.start * 1000).toLong())
    if (text != null) request.setActiveTrackIds(longArrayOf(1))
    val mine = turn
    client.load(request.build()).setResultCallback { if (mine == turn) { if (it.status.isSuccess) begun = true else { error = it.mediaError ?: error; failed() } } }
  }

  private var tries = 1

  /**
   * Ending the session closes the player on the TV, which then shows its home screen. So before that, the file is
   * offered under another name, and then the way that DLNA does, which hands it to the TV's own player.
   */
  private fun failed() {
    val what = item
    val here = what != null && !Regex("^https?:", RegexOption.IGNORE_CASE).containsMatchIn(what.uri)
    val code = error?.detailedErrorCode ?: 0
    // Without having seen the file, no other name for it would help.
    val unseen = here && server?.asked != true
    Log.w("Lumen", "The TV refused ${what?.type}: error $code, came for the file: ${!unseen}")
    if (what != null && session != null && !unseen) {
      refused++
      begun = false
      val now = what.copy(start = if (remote.time > 0) remote.time else what.start)
      if (refused < tries) return send(now)
      val other = renderers.values.firstOrNull { it.name == name }
      if (other != null) {
        session = null // so that its end is not taken for the end of casting
        renderer = other
        google?.sessionManager?.endCurrentSession(true)
        return main.postDelayed({ if (renderer === other && item != null) send(now) }, 1500).let {}
      }
    }
    report(remote.copy(failed = true, reason = if (!unseen) "format" else if (server != null || wifiAddress() == null) "network" else "", code = code))
  }

  fun play() {
    playing = true
    if (session != null) session?.remoteMediaClient?.play() else network.execute { runCatching { renderer?.play() } }
    remote = remote.copy(paused = false)
    changed()
  }
  fun pause() {
    playing = false
    if (session != null) session?.remoteMediaClient?.pause() else network.execute { runCatching { renderer?.pause() } }
    remote = remote.copy(paused = true)
    changed()
  }
  fun seek(time: Double) {
    remote = remote.copy(time = time)
    if (session != null) session?.remoteMediaClient?.seek(MediaSeekOptions.Builder().setPosition((time * 1000).toLong()).build())
    else network.execute { runCatching { renderer?.seek(time) } }
    changed()
  }
  fun volume(level: Double) {
    if (session != null) runCatching { session?.volume = level } else network.execute { runCatching { renderer?.volume(level) } }
  }

  private val tick = object : Runnable {
    override fun run() {
      if (!on) return
      main.postDelayed(this, 1000)
      val mine = turn
      if (item == null || !begun) return
      val client = session?.remoteMediaClient
      if (session != null) {
        val state = client?.playerState ?: return
        val over = state == MediaStatus.PLAYER_STATE_IDLE
        if (over && client.idleReason == MediaStatus.IDLE_REASON_ERROR) return failed()
        report(
          Remote(
            if (over) remote.duration else client.approximateStreamPosition / 1000.0, client.streamDuration.coerceAtLeast(0) / 1000.0,
            over || state == MediaStatus.PLAYER_STATE_PAUSED, state == MediaStatus.PLAYER_STATE_BUFFERING || state == MediaStatus.PLAYER_STATE_LOADING,
            over && client.idleReason == MediaStatus.IDLE_REASON_FINISHED
          )
        )
        return
      }
      val tv = renderer ?: return
      network.execute {
        val state = runCatching { tv.state() }.getOrNull() ?: return@execute
        val (time, length) = runCatching { tv.position() }.getOrDefault(0.0 to 0.0)
        main.post {
          if (mine != turn || renderer !== tv) return@post
          val duration = if (length > 0) length else remote.duration
          val stopped = state == "STOPPED" || state == "NO_MEDIA_PRESENT"
          if (stopped && duration > 0 && remote.time < duration - 5) { renderer = null; return@post ended() } // stopped with the TV's own remote
          report(Remote(if (stopped) duration else time, duration, stopped || state == "PAUSED_PLAYBACK", state == "TRANSITIONING", stopped))
        }
      }
    }
  }

  private fun report(now: Remote) {
    remote = now
    if (now.ended) begun = false // said once
    emit("remote", Bundle().apply {
      putDouble("time", now.time); putDouble("duration", now.duration); putBoolean("paused", now.paused)
      putBoolean("waiting", now.waiting); putBoolean("ended", now.ended); putBoolean("failed", now.failed)
      putString("reason", now.reason); putInt("code", now.code)
    })
    changed()
  }

  // ---- giving the TV an address ----

  private fun reachable(what: CastItem): Pair<String, String> {
    // From a computer at home, by way of this phone.
    Homes.shared(what.uri)?.let { file ->
      val address = serve().share(file, what.uri.substringAfterLast('.'))
      main.post { stayAwake() }
      return address to file.type
    }
    if (Regex("^https?:", RegexOption.IGNORE_CASE).containsMatchIn(what.uri)) return what.uri to when (what.type) {
      "hls" -> "application/x-mpegURL"
      "dash" -> "application/dash+xml"
      else -> typeOf(what.uri.substringBefore('?').substringAfterLast('.', ""))
    }
    val uri = Uri.parse(what.uri).let { if (it.scheme == null) Uri.fromFile(File(what.uri)) else it }
    val mime = context.contentResolver.getType(uri) ?: typeOf(uri.lastPathSegment.orEmpty().substringAfterLast('.', ""))
    // Some apps leave the length out.
    val length = context.contentResolver.openAssetFileDescriptor(uri, "r")!!.use { if (it.length >= 0) it.length else it.parcelFileDescriptor.statSize }
    if (length <= 0) throw IllegalStateException("No length")
    val address = serve().share(
      Shared(mime, length) { from ->
        val file = context.contentResolver.openAssetFileDescriptor(uri, "r")!!
        object : FileInputStream(file.fileDescriptor) { override fun close() { super.close(); file.close() } }.apply { channel.position(file.startOffset + from) }
      },
      MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) ?: "mp4"
    )
    main.post { stayAwake() }
    return address to mime
  }
  private fun typeOf(extension: String) = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension.lowercase()) ?: "video/mp4"

  @Synchronized private fun serve(): FileServer = server ?: FileServer(wifiAddress() ?: throw IllegalStateException("No Wi-Fi")).also { server = it }

  /** The phone hands out the file, also with its screen off. */
  @Suppress("DEPRECATION")
  private fun stayAwake() {
    if (!on || wake != null) return
    wake = (context.getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "lumen:cast").apply { setReferenceCounted(false); acquire(6 * 3_600_000L) }
    wifi = (context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "lumen:cast").apply { setReferenceCounted(false); acquire() }
  }

  fun release() {
    scan(false)
    if (on) disconnect()
    google?.sessionManager?.removeSessionManagerListener(sessions, CastSession::class.java)
    network.shutdown()
    searching.shutdownNow()
  }

  companion object {
    /** The address of this phone on its own network. Mobile data does not count. */
    fun wifiAddress(): InetAddress? = NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
      .filter { it.isUp && !it.isLoopback && !it.name.startsWith("rmnet") && !it.name.startsWith("tun") }
      .sortedByDescending { it.name.startsWith("wlan") || it.name.startsWith("ap") }
      .flatMap { it.inetAddresses.toList() }.firstOrNull { it is Inet4Address && it.isSiteLocalAddress }
  }
}

internal fun Context.mainExecutorCompat() = androidx.core.content.ContextCompat.getMainExecutor(this)
