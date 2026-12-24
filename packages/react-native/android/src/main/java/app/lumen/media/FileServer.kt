package app.lumen.media

import java.io.BufferedInputStream
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/** Something a TV may fetch. `open` starts reading at an offset. */
class Shared(val type: String, val length: Long, val open: (Long) -> InputStream)

/**
 * Gives files of this phone to the TV. It only knows what was shared, under addresses that cannot be guessed,
 * and only runs while casting.
 */
class FileServer(address: InetAddress) {
  private val socket = ServerSocket(0, 20, address)
  private val threads = Executors.newCachedThreadPool()
  private val shared = ConcurrentHashMap<String, Shared>()
  private val count = AtomicInteger()
  val port get() = socket.localPort
  private val base = "http://${address.hostAddress}:${socket.localPort}"

  /** Whether anyone came for a file. */
  @Volatile var asked = false
    private set

  init {
    threads.execute {
      while (!socket.isClosed) {
        try {
          val client = socket.accept()
          threads.execute { client.use { try { answer(it) } catch (_: Exception) { /* the TV hung up */ } } }
        } catch (_: SocketException) { /* closed */ }
      }
    }
  }

  /** Returns the address of `what`. */
  fun share(what: Shared, extension: String): String {
    val path = "/${UUID.randomUUID().toString().replace("-", "")}/${count.incrementAndGet()}.$extension"
    shared[path] = what
    return base + path
  }

  fun clear() = shared.clear()

  fun close() {
    socket.close()
    shared.clear()
    threads.shutdownNow()
  }

  private fun answer(client: Socket) {
    client.soTimeout = 20_000
    val input = BufferedInputStream(client.getInputStream())
    val first = line(input) ?: return
    val (method, path) = first.split(' ').let { if (it.size < 2) return else it[0] to it[1].substringBefore('?') }
    var range: String? = null
    var lines = 0
    while (true) {
      val header = line(input) ?: return
      if (header.isEmpty()) break
      if (++lines > 100) return
      if (header.startsWith("range:", ignoreCase = true)) range = header.substringAfter(':').trim()
    }
    val out = client.getOutputStream()
    fun head(status: String, vararg headers: String) {
      val all = listOf("HTTP/1.1 $status", *headers, "Access-Control-Allow-Origin: *", "Access-Control-Allow-Headers: Range, Content-Type, Accept-Encoding", "Connection: close", "", "")
      out.write(all.joinToString("\r\n").toByteArray())
    }
    if (method == "OPTIONS") return head("204 No Content", "Access-Control-Allow-Methods: GET, HEAD, OPTIONS",
      // The player on a Chromecast is a web page, and browsers ask before such a page may reach into a home network.
      "Access-Control-Allow-Private-Network: true")
    val what = shared[path]
    if (what == null || (method != "GET" && method != "HEAD")) return head("404 Not Found", "Content-Length: 0")

    var from = 0L
    var to = what.length - 1
    asked = true
    val part = range?.let { Regex("bytes=(\\d*)-(\\d*)").find(it) }
    if (part != null) {
      val (a, b) = part.destructured
      if (a.isEmpty()) from = maxOf(0, what.length - (b.toLongOrNull() ?: 0))
      else { from = a.toLongOrNull() ?: 0; if (b.isNotEmpty()) to = minOf(to, b.toLongOrNull() ?: to) }
      if (from > to) return head("416 Range Not Satisfiable", "Content-Range: bytes */${what.length}", "Content-Length: 0")
    }
    val left = to - from + 1
    head(
      if (part != null) "206 Partial Content" else "200 OK",
      *listOfNotNull(
        "Content-Type: ${what.type}", "Content-Length: $left", "Accept-Ranges: bytes",
        if (part != null) "Content-Range: bytes $from-$to/${what.length}" else null,
        // What DLNA devices look for: seeking by bytes is possible, and nothing was converted.
        "transferMode.dlna.org: Streaming", "contentFeatures.dlna.org: DLNA.ORG_OP=01;DLNA.ORG_CI=0"
      ).toTypedArray()
    )
    if (method == "HEAD") return
    // A paused TV stops reading, which can take as long as it likes.
    client.soTimeout = 0
    what.open(from).use { file ->
      val piece = ByteArray(128 * 1024)
      var rest = left
      while (rest > 0) {
        val n = file.read(piece, 0, minOf(piece.size.toLong(), rest).toInt())
        if (n < 0) break
        out.write(piece, 0, n)
        rest -= n
      }
    }
    out.flush()
  }

  private fun line(input: InputStream): String? {
    val text = StringBuilder()
    while (true) {
      val b = input.read()
      if (b < 0) return null
      if (b == '\n'.code) return text.toString().trimEnd('\r')
      if (text.length > 8000) return null
      text.append(b.toChar())
    }
  }
}
