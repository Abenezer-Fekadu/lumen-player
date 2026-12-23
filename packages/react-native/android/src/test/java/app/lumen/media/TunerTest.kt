package app.lumen.media

import org.junit.Assert.assertEquals
import org.junit.Test

class TunerTest {
  private val curve = listOf(100 to 6f, 1000 to 0f, 10000 to -4f)

  @Test fun drawsALineBetweenTheKnownPitches() {
    assertEquals(6f, gainAt(curve, 60), 0f)
    assertEquals(0f, gainAt(curve, 1000), 0.001f)
    assertEquals(3f, gainAt(curve, 316), 0.01f)
    assertEquals(-4f, gainAt(curve, 16000), 0f)
  }
}
