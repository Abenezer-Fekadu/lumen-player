package app.lumen.updater

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.os.Build
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Downloads a new version of this app and hands it to Android, which checks that it was signed with the same key. */
class UpdaterModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private var waiting: Promise? = null
  private var receiver: BroadcastReceiver? = null

  override fun definition() = ModuleDefinition {
    Name("LumenUpdater")
    Events("progress")

    AsyncFunction("download") Coroutine { url: String, name: String, sha256: String? -> withContext(Dispatchers.IO) { download(url, name, sha256) } }
    AsyncFunction("install") { path: String, promise: Promise -> install(File(path), promise) }
    OnDestroy { receiver?.let { r -> appContext.reactContext?.let { runCatching { it.unregisterReceiver(r) } } } }
  }

  private fun download(address: String, name: String, sha256: String?): String {
    val folder = File(context.cacheDir, "updates").apply { mkdirs() }
    val file = File(folder, name)
    if (file.exists() && sha256 != null && hash(file) == sha256) return file.path
    folder.listFiles()?.forEach { it.delete() } // older versions
    val part = File(folder, "$name.part")
    val connection = URL(address).openConnection() as HttpURLConnection
    connection.connectTimeout = 15_000
    connection.readTimeout = 30_000
    try {
      if (connection.responseCode != 200) throw IOException("The server answered ${connection.responseCode}")
      val total = connection.contentLengthLong
      var done = 0L
      var told = -1
      connection.inputStream.use { from ->
        part.outputStream().use { to ->
          val piece = ByteArray(64 * 1024)
          while (true) {
            val n = from.read(piece)
            if (n < 0) break
            to.write(piece, 0, n)
            done += n
            val percent = if (total > 0) (done * 100 / total).toInt() else 0
            if (percent != told) { told = percent; sendEvent("progress", mapOf("part" to percent / 100.0)) }
          }
        }
      }
    } finally { connection.disconnect() }
    if (sha256 != null && hash(part) != sha256) { part.delete(); throw IOException("The file is damaged") }
    if (!part.renameTo(file)) throw IOException("The file could not be kept")
    return file.path
  }

  private fun hash(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { from -> val piece = ByteArray(64 * 1024); while (true) { val n = from.read(piece); if (n < 0) break; digest.update(piece, 0, n) } }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  private fun install(file: File, promise: Promise) {
    waiting?.resolve(false)
    waiting = promise
    val app = context.applicationContext
    val action = "${app.packageName}.UPDATE"
    receiver?.let { runCatching { app.unregisterReceiver(it) } }
    receiver = object : BroadcastReceiver() {
      override fun onReceive(from: Context, intent: Intent) {
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
          // Android asks the viewer. After the first time, Android 12 and later may leave the question out.
          PackageInstaller.STATUS_PENDING_USER_ACTION -> {
            @Suppress("DEPRECATION")
            val question = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return answer(false)
            (appContext.currentActivity ?: app).startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          }
          PackageInstaller.STATUS_SUCCESS -> answer(true)
          PackageInstaller.STATUS_FAILURE_ABORTED -> answer(false)
          else -> { waiting?.reject("ERR_INSTALL", if (status == PackageInstaller.STATUS_FAILURE_CONFLICT) "conflict" else intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "failed", null); waiting = null }
        }
      }
    }.also { ContextCompat.registerReceiver(app, it, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED) }
    try {
      val installer = app.packageManager.packageInstaller
      val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
        setAppPackageName(app.packageName)
        if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
      }
      val id = installer.createSession(params)
      installer.openSession(id).use { session ->
        session.openWrite("app.apk", 0, file.length()).use { to -> file.inputStream().use { it.copyTo(to) }; session.fsync(to) }
        // Android fills in the answer, so this one has to be changeable.
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        session.commit(PendingIntent.getBroadcast(app, id, Intent(action).setPackage(app.packageName), flags).intentSender)
      }
    } catch (e: Exception) { waiting = null; promise.reject("ERR_INSTALL", e.message, e) }
  }
  private fun answer(done: Boolean) { waiting?.resolve(done); waiting = null }
}
