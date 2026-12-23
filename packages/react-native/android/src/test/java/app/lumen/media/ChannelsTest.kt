package app.lumen.media

import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.AudioProcessorChain
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.MediaCodecAudioRenderer
import org.junit.Assert.assertEquals
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder

class ChannelsTest {
  private fun heard(mode: String, vararg frame: Int): List<Int> {
    val input = ByteBuffer.allocate(frame.size * 2).order(ByteOrder.nativeOrder())
    frame.forEach { input.putShort(it.toShort()) }
    input.flip()
    val out = ByteBuffer.allocate(frame.size * 2).order(ByteOrder.nativeOrder())
    mix(input, out, frame.size, mode)
    assertEquals(0, input.remaining())
    out.flip()
    return List(frame.size) { out.getShort().toInt() }
  }

  @Test fun choosesWhatEachEarHears() {
    assertEquals(listOf(200, 200), heard("mono", 100, 300))
    assertEquals(listOf(100, 100), heard("left", 100, 300))
    assertEquals(listOf(300, 300), heard("right", 100, 300))
    assertEquals(listOf(300, 100), heard("swap", 100, 300))
  }

  @Test fun keepsVoicesOfSurroundSound() {
    // Front left and right, centre, low notes, back left and right.
    assertEquals(listOf(800, 800, 0, 0, 0, 0), heard("left", 93, 0, 1000, 5000, 0, 9000).map { it })
    assertEquals(listOf(707, 1414, 0, 0, 0, 0), heard("stereo+", 0, 0, 1000, 5000, 0, 1000))
  }

  @Test fun neverWrapsAround() = assertEquals(listOf(32767, 32767, 0), heard("left", 32000, 0, 32000))

  /** A new media3 may name its parts differently: then the choice would silently do nothing. */
  @Test fun knowsThePartsOfThePlayer() {
    assertEquals(AudioSink::class.java, MediaCodecAudioRenderer::class.java.getDeclaredField("audioSink").type)
    assertEquals(AudioProcessorChain::class.java, DefaultAudioSink::class.java.getDeclaredField("audioProcessorChain").type)
    assertEquals(Array<AudioProcessor>::class.java, DefaultAudioSink.DefaultAudioProcessorChain::class.java.getDeclaredField("audioProcessors").type)
  }
}
