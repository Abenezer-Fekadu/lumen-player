package app.lumen.library

import android.content.ComponentName
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.MediaStore
import android.provider.Settings
import android.view.WindowManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** Lists videos with everything about them in one query each, away from the threads that draw the screen. */
class LibraryModule : Module() {
  private val resolver
    get() = (appContext.reactContext ?: throw Exceptions.ReactContextLost()).contentResolver

  override fun definition() = ModuleDefinition {
    Name("LumenLibrary")

    AsyncFunction("videos") Coroutine { -> withContext(Dispatchers.IO) { videos() } }
    AsyncFunction("songs") Coroutine { -> withContext(Dispatchers.IO) { songs() } }
    AsyncFunction("remove") Coroutine { uri: String -> withContext(Dispatchers.IO) { remove(Uri.parse(uri)) } }
    // Null where Android has no such switch.
    Function("canManage") { if (Build.VERSION.SDK_INT >= 31) MediaStore.canManageMedia(appContext.reactContext ?: throw Exceptions.ReactContextLost()) else null }
    // Phones with buttons at the bottom: the app shows behind them, and they stay readable.
    Function("bars") { light: Boolean ->
      appContext.currentActivity?.let { a ->
        a.runOnUiThread {
          @Suppress("DEPRECATION")
          a.window.navigationBarColor = android.graphics.Color.TRANSPARENT
          if (Build.VERSION.SDK_INT >= 29) a.window.isNavigationBarContrastEnforced = false
          androidx.core.view.WindowCompat.getInsetsController(a.window, a.window.decorView).isAppearanceLightNavigationBars = light
        }
      }
      Unit
    }
    Function("askManage") {
      if (Build.VERSION.SDK_INT >= 31) appContext.currentActivity?.let { it.startActivity(Intent(Settings.ACTION_REQUEST_MANAGE_MEDIA, Uri.parse("package:${it.packageName}"))) }
      Unit
    }
    Function("icon") { icons.firstOrNull { isOn(it) } ?: icons[0] }
    Function("setIcon") { name: String -> setIcon(name) }
    AsyncFunction("list") Coroutine { folder: String -> withContext(Dispatchers.IO) { list(Uri.parse(folder)) } }

    Events("moving")
    AsyncFunction("vaultList") Coroutine { -> withContext(Dispatchers.IO) { vault.list() } }
    AsyncFunction("vaultTake") Coroutine { uri: String, name: String, info: String -> withContext(Dispatchers.IO) { vault.take(Uri.parse(uri), name, info) } }
    AsyncFunction("vaultGiveBack") Coroutine { id: String, sound: Boolean -> withContext(Dispatchers.IO) { vault.giveBack(id, sound) } }
    AsyncFunction("vaultDrop") Coroutine { id: String -> withContext(Dispatchers.IO) { vault.drop(id) } }
    AsyncFunction("vaultUndo") Coroutine { id: String, original: String -> withContext(Dispatchers.IO) { vault.undo(id, Uri.parse(original)) } }
    Function("vaultStop") { vault.stop() }
    // Nothing of it in screenshots or in the list of open apps.
    Function("veil") { on: Boolean ->
      appContext.currentActivity?.let { a -> a.runOnUiThread { if (on) a.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) else a.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) } }
      Unit
    }
  }

  // ---- the icon of the app: one alias of the main activity for each, see plugins/icons.js ----
  private val icons = listOf("black", "gold", "aurora", "pearl")
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val vault by lazy { Vault(context.applicationContext) { sendEvent("moving", mapOf("part" to it)) } }

  private fun alias(name: String) = ComponentName(context, "${context.packageName}.Icon_$name")

  private fun isOn(name: String) = when (context.packageManager.getComponentEnabledSetting(alias(name))) {
    PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
    PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> name == icons[0]
    else -> false
  }

  private fun setIcon(name: String) {
    require(name in icons)
    // The new one first: an app without any entry would vanish from the home screen.
    for (icon in listOf(name) + (icons - name)) {
      val state = if (icon == name) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
      if (isOn(icon) != (icon == name)) context.packageManager.setComponentEnabledSetting(alias(icon), state, PackageManager.DONT_KILL_APP)
    }
  }

  private fun remove(uri: Uri): Boolean {
    val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
    return if (DocumentsContract.isDocumentUri(context, uri)) DocumentsContract.deleteDocument(resolver, uri) else resolver.delete(uri, null, null) > 0
  }

  @Suppress("DEPRECATION") // DATA is only shown to the viewer and used to name folders.
  private fun videos(): String {
    val columns = arrayOf(
      MediaStore.Video.Media._ID, MediaStore.Video.Media.DISPLAY_NAME, MediaStore.Video.Media.DURATION, MediaStore.Video.Media.DATE_MODIFIED,
      MediaStore.Video.Media.WIDTH, MediaStore.Video.Media.HEIGHT, MediaStore.Video.Media.SIZE, MediaStore.Video.Media.DATA, MediaStore.Video.Media.BUCKET_ID
    )
    val store = MediaStore.Video.Media.EXTERNAL_CONTENT_URI
    val found = JSONArray()
    resolver.query(store, columns, null, null, "${MediaStore.Video.Media.DATE_MODIFIED} DESC")?.use {
      while (it.moveToNext()) {
        found.put(
          JSONObject()
            .put("uri", ContentUris.withAppendedId(store, it.getLong(0)).toString())
            .put("name", it.text(1))
            .put("duration", it.getLong(2) / 1000.0)
            .put("modified", it.getLong(3) * 1000)
            .put("width", it.getInt(4))
            .put("height", it.getInt(5))
            .put("size", it.getLong(6))
            .put("path", it.text(7))
            .put("folder", it.text(8))
        )
      }
    } ?: throw IllegalStateException("The media library did not answer")
    return found.toString()
  }

  /** Music and recordings, by name. Ringtones and the like are left out, and so are clips of a few seconds, such as voice messages. */
  @Suppress("DEPRECATION")
  private fun songs(): String {
    val columns = arrayOf(
      MediaStore.Audio.Media._ID, MediaStore.Audio.Media.DISPLAY_NAME, MediaStore.Audio.Media.DURATION, MediaStore.Audio.Media.DATE_MODIFIED,
      MediaStore.Audio.Media.TITLE, MediaStore.Audio.Media.ARTIST, MediaStore.Audio.Media.SIZE, MediaStore.Audio.Media.DATA, MediaStore.Audio.Media.BUCKET_ID
    )
    val store = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    val found = JSONArray()
    resolver.query(
      store, columns,
      "${MediaStore.Audio.Media.IS_RINGTONE} = 0 AND ${MediaStore.Audio.Media.IS_NOTIFICATION} = 0 AND ${MediaStore.Audio.Media.IS_ALARM} = 0 AND (${MediaStore.Audio.Media.DURATION} IS NULL OR ${MediaStore.Audio.Media.DURATION} >= 10000)",
      null, "${MediaStore.Audio.Media.TITLE} COLLATE NOCASE"
    )?.use {
      while (it.moveToNext()) {
        found.put(
          JSONObject()
            .put("uri", ContentUris.withAppendedId(store, it.getLong(0)).toString())
            .put("name", it.text(1))
            .put("duration", it.getLong(2) / 1000.0)
            .put("modified", it.getLong(3) * 1000)
            .put("title", it.text(4))
            .put("artist", it.text(5).takeUnless { a -> a == MediaStore.UNKNOWN_STRING }.orEmpty())
            .put("size", it.getLong(6))
            .put("path", it.text(7))
            .put("folder", it.text(8))
        )
      }
    } ?: throw IllegalStateException("The media library did not answer")
    return found.toString()
  }

  /** The files and folders directly in a folder that was opened with the system's folder picker. */
  private fun list(folder: Uri): String {
    val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
    val id = if (DocumentsContract.isDocumentUri(context, folder)) DocumentsContract.getDocumentId(folder) else DocumentsContract.getTreeDocumentId(folder)
    val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
    val found = JSONArray()
    resolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(folder, id), columns, null, null, null)?.use {
      while (it.moveToNext()) {
        val child = it.getString(0)
        found.put(
          JSONObject()
            .put("uri", DocumentsContract.buildDocumentUriUsingTree(folder, child).toString())
            .put("name", it.text(1))
            .put("folder", it.getString(2) == Document.MIME_TYPE_DIR)
            .put("size", if (it.isNull(3)) 0 else it.getLong(3))
            .put("modified", if (it.isNull(4)) 0 else it.getLong(4))
            .put("path", child.substringAfter(':'))
        )
      }
    } ?: throw IllegalStateException("The folder could not be read")
    return found.toString()
  }

  private fun Cursor.text(column: Int): String = getString(column).orEmpty()
}
