package app.lumen.media

import android.content.Context
import java.io.File
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

/** A stretch of listening. `heard` counts from where the song began, `seconds` since the last note; `play` is true once for each time that counts. */
data class Listened(val uri: String, val title: String, val artist: String, val at: Long, val position: Double, val duration: Double, val seconds: Double, val heard: Double, val counted: Boolean, val play: Boolean, val finished: Boolean)

/** Follows what plays while the app is away. A song counts as the app itself counts it, see plays.ts. Times are in milliseconds. */
class Diary(private val clock: () -> Long, private val date: () -> Long, private val write: (Listened) -> Unit) {
  private var uri = ""
  private var title = ""
  private var artist = ""
  private var since = 0L
  private var place = 0L
  private var heard = 0L
  private var waiting = 0L
  private var counted = false

  fun open(uri: String, title: String, artist: String, position: Long = 0) { this.uri = uri; this.title = title; this.artist = artist; heard = 0; waiting = 0; counted = false; place = position; since = clock() }
  /** Somebody went from one part of the song to another. */
  fun moved(from: Long, to: Long) { settle(from); place = to }
  /** What was heard is how far the song went on, also where the player says that it waits while the last sound still runs out. It cannot be more than the time that passed. */
  private fun settle(position: Long) {
    val now = clock()
    val step = minOf(position - place, now - since).coerceAtLeast(0)
    heard += step
    waiting += step
    place = position
    since = now
  }

  /** Writes down what was heard since the last time. */
  fun note(position: Long, duration: Long, finished: Boolean = false) {
    settle(position)
    val play = !counted && waiting > 0 && heard >= if (duration > 0) minOf(30_000, duration / 2) else 30_000
    if (uri.isEmpty() || waiting < 1000 && !play) return
    if (play) counted = true
    write(Listened(uri, title, artist, date(), maxOf(0, position) / 1000.0, maxOf(0, duration) / 1000.0, waiting / 1000.0, heard / 1000.0, counted, play, finished))
    waiting = 0
    if (finished) { heard = 0; counted = false } // played again, it counts again
  }
}

/** Keeps the notes until the app opens and takes them over. */
object DiaryFile {
  private const val MOST = 2_000_000L
  /** One after the other, so that nothing is taken half written. */
  private val work = Executors.newSingleThreadExecutor()
  private fun file(context: Context) = File(context.filesDir, "lumen-listened.jsonl")

  fun add(context: Context, e: Listened) = work.execute {
    runCatching {
      val file = file(context)
      if (file.length() > MOST) file.readLines().let { file.writeText(it.drop(it.size / 2).joinToString("\n", postfix = "\n")) }
      file.appendText(JSONObject().put("uri", e.uri).put("title", e.title).put("artist", e.artist).put("at", e.at).put("time", e.position).put("duration", e.duration)
        .put("seconds", e.seconds).put("heard", e.heard).put("counted", e.counted).put("play", e.play).put("finished", e.finished).toString() + "\n")
    }
  }
  /** Gives all notes as one list, once. */
  fun take(context: Context, done: (String) -> Unit) = work.execute {
    val all = JSONArray()
    runCatching {
      val file = file(context)
      // A line may have been cut off when the phone went out.
      if (file.exists()) { file.forEachLine { line -> runCatching { JSONObject(line) }.getOrNull()?.let(all::put) }; file.delete() }
    }
    done(all.toString())
  }
}
