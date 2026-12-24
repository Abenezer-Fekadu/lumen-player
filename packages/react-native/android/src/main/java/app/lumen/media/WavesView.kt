package app.lumen.media

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.os.SystemClock
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * How high the line at `part` (0 to 1) of the way around stands. Four crests chase each other along the edge, and jump with
 * the beat. The same as `waveHeight` in the core.
 */
internal fun waveHeight(bands: FloatArray, part: Float, t: Double): Float {
  val fold = part * 4 % 1
  val band = (if (fold < 0.5f) fold else 1 - fold) * 2
  val at = band * (bands.size - 1)
  val low = floor(at).toInt()
  val own = bands[low] * (1 - at + low) + (if (low + 1 < bands.size) bands[low + 1] else 0f) * (at - low)
  val loud = max(0.34f, own * 0.55f + bands[0] * 0.45f)
  val crest = (0.5 + 0.5 * cos(2 * PI * (part * 4 - t * 0.7))).let { it * it }
  // Neighbours differ a little, or it would look like a wheel.
  return min(1.0, 0.14 + loud * (0.16 + 0.92 * crest) * (0.9 + 0.16 * sin(t * 7 + band * 26))).toFloat()
}

/**
 * The lines around the cover of a song. Drawn here, with nothing for JavaScript to do, because they move for as long as the
 * music plays. While they rest, nothing is drawn at all.
 */
@SuppressLint("ViewConstructor")
class WavesView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /** For each line where it stands, the way out, and its part of the way around: x, y, dx, dy, part. The middle is 0, the cover is 1 wide. */
  var edge = FloatArray(0)
    set(value) { field = value; heights = FloatArray(value.size / 5); again() }
  /** The width of the cover, as a part of this view. */
  var cover = 1f
    set(value) { field = value; again() }
  var colour = 0
    set(value) { field = value; again() }
  var on = false
    set(value) { if (field != value) { field = value; since = SystemClock.uptimeMillis(); again() } }
  /** Moves without looking at the sound, which is not played here. */
  var calm = false
  private var heights = FloatArray(0)
  private var last = 0L
  private var since = 0L
  private val pen = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND }
  private val calmly = FloatArray(Meter.BANDS)

  init { setWillNotDraw(false); importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }
  private fun again() { last = 0; invalidate() }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val now = SystemClock.uptimeMillis()
    val passed = if (last == 0L) PACE else min(200, now - last)
    last = now
    val t = now / 1000.0
    val bands = if (!calm) Meter.shared.now() else calmly.also { for (b in it.indices) it[b] = (0.36 + 0.2 * sin(t * (1.9 + b * 0.55) + b * 2) + 0.14 * sin(t * (4.1 - b * 0.4) + b)).toFloat() }
    val size = min(width, height) * cover
    val reach = min(width, height) * (1 - cover) / 2
    val pull = min(1f, passed / if (on) 90f else 160f)
    // They rise and lie down one after the other along the edge.
    val swept = (now - since) / SWEEP
    val thick = max(2.5f * resources.displayMetrics.density, size * 0.011f)
    pen.color = colour
    pen.strokeWidth = thick
    var stands = false
    for (i in heights.indices) {
      val k = i * 5
      val there = edge[k + 4] <= swept
      heights[i] += ((if (on == there) waveHeight(bands, edge[k + 4], t) else 0f) - heights[i]) * pull
      val tall = heights[i]
      if (tall < 0.01f) continue
      stands = true
      pen.alpha = (255 * if (tall < 0.12f) tall * 5 else 0.6f + (tall - 0.12f) * 0.4f).toInt()
      val out = max(0f, reach * tall - thick / 2)
      val x = width / 2f + edge[k] * size
      val y = height / 2f + edge[k + 1] * size
      canvas.drawLine(x - edge[k + 2] * out, y - edge[k + 3] * out, x + edge[k + 2] * out, y + edge[k + 3] * out, pen)
    }
    // 25 pictures a second are plenty.
    if ((on || stands) && isShown) postInvalidateDelayed(PACE)
  }
  override fun onVisibilityAggregated(isVisible: Boolean) { super.onVisibilityAggregated(isVisible); if (isVisible) again() }

  private companion object { const val PACE = 40L; const val SWEEP = 800f }
}
