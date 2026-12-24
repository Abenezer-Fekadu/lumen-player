package app.lumen.media

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.Process
import android.util.Log
import android.util.LruCache
import java.nio.ByteOrder
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.tan

/** Where songs are brought to, in LUFS: about what music services use. */
private const val GOAL = -14.0

/** Finds out how loud songs are, from a few short pieces of each, so that it takes a moment and hardly any power. */
internal class Loudness(private val context: Context) {
  private val worker = Executors.newSingleThreadExecutor { Thread({ Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND); it.run() }, "lumen-loudness") }
  private val known = LruCache<String, Float>(400)

  /** What to multiply the sound with. Answers at once when it is known, and otherwise from another thread. */
  fun ask(uri: String, done: (Float) -> Unit) {
    known.get(uri)?.let { return done(it) }
    worker.execute {
      val gain = known.get(uri) ?: try { measure(context, Uri.parse(uri)) } catch (e: Exception) { Log.w("Lumen", "How loud this song is stays unknown", e); 1f }
      known.put(uri, gain)
      done(gain)
    }
  }
  fun close() { worker.shutdownNow() }
}

private fun measure(context: Context, uri: Uri): Float {
  val file = MediaExtractor()
  var codec: MediaCodec? = null
  try {
    file.setDataSource(context, uri, null)
    val track = (0 until file.trackCount).firstOrNull { file.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true } ?: return 1f
    val format = file.getTrackFormat(track)
    file.selectTrack(track)
    val length = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) else 0L
    val decoder = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!).also { codec = it }
    decoder.configure(format, null, null, 0)
    decoder.start()
    val info = MediaCodec.BufferInfo()
    var ear: Ear? = null
    val pieces = if (length > 40_000_000) 8 else 1
    for (piece in 0 until pieces) {
      if (piece > 0) decoder.flush()
      val from = if (pieces == 1) 0L else length * (piece * 2 + 1) / (pieces * 2)
      file.seekTo(from, MediaExtractor.SEEK_TO_CLOSEST_SYNC)
      ear?.pause()
      val until = from + if (pieces == 1) 20_000_000L else 2_000_000L
      var fed = false
      var idle = 0
      while (idle < 200) {
        if (Thread.interrupted()) return 1f
        if (!fed) {
          val slot = decoder.dequeueInputBuffer(5_000)
          if (slot >= 0) {
            val size = file.readSampleData(decoder.getInputBuffer(slot)!!, 0)
            if (size < 0 || file.sampleTime > until) { decoder.queueInputBuffer(slot, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); fed = true }
            else { decoder.queueInputBuffer(slot, 0, size, file.sampleTime, 0); file.advance() }
          }
        }
        val slot = decoder.dequeueOutputBuffer(info, 5_000)
        if (slot < 0) { idle++; continue }
        idle = 0
        val made = decoder.outputFormat
        if (made.containsKey(MediaFormat.KEY_PCM_ENCODING) && made.getInteger(MediaFormat.KEY_PCM_ENCODING) != AudioFormat.ENCODING_PCM_16BIT) return 1f
        val e = ear ?: Ear(made.getInteger(MediaFormat.KEY_SAMPLE_RATE), made.getInteger(MediaFormat.KEY_CHANNEL_COUNT)).also { ear = it }
        val sound = decoder.getOutputBuffer(slot)!!.order(ByteOrder.nativeOrder())
        sound.position(info.offset).limit(info.offset + info.size)
        e.hear(sound.asShortBuffer().let { b -> ShortArray(b.remaining()).also(b::get) })
        decoder.releaseOutputBuffer(slot, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
      }
    }
    return ear?.gain() ?: 1f
  } finally {
    codec?.release()
    file.release()
  }
}

/** Loudness the way ears take it, after ITU-R BS.1770: low notes count less, and quiet moments do not count at all. */
internal class Ear(private val rate: Int, private val count: Int) {
  // Two filters after each other: one lifts high notes, the other takes away the lowest.
  private val s = DoubleArray(5).also {
    val k = tan(PI * 1681.974450955533 / rate); val q = 0.7071752369554196
    val high = 10.0.pow(3.999843853973347 / 20); val band = high.pow(0.4996667741545416); val a0 = 1 + k / q + k * k
    it[0] = (high + band * k / q + k * k) / a0; it[1] = 2 * (k * k - high) / a0; it[2] = (high - band * k / q + k * k) / a0; it[3] = 2 * (k * k - 1) / a0; it[4] = (1 - k / q + k * k) / a0
  }
  private val l = DoubleArray(2).also { val k = tan(PI * 38.13547087602444 / rate); val q = 0.5003270373238773; val a0 = 1 + k / q + k * k; it[0] = 2 * (k * k - 1) / a0; it[1] = (1 - k / q + k * k) / a0 }
  /** What the filters remember of each channel. */
  private val memory = Array(count) { DoubleArray(4) }
  private val blocks = ArrayList<Double>()
  private val size = rate * 2 / 5
  private var sum = 0.0
  private var filled = 0
  private var peak = 0.0

  /** The next sound is from another place. */
  fun pause() { sum = 0.0; filled = 0 }
  fun hear(sound: ShortArray) {
    val frames = sound.size / count
    var from = 0
    while (from < frames) {
      val n = min(frames - from, size - filled)
      for (c in 0 until count) hear(sound, from * count + c, n, memory[c])
      filled += n
      from += n
      if (filled == size) { blocks += sum / size; pause() }
    }
  }
  /** One channel at a time and with everything at hand, as this runs for every number of the sound. */
  private fun hear(sound: ShortArray, start: Int, n: Int, m: DoubleArray) {
    val b0 = s[0]; val b1 = s[1]; val b2 = s[2]; val a1 = s[3]; val a2 = s[4]; val c1 = l[0]; val c2 = l[1]
    var p = m[0]; var q = m[1]; var u = m[2]; var v = m[3]
    var total = 0.0
    var top = 0
    var i = start
    for (k in 0 until n) {
      val raw = sound[i].toInt()
      i += count
      if (raw > top) top = raw else if (-raw > top) top = -raw
      val x = raw / 32768.0
      val y = b0 * x + p
      p = b1 * x - a1 * y + q
      q = b2 * x - a2 * y
      val z = y + u
      u = -2 * y - c1 * z + v
      v = y - c2 * z
      total += z * z
    }
    m[0] = p; m[1] = q; m[2] = u; m[3] = v
    sum += total
    peak = max(peak, top / 32768.0)
  }
  private fun lufs(power: Double) = -0.691 + 10 * log10(max(power, 1e-12))
  /** Null when there was hardly any sound. */
  fun loudness(): Double? {
    val heard = blocks.filter { lufs(it) > -70 }.ifEmpty { return null }
    val least = lufs(heard.average()) - 10
    return lufs(heard.filter { lufs(it) > least }.average())
  }
  /** Never so much that more than the tips of the loudest moments would have to be bent. */
  fun gain(): Float {
    val now = loudness() ?: return 1f
    return 10.0.pow(min(GOAL - now, 3 - 20 * log10(max(peak, 1e-3))).coerceIn(-14.0, 10.0) / 20).toFloat()
  }
}
