package app.lumen.media

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WavesTest {
  @Test fun standAsHighAsTheirNotes() {
    val low = floatArrayOf(1f, 0f, 0f, 0f, 0f, 0f)
    assertTrue(waveHeight(low, 0f, 0.0) > 0.6f)
    assertEquals(REST, waveHeight(low, 0.5f, 0.0), 0f)
    assertEquals(REST, waveHeight(FloatArray(6), 1f, 3.0), 0f)
    for (i in 0..100) assertTrue(waveHeight(FloatArray(6) { 1f }, i / 100f, i * 0.37) in 0.5f..1f)
  }
}
