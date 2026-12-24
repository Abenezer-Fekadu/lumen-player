package app.lumen.media

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.ArrayDeque
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * How loud the low, middle and high notes are, from 0 to 1, for a picture that moves with the sound. It looks at the
 * sound on its way to the speaker, so it needs no permission to record.
 */
class Meter(private val clock: () -> Long) {
  private class Moment(val at: Long, val bands: FloatArray)

  private val moments = ArrayDeque<Moment>()
  private var rate = 0
  private var pull = FloatArray(EDGES.size)
  private val low = FloatArray(EDGES.size)
  private val sums = DoubleArray(BANDS)
  private var heard = 0
  private var last = 0L

  @Synchronized fun clear() { moments.clear(); low.fill(0f); sums.fill(0.0); heard = 0; last = 0 }

  /** Reads the buffer without using it up. */
  @Synchronized fun hear(sound: ByteBuffer, channels: Int, rate: Int) {
    if (rate != this.rate) {
      this.rate = rate
      pull = FloatArray(EDGES.size) { 1 - exp(-2 * PI * EDGES[it] / rate).toFloat() }
    }
    val samples = sound.duplicate().order(ByteOrder.nativeOrder()).asShortBuffer()
    val window = rate * WINDOW / 1000
    var i = 0
    while (i + channels <= samples.limit()) {
      val x = (if (channels == 1) samples.get(i).toFloat() else (samples.get(i) + samples.get(i + 1)) / 2f) / 32768
      var under = 0f
      for (b in EDGES.indices) {
        low[b] += (x - low[b]) * pull[b]
        val part = low[b] - under
        sums[b] += (part * part).toDouble()
        under = low[b]
      }
      sums[BANDS - 1] += ((x - under) * (x - under)).toDouble()
      if (++heard >= window) keep()
      i += channels
    }
  }

  private fun keep() {
    val bands = FloatArray(BANDS) { b ->
      val loud = 20 * log10(sqrt(sums[b] / heard).toFloat() + 1e-6f)
      min(1f, max(0f, (loud + QUIET) / (QUIET - 8)))
    }
    sums.fill(0.0)
    heard = 0
    // Sound is handed over ahead of time, and is then heard piece after piece.
    val now = clock()
    last = min(max(now, last + WINDOW), now + 1500)
    moments.add(Moment(last, bands))
    while (moments.size > 60) moments.removeFirst()
  }

  /** What is being heard about now. Silence when nothing is. */
  @Synchronized fun now(): FloatArray {
    val now = clock()
    while (moments.isNotEmpty() && moments.first.at < now - 3 * WINDOW) moments.removeFirst()
    return moments.lastOrNull { it.at <= now }?.bands ?: FloatArray(BANDS)
  }

  companion object {
    private val EDGES = floatArrayOf(150f, 400f, 1000f, 2500f, 6000f)
    val BANDS = EDGES.size + 1
    private const val WINDOW = 40
    /** Decibels under the loudest that count as silence. */
    private const val QUIET = 50f
    /** One player is heard at a time. Last, as it needs the others. */
    val shared = Meter(android.os.SystemClock::elapsedRealtime)
  }
}
