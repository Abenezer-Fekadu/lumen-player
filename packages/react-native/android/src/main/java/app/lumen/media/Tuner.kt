package app.lumen.media

import android.media.audiofx.AudioEffect
import android.media.audiofx.DynamicsProcessing
import android.media.audiofx.Equalizer
import android.media.audiofx.LoudnessEnhancer
import android.os.Build
import android.util.Log
import androidx.annotation.OptIn
import androidx.annotation.RequiresApi
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import kotlin.math.ln

data class Sound(val skipSilence: Boolean, val equaliser: String, val boost: Double, val level: Boolean, val unplug: Boolean, val channels: String = "stereo")

/** Decibels at some pitches. What lies between is drawn as a line. */
private val curves = mapOf(
  "bass" to listOf(60 to 7f, 150 to 5f, 400 to 1f, 1000 to 0f),
  "treble" to listOf(1000 to 0f, 3000 to 3f, 8000 to 6f, 14000 to 7f),
  "voice" to listOf(60 to -6f, 200 to -2f, 1000 to 3f, 3000 to 5f, 8000 to 1f, 14000 to -2f),
  "soft" to listOf(60 to 2f, 400 to 1f, 2000 to -1f, 6000 to -4f, 14000 to -6f)
)
internal fun gainAt(curve: List<Pair<Int, Float>>, hertz: Int): Float {
  if (hertz <= curve.first().first) return curve.first().second
  val i = curve.indexOfFirst { it.first >= hertz }
  if (i < 0) return curve.last().second
  val (low, from) = curve[i - 1]
  val (high, to) = curve[i]
  // Ears hear pitch in ratios.
  return from + (to - from) * (ln(hertz.toFloat() / low) / ln(high.toFloat() / low))
}

/** How one player sounds. The effects belong to its sound session, and exist only while they do something. */
@OptIn(UnstableApi::class)
class Tuner(private val exo: ExoPlayer) : Player.Listener {
  private var sound = Sound(false, "off", 0.0, false, true)
  private var unplug: Boolean? = null
  private var session = C.AUDIO_SESSION_ID_UNSET
  private var equaliser: Equalizer? = null
  private var louder: LoudnessEnhancer? = null
  private var level: AudioEffect? = null

  val channels = Channels()

  // Before the first sound, as the chain is only read when a sound begins.
  /** Whether `channels` has a say. */
  val works: Boolean
  /** The song that `channels.level` is for. */
  var song = ""
  init { exo.addListener(this); works = insert(exo, channels) }

  fun apply(next: Sound) {
    if (exo.skipSilenceEnabled != next.skipSilence) exo.skipSilenceEnabled = next.skipSilence
    if (unplug != next.unplug) { unplug = next.unplug; exo.setHandleAudioBecomingNoisy(next.unplug) }
    channels.mode = next.channels
    sound = next
    effects(exo.audioSessionId)
  }

  override fun onAudioSessionIdChanged(audioSessionId: Int) = effects(audioSessionId)

  private fun effects(id: Int) {
    if (id != session) { drop(); session = id }
    if (id == C.AUDIO_SESSION_ID_UNSET) return
    val curve = curves[sound.equaliser]
    equaliser = keep(equaliser, curve != null, { Equalizer(0, id) }) { e ->
      val (least, most) = e.bandLevelRange
      for (band in 0 until e.numberOfBands) {
        val gain = gainAt(curve!!, e.getCenterFreq(band.toShort()) / 1000)
        e.setBandLevel(band.toShort(), (gain * 100).toInt().coerceIn(least.toInt(), most.toInt()).toShort())
      }
    }
    louder = keep(louder, sound.boost > 0, { LoudnessEnhancer(id) }) { it.setTargetGain((sound.boost * 100).toInt()) }
    if (Build.VERSION.SDK_INT >= 28) level = keep(level, sound.level, { evener(id) }) {}
  }

  /** Not every phone has every effect. Without one, the sound just stays as it is. */
  private fun <T : AudioEffect> keep(now: T?, wanted: Boolean, make: () -> T, set: (T) -> Unit): T? {
    if (!wanted) { now?.release(); return null }
    var made = now
    return try {
      made = now ?: make()
      set(made)
      made.enabled = true
      made
    } catch (e: RuntimeException) {
      Log.w("Lumen", "An effect is not offered here", e)
      made?.release()
      null
    }
  }

  @RequiresApi(28)
  private fun evener(id: Int): DynamicsProcessing {
    val config = DynamicsProcessing.Config.Builder(DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION, 2, false, 0, true, 1, false, 0, true).build()
    config.setMbcBandAllChannelsTo(0, DynamicsProcessing.MbcBand(true, 20_000f, 10f, 250f, 4f, -36f, 8f, -80f, 1f, 0f, 12f))
    config.setLimiterAllChannelsTo(DynamicsProcessing.Limiter(true, true, 0, 1f, 60f, 10f, -2f, 0f))
    return DynamicsProcessing(0, id, config)
  }

  private fun drop() {
    listOf(equaliser, louder, level).forEach { it?.release() }
    equaliser = null; louder = null; level = null
  }

  fun close() { exo.removeListener(this); drop() }
}
