package app.lumen.media

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler

internal fun kindOf(type: Int): String? = when (type) {
  AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "phone"
  AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_HEARING_AID -> "headphones"
  AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLE_HEADSET -> "bluetooth"
  AudioDeviceInfo.TYPE_BLE_SPEAKER, AudioDeviceInfo.TYPE_LINE_ANALOG, AudioDeviceInfo.TYPE_LINE_DIGITAL, AudioDeviceInfo.TYPE_AUX_LINE, AudioDeviceInfo.TYPE_DOCK -> "speaker"
  AudioDeviceInfo.TYPE_HDMI, AudioDeviceInfo.TYPE_HDMI_ARC, AudioDeviceInfo.TYPE_HDMI_EARC -> "tv"
  AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_ACCESSORY -> "usb"
  AudioDeviceInfo.TYPE_BUS -> "car"
  // The one at the ear, calls, radio and what only exists inside the system.
  else -> null
}

/** What is connected to the phone and can play music. */
internal class Speakers(context: Context, private val main: Handler, private val tell: (List<Map<String, Any>>) -> Unit) {
  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val news = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>?) = say()
    override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>?) = say()
  }
  init { audio.registerAudioDeviceCallback(news, main) }

  private fun all() = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).filter { kindOf(it.type) != null }.distinctBy { kindOf(it.type) to it.productName.toString() }
  fun find(id: String): AudioDeviceInfo? = all().find { it.id.toString() == id }
  private fun say() = tell(all().let { all ->
    val now = if (Build.VERSION.SDK_INT >= 33) audio.getAudioDevicesForAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build()).map { it.type } else emptyList()
    all.map { x ->
      val kind = kindOf(x.type)!!
      // What is part of the phone, or only a plug in it, has the name of the phone.
      val name = x.productName?.toString().orEmpty().takeUnless { kind == "phone" || kind == "headphones" || it == Build.MODEL }.orEmpty()
      mapOf("id" to x.id.toString(), "name" to name, "kind" to kind, "on" to (x.type in now))
    }
  })
  fun close() = audio.unregisterAudioDeviceCallback(news)
}
