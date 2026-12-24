package app.lumen.media

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.util.Clock
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultAssetLoaderFactory
import androidx.media3.transformer.DefaultDecoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import java.io.File

/** Makes a file of its own out of a part of a video or a song. One at a time, all of it on the main thread. */
@OptIn(UnstableApi::class)
internal class Cutter(private val context: Context, private val moved: (Double) -> Unit) {
  private val main = Handler(Looper.getMainLooper())
  private var work: Transformer? = null
  private var file: File? = null
  private var stopped: (() -> Unit)? = null
  private val look = object : Runnable {
    private val holder = ProgressHolder()
    override fun run() {
      val now = work ?: return
      if (now.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) moved(holder.progress / 100.0)
      main.postDelayed(this, 300)
    }
  }

  /** `done` gets the file, or null when it was stopped. */
  fun cut(uri: String, from: Double, to: Double, name: String, sound: Boolean, failed: (Exception) -> Unit, done: (File?) -> Unit) {
    stop()
    start(uri, from, to, name, sound, false, failed, done)
  }

  /** The player keeps a decoder of the phone to itself. Where there is none left, `soft` uses one that is a program. */
  private fun start(uri: String, from: Double, to: Double, name: String, sound: Boolean, soft: Boolean, failed: (Exception) -> Unit, done: (File?) -> Unit) {
    // In a folder of its own, so that two parts of the same name do not touch each other.
    val target = File(File(Sharing.folder(context), "clip-${System.currentTimeMillis()}").apply { mkdirs() }, fileName(name, sound))
    val part = MediaItem.Builder().setUri(Uri.parse(uri)).setClippingConfiguration(
      MediaItem.ClippingConfiguration.Builder().setStartPositionMs((from * 1000).toLong()).setEndPositionMs((to * 1000).toLong()).build(),
    ).build()
    val maker = Transformer.Builder(context)
    if (soft) maker.setAssetLoaderFactory(DefaultAssetLoaderFactory(context, DefaultDecoderFactory.Builder(context).setEnableDecoderFallback(true).setMediaCodecSelector(MediaCodecSelector.PREFER_SOFTWARE).build(), Clock.DEFAULT, null))
    val made = maker.addListener(object : Transformer.Listener {
      override fun onCompleted(composition: Composition, result: ExportResult) { close(); done(target) }
      override fun onError(composition: Composition, result: ExportResult, e: ExportException) {
        close()
        target.parentFile?.deleteRecursively()
        // From 3000 to 4999: decoding and encoding.
        if (!soft && e.errorCode in 3000..4999) start(uri, from, to, name, sound, true, failed, done) else failed(e)
      }
    }).build()
    work = made; file = target; stopped = { done(null) }
    try { made.start(EditedMediaItem.Builder(part).setRemoveVideo(sound).build(), target.path) } catch (e: Exception) { close(); target.parentFile?.deleteRecursively(); return failed(e) }
    main.post(look)
  }

  fun stop() {
    val now = work ?: return
    val left = file; val tell = stopped
    close()
    now.cancel()
    left?.parentFile?.deleteRecursively()
    tell?.invoke()
  }
  private fun close() { work = null; file = null; stopped = null; main.removeCallbacks(look) }

  companion object {
    /** A name that every app takes. */
    fun fileName(name: String, sound: Boolean) = name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]+"), " ").trim().trimStart('.').take(80).trim().ifEmpty { "Clip" } + if (sound) ".m4a" else ".mp4"
  }
}
