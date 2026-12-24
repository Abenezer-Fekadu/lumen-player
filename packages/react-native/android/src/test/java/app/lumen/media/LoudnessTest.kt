package app.lumen.media

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.sin

class LoudnessTest {
  private fun tone(size: Double, seconds: Int = 4) = ShortArray(48000 * seconds * 2) { (sin(2 * PI * 997 * (it / 2) / 48000) * size * 32767).toInt().toShort() }

  /** The standard says so: a full tone of 997 Hz on one side is -3.01, and so 0 on both. */
  @Test fun hearsLikeTheStandard() {
    assertEquals(0.0, Ear(48000, 2).also { it.hear(tone(1.0)) }.loudness()!!, 0.1)
    assertEquals(-20.0, Ear(48000, 2).also { it.hear(tone(0.1)) }.loudness()!!, 0.1)
    assertNull(Ear(48000, 2).also { it.hear(tone(0.0)) }.loudness())
  }

  @Test fun bringsLoudAndQuietSongsTogether() {
    val loud = Ear(48000, 2).also { it.hear(tone(0.8)) }.gain() * 0.8
    val quiet = Ear(48000, 2).also { it.hear(tone(0.1)) }.gain() * 0.1
    assertEquals(loud, quiet, 0.01)
    assertTrue(loud < 0.25)
  }

  private fun shaped(shape: Shape, value: Int, frames: Int, goal: Float = 1f): List<Int> {
    val sound = ByteBuffer.allocate(frames * 4).order(ByteOrder.nativeOrder())
    repeat(frames * 2) { sound.putShort(value.toShort()) }
    sound.flip()
    shape.apply(sound, 2, 1000, goal)
    assertEquals(frames * 4, sound.remaining())
    return List(frames) { sound.getShort(it * 4).toInt() }
  }

  @Test fun fadesOutAndIn() {
    val out = Shape().also { it.wanted = Fade(1f, 0f, 1.0) }
    val gone = shaped(out, 10000, 500) + shaped(out, 10000, 600)
    assertEquals(5000.0, gone[499].toDouble(), 30.0)
    assertEquals(listOf(0, 0), gone.takeLast(2))
    val back = shaped(Shape().also { it.wanted = Fade(0f, 1f, 1.0) }, 10000, 1100)
    assertTrue(back.first() < 30)
    assertEquals(10000, back.last())
    assertTrue(back.zipWithNext().all { (a, b) -> b >= a })
  }

  @Test fun staysWithinWhatCanBePlayed() {
    val loud = shaped(Shape(), 30000, 10, 3f)
    assertTrue(loud.all { it in 30000..32767 })
    assertEquals(3000, shaped(Shape(), 1000, 10, 3f).last())
    assertEquals(1234, shaped(Shape(), 1234, 3).last())
  }
}
