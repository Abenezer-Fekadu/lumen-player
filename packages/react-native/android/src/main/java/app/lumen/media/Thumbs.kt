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
  private val folder = File(context.cacheDir, "lumen-thumbs")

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
    // Android keeps pictures of its own, and makes them outside this app.
    if (Build.VERSION.SDK_INT >= 29 && uri.authority == "media") return context.contentResolver.loadThumbnail(uri, Size(SIZE, SIZE), signal)
    if (DocumentsContract.isDocumentUri(context, uri)) {
      runCatching { DocumentsContract.getDocumentThumbnail(context.contentResolver, uri, Point(SIZE, SIZE), signal) }.getOrNull()?.let { return it }
    }
    if (signal.isCanceled) return null
    val film = MediaMetadataRetriever()
    try {
      film.setDataSource(context, uri)
      val at = (film.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0) * 100
      return if (Build.VERSION.SDK_INT >= 27) film.getScaledFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, SIZE, SIZE) else film.getFrameAtTime(at)
    } finally { film.release() }
  }

  private companion object { const val SIZE = 384 }
}
