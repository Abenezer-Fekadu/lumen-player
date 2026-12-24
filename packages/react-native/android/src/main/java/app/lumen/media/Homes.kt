package app.lumen.media

import java.io.FilterInputStream
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.Socket
import java.net.SocketAddress
import java.net.URI
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** A computer, drive or media server in the same network. `host` is the address of its description for DLNA. */
data class Home(val id: String, val kind: String, val name: String, val host: String, val user: String = "", val password: String = "")
/** `path` leads further into a folder, or to a file. `address` is there when it can be played directly. */
class HomeFile(
  val path: String, val name: String, val folder: Boolean, val size: Long = 0, val modified: Long = 0, val address: String = "",
  val duration: Double = 0.0, val width: Int = 0, val height: Int = 0, val sound: Boolean = false, val artist: String = "", val captions: String = ""
)

/**
 * Finds what is shared at home and plays it: folders of computers (SMB), and media servers (DLNA). Nothing here changes a file.
 * Players only understand web addresses, so files of a computer pass through a small server that only this phone can reach.
 */
object Homes {
  private class Line(val home: Home, val smb: Smb) { @Volatile var used = System.nanoTime(); val reading = AtomicInteger() }
  private val lines = HashMap<String, Line>()
  private val shared = ConcurrentHashMap<String, Shared>()
  private val known = ConcurrentHashMap<String, String>()
  @Volatile private var server: FileServer? = null
  private const val IDLE = 60_000_000_000L

  // ---- finding them ----

  /** Looks for about five seconds and tells each one once. Computers are found by asking every address of the home network. */
  fun search(here: InetAddress, port: Int = 445, ssdp: InetSocketAddress = InetSocketAddress("239.255.255.250", 1900), found: (Home) -> Unit) {
    val seen = ConcurrentHashMap.newKeySet<String>()
    fun tell(home: Home) { if (seen.add(home.id)) found(home) }
    val threads = Executors.newFixedThreadPool(48)
    threads.execute {
      runCatching {
        Dlna.search(here, ssdp, Dlna.SERVER) { location -> if (seen.add(location)) runCatching { Dlna.read(location) }.getOrNull()?.let { if (it.control("ContentDirectory") != null) tell(Home("dlna:${it.id}", "dlna", it.name.ifEmpty { it.maker.ifEmpty { "Media server" } }, location)) } }
      }
    }
    val own = here.address
    for (last in 1..254) {
      if (last == own[3].toInt() and 255 && !here.isLoopbackAddress) continue
      val host = "${own[0].toInt() and 255}.${own[1].toInt() and 255}.${own[2].toInt() and 255}.$last"
      threads.execute { if (answers(host, port)) runCatching { look(host, port) }.getOrNull()?.let(::tell) }
    }
    threads.shutdown()
    threads.awaitTermination(15, TimeUnit.SECONDS)
    threads.shutdownNow()
  }
  private fun answers(host: String, port: Int) = runCatching { Socket().use { it.connect(InetSocketAddress(host, port), 700) } }.isSuccess

  /** Who a computer is, before anyone signs in. `host` can end in a port. */
  fun look(host: String, port: Int = 445): Home {
    val (address, at) = part(host, port)
    val name = Smb(address, at, look = true).name
    return Home("smb:${name.ifEmpty { host }.lowercase()}", "smb", name.ifEmpty { host }, if (at == 445) address else "$address:$at")
  }
  private fun part(host: String, port: Int = 445) = host.trim().removePrefix("smb://").trim('/', '\\').substringBefore('/').let { h ->
    val given = h.substringAfterLast(':', "").toIntOrNull()
    if (given != null && h.count { it == ':' } == 1) h.substringBeforeLast(':') to given else h to port
  }

  // ---- looking inside ----

  fun list(home: Home, path: String): List<HomeFile> = if (home.kind == "dlna") Library.browse(home.host, path.ifEmpty { "0" }) else ask(home) { smb ->
    if (path.isEmpty()) smb.shares().map { HomeFile(it, it, true) }
    else smb.list(path).map { HomeFile("$path/${it.name}", it.name, it.folder, it.size, it.modified) }
  }

  /** The line to a computer. One that was quiet for long may be dead without knowing it. */
  @Synchronized private fun line(home: Home): Line {
    lines[home.id]?.let {
      val old = it.reading.get() == 0 && System.nanoTime() - it.used > IDLE
      if (it.smb.open && it.home == home && !old) { it.used = System.nanoTime(); return it }
      it.smb.close()
    }
    val (host, port) = part(home.host)
    fun connect(user: String, password: String) = Line(home, Smb(host, port, user, password))
    // Without a name, a guest is welcome in more places than nobody.
    val new = if (home.user.isNotEmpty()) connect(home.user, home.password) else try { connect("Guest", "") } catch (e: SmbException) { if (e.denied) connect("", "") else throw e }
    lines[home.id] = new
    return new
  }
  private fun <T> ask(home: Home, run: (Smb) -> T): T {
    val first = line(home).smb
    return try { run(first) } catch (e: SmbException) { throw e } catch (e: IOException) { first.close(); run(line(home).smb) }
  }

  // ---- playing ----

  /** Where the player finds a file of a computer. The same file keeps its address while the app runs. */
  fun address(home: Home, path: String): String {
    Direct.use()
    val key = "${home.id}\n$path"
    val size = ask(home) { smb -> smb.open(path).use { it.size } }
    known[key]?.let { if (shared[it]?.length == size) return it }
    val extension = path.substringAfterLast('/').substringAfterLast('.', "").lowercase().takeIf { it.matches(Regex("\\w{1,5}")) } ?: "mp4"
    val file = Shared(typeOf(extension), size) { from ->
      var line: Line? = null
      fun leave() { line?.let { it.reading.decrementAndGet(); it.used = System.nanoTime() }; line = null }
      object : FilterInputStream(SmbStream(from) { leave(); line(home).also { line = it; it.reading.incrementAndGet() }.smb.open(path) }) {
        override fun close() { super.close(); leave() }
      }
    }
    val address = synchronized(this) { server ?: FileServer(InetAddress.getByName("127.0.0.1")).also { server = it } }.share(file, extension)
    shared[address] = file
    known[key] = address
    return address
  }
  /** A subtitle file of a computer. */
  fun text(home: Home, path: String): String = textOf(ask(home) { smb ->
    smb.open(path).use { file ->
      if (file.size > 8_000_000) throw IOException("Too long for subtitles")
      val all = java.io.ByteArrayOutputStream()
      while (all.size() < file.size) { val piece = file.read(all.size().toLong(), 1 shl 20); if (piece.isEmpty()) break; all.write(piece, 0, piece.size) }
      all.toByteArray()
    }
  })
  /** Most are UTF-8. Older ones from Windows are not, and say so at best by not being valid. */
  internal fun textOf(b: ByteArray): String = when {
    b.size > 1 && b[0] == 0xff.toByte() && b[1] == 0xfe.toByte() -> String(b, 2, b.size - 2, Charsets.UTF_16LE)
    b.size > 1 && b[0] == 0xfe.toByte() && b[1] == 0xff.toByte() -> String(b, 2, b.size - 2, Charsets.UTF_16BE)
    else -> try { Charsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(b)).toString().removePrefix("\ufeff") } catch (_: java.nio.charset.CharacterCodingException) { String(b, charset("windows-1252")) }
  }

  /** A proxy of the Wi-Fi would look for these addresses on itself. Everything else goes on as it was. */
  internal class Direct(private val others: ProxySelector) : ProxySelector() {
    override fun select(uri: URI): List<Proxy> = if (uri.host == "127.0.0.1" && uri.port == server?.port) listOf(Proxy.NO_PROXY) else others.select(uri)
    override fun connectFailed(uri: URI, address: SocketAddress, e: IOException) = others.connectFailed(uri, address, e)
    companion object {
      /** Android puts its own back when the network changes. */
      fun use() { val now = getDefault(); if (now != null && now !is Direct) setDefault(Direct(now)) }
    }
  }

  /** For the TV, which cannot reach the server above. */
  internal fun shared(address: String): Shared? = shared[address]

  /** After signing in again, or when a computer is forgotten. */
  fun forget(id: String) {
    synchronized(this) { lines.remove(id)?.smb?.close() }
    known.keys.filter { it.startsWith("$id\n") }.forEach { known.remove(it) }
  }

  private fun typeOf(extension: String) = when (extension) {
    "mkv" -> "video/x-matroska"; "webm" -> "video/webm"; "avi" -> "video/x-msvideo"; "ts", "m2ts" -> "video/mp2t"; "mov" -> "video/quicktime"; "3gp" -> "video/3gpp"; "mpg", "mpeg" -> "video/mpeg"
    "mp3" -> "audio/mpeg"; "m4a" -> "audio/mp4"; "aac" -> "audio/aac"; "flac" -> "audio/flac"; "ogg", "oga", "opus" -> "audio/ogg"; "wav" -> "audio/wav"; "mka" -> "audio/x-matroska"
    "srt", "vtt" -> "text/plain; charset=utf-8"
    else -> "video/mp4"
  }

  /** What media servers such as Plex, Jellyfin, Windows and network drives tell about their films and music. */
  internal object Library {
    fun browse(location: String, id: String): List<HomeFile> {
      val (kind, control) = Dlna.read(location).control("ContentDirectory") ?: throw IOException("It shares nothing")
      val all = ArrayList<HomeFile>()
      while (all.size < 10_000) {
        val answer = soapTo(control, kind, "Browse", "ObjectID" to id, "BrowseFlag" to "BrowseDirectChildren", "Filter" to "*", "StartingIndex" to "${all.size}", "RequestedCount" to "500", "SortCriteria" to "")
        val given = tag(answer, "NumberReturned")?.toIntOrNull() ?: 0
        val page = read(tag(answer, "Result").orEmpty())
        all += page
        if (given == 0 || page.size < given || all.size >= (tag(answer, "TotalMatches")?.toIntOrNull() ?: 0)) break
      }
      return all.filter { it.folder || it.address.isNotEmpty() }
    }

    private val entries = Regex("<(container|item)\\s([^>]*)>(.*?)</\\1>", RegexOption.DOT_MATCHES_ALL)
    private val places = Regex("<res\\s([^>]*)>(.*?)</res>", RegexOption.DOT_MATCHES_ALL)
    fun read(didl: String): List<HomeFile> = entries.findAll(didl).map { found ->
      val (kind, about, inside) = found.destructured
      val id = plain(attribute(about, "id"))
      val name = plain(inner(inside, "title").orEmpty()).ifEmpty { "Unnamed" }
      if (kind == "container") return@map HomeFile(id, name, true)
      // The file as it is, rather than one that the server makes smaller while it plays.
      val res = places.findAll(inside).filter { r -> attribute(r.groupValues[1], "protocolInfo").let { it.startsWith("http-get:") && (":video/" in it || ":audio/" in it) } }
        .minByOrNull { if ("DLNA.ORG_CI=1" in it.groupValues[1]) 1 else 0 }
      val facts = res?.groupValues?.get(1).orEmpty()
      val size = attribute(facts, "resolution").split('x')
      HomeFile(
        id, name, false, attribute(facts, "size").toLongOrNull() ?: 0, dateOf(tag(inside, "date").orEmpty()), plain(res?.groupValues?.get(2).orEmpty()), seconds(attribute(facts, "duration")),
        size[0].toIntOrNull() ?: 0, size.getOrNull(1)?.toIntOrNull() ?: 0, ":audio/" in facts, plain(inner(inside, "artist") ?: inner(inside, "creator").orEmpty()),
        plain(Regex("<sec:CaptionInfo(?:Ex)?[^>]*>(.*?)</").find(inside)?.groupValues?.get(1).orEmpty())
      )
    }.toList()
    private fun attribute(text: String, name: String) = Regex("(?:^|\\s)$name=\"([^\"]*)\"").find(text)?.groupValues?.get(1).orEmpty()
    private fun plain(text: String) = Regex("&(#x?[0-9a-fA-F]+|lt|gt|quot|apos|amp);").replace(text) {
      when (val e = it.groupValues[1]) { "lt" -> "<"; "gt" -> ">"; "quot" -> "\""; "apos" -> "'"; "amp" -> "&"
        else -> runCatching { String(Character.toChars(if (e[1] == 'x') e.drop(2).toInt(16) else e.drop(1).toInt())) }.getOrDefault("") }
    }.trim()
    private fun dateOf(text: String) = Regex("(\\d{4})-(\\d\\d)-(\\d\\d)").find(text)?.destructured?.let { (y, m, d) -> java.util.GregorianCalendar(y.toInt(), m.toInt() - 1, d.toInt()).timeInMillis } ?: 0
  }
}
