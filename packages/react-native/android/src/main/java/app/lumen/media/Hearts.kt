package app.lumen.media

import org.json.JSONArray
import org.json.JSONObject

/** A heart that was given or taken back while the app was away. `duration` is in seconds. */
data class Loved(val uri: String, val title: String, val artist: String, val duration: Double, val on: Boolean, val at: Long)

/** The favourites as the app knows them, and what changed since, until the app takes that over. */
data class Hearts(val known: Set<String> = emptySet(), val changed: List<Loved> = emptyList()) {
  fun has(uri: String) = changed.firstOrNull { it.uri == uri }?.on ?: (uri in known)
  /** The other way round. What is then as the app knows it is no change. */
  fun toggle(uri: String, title: String, artist: String, duration: Double, at: Long): Hearts {
    val on = !has(uri)
    val others = changed.filter { it.uri != uri }
    return copy(changed = if (on == uri in known) others else others + Loved(uri, title, artist, duration, on, at))
  }
  /** The app has them now. */
  fun taken() = Hearts(known + changed.filter { it.on }.map { it.uri } - changed.filter { !it.on }.map { it.uri }.toSet())
  /** The lists for the car with these changes, the latest heart first. */
  fun into(shelves: List<CarShelf>): List<CarShelf> {
    if (changed.isEmpty()) return shelves
    val old = shelves.firstOrNull { it.id == SHELF } ?: CarShelf(SHELF, "Favourites", emptyList())
    val new = old.copy(songs = changed.filter { it.on }.map { it.uri }.reversed() + old.songs.filter { uri -> changed.none { it.uri == uri } })
    return listOf(new).filter { it.songs.isNotEmpty() } + shelves.filter { it.id != SHELF }
  }
  fun json() = JSONArray(changed.map { JSONObject().put("uri", it.uri).put("title", it.title).put("artist", it.artist).put("duration", it.duration).put("on", it.on).put("at", it.at) }).toString()

  companion object {
    /** The list that holds the favourites. */
    const val SHELF = "hearts"
    fun changes(json: String): List<Loved> = runCatching {
      val all = JSONArray(json)
      (0 until all.length()).map { all.getJSONObject(it) }.map { Loved(it.getString("uri"), it.optString("title"), it.optString("artist"), it.optDouble("duration", 0.0), it.getBoolean("on"), it.optLong("at")) }
    }.getOrDefault(emptyList())
  }
}

/** What the next press on the moon sets, in minutes: 15, 30, 60, and then off. */
fun nextSleep(now: Int) = listOf(15, 30, 60).firstOrNull { it > now } ?: 0
