package app.lumen.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Point
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.os.Process
import android.provider.DocumentsContract
import android.util.Size
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingDeque
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import kotlin.math.sqrt

/** Runs the latest first: that is the one the viewer is looking at. */
private class Latest : LinkedBlockingDeque<Runnable>() {
  override fun offer(e: Runnable): Boolean = offerFirst(e)
}

/** Small pictures of videos, for lists. Two at a time, because each needs a decoder and memory for a whole frame. */
class Thumbs(private val context: Context) {
  private val pool = ThreadPoolExecutor(2, 2, 10, TimeUnit.SECONDS, Latest()) { job ->
    // Scrolling goes first.
    Thread({ Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND); job.run() }, "lumen-thumbs")
  }.apply { allowCoreThreadTimeOut(true) }
  private val asked = ConcurrentHashMap<String, CancellationSignal>()
  private val folder = File(context.cacheDir, "lumen-scenes")
  // Pictures of an earlier version, taken from the very start.
  init { pool.execute { File(context.cacheDir, "lumen-thumbs").deleteRecursively() } }

  /** Answers with the address of the picture, '' when the video has none, or null when it was dropped. */
  fun ask(uri: String, answer: (String?) -> Unit) {
    val signal = CancellationSignal()
    asked.put(uri, signal)?.cancel()
    pool.execute {
      val result = if (signal.isCanceled) null else try { find(uri, signal) } catch (_: Throwable) { "" } // a file too large for the memory left, too
      asked.remove(uri, signal)
      answer(if (signal.isCanceled && result.isNullOrEmpty()) null else result)
    }
  }
  /**
   * A cover for the screen of music: made out of a moment of a video, or out of a picture that is no square or has black
   * bars. Answers '' when the picture is good as it is or there is none.
   */
  fun artwork(address: String, answer: (String) -> Unit) = pool.execute { answer(try { artworkOf(address) } catch (_: Throwable) { "" }) }

  private fun artworkOf(address: String): String {
    val uri = Uri.parse(address)
    val file = File(folder, "${nameOf(address)}.art.jpg")
    if (file.length() == 0L) {
      val small = uri.scheme == "file" && uri.path.orEmpty().startsWith(context.cacheDir.path)
      val picture = (if (small) BitmapFactory.decodeFile(uri.path) else sceneOf(context, uri, 1080)) ?: return ""
      val dots = IntArray(picture.width * picture.height)
      picture.getPixels(dots, 0, picture.width, 0, 0, picture.width, picture.height)
      val whole = Artwork(dots, picture.width, picture.height)
      picture.recycle()
      val inside = whole.withoutBars()
      // A square is a cover that somebody made. Those stay the way they were meant.
      if (small && inside === whole && maxOf(whole.width, whole.height) <= minOf(whole.width, whole.height) * 1.2) return ""
      val done = inside.square().lively()
      folder.mkdirs()
      val part = File(folder, "${file.name}.part")
      val art = Bitmap.createBitmap(done.dots, done.width, done.height, Bitmap.Config.ARGB_8888)
      part.outputStream().use { art.compress(Bitmap.CompressFormat.JPEG, 88, it) }
      art.recycle()
      if (!part.renameTo(file)) return ""
    }
    return Uri.fromFile(file).toString()
  }

  fun drop(uri: String) { asked.remove(uri)?.cancel() }
  fun close() { asked.values.forEach { it.cancel() }; asked.clear(); pool.shutdown() }

  private fun nameOf(address: String) = MessageDigest.getInstance("SHA-1").digest(address.toByteArray()).joinToString("") { "%02x".format(it) }

  private fun find(address: String, signal: CancellationSignal): String {
    val name = nameOf(address)
    val file = File(folder, "$name.jpg")
    if (file.length() == 0L) {
      val picture = make(Uri.parse(address), signal) ?: return ""
      folder.mkdirs()
      // Written beside it first, so that a half-written picture is never shown.
      val part = File(folder, "$name.part")
      part.outputStream().use { picture.compress(Bitmap.CompressFormat.JPEG, 80, it) }
      picture.recycle()
      if (!part.renameTo(file)) return ""
    }
    return Uri.fromFile(file).toString()
  }

  private fun make(uri: Uri, signal: CancellationSignal): Bitmap? {
    // A file in the cloud would have to be downloaded, so whoever keeps it is asked for a picture first.
    val document = DocumentsContract.isDocumentUri(context, uri)
    if (document && uri.authority?.startsWith("com.android.") != true) theirs(uri, signal)?.let { return it }
    if (signal.isCanceled) return null
    if (context.contentResolver.getType(uri)?.startsWith("audio/") == true) coverOf(uri)?.let { return it }
    else runCatching { sceneOf(context, uri, SIZE) { signal.isCanceled } }.getOrNull()?.let { return it }
    if (signal.isCanceled) return null
    // Android can have a picture where this app finds none, such as the cover of a recording.
    if (Build.VERSION.SDK_INT >= 29 && uri.authority == "media") return context.contentResolver.loadThumbnail(uri, Size(SIZE, SIZE), signal)
    return if (document) theirs(uri, signal) else null
  }
  /** The picture inside a song. */
  private fun coverOf(uri: Uri): Bitmap? {
    val song = MediaMetadataRetriever()
    try {
      song.setDataSource(context, uri)
      val bytes = song.embeddedPicture ?: return null
      val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
      size.inJustDecodeBounds = false
      size.inSampleSize = maxOf(1, minOf(size.outWidth, size.outHeight) / SIZE)
      return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
    } catch (_: Exception) { return null } finally { song.release() }
  }
  private fun theirs(uri: Uri, signal: CancellationSignal) =
    runCatching { DocumentsContract.getDocumentThumbnail(context.contentResolver, uri, Point(SIZE, SIZE), signal) }.getOrNull()

  private companion object { const val SIZE = 384 }
}

/** Where to look for a scene, as parts of the length. Past the opening, which episodes share, and well before the end. */
private val places = listOf(0.2, 0.35, 0.5, 0.1)

/** A picture from inside a video that shows something: a black or empty one is passed over for the next place. */
internal fun sceneOf(context: Context, uri: Uri, size: Int, stopped: () -> Boolean = { false }): Bitmap? {
  val film = MediaMetadataRetriever()
  try {
    film.setDataSource(context, uri)
    val length = film.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0
    var best: Bitmap? = null
    var most = -1.0
    for (place in places) {
      if (stopped()) return null
      val at = (length * 1000 * place).toLong()
      // Whole pictures only: those in between take long to work out.
      val now = (if (Build.VERSION.SDK_INT >= 27) film.getScaledFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, size, size) else film.getFrameAtTime(at)) ?: continue
      val detail = detailOf(now)
      if (detail > most) { best = now; most = detail }
      if (most >= ENOUGH || length == 0L) break
    }
    return best
  } finally { film.release() }
}

private const val ENOUGH = 14.0
/** How much the brightness differs across a picture: about 0 when it is black or one colour, 30 to 80 for most scenes. */
private fun detailOf(picture: Bitmap): Double {
  val small = Bitmap.createScaledBitmap(picture, 16, 16, true)
  val dots = IntArray(256)
  small.getPixels(dots, 0, 16, 0, 0, 16, 16)
  if (small !== picture) small.recycle()
  val light = dots.map { 0.3 * (it shr 16 and 255) + 0.59 * (it shr 8 and 255) + 0.11 * (it and 255) }
  val middle = light.average()
  return sqrt(light.sumOf { (it - middle) * (it - middle) } / light.size)
}
