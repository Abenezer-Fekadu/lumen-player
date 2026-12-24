package app.lumen.media

import android.content.ContentValues
import android.content.Context
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings

/** Makes songs the ringtone of the phone, or its sound for notifications or alarms. */
class Tones(private val context: Context) {
  fun allowed() = Settings.System.canWrite(context)

  fun set(uri: Uri, title: String, kind: String) {
    val type = when (kind) {
      "notification" -> RingtoneManager.TYPE_NOTIFICATION
      "alarm" -> RingtoneManager.TYPE_ALARM
      else -> RingtoneManager.TYPE_RINGTONE
    }
    // The phone knows the songs in its own library. Others need a place there first.
    val known = if (uri.authority == MediaStore.AUTHORITY) uri else copy(uri, title, type)
    RingtoneManager.setActualDefaultRingtoneUri(context, type, known)
  }

  private fun copy(uri: Uri, title: String, type: Int): Uri {
    if (Build.VERSION.SDK_INT < 29) throw IllegalStateException("Only songs in the phone's library")
    val resolver = context.contentResolver
    val mime = resolver.getType(uri)?.takeIf { it.startsWith("audio/") } ?: "audio/mpeg"
    val (folder, flag) = when (type) {
      RingtoneManager.TYPE_NOTIFICATION -> Environment.DIRECTORY_NOTIFICATIONS to MediaStore.Audio.Media.IS_NOTIFICATION
      RingtoneManager.TYPE_ALARM -> Environment.DIRECTORY_ALARMS to MediaStore.Audio.Media.IS_ALARM
      else -> Environment.DIRECTORY_RINGTONES to MediaStore.Audio.Media.IS_RINGTONE
    }
    val store = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    val name = title.replace(Regex("[/\\\\:*?\"<>|\\p{Cntrl}]"), " ").trim().take(80).ifEmpty { "Lumen" }
    // The same song again uses the copy that is there. Only this app's own copies are seen here without a permission.
    resolver.query(store, arrayOf(MediaStore.Audio.Media._ID), "${MediaStore.Audio.Media.TITLE} = ? AND ${MediaStore.Audio.Media.RELATIVE_PATH} = ? AND ${MediaStore.Audio.Media.OWNER_PACKAGE_NAME} = ?", arrayOf(name, "$folder/", context.packageName), null)?.use {
      if (it.moveToFirst()) return Uri.withAppendedPath(store, it.getLong(0).toString())
    }
    val made = resolver.insert(store, ContentValues().apply {
      put(MediaStore.Audio.Media.DISPLAY_NAME, name)
      put(MediaStore.Audio.Media.TITLE, name)
      put(MediaStore.Audio.Media.MIME_TYPE, mime)
      put(MediaStore.Audio.Media.RELATIVE_PATH, folder)
      put(flag, true)
      put(MediaStore.Audio.Media.IS_PENDING, 1)
    }) ?: throw IllegalStateException("There is no place for it")
    try {
      resolver.openInputStream(uri)!!.use { from -> resolver.openOutputStream(made)!!.use { from.copyTo(it) } }
      resolver.update(made, ContentValues().apply { put(MediaStore.Audio.Media.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) {
      resolver.delete(made, null, null)
      throw e
    }
    return made
  }
}
