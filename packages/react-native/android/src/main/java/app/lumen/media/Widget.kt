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
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import androidx.media3.common.Player
import app.lumen.volume.R
import java.io.File
import java.util.concurrent.Executors

/** What the widget says. `key` is '' for what nobody else should see. */
data class Track(val key: String, val title: String, val artist: String, val playing: Boolean, val next: Boolean, val previous: Boolean, /** Null when there are no hearts. */ val liked: Boolean?)

/** The arrangements, by the size in dp from which they fit. `buttons` is how many stand beside play: next, then the heart, then previous. */
enum class Arrangement(val width: Int, val height: Int, val buttons: Int) {
  STRIP(100, 40, 0), ROW(220, 40, 1), WIDE(290, 40, 2), LONG(340, 40, 3),
  SQUARE(100, 110, 0), SMALL(230, 110, 1), CARD(275, 110, 2), FULL(320, 110, 3);
  val line get() = height < 110
}
fun shapeOf(width: Int, height: Int) = Arrangement.entries.lastOrNull { width >= it.width && height >= it.height } ?: Arrangement.STRIP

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
    val player = PlaybackService.session?.player
    if (player == null) {
      // The system ended the app without a word.
      track = null
      draw(context)
      runCatching { context.startActivity(opening(context, if (what == "play") store(context).getString("key", "") else "")) }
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
    /** Next, previous and like are for the app to do. */
    var command: ((String) -> Unit)? = null
    /** A widget was put on the home screen while something plays. */
    var wanted: (() -> Unit)? = null

    fun going(player: Player) = player.playWhenReady && player.playbackState != Player.STATE_ENDED && player.playbackState != Player.STATE_IDLE

    private fun store(context: Context): SharedPreferences = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
    private fun file(context: Context) = File(context.filesDir, "lumen-widget.png")
    private fun ids(context: Context) = AppWidgetManager.getInstance(context)?.getAppWidgetIds(ComponentName(context, LumenWidget::class.java)) ?: IntArray(0)
    /** Whether one is on the home screen. */
    fun used(context: Context) = runCatching { ids(context).isNotEmpty() }.getOrDefault(false)

    fun show(context: Context, now: Track?) {
      if (now == track) return
      val was = track
      track = now
      if (now != null && (was?.key != now.key || was.title != now.title || was.artist != now.artist)) store(context).edit().apply {
        if (now.key.isEmpty()) { remove("key"); remove("title"); remove("artist") } else { putString("key", now.key); putString("title", now.title); putString("artist", now.artist) }
      }.apply()
      if (now?.key == "") cover(context, null)
      draw(context)
    }

    /** The picture that belongs to what plays. */
    fun cover(context: Context, picture: Bitmap?) {
      val app = context.applicationContext
      work.execute {
        runCatching {
          if (picture == null) file(app).delete()
          else File(app.filesDir, "lumen-widget.part").apply { outputStream().use { rounded(picture, 320).compress(Bitmap.CompressFormat.PNG, 100, it) }; renameTo(file(app)) }
        }
        draw(app)
      }
    }

    /** Forgets what is not in the history, and offers its latest instead: `title` and `artist` are those of the first key. */
    fun keep(context: Context, keys: List<String>, title: String, artist: String) {
      val key = store(context).getString("key", "").orEmpty()
      if (track != null || (if (key.isEmpty()) keys.isEmpty() else key in keys)) return
      store(context).edit().apply {
        if (keys.isEmpty()) { remove("key"); remove("title"); remove("artist") } else { putString("key", keys[0]); putString("title", title); putString("artist", artist) }
      }.apply()
      cover(context, null)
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

    private fun draw(context: Context) {
      val app = context.applicationContext
      work.execute {
        runCatching {
          val manager = AppWidgetManager.getInstance(app)
          val ids = ids(app)
          if (ids.isEmpty()) return@runCatching
          val picture = file(app).takeIf { it.exists() }?.let { BitmapFactory.decodeFile(it.path) }
          val now = track
          for (id in ids) {
            val views = if (Build.VERSION.SDK_INT >= 31) RemoteViews(
              Arrangement.entries.associate { SizeF(it.width.toFloat(), it.height.toFloat()) to view(app, it, now, picture) }
            ) else {
              val size = manager.getAppWidgetOptions(id)
              view(app, shapeOf(size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), size.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)), now, picture)
            }
            manager.updateAppWidget(id, views)
          }
        }
      }
    }

    private fun view(context: Context, shape: Arrangement, now: Track?, picture: Bitmap?): RemoteViews {
      val store = store(context)
      val colour = { name: String -> Color.parseColor(store.getString(name, null) ?: colours[name]) }
      val views = RemoteViews(context.packageName, when { shape == Arrangement.SQUARE -> R.layout.lumen_widget_square; shape.line -> R.layout.lumen_widget_row; else -> R.layout.lumen_widget_card })
      val tint = { id: Int, name: String -> views.setInt(id, "setColorFilter", colour(name)) }
      tint(R.id.lumen_back, "panel")

      val key = now?.key ?: store.getString("key", "").orEmpty()
      val title = now?.title ?: store.getString("title", "").orEmpty()
      val artist = if (now == null && title.isEmpty()) context.getString(R.string.lumen_widget_nothing) else now?.artist ?: store.getString("artist", "").orEmpty()
      views.setTextViewText(R.id.lumen_title, title.ifEmpty { context.applicationInfo.loadLabel(context.packageManager) })
      views.setTextColor(R.id.lumen_title, colour("ink"))
      if (shape != Arrangement.SQUARE) {
        views.setTextViewText(R.id.lumen_artist, artist)
        views.setTextColor(R.id.lumen_artist, colour("dim"))
        views.setViewVisibility(R.id.lumen_artist, if (artist.isEmpty()) View.GONE else View.VISIBLE)
      }

      if (shape.line) views.setViewVisibility(R.id.lumen_picture, if (shape == Arrangement.STRIP) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.lumen_cover, if (picture == null) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.lumen_blank, if (picture == null) View.VISIBLE else View.GONE)
      if (picture != null) views.setImageViewBitmap(R.id.lumen_cover, picture)
      tint(R.id.lumen_blank_back, "raised")
      tint(R.id.lumen_blank_sign, "accent")

      val button = { id: Int, what: String, shown: Boolean ->
        views.setViewVisibility(id, if (shown) View.VISIBLE else View.GONE)
        if (shown) views.setOnClickPendingIntent(id, PendingIntent.getBroadcast(context, 0, Intent(ACTION + what).setClass(context, LumenWidget::class.java).addFlags(Intent.FLAG_RECEIVER_FOREGROUND), FLAGS))
      }
      val playing = now?.playing == true
      tint(R.id.lumen_play_back, "accent")
      tint(R.id.lumen_play_sign, "onAccent")
      views.setImageViewResource(R.id.lumen_play_sign, if (playing) R.drawable.lumen_pause else R.drawable.lumen_play)
      views.setContentDescription(R.id.lumen_play, context.getString(if (playing) R.string.lumen_widget_pause else R.string.lumen_widget_play))
      if (now != null) button(R.id.lumen_play, "play", true)
      else views.setOnClickPendingIntent(R.id.lumen_play, PendingIntent.getActivity(context, 1, opening(context, key), FLAGS))
      if (shape != Arrangement.SQUARE) {
        button(R.id.lumen_previous, "previous", now?.previous == true && shape.buttons >= if (now.liked == null) 2 else 3)
        button(R.id.lumen_next, "next", now?.next == true && shape.buttons >= 1)
        button(R.id.lumen_heart, "like", now?.liked != null && shape.buttons >= 2)
        tint(R.id.lumen_previous, "ink")
        tint(R.id.lumen_next, "ink")
        tint(R.id.lumen_heart, if (now?.liked == true) "accent" else "dim")
        views.setImageViewResource(R.id.lumen_heart, if (now?.liked == true) R.drawable.lumen_heart else R.drawable.lumen_heart_empty)
        views.setContentDescription(R.id.lumen_heart, context.getString(if (now?.liked == true) R.string.lumen_widget_unlike else R.string.lumen_widget_like))
      }
      views.setOnClickPendingIntent(R.id.lumen_widget, PendingIntent.getActivity(context, 2, opening(context, null), FLAGS))
      return views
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
