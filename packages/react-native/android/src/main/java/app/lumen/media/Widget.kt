package app.lumen.media

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.format.DateFormat
import android.util.LruCache
import android.util.Size
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import androidx.media3.common.Player
import app.lumen.volume.R
import java.io.File
import java.util.Date
import java.util.concurrent.Executors
import org.json.JSONArray

/** What the widget says. `key` is '' for what nobody else should see. */
data class Track(val key: String, val title: String, val artist: String, val playing: Boolean, val next: Boolean, val previous: Boolean, /** Null when there are no hearts. */ val liked: Boolean?, /** Its address, when it is a song of this phone. */ val song: String = "", /** When the sleep timer stops it, in milliseconds since 1970. 0 when it does not, -1 after this song, null when there is no such timer. */ val sleepAt: Long? = null)
/** A song that was heard lately. `at` is where it stopped, in milliseconds. */
data class Heard(val key: String, val uri: String, val title: String, val artist: String, val at: Long)

/** The songs that the app keeps for the widget. */
fun heardFrom(json: String): List<Heard> = runCatching {
  val all = JSONArray(json)
  (0 until all.length()).map { all.getJSONObject(it) }.map { Heard(it.getString("key"), it.getString("uri"), it.optString("title"), it.optString("artist"), it.optLong("at")) }.filter { it.uri.startsWith("content://media/") }
}.getOrDefault(emptyList())

/** The arrangements, by the size in dp from which they fit. `buttons` is how many stand beside play: next, then the heart, then previous, then the sleep timer. */
enum class Arrangement(val width: Int, val height: Int, val buttons: Int) {
  STRIP(100, 40, 0), ROW(220, 40, 1), WIDE(290, 40, 2), LONG(340, 40, 3),
  SQUARE(100, 110, 0), SMALL(230, 110, 1), CARD(275, 110, 2), FULL(320, 110, 3), BROAD(370, 110, 4),
  /** With the last songs below. */
  TALL(275, 190, 4), GRAND(370, 236, 4);
  val line get() = height < 110
  val songs get() = height >= 190
  /** The buttons have a line of their own. */
  val deep get() = this == TALL
}
fun shapeOf(width: Int, height: Int) = Arrangement.entries.lastOrNull { width >= it.width && height >= it.height } ?: Arrangement.STRIP

/** The colour of many dots together. Strong colours count for more than greys. */
fun moodOf(dots: IntArray): Int {
  var r = 0.0; var g = 0.0; var b = 0.0; var all = 0.0
  for (c in dots) {
    val x = c shr 16 and 255; val y = c shr 8 and 255; val z = c and 255
    val weight = 8.0 + maxOf(x, y, z) - minOf(x, y, z)
    r += x * weight; g += y * weight; b += z * weight; all += weight
  }
  return if (all == 0.0) 0 else (255 shl 24) or ((r / all).toInt() shl 16) or ((g / all).toInt() shl 8) or (b / all).toInt()
}
/** That colour as light or dark as the ground needs, so that the words on it stay easy to read. */
fun washOf(mood: Int, ground: Int): Int {
  val rgb = doubleArrayOf((mood shr 16 and 255).toDouble(), (mood shr 8 and 255).toDouble(), (mood and 255).toDouble())
  val light = { a: Double, b: Double, c: Double -> 0.299 * a + 0.587 * b + 0.114 * c }
  val dark = light((ground shr 16 and 255).toDouble(), (ground shr 8 and 255).toDouble(), (ground and 255).toDouble()) < 128
  val now = light(rgb[0], rgb[1], rgb[2])
  val wanted = if (dark) minOf(now, 95.0).coerceAtLeast(60.0) else maxOf(now, 190.0)
  val made = rgb.map { v -> (if (wanted <= now) v * wanted / now else v + (255 - v) * (wanted - now) / (255 - now)).toInt().coerceIn(0, 255) }
  return (255 shl 24) or (made[0] shl 16) or (made[1] shl 8) or made[2]
}

const val RESUME = "app.lumen.resume"
private const val STORE = "lumen-widget"
private val colours = mapOf("panel" to "#17181c", "raised" to "#24262d", "ink" to "#f3f1ec", "dim" to "#a5a29b", "accent" to "#ffb23e", "onAccent" to "#1d1203")

/**
 * What plays, on the home screen. An app that wants it declares this receiver in its manifest, see plugins/widget.js of the
 * Lumen app. It is drawn when something changes and costs nothing in between.
 */
class LumenWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) { wanted?.invoke(); draw(context) }
  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = draw(context)

  override fun onReceive(context: Context, intent: Intent) {
    val what = intent.action?.takeIf { it.startsWith(ACTION) }?.removePrefix(ACTION) ?: return super.onReceive(context, intent)
    if (what == "shuffle") return CarService.begin(context, CarLibrary.SONGS, 0, true)
    if (what.startsWith(SONG)) {
      val song = heard(context).firstOrNull { it.uri == what.removePrefix(SONG) } ?: return
      // The app has a list and a screen of its own to keep right.
      if (PlaybackService.session != null && asked != null) asked?.invoke(song.key) else CarService.begin(context, CarLibrary.id(CarLibrary.SONGS, CarSong(song.uri, song.title)), song.at, false)
      return
    }
    if (track != null && track === alone && CarService.press(what)) return
    val player = PlaybackService.session?.player
    if (player == null) {
      // The system ended the app without a word.
      own = null
      settle(context)
      val last = last(context)
      if (what == "play" && last != null && CarService.offered(context)) CarService.begin(context, CarLibrary.id(CarLibrary.SONGS, CarSong(last.uri, last.title)), last.at, false)
      else open(context, if (what == "play") store(context).getString("key", "") else "")
      return
    }
    if (what != "play") { command?.invoke(what); return }
    if (going(player)) player.pause() else { if (player.playbackState == Player.STATE_ENDED) player.seekTo(0); player.play() }
  }

  companion object {
    private const val ACTION = "app.lumen.widget."
    private val work = Executors.newSingleThreadExecutor()
    /** What plays now. Null when nothing does: then the last one is offered again. */
    @Volatile private var track: Track? = null
    /** The same, by who plays it: the app, or the service that plays without it. */
    private var own: Track? = null
    private var alone: Track? = null
    private const val SONG = "song."
    private val covers = LruCache<String, Bitmap>(12)
    /** One of the last songs was pressed while the app plays. Gets its key. */
    var asked: ((String) -> Unit)? = null
    /** Next, previous, like and sleep are for the app to do. */
    var command: ((String) -> Unit)? = null
    /** A widget was put on the home screen while something plays. */
    var wanted: (() -> Unit)? = null

    fun going(player: Player) = player.playWhenReady && player.playbackState != Player.STATE_ENDED && player.playbackState != Player.STATE_IDLE

    private fun store(context: Context): SharedPreferences = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
    private fun file(context: Context) = File(context.filesDir, "lumen-widget.png")
    private fun ids(context: Context) = AppWidgetManager.getInstance(context)?.getAppWidgetIds(ComponentName(context, LumenWidget::class.java)) ?: IntArray(0)
    /** Whether one is on the home screen. */
    fun used(context: Context) = runCatching { ids(context).isNotEmpty() }.getOrDefault(false)

    /** What the app plays. */
    fun show(context: Context, now: Track?) { own = now; settle(context) }
    /** What plays without the app. */
    fun showAlone(context: Context, now: Track?) {
      val new = now != null && now.song != alone?.song
      alone = now
      settle(context)
      if (!new || track !== alone || now!!.key.isEmpty()) return
      val app = context.applicationContext
      work.execute { val picture = coverOf(app, now.song); if (alone?.song == now.song) cover(app, picture) }
    }
    /** Where a song stopped that played without the app. */
    fun stopped(context: Context, song: String, at: Long) = store(context).edit().putString("stopped", song).putLong("at", at).apply()

    private fun heard(context: Context) = heardFrom(store(context).getString("heard", "").orEmpty())
    /** What play goes on with when nothing is open, if that is a song of the phone. */
    private fun last(context: Context): Heard? {
      val store = store(context)
      val key = store.getString("key", "").orEmpty()
      val uri = store.getString("song", "").orEmpty()
      if (key.isEmpty() || uri.isEmpty()) return null
      val at = if (store.getString("stopped", "") == uri) store.getLong("at", 0) else heard(context).firstOrNull { it.uri == uri }?.at ?: 0
      return Heard(key, uri, store.getString("title", "").orEmpty(), store.getString("artist", "").orEmpty(), at)
    }
    fun open(context: Context, key: String?) { runCatching { context.startActivity(opening(context, key)) } }

    private fun settle(context: Context) {
      val now = if (alone != null && (own == null || (alone!!.playing && !own!!.playing))) alone else own
      if (now == track) { track = now; return }
      val was = track
      track = now
      if (now != null && (was?.key != now.key || was.title != now.title || was.artist != now.artist)) store(context).edit().apply {
        if (now.key.isEmpty()) { remove("key"); remove("title"); remove("artist") } else { putString("key", now.key); putString("title", now.title); putString("artist", now.artist) }
        putString("song", if (now.key.isEmpty()) "" else now.song)
      }.apply()
      if (now?.key == "") cover(context, null)
      draw(context)
    }

    /** The picture that belongs to what plays. */
    fun cover(context: Context, picture: Bitmap?) {
      val app = context.applicationContext
      work.execute {
        runCatching {
          store(app).edit().apply { if (picture == null) remove("mood") else putInt("mood", moodOf(picture)) }.apply()
          if (picture == null) file(app).delete()
          else File(app.filesDir, "lumen-widget.part").apply { outputStream().use { rounded(picture, 320).compress(Bitmap.CompressFormat.PNG, 100, it) }; renameTo(file(app)) }
        }
        draw(app)
      }
    }

    /** Forgets what is not in the history, and offers its latest instead: `title` and `artist` are those of the first key. */
    fun keep(context: Context, keys: List<String>, title: String, artist: String, songs: String) {
      val before = store(context)
      if (before.getString("heard", "") != songs) {
        before.edit().putString("heard", songs).apply()
        draw(context)
      }
      val key = store(context).getString("key", "").orEmpty()
      if (track != null || (if (key.isEmpty()) keys.isEmpty() else key in keys)) return
      store(context).edit().apply {
        if (keys.isEmpty()) { remove("key"); remove("title"); remove("artist") } else { putString("key", keys[0]); putString("title", title); putString("artist", artist) }
        putString("song", heardFrom(songs).firstOrNull { it.key == keys.firstOrNull() }?.uri.orEmpty())
      }.apply()
      cover(context, null)
      val app = context.applicationContext
      last(app)?.let { last -> work.execute { coverOf(app, last.uri)?.let { if (track == null) cover(app, it) } } }
    }

    fun paint(context: Context, look: Map<String, String>) {
      val store = store(context)
      val new = look.filter { (name, colour) -> name in colours && runCatching { Color.parseColor(colour) }.isSuccess && store.getString(name, null) != colour }
      if (new.isEmpty()) return
      store.edit().apply { new.forEach { (name, colour) -> putString(name, colour) } }.apply()
      draw(context)
    }

    /** Whether this app has a widget and the home screen takes one from it. */
    fun offered(context: Context) = Build.VERSION.SDK_INT >= 26 && runCatching {
      val manager = AppWidgetManager.getInstance(context)
      manager.isRequestPinAppWidgetSupported && manager.installedProviders.any { it.provider == ComponentName(context, LumenWidget::class.java) }
    }.getOrDefault(false)
    fun offer(context: Context) = Build.VERSION.SDK_INT >= 26 && AppWidgetManager.getInstance(context).requestPinAppWidget(ComponentName(context, LumenWidget::class.java), null, null)

    /** Opens the app. With a key, it goes on playing that. */
    private fun opening(context: Context, key: String?): Intent {
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent()
      // The icon of the app can change, and its entry with it. What is behind stays.
      launch.component?.let { entry ->
        runCatching { context.packageManager.getActivityInfo(entry, 0).targetActivity }.getOrNull()?.let { launch.component = ComponentName(context, it) }
      }
      return launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).apply { if (!key.isNullOrEmpty()) putExtra(RESUME, key) }
    }
    private const val FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

    /** Android asks for this too, but not when the app was stopped at that moment. */
    fun refresh(context: Context) = draw(context)
    private fun draw(context: Context) {
      val app = context.applicationContext
      work.execute {
        runCatching {
          val manager = AppWidgetManager.getInstance(app)
          val ids = ids(app)
          if (ids.isEmpty()) return@runCatching
          val picture = file(app).takeIf { it.exists() }?.let { BitmapFactory.decodeFile(it.path) }
          val now = track
          val alone = now == null && CarService.offered(app)
          val songs = if (CarService.offered(app)) heard(app).filter { it.key != (now?.key ?: store(app).getString("key", "")) }.take(4).map { it to coverOf(app, it.uri) } else emptyList()
          for (id in ids) {
            val views = if (Build.VERSION.SDK_INT >= 31) RemoteViews(
              Arrangement.entries.associate { SizeF(it.width.toFloat(), it.height.toFloat()) to view(app, it, now, picture, alone, songs) }
            ) else {
              val size = manager.getAppWidgetOptions(id)
              view(app, shapeOf(size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), size.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)), now, picture, alone, songs)
            }
            manager.updateAppWidget(id, views)
          }
        }
      }
    }

    private fun view(context: Context, shape: Arrangement, now: Track?, picture: Bitmap?, alone: Boolean, songs: List<Pair<Heard, Bitmap?>>): RemoteViews {
      val store = store(context)
      val colour = { name: String -> Color.parseColor(store.getString(name, null) ?: colours[name]) }
      val views = RemoteViews(context.packageName, when { shape == Arrangement.SQUARE -> R.layout.lumen_widget_square; shape.line -> R.layout.lumen_widget_row; shape.deep -> R.layout.lumen_widget_deep; shape.songs -> R.layout.lumen_widget_tall; else -> R.layout.lumen_widget_card })
      val tint = { id: Int, name: String -> views.setInt(id, "setColorFilter", colour(name)) }
      tint(R.id.lumen_back, "panel")
      val mood = store.getInt("mood", 0)
      views.setViewVisibility(R.id.lumen_wash, View.VISIBLE)
      views.setInt(R.id.lumen_wash, "setColorFilter", washOf(if (mood == 0 || picture == null) colour("accent") else mood, colour("panel")))

      val key = now?.key ?: store.getString("key", "").orEmpty()
      val title = now?.title ?: store.getString("title", "").orEmpty()
      val artist = if (now == null && title.isEmpty()) context.getString(R.string.lumen_widget_nothing) else now?.artist ?: store.getString("artist", "").orEmpty()
      views.setTextViewText(R.id.lumen_title, title.ifEmpty { context.applicationInfo.loadLabel(context.packageManager) })
      views.setTextColor(R.id.lumen_title, colour("ink"))
      if (shape != Arrangement.SQUARE) {
        // When it stops, rather than how long is left: that would have to be drawn again every minute.
        val sleeps = now?.sleepAt?.takeIf { it != 0L }?.let { if (it < 0) context.getString(R.string.lumen_widget_sleeps_end) else context.getString(R.string.lumen_widget_sleeps, DateFormat.getTimeFormat(context).format(Date(it))) }
        val about = listOfNotNull(sleeps, artist.ifEmpty { null }).joinToString(" · ")
        views.setTextViewText(R.id.lumen_artist, about)
        views.setTextColor(R.id.lumen_artist, colour("dim"))
        views.setViewVisibility(R.id.lumen_artist, if (about.isEmpty()) View.GONE else View.VISIBLE)
      }

      if (shape.line) views.setViewVisibility(R.id.lumen_picture, if (shape == Arrangement.STRIP) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.lumen_cover, if (picture == null) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.lumen_blank, if (picture == null) View.VISIBLE else View.GONE)
      if (picture != null) views.setImageViewBitmap(R.id.lumen_cover, picture)
      tint(R.id.lumen_blank_back, "raised")
      tint(R.id.lumen_blank_sign, "accent")
      views.setImageViewResource(R.id.lumen_blank_sign, if ((now?.song ?: store.getString("song", "")).isNullOrEmpty()) R.drawable.lumen_play else R.drawable.lumen_note)

      val button = { id: Int, what: String, shown: Boolean ->
        views.setViewVisibility(id, if (shown) View.VISIBLE else View.GONE)
        if (shown) views.setOnClickPendingIntent(id, PendingIntent.getBroadcast(context, 0, Intent(ACTION + what).setClass(context, LumenWidget::class.java).addFlags(Intent.FLAG_RECEIVER_FOREGROUND), FLAGS))
      }
      val playing = now?.playing == true
      tint(R.id.lumen_play_back, "accent")
      tint(R.id.lumen_play_sign, "onAccent")
      views.setImageViewResource(R.id.lumen_play_sign, if (playing) R.drawable.lumen_pause else R.drawable.lumen_play)
      views.setContentDescription(R.id.lumen_play, context.getString(if (playing) R.string.lumen_widget_pause else R.string.lumen_widget_play))
      if (now != null || (alone && last(context) != null)) button(R.id.lumen_play, "play", true)
      // Nothing was played yet: any song will do.
      else if (alone && key.isEmpty()) button(R.id.lumen_play, "shuffle", true)
      else views.setOnClickPendingIntent(R.id.lumen_play, PendingIntent.getActivity(context, 1, opening(context, key), FLAGS))
      if (shape != Arrangement.SQUARE) {
        button(R.id.lumen_previous, "previous", now?.previous == true && shape.buttons >= if (now.liked == null) 2 else 3)
        button(R.id.lumen_next, "next", now?.next == true && shape.buttons >= 1)
        button(R.id.lumen_shuffle, "shuffle", alone && shape.buttons >= 1)
        tint(R.id.lumen_shuffle, "ink")
        button(R.id.lumen_heart, "like", now?.liked != null && shape.buttons >= 2)
        if (shape.buttons >= 4) {
          button(R.id.lumen_sleep, "sleep", now?.sleepAt != null)
          tint(R.id.lumen_sleep, if ((now?.sleepAt ?: 0L) != 0L) "accent" else "dim")
        }
        tint(R.id.lumen_previous, "ink")
        tint(R.id.lumen_next, "ink")
        tint(R.id.lumen_heart, if (now?.liked == true) "accent" else "dim")
        views.setImageViewResource(R.id.lumen_heart, if (now?.liked == true) R.drawable.lumen_heart else R.drawable.lumen_heart_empty)
        views.setContentDescription(R.id.lumen_heart, context.getString(if (now?.liked == true) R.string.lumen_widget_unlike else R.string.lumen_widget_like))
      }
      if (shape.songs) {
        views.setViewVisibility(R.id.lumen_songs, if (songs.isEmpty()) View.GONE else View.VISIBLE)
        TILES.forEachIndexed { i, (tile, cover, sign) ->
          val (song, art) = songs.getOrNull(i) ?: return@forEachIndexed views.setViewVisibility(tile, View.INVISIBLE)
          button(tile, SONG + song.uri, true)
          views.setContentDescription(tile, context.getString(R.string.lumen_widget_play_song, song.title))
          if (art != null) { views.setImageViewBitmap(cover, art); views.setInt(cover, "setColorFilter", 0) }
          else { views.setImageViewResource(cover, R.drawable.lumen_widget_tile); tint(cover, "raised") }
          views.setViewVisibility(sign, if (art == null) View.VISIBLE else View.GONE)
          tint(sign, "accent")
        }
      }
      views.setOnClickPendingIntent(R.id.lumen_widget, PendingIntent.getActivity(context, 2, opening(context, null), FLAGS))
      return views
    }

    private val TILES = listOf(
      Triple(R.id.lumen_song_1, R.id.lumen_song_1_cover, R.id.lumen_song_1_sign), Triple(R.id.lumen_song_2, R.id.lumen_song_2_cover, R.id.lumen_song_2_sign),
      Triple(R.id.lumen_song_3, R.id.lumen_song_3_cover, R.id.lumen_song_3_sign), Triple(R.id.lumen_song_4, R.id.lumen_song_4_cover, R.id.lumen_song_4_sign)
    )
    private val none = Bitmap.createBitmap(1, 1, Bitmap.Config.ALPHA_8)
    /** The cover of a song of the phone, small. Reads files, so not for the main thread. */
    private fun coverOf(context: Context, uri: String): Bitmap? {
      val kept = covers.get(uri) ?: (pictureOf(context, Uri.parse(uri))?.let { rounded(it, 200) } ?: none).also { covers.put(uri, it) }
      return kept.takeIf { it !== none }
    }

    private fun pictureOf(context: Context, uri: Uri): Bitmap? = runCatching {
      val file = MediaMetadataRetriever()
      val bytes = try { file.setDataSource(context, uri); file.embeddedPicture } finally { file.release() } ?: return@runCatching null
      val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
      size.inJustDecodeBounds = false
      size.inSampleSize = maxOf(1, minOf(size.outWidth, size.outHeight) / 320)
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
    }.getOrNull() ?: if (Build.VERSION.SDK_INT >= 29) runCatching { context.contentResolver.loadThumbnail(uri, Size(320, 320), null) }.getOrNull() else null

    /** The colour that a picture leaves behind: its strong colours count for more than its greys. */
    private fun moodOf(picture: Bitmap): Int {
      val small = Bitmap.createScaledBitmap(if (Build.VERSION.SDK_INT >= 26 && picture.config == Bitmap.Config.HARDWARE) picture.copy(Bitmap.Config.ARGB_8888, false) else picture, 16, 16, true)
      val dots = IntArray(256).also { small.getPixels(it, 0, 16, 0, 0, 16, 16) }
      return moodOf(dots)
    }

    /** The middle of a picture, as a square with round corners. */
    private fun rounded(picture: Bitmap, most: Int): Bitmap {
      val from = if (Build.VERSION.SDK_INT >= 26 && picture.config == Bitmap.Config.HARDWARE) picture.copy(Bitmap.Config.ARGB_8888, false) else picture
      val side = minOf(from.width, from.height)
      val size = minOf(side, most)
      val scale = size.toFloat() / side
      val made = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
      paint.shader = BitmapShader(from, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
        setLocalMatrix(Matrix().apply { setTranslate(-(from.width - side) / 2f, -(from.height - side) / 2f); postScale(scale, scale) })
      }
      Canvas(made).drawRoundRect(0f, 0f, size.toFloat(), size.toFloat(), size * 0.16f, size * 0.16f, paint)
      return made
    }
  }
}
