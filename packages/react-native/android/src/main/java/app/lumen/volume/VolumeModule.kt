package app.lumen.volume

import android.content.Context
import android.media.AudioManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

/** The phone's media volume, from 0 to 1. Needs no permission. */
class VolumeModule : Module() {
  private val audio
    get() = (appContext.reactContext ?: throw Exceptions.ReactContextLost()).getSystemService(Context.AUDIO_SERVICE) as AudioManager

  override fun definition() = ModuleDefinition {
    Name("LumenVolume")

    Function("getVolume") {
      audio.getStreamVolume(AudioManager.STREAM_MUSIC).toDouble() / audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
    }

    Function("setVolume") { value: Double ->
      val steps = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
      val step = (value * steps).roundToInt().coerceIn(if (value > 0) 1 else 0, steps)
      try {
        if (step != audio.getStreamVolume(AudioManager.STREAM_MUSIC)) audio.setStreamVolume(AudioManager.STREAM_MUSIC, step, 0)
      } catch (_: SecurityException) {
        // "Do not disturb" can forbid it.
      }
    }
  }
}
