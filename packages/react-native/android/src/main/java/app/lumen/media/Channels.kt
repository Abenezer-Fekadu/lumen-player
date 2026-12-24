package app.lumen.media

import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.MediaCodecAudioRenderer
import java.lang.reflect.Field
import java.nio.ByteBuffer
import kotlin.math.max

private const val HALF = 0.7071f

/**
 * Decides what each ear hears. Two or more channels stay as many as they were, and a single one becomes two, so
 * that the choice does something for every sound and can change while playing. With more than two channels, the
 * centre and the sides are first mixed into the two in front.
 */
@OptIn(UnstableApi::class)
class Channels : BaseAudioProcessor() {
  @Volatile var mode = "stereo"
  /** Told about the sound while someone watches it. */
  @Volatile var meter: Meter? = null

  override fun onConfigure(inputAudioFormat: AudioFormat): AudioFormat =
    if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT && inputAudioFormat.channelCount >= 1) AudioFormat(inputAudioFormat.sampleRate, max(2, inputAudioFormat.channelCount), C.ENCODING_PCM_16BIT)
    else AudioFormat.NOT_SET

  override fun queueInput(input: ByteBuffer) {
    val size = input.remaining()
    if (size == 0) return
    val count = inputAudioFormat.channelCount
    meter?.hear(input, count, inputAudioFormat.sampleRate)
    val out = replaceOutputBuffer(if (count == 1) size * 2 else size)
    val now = mode
    if (now == "stereo" && count > 1) out.put(input) else mix(input, out, count, now)
    out.flip()
  }

  override fun onFlush(streamMetadata: AudioProcessor.StreamMetadata) { meter?.clear() }
}

internal fun mix(input: ByteBuffer, out: ByteBuffer, count: Int, mode: String) {
  // Beside the front pair: 3 is centre; 4 has two at the back; from 5 on, centre, then low notes (from 6), then pairs.
  val centre = if (count == 3 || count >= 5) 2 else -1
  val pairs = when { count == 4 -> 2; count == 5 -> 3; count >= 6 -> 4; else -> count }
  val frame = FloatArray(count)
  while (input.remaining() >= count * 2) {
    for (i in 0 until count) frame[i] = input.getShort().toFloat()
    var left = frame[0]
    var right = if (count == 1) left else frame[1]
    if (centre > 0) { left += frame[centre] * HALF; right += frame[centre] * HALF }
    var i = pairs
    while (i < count) {
      val last = i + 1 == count
      left += frame[i] * if (last) 0.5f else HALF
      right += (if (last) frame[i] * 0.5f else frame[i + 1] * HALF)
      i += 2
    }
    val (l, r) = when (mode) {
      "mono" -> ((left + right) / 2).let { it to it }
      // Everything in one ear, so that nothing is lost.
      "left" -> (left + right) / 2 to 0f
      "right" -> 0f to (left + right) / 2
      "leftBoth" -> left to left
      "rightBoth" -> right to right
      "swap" -> right to left
      else -> left to right
    }
    out.putShort(short(l))
    out.putShort(short(r))
    for (rest in 2 until count) out.putShort(0)
  }
}
private fun short(v: Float) = v.toInt().coerceIn(-32768, 32767).toShort()

/**
 * Puts `processor` in front of what a player does to its sound already. ExoPlayer takes these only while it is
 * being built, which expo-video does, so this reaches into its parts. Returns false when they are not as expected.
 */
@OptIn(UnstableApi::class)
internal fun insert(exo: ExoPlayer, processor: AudioProcessor): Boolean = try {
  (0 until exo.rendererCount).map { exo.getRenderer(it) }.filterIsInstance<MediaCodecAudioRenderer>().map { renderer ->
    val sink = field(MediaCodecAudioRenderer::class.java, "audioSink").get(renderer) as AudioSink
    insert(sink, processor)
  }.any { it }
} catch (e: Exception) {
  Log.w("Lumen", "The channels cannot be changed here", e)
  false
}
@OptIn(UnstableApi::class)
internal fun insert(sink: AudioSink, processor: AudioProcessor): Boolean {
  val chain = field(DefaultAudioSink::class.java, "audioProcessorChain").get(sink) as DefaultAudioSink.DefaultAudioProcessorChain
  val list = field(DefaultAudioSink.DefaultAudioProcessorChain::class.java, "audioProcessors")
  @Suppress("UNCHECKED_CAST") val now = list.get(chain) as Array<AudioProcessor>
  if (processor !in now) list.set(chain, arrayOf(processor, *now))
  return true
}
private fun field(of: Class<*>, name: String): Field = of.getDeclaredField(name).apply { isAccessible = true }
