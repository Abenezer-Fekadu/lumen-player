package app.lumen.media

import org.junit.Assert.assertTrue
import org.junit.Test

class WavesTest {
  private val silence = FloatArray(6)
  private fun top(t: Double) = (0 until 72).maxBy { waveHeight(silence, it / 288f, t) }

  @Test fun chaseEachOtherAlongTheEdge() { assertTrue(top(0.5) - top(0.2) > 8) }

  @Test fun standHigherWhenItIsLoud() {
    val loud = FloatArray(6) { 1f }
    for (i in 0..100) {
      val part = i / 101f
      val quiet = waveHeight(silence, part, i * 0.37)
      assertTrue(quiet in 0.1f..0.6f)
      assertTrue(waveHeight(loud, part, i * 0.37) in quiet..1f)
    }
  }
}
