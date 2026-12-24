package app.lumen.media

import kotlin.math.abs
import kotlin.math.pow

/**
 * Turns a moment of a film into something that looks like a cover: without the black bars, square around the part where
 * something can be seen, and with its light and colours brought up as far as it needs. A picture that is fine stays as it is.
 */
internal class Artwork(val dots: IntArray, val width: Int, val height: Int) {
  private fun light(dot: Int) = (77 * (dot shr 16 and 255) + 150 * (dot shr 8 and 255) + 29 * (dot and 255)) shr 8

  private fun part(left: Int, top: Int, w: Int, h: Int): Artwork {
    val own = IntArray(w * h)
    for (y in 0 until h) dots.copyInto(own, y * w, (top + y) * width + left, (top + y) * width + left + w)
    return Artwork(own, w, h)
  }

  /** Without black bars. A dark scene keeps what it has: bars are black from end to end. */
  fun withoutBars(): Artwork {
    fun black(count: Int, dot: (Int) -> Int) = (0 until count).count { light(dot(it)) > 20 } <= count / 50
    fun row(y: Int) = black(width) { dots[y * width + it] }
    fun column(x: Int) = black(height) { dots[it * width + x] }
    val top = (0 until height).firstOrNull { !row(it) } ?: return this
    val bottom = (height - 1 downTo 0).first { !row(it) }
    val left = (0 until width).firstOrNull { !column(it) } ?: return this
    val right = (width - 1 downTo 0).first { !column(it) }
    // The edge of a bar is soft, so a little more goes.
    fun rim(cut: Int, size: Int) = if (cut == 0) 0 else cut + maxOf(1, size / 100)
    val l = rim(left, width); val t = rim(top, height)
    val w = width - l - rim(width - 1 - right, width); val h = height - t - rim(height - 1 - bottom, height)
    return if (w < width / 3 || h < height / 3 || (w == width && h == height)) this else part(l, t, w, h)
  }

  /** The square with the most to see in it. The middle wins when there is little between them. */
  fun square(): Artwork {
    val side = minOf(width, height); val room = maxOf(width, height) - side
    if (room == 0) return this
    val wide = width > height
    val lines = LongArray(maxOf(width, height))
    for (y in 1 until height) for (x in 1 until width) {
      val here = light(dots[y * width + x])
      lines[if (wide) x else y] += (abs(here - light(dots[y * width + x - 1])) + abs(here - light(dots[(y - 1) * width + x]))).toLong()
    }
    var sum = (0 until side).sumOf { lines[it] }
    var best = 0; var most = -1.0
    for (at in 0..room) {
      if (at > 0) sum += lines[at + side - 1] - lines[at - 1]
      val worth = sum * (1 - 0.35 * abs(at - room / 2.0) / room)
      if (worth > most) { most = worth; best = at }
    }
    return if (wide) part(best, 0, side, side) else part(0, best, side, side)
  }

  /** Brings up the light and the colours of a dark or dull picture. */
  fun lively(): Artwork {
    val counts = IntArray(256)
    var colour = 0L
    for (dot in dots) {
      counts[light(dot)]++
      val r = dot shr 16 and 255; val g = dot shr 8 and 255; val b = dot and 255
      colour += maxOf(r, g, b) - minOf(r, g, b)
    }
    fun level(part: Double): Int { var left = (dots.size * part).toInt(); for (i in 0..255) { left -= counts[i]; if (left < 0) return i }; return 255 }
    val low = level(0.01); val high = level(0.99)
    if (high - low < 12) return this // one plain colour: there is nothing to bring out
    // Not further than this, or the noise of a dark film would show.
    val gain = (240.0 / (high - low * 0.8)).coerceIn(1.0, 3.4)
    fun stretch(x: Double) = ((x - low * 0.8 * minOf(1.0, (gain - 1) * 2)) * gain).coerceIn(0.0, 255.0)
    val middle = stretch(level(0.5).toDouble())
    val bend = if (middle in 1.0..104.0) maxOf(0.62, Math.log(105 / 255.0) / Math.log(middle / 255.0)) else 1.0
    val curve = DoubleArray(256) { 255 * (stretch(it.toDouble()) / 255).pow(bend) }
    val rich = 1 + 0.55 * (1 - (colour.toDouble() / dots.size * gain / 60).coerceIn(0.0, 1.0))
    if (gain < 1.08 && bend > 0.96 && rich < 1.05) return this
    return Artwork(IntArray(dots.size) { i ->
      val dot = dots[i]
      val was = light(dot); val now = curve[was]
      // By the same factor for all three, which keeps the colour as it is.
      val times = if (was == 0) 0.0 else now / was
      fun of(x: Int) = (now + (x * times - now) * rich).coerceIn(0.0, 255.0).toInt()
      if (was == 0) dot or (255 shl 24) else (255 shl 24) or (of(dot shr 16 and 255) shl 16) or (of(dot shr 8 and 255) shl 8) or of(dot and 255)
    }, width, height)
  }
}
