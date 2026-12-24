package app.lumen.media

import android.content.Context
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import java.io.File

/** What a file says about itself. Each part is asked for by itself, as strange files answer only some of the questions. */
internal fun details(context: Context, uri: Uri): Map<String, Any> {
  val out = mutableMapOf<String, Any>()
  runCatching {
    val file = MediaMetadataRetriever()
    try {
      file.setDataSource(context, uri)
      val say = { name: String, key: Int -> file.extractMetadata(key)?.trim()?.ifEmpty { null }?.let { out[name] = it }; Unit }
      say("title", MediaMetadataRetriever.METADATA_KEY_TITLE)
      say("artist", MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST)
      say("artist", MediaMetadataRetriever.METADATA_KEY_ARTIST)
      say("album", MediaMetadataRetriever.METADATA_KEY_ALBUM)
      say("year", MediaMetadataRetriever.METADATA_KEY_YEAR)
      file.extractMetadata(MediaMetadataRetriever.METADATA_KEY_GENRE)?.trim()?.takeUnless { it.all(Char::isDigit) }?.let { out["genre"] = it }
      file.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)?.toLongOrNull()?.takeIf { it > 0 }?.let { out["bitrate"] = it.toDouble() }
    } finally { file.release() }
  }
  runCatching {
    val file = MediaExtractor()
    try {
      file.setDataSource(context, uri, null)
      for (i in 0 until file.trackCount) {
        val track = file.getTrackFormat(i)
        val mime = track.getString(MediaFormat.KEY_MIME) ?: continue
        val number = { name: String, key: String ->
          // Some files keep whole numbers here and others broken ones.
          if (track.containsKey(key)) (runCatching { track.getInteger(key).toDouble() }.getOrNull() ?: runCatching { track.getFloat(key).toDouble() }.getOrNull())?.takeIf { it > 0 }?.let { out[name] = it }
          Unit
        }
        if (mime.startsWith("video/") && "videoCodec" !in out) {
          out["videoCodec"] = mime
          number("width", MediaFormat.KEY_WIDTH); number("height", MediaFormat.KEY_HEIGHT); number("frameRate", MediaFormat.KEY_FRAME_RATE)
        } else if (mime.startsWith("audio/") && "audioCodec" !in out) {
          out["audioCodec"] = mime
          number("sampleRate", MediaFormat.KEY_SAMPLE_RATE); number("channels", MediaFormat.KEY_CHANNEL_COUNT)
        }
      }
    } finally { file.release() }
  }
  runCatching {
    if (uri.scheme == "file") uri.path?.let(::File)?.let { out["size"] = it.length().toDouble(); out["modified"] = it.lastModified().toDouble(); out["path"] = it.path }
    else context.contentResolver.query(uri, null, null, null, null)?.use { row ->
      if (!row.moveToFirst()) return@use
      val at = { name: String -> row.getColumnIndex(name).takeIf { it >= 0 && !row.isNull(it) } }
      at("_size")?.let { out["size"] = row.getLong(it).toDouble() }
      (at("date_modified")?.let { row.getLong(it) * 1000 } ?: at("last_modified")?.let { row.getLong(it) })?.let { out["modified"] = it.toDouble() }
      (at("_data") ?: at("_display_name"))?.let { out["path"] = row.getString(it) }
    }
  }
  return out
}
