package app.lumen.media

import android.content.Context
import android.graphics.Bitmap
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
  fun drop(uri: String) { asked.remove(uri)?.cancel() }
  fun close() { asked.values.forEach { it.cancel() }; asked.clear(); pool.shutdown() }

  private fun find(address: String, signal: CancellationSignal): String {
    val name = MessageDigest.getInstance("SHA-1").digest(address.toByteArray()).joinToString("") { "%02x".format(it) }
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
    runCatching { sceneOf(context, uri, SIZE) { signal.isCanceled } }.getOrNull()?.let { return it }
    if (signal.isCanceled) return null
    // Android can have a picture where this app finds none, such as the cover of a recording.
    if (Build.VERSION.SDK_INT >= 29 && uri.authority == "media") return context.contentResolver.loadThumbnail(uri, Size(SIZE, SIZE), signal)
    return if (document) theirs(uri, signal) else null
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
