package app.lumen.library

import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

/**
 * The private folder: files in the storage of this app, which no other app can read. Each has a folder of its own with the
 * file and `info.json`, so that there is no list that could be lost.
 * A file is only taken from where it was after its copy is complete, both on the way in and on the way out.
 */
internal class Vault(private val context: Context, private val moved: (Double) -> Unit) {
  @Volatile private var stopped = false
  private val home = home(context)

  fun stop() { stopped = true }

  fun list(): String {
    val found = JSONArray()
    home.listFiles()?.filter { it.isDirectory && !it.name.endsWith(PART) }?.forEach { folder ->
      val file = fileIn(folder) ?: return@forEach
      val info = runCatching { JSONObject(File(folder, INFO).readText()) }.getOrElse { JSONObject() }
      found.put(info.put("id", folder.name).put("name", file.name).put("uri", Uri.fromFile(file).toString()).put("size", file.length()))
    }
    return found.toString()
  }

  /** Copies a file in. The caller then deletes the other one, or calls `undo` when that did not happen. Null when stopped. */
  fun take(from: Uri, name: String, info: String): String? {
    stopped = false
    home.listFiles()?.filter { it.name.endsWith(PART) }?.forEach { it.deleteRecursively() } // left by an app that was closed meanwhile
    val size = context.contentResolver.openAssetFileDescriptor(from, "r")?.use { it.length } ?: throw IOException("The file could not be opened")
    if (size > 0 && home.usableSpace < size + SPARE) throw IOException(FULL)
    val id = UUID.randomUUID().toString()
    val part = File(home, id + PART).apply { mkdirs() }
    try {
      val file = File(part, safe(name))
      val done = (context.contentResolver.openInputStream(from) ?: throw IOException("The file could not be opened")).use { read ->
        file.outputStream().use { to -> copy(read, to, size).also { to.flush(); to.fd.sync() } }
      }
      if (!done) { part.deleteRecursively(); return null }
      if (file.length() == 0L || (size > 0 && file.length() != size)) throw IOException("The copy is not complete")
      File(part, INFO).writeText(info)
      if (!part.renameTo(File(home, id))) throw IOException("The copy could not be kept")
      return id
    } catch (e: Exception) { part.deleteRecursively(); throw e }
  }

  /** Puts a file back among the videos or the music of the phone. False when stopped: it is still private then. */
  fun giveBack(id: String, sound: Boolean): Boolean {
    stopped = false
    val folder = folder(id)
    val file = fileIn(folder) ?: throw IOException("The file is gone")
    val info = runCatching { JSONObject(File(folder, INFO).readText()) }.getOrElse { JSONObject() }
    val was = info.optString("path").substringBeforeLast('/', "")
    val date = info.optLong("modified")
    val place = placeFor(was, sound)
    if (Build.VERSION.SDK_INT >= 29) {
      val resolver = context.contentResolver
      val all = if (sound) MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) else MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
      val made = resolver.insert(all, ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
        put(MediaStore.MediaColumns.RELATIVE_PATH, place)
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }) ?: throw IOException("Android did not take the file")
      try {
        val done = file.inputStream().use { read ->
          resolver.openFileDescriptor(made, "w")!!.use { open -> java.io.FileOutputStream(open.fileDescriptor).use { to -> copy(read, to, file.length()).also { to.flush(); to.fd.sync() } } }
        }
        if (!done) { resolver.delete(made, null, null); return false }
        if (resolver.openAssetFileDescriptor(made, "r")?.use { it.length } != file.length()) throw IOException("The copy is not complete")
        if (resolver.update(made, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null) < 1) throw IOException("Android did not take the file")
        runCatching { redate(pathOf(made), date) } // only its place in the lists depends on it
      } catch (e: Exception) { runCatching { resolver.delete(made, null, null) }; throw e }
    } else {
      @Suppress("DEPRECATION")
      val target = File(Environment.getExternalStorageDirectory(), place).apply { mkdirs() }
      var to = File(target, file.name)
      var n = 1
      while (to.exists()) to = File(target, "${file.nameWithoutExtension} (${n++}).${file.extension}")
      try {
        val done = file.inputStream().use { read -> to.outputStream().use { out -> copy(read, out, file.length()).also { out.flush(); out.fd.sync() } } }
        if (!done) { to.delete(); return false }
        if (to.length() != file.length()) throw IOException("The copy is not complete")
      } catch (e: Exception) { to.delete(); throw e }
      runCatching { redate(to, date) }
      MediaScannerConnection.scanFile(context, arrayOf(to.path), null, null)
    }
    folder.deleteRecursively()
    return true
  }

  /** With its own date, it is found where the viewer looks for it. */
  private fun redate(file: File, date: Long) {
    if (date > 0 && file.setLastModified(date) && Build.VERSION.SDK_INT >= 29) MediaScannerConnection.scanFile(context, arrayOf(file.path), null, null)
  }
  @Suppress("DEPRECATION")
  private fun pathOf(uri: Uri) = context.contentResolver.query(uri, arrayOf(MediaStore.MediaColumns.DATA), null, null, null)!!.use { it.moveToFirst(); File(it.getString(0)) }

  /** Forgets a copy because the file stayed where it was. False when that is gone after all: then this copy is the only one, and stays. */
  fun undo(id: String, original: Uri): Boolean {
    val there = runCatching { context.contentResolver.openInputStream(original)?.use { it.read() >= 0 } }.getOrNull() == true
    return there && drop(id)
  }

  fun drop(id: String) = folder(id).deleteRecursively()

  private fun folder(id: String): File {
    require(UUID.fromString(id).toString() == id) { "Not a private file" }
    return File(home, id)
  }

  private fun copy(from: InputStream, to: OutputStream, size: Long): Boolean {
    val piece = ByteArray(256 * 1024)
    var done = 0L
    var told = -1
    while (true) {
      if (stopped) return false
      val n = from.read(piece)
      if (n < 0) return true
      to.write(piece, 0, n)
      done += n
      val percent = if (size > 0) (done * 100 / size).toInt() else 0
      if (percent != told) { told = percent; moved(percent / 100.0) }
    }
  }

  companion object {
    const val FULL = "full"
    private const val INFO = "info.json"
    private const val PART = ".part"
    private const val SPARE = 50L * 1024 * 1024
    fun home(context: Context) = File(context.filesDir, "private").apply { mkdirs() }
    private fun fileIn(folder: File) = folder.listFiles()?.firstOrNull { it.isFile && it.name != INFO }

    /** As it was, as far as a file system allows. */
    fun safe(name: String): String {
      val clean = name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), " ").trimStart { it == '.' || it.isWhitespace() }.trimEnd().ifEmpty { "File" }
      if (clean == INFO) return "_$clean"
      // File systems count bytes, of which ፊደል needs three for each letter.
      val end = clean.substringAfterLast('.', "").let { if (it.isEmpty() || it.length > 8) "" else ".$it" }
      var start = clean.removeSuffix(end)
      while ((start + end).toByteArray().size > 240) start = start.dropLast(1)
      return start.trimEnd() + end
    }

    /** The folder it came from where Android lets apps put such files there, or else one of our own. */
    fun placeFor(was: String, sound: Boolean): String {
      val allowed = if (sound) listOf("Music", "Podcasts", "Audiobooks") else listOf("DCIM", "Movies", "Pictures")
      val path = was.trim('/')
      return if (path.substringBefore('/') in allowed && ".." !in path.split('/')) path else "${allowed[if (sound) 0 else 1]}/Lumen"
    }
  }
}
