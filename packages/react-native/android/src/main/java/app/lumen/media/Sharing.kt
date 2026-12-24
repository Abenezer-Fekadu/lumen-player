package app.lumen.media

import android.content.ClipData
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.text.Layout
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.text.style.RelativeSizeSpan
import androidx.core.content.FileProvider
import java.io.File
import java.net.URL
import kotlin.math.pow
import kotlin.math.roundToInt

/** Hands out the files in `lumen-share` to the app that the viewer chose, and nothing else. */
class LumenFiles : FileProvider()

internal object Sharing {
  fun folder(context: Context) = File(context.cacheDir, "lumen-share").apply {
    mkdirs()
    // The other app may still be reading the last ones.
    listFiles()?.forEach { if (System.currentTimeMillis() - it.lastModified() > 3_600_000) it.deleteRecursively() }
  }

  /** The system's sheet to choose an app for a file from `folder`. */
  fun chooser(context: Context, file: File, type: String): Intent {
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.lumen.files", file)
    val send = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    send.clipData = ClipData.newRawUri("", uri) // lets the sheet show it
    // Sharing with this app itself would only open the file again.
    val own = context.packageManager.queryIntentActivities(send, 0).map { it.activityInfo }.filter { it.packageName == context.packageName }.map { ComponentName(it.packageName, it.name) }
    return Intent.createChooser(send, null).putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, own.toTypedArray())
  }

  fun picture(context: Context, address: String): Bitmap? = runCatching {
    if (address.isEmpty()) return null
    val uri = Uri.parse(address)
    val open = { if (uri.scheme == "http" || uri.scheme == "https") URL(address).openConnection().apply { connectTimeout = 5000; readTimeout = 5000 }.getInputStream() else context.contentResolver.openInputStream(uri) }
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open()?.use { BitmapFactory.decodeStream(it, null, size) }
    var step = 1
    while (minOf(size.outWidth, size.outHeight) / (step * 2) >= 300) step *= 2
    open()?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = step }) }
  }.getOrNull()

  /** The strongest colour of a picture. Null when it has none, such as a drawing in black and white. */
  fun toneOf(dots: IntArray): Int? {
    val weight = DoubleArray(24); val red = DoubleArray(24); val green = DoubleArray(24); val blue = DoubleArray(24)
    for (dot in dots) {
      val r = dot shr 16 and 255; val g = dot shr 8 and 255; val b = dot and 255
      val most = maxOf(r, g, b); val range = most - minOf(r, g, b)
      if (range < 24) continue
      val hue = when (most) { r -> ((g - b).toDouble() / range + 6) % 6; g -> (b - r).toDouble() / range + 2; else -> (r - g).toDouble() / range + 4 }
      val at = (hue * 4).toInt().coerceIn(0, 23); val w = range / 255.0 * range / most
      weight[at] += w; red[at] += r * w; green[at] += g * w; blue[at] += b * w
    }
    val best = weight.indices.maxBy { weight[it] }
    if (weight[best] < dots.size * 0.004) return null
    return rgb(red[best] / weight[best], green[best] / weight[best], blue[best] / weight[best])
  }
  private fun rgb(r: Double, g: Double, b: Double) = (255 shl 24) or (r.roundToInt().coerceIn(0, 255) shl 16) or (g.roundToInt().coerceIn(0, 255) shl 8) or b.roundToInt().coerceIn(0, 255)
  fun scaled(colour: Int, by: Double) = rgb((colour shr 16 and 255) * by, (colour shr 8 and 255) * by, (colour and 255) * by)
  /** From 0 to 1, as the eye sees it. */
  fun light(colour: Int): Double {
    fun part(shift: Int): Double { val v = (colour shr shift and 255) / 255.0; return if (v <= 0.04045) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4) }
    return 0.2126 * part(16) + 0.7152 * part(8) + 0.0722 * part(0)
  }
  /** Dark enough that white words can be read on it. */
  fun deep(colour: Int): Int { var by = 1.0; while (light(scaled(colour, by)) > 0.15) by -= 0.04; return scaled(colour, by) }

  /** A few lines of a song, in the colours of its cover. */
  fun card(lines: List<String>, title: String, artist: String, by: String, cover: Bitmap?, mood: Int): Bitmap {
    val width = 1080; val edge = 96f; val room = width - 2 * edge.toInt()
    val tone = cover?.let { val small = Bitmap.createScaledBitmap(it, 48, 48, true); IntArray(48 * 48).also { d -> small.getPixels(d, 0, 48, 0, 0, 48, 48) } }?.let(::toneOf) ?: mood
    val words = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD) }
    fun set(size: Float): StaticLayout {
      words.textSize = size
      // A small empty line in between tells one line from the next, also where they are broken.
      val text = SpannableStringBuilder()
      lines.forEachIndexed { i, line ->
        if (i > 0) { text.append("\n\n"); text.setSpan(RelativeSizeSpan(0.25f), text.length - 1, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE) }
        text.append(line)
      }
      return StaticLayout.Builder.obtain(text, 0, text.length, words, room).setLineSpacing(size * 0.12f, 1f).setAlignment(Layout.Alignment.ALIGN_NORMAL).build()
    }
    // As large as fits, so that two short lines fill the card as well as six long ones.
    var size = 88f
    var text = set(size)
    while (text.height > 900 && size > 36f) { size -= 4f; text = set(size) }
    val height = maxOf(1080, text.height + 470)

    val made = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(made)
    val base = deep(tone)
    canvas.drawPaint(Paint().apply { shader = LinearGradient(0f, 0f, width * 0.4f, height.toFloat(), base, scaled(base, 0.55), Shader.TileMode.CLAMP) })
    val foot = 150f
    val area = height - edge - foot - 72f
    canvas.save()
    canvas.translate(edge, edge + maxOf(0f, (area - edge - text.height) / 2))
    text.draw(canvas)
    canvas.restore()

    val top = height - edge - foot
    val box = RectF(edge, top, edge + foot, top + foot)
    if (cover != null) {
      val side = minOf(cover.width, cover.height); val scale = foot / side
      canvas.drawRoundRect(box, 20f, 20f, Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
        shader = BitmapShader(cover, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
          setLocalMatrix(Matrix().apply { setTranslate(-(cover.width - side) / 2f, -(cover.height - side) / 2f); postScale(scale, scale); postTranslate(edge, top) })
        }
      })
    }
    val left = if (cover != null) box.right + 32f else edge
    fun line(text: String, size: Float, bold: Boolean, alpha: Int, y: Float) {
      if (text.isEmpty()) return
      val p = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; this.alpha = alpha; textSize = size; if (bold) typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD) }
      canvas.drawText(TextUtils.ellipsize(text, p, width - edge - left, TextUtils.TruncateAt.END).toString(), left, y, p)
    }
    line(title, 42f, true, 255, top + 48f)
    line(artist, 34f, false, 215, top + 94f)
    line(by, 26f, false, 150, top + (if (artist.isEmpty()) 94f else 138f))
    return made
  }
}
