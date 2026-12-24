package app.lumen.media

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.sin

class MeterTest {
  private var now = 1000L
  private val meter = Meter { now }

  private fun play(hertz: Double, milliseconds: Int, loud: Double = 0.5) {
    val frames = 44100 * milliseconds / 1000
    val sound = ByteBuffer.allocate(frames * 4).order(ByteOrder.nativeOrder())
    for (i in 0 until frames) { val x = (sin(2 * PI * hertz * i / 44100) * 32767 * loud).toInt().toShort(); sound.putShort(x); sound.putShort(x) }
    sound.flip()
    val size = sound.remaining()
    meter.hear(sound, 2, 44100)
    assertEquals("the sound itself is left alone", size, sound.remaining())
  }

  @Test fun tellsLowFromHigh() {
    play(60.0, 200); now += 100
    val low = meter.now()
    assertEquals(0, low.indices.maxByOrNull { low[it] })
    meter.clear()
    play(9000.0, 200); now += 100
    val high = meter.now()
    assertEquals(Meter.BANDS - 1, high.indices.maxByOrNull { high[it] })
  }

  @Test fun goesStillWhenTheSoundStops() {
    play(440.0, 400)
    now += 200
    assertTrue(meter.now().max() > 0.5f)
    now += 2000
    assertEquals(0f, meter.now().max())
  }

  /** Sound arrives ahead of time: what is heard later must not show yet. */
  @Test fun waitsUntilItIsHeard() {
    play(440.0, 200, 0.0); play(440.0, 200)
    now += 100
    assertTrue(meter.now().max() < 0.2f)
    now += 200
    assertTrue(meter.now().max() > 0.5f)
  }
}
