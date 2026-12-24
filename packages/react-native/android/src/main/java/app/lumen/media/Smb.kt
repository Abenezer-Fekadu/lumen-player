package app.lumen.media

import java.io.Closeable
import java.io.DataInputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.util.UUID

/** `denied`: the name or password was wrong, or that person may not go there. */
class SmbException(message: String, val status: Int) : IOException(message) {
  val denied get() = status in intArrayOf(ACCESS_DENIED, 0xC000006D.toInt(), 0xC000006E.toInt(), 0xC0000072.toInt(), 0xC0000064.toInt(), 0xC000006A.toInt(), 0xC0000071.toInt(), 0xC0000234.toInt(), 0xC000006F.toInt(), 0xC0000070.toInt(), 0xC0000193.toInt(), 0xC0000224.toInt(), 0xC000015B.toInt(), 0xC0000203.toInt())
  /** The folder or file, or the share it is in. */
  val gone get() = status in intArrayOf(0xC0000034.toInt(), 0xC000003A.toInt(), 0xC00000CC.toInt(), 0xC000000F.toInt())
  internal companion object { const val ACCESS_DENIED = 0xC0000022.toInt() }
}
class SmbFile(val name: String, val folder: Boolean, val size: Long, /** Milliseconds since 1970. */ val modified: Long)

/**
 * Reads shared folders of Windows, Macs, Linux and network drives. Just that: it cannot change anything there.
 * Speaks SMB 2.0 and 2.1, which all of them understand, with signatures where the computer wants them. Never the unsafe SMB 1.
 * One question at a time, from any thread.
 */
class Smb(private val host: String, port: Int = 445, user: String = "", password: String = "", timeout: Int = 6000, /** Only ask for its name. */ look: Boolean = false) : Closeable {
  /** What the computer calls itself. */
  var name = ""
    private set
  private val socket = Socket()
  private val input: DataInputStream
  private var number = 0L
  private var credits = 1
  private var session = 0L
  private var signing: ByteArray? = null
  private var large = false
  private var readable = 65536
  private val trees = HashMap<String, Int>()
  @Volatile var open = true
    private set

  init {
    try {
      socket.tcpNoDelay = true
      socket.connect(InetSocketAddress(host, port), timeout)
      socket.soTimeout = 15_000
      input = DataInputStream(socket.getInputStream().buffered(1 shl 17))
      login(user, password, look)
    } catch (e: Throwable) { close(); throw e }
  }

  private fun login(user: String, password: String, look: Boolean) {
    val hello = ask(NEGOTIATE, Bytes().u16(36).u16(2).u16(1).u16(0).u32(0).raw(id(UUID.randomUUID())).u64(0).u16(0x202).u16(0x210).done(), 0)
    val must = hello.body.u16(2) and 2 != 0
    large = hello.body.u16(4) == 0x210 && hello.body.i32(24) and 4 != 0
    readable = hello.body.i32(32).coerceIn(4096, if (large) MOST else 65536)
    val ntlm = Ntlm(user, password)
    fun setup(token: ByteArray) = ask(SETUP, Bytes().u16(25).u8(0).u8(1).u32(0).u32(0).u16(64 + 24).u16(token.size).u64(0).raw(token).done(), 0, MORE)
    val one = setup(Spnego.first(ntlm.hello))
    session = one.session
    if (one.status == MORE) name = Ntlm.nameIn(one.buffer(4))
    if (look) return close()
    val two = if (one.status == MORE) ntlm.answer(one.buffer(4)).let { setup(Spnego.then(it, ntlm.seal(Spnego.offer))) } else one
    if (two.status != 0) throw problem(two.status)
    // A guest or nobody has no password to sign with.
    val guest = two.body.u16(2) and 3 != 0
    if (!guest && user.isNotEmpty()) { if (must) signing = ntlm.key }
    else if (user.isNotEmpty() && password.isNotEmpty() && guest) throw SmbException("The name or password is wrong", 0xC000006D.toInt())
  }

  // ---- what it can do ----

  /** The names of what is shared, without printers and what Windows hides. */
  fun shares(): List<String> {
    val tree = tree("IPC$")
    val pipe = create(tree, "srvsvc", 0x12019f, 0)
    try {
      write(tree, pipe.id, Shares.bind)
      read(tree, pipe.id, 0, 4280)
      write(tree, pipe.id, Shares.ask("\\\\$host"))
      val all = Bytes()
      do {
        var part = read(tree, pipe.id, 0, 65536)
        // One piece of the answer can come in several goes.
        while (part.size < 10 || part.size < part.u16(8)) part += read(tree, pipe.id, 0, 65536).also { if (it.isEmpty()) throw IOException("The list of shares broke off") }
        if (part[2].toInt() != 2) throw IOException("The computer does not list its shares")
        var at = 0
        var last = false
        while (at + 24 <= part.size) { val size = part.u16(at + 8); all.raw(part.copyOfRange(at + 24, at + size)); last = part[at + 3].toInt() and 2 != 0; at += size }
      } while (!last)
      return Shares.read(all.done())
    } finally { runCatching { close(tree, pipe.id) } }
  }

  /** `path` is a share with folders in it, as in `Films/Old ones`. */
  fun list(path: String): List<SmbFile> {
    val (share, inside) = split(path)
    val tree = tree(share)
    val folder = create(tree, inside, 0x100081, 1)
    try {
      val found = ArrayList<SmbFile>()
      while (true) {
        val name = "*".wide
        val answer = ask(LIST, Bytes().u16(33).u8(1).u8(0).u32(0).raw(folder.id).u16(64 + 32).u16(name.size).u32(65536).raw(name).done(), tree, NO_MORE)
        if (answer.status == NO_MORE) return found
        val list = answer.buffer32(2)
        var at = 0
        while (true) {
          val kind = list.i32(at + 56)
          val file = String(list, at + 64, list.i32(at + 60), Charsets.UTF_16LE)
          // Neither what is hidden nor the ways up.
          if (file != "." && file != ".." && kind and 6 == 0) found.add(SmbFile(file, kind and 16 != 0, list.i64(at + 40), list.i64(at + 24) / 10_000 - 11_644_473_600_000L))
          val next = list.i32(at)
          if (next == 0) break
          at += next
        }
      }
    } finally { runCatching { close(tree, folder.id) } }
  }

  inner class Opened internal constructor(private val tree: Int, private val id: ByteArray, val size: Long) : Closeable {
    fun read(at: Long, most: Int): ByteArray = read(tree, id, at, minOf(most.toLong(), size - at).toInt())
    override fun close() { if (open) runCatching { close(tree, id) } }
  }
  fun open(path: String): Opened {
    val (share, inside) = split(path)
    val tree = tree(share)
    return create(tree, inside, 0x120089, 0x40).let { Opened(tree, it.id, it.size) }
  }

  override fun close() { open = false; runCatching { socket.close() } }

  // ---- the questions behind them ----

  private fun split(path: String) = path.trim('/').let { it.substringBefore('/') to it.substringAfter('/', "").replace('/', '\\') }

  @Synchronized private fun tree(share: String): Int = trees.getOrPut(share) {
    val name = "\\\\$host\\$share".wide
    ask(TREE, Bytes().u16(9).u16(0).u16(64 + 8).u16(name.size).raw(name).done(), 0).tree
  }

  private class Handle(val id: ByteArray, val size: Long)
  private fun create(tree: Int, path: String, access: Int, options: Int): Handle {
    val name = path.wide
    val body = Bytes().u16(57).u8(0).u8(0).u32(2).u64(0).u64(0).u32(access).u32(0).u32(7).u32(1).u32(options)
      .u16(64 + 56).u16(name.size).u32(0).u32(0).raw(if (name.isEmpty()) ByteArray(1) else name).done()
    return ask(CREATE, body, tree).body.let { Handle(it.copyOfRange(64, 80), it.i64(48)) }
  }
  private fun close(tree: Int, id: ByteArray) { ask(CLOSE, Bytes().u16(24).u16(0).u32(0).raw(id).done(), tree) }
  private fun write(tree: Int, id: ByteArray, data: ByteArray) {
    ask(WRITE, Bytes().u16(49).u16(64 + 48).u32(data.size).u64(0).raw(id).u32(0).u32(0).u16(0).u16(0).u32(0).raw(data).done(), tree)
  }
  private fun read(tree: Int, id: ByteArray, at: Long, most: Int): ByteArray {
    if (most <= 0) return ByteArray(0)
    val size = synchronized(this) { minOf(most, readable, maxOf(1, credits) * 65536) }
    val answer = ask(READ, Bytes().u16(49).u8(0x50).u8(0).u32(size).u64(at).raw(id).u32(0).u32(0).u32(0).u16(0).u16(0).u8(0).done(), tree, END, OVERFLOW, cost = (size - 1) / 65536 + 1)
    if (answer.status == END) return ByteArray(0)
    val from = (answer.body[2].toInt() and 255) - 64
    return answer.body.copyOfRange(from, from + answer.body.i32(4))
  }

  private class Answer(val status: Int, val session: Long, val tree: Int, val body: ByteArray) {
    fun buffer(at: Int) = body.u16(at).let { body.copyOfRange(it - 64, it - 64 + body.u16(at + 2)) }
    fun buffer32(at: Int) = body.u16(at).let { body.copyOfRange(it - 64, it - 64 + body.i32(at + 2)) }
  }

  /** Sends one question and waits for its answer. Any status but 0 and `fine` is thrown. */
  @Synchronized private fun ask(command: Int, body: ByteArray, tree: Int, vararg fine: Int, cost: Int = 1): Answer {
    if (!open) throw IOException("The connection is closed")
    try {
      val mine = number
      number += cost
      val key = signing
      val packet = Bytes().u32(0x424d53fe).u16(64).u16(if (large) cost else 0).u32(0).u16(command).u16(cost + 32).u32(if (key != null) 8 else 0).u32(0)
        .u64(mine).u32(0xfeff).u32(tree).u64(session).zeros(16).raw(body).done()
      if (key != null) hmac("HmacSHA256", key, packet).copyInto(packet, 48, 0, 16)
      credits -= cost
      // In one piece, or two of them wait for each other.
      val framed = byteArrayOf(0, (packet.size shr 16).toByte(), (packet.size shr 8).toByte(), packet.size.toByte()) + packet
      socket.getOutputStream().run { write(framed); flush() }
      while (true) {
        val size = input.readInt() and 0xffffff
        if (size < 64 || size > MOST + 65536) throw IOException("The computer answered strangely")
        val head = ByteArray(64).also(input::readFully)
        val rest = ByteArray(size - 64).also(input::readFully)
        if (head.i32(0) != 0x424d53fe) throw IOException("The computer answered strangely")
        credits += head.u16(14)
        val status = head.i32(8)
        // Something it says by itself, or that it needs a while.
        if (head.i64(24) != mine || status == PENDING) continue
        if (key != null) {
          val signature = head.copyOfRange(48, 64)
          head.fill(0, 48, 64)
          if (!java.security.MessageDigest.isEqual(signature, hmac("HmacSHA256", key, head, rest).copyOf(16))) throw IOException("The answer was changed on its way")
        }
        if (status != 0 && status !in fine) throw problem(status)
        return Answer(status, head.i64(40), head.i32(36), rest)
      }
    } catch (e: SmbException) { throw e } catch (e: Exception) { close(); throw if (e is IOException) e else IOException("The computer answered strangely", e) }
  }

  private fun problem(status: Int) = SmbException("The computer refused: %08x".format(status), status)

  companion object {
    private const val NEGOTIATE = 0; private const val SETUP = 1; private const val TREE = 3; private const val CREATE = 5; private const val CLOSE = 6
    private const val READ = 8; private const val WRITE = 9; private const val LIST = 14
    private const val MORE = 0xC0000016.toInt(); private const val PENDING = 0x103; private const val END = 0xC0000011.toInt()
    private const val NO_MORE = 0x80000006.toInt(); private const val OVERFLOW = 0x80000005.toInt()
    private const val MOST = 1 shl 20
    private fun id(id: UUID) = Bytes().u64(id.mostSignificantBits).u64(id.leastSignificantBits).done()
  }
}

/** The list of shares comes from an old service of Windows with a language of its own (MS-SRVS). */
internal object Shares {
  private fun hex(text: String) = text.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
  private fun packet(kind: Int, body: ByteArray) = Bytes().u8(5).u8(0).u8(kind).u8(3).u32(0x10).u16(body.size + 16).u16(0).u32(1).raw(body).done()
  val bind = packet(11, Bytes().u16(4280).u16(4280).u32(0).u32(1).u16(0).u16(1)
    .raw(hex("c84f324b7016d30112785a47bf6ee188")).u32(3).raw(hex("045d888aeb1cc9119fe808002b104860")).u32(2).done())

  fun ask(server: String): ByteArray {
    val n = server.length + 1
    val said = Bytes().u32(0x20000).u32(n).u32(0).u32(n).raw(server.wide).u16(0).align(4)
      .u32(1).u32(1).u32(0x20004).u32(0).u32(0).u32(-1).u32(0x20008).u32(0).done()
    return packet(0, Bytes().u32(said.size).u16(0).u16(15).raw(said).done())
  }

  fun read(said: ByteArray): List<String> {
    if (said.size < 24 || said.i32(8) == 0 || said.i32(16) == 0) {
      if (said.size >= 4 && said.i32(said.size - 4) == 5) throw SmbException("Access denied", SmbException.ACCESS_DENIED)
      return emptyList()
    }
    val count = said.i32(12)
    var at = 24 + count * 12
    fun text(): String {
      val n = said.i32(at + 8)
      val text = String(said, at + 12, n * 2, Charsets.UTF_16LE).trimEnd('\u0000')
      at = (at + 12 + n * 2 + 3) / 4 * 4
      return text
    }
    return (0 until count).mapNotNull { i ->
      val row = 24 + i * 12
      val name = if (said.i32(row) != 0) text() else ""
      if (said.i32(row + 8) != 0) text()
      name.takeIf { said.i32(row + 4) == 0 && !it.endsWith("$") && it.isNotEmpty() }
    }
  }
}

/** Reads on through a file. When the connection broke, `connect` gives a new one, once in a row. */
internal class SmbStream(private var at: Long, private val connect: (Boolean) -> Smb.Opened) : InputStream() {
  private var file: Smb.Opened? = null
  private var piece = ByteArray(0)
  private var used = 0
  private var next = 65536

  private fun fill(): Boolean {
    if (used < piece.size) return true
    for (again in listOf(false, true)) {
      try {
        val from = file ?: connect(again).also { file = it }
        if (at >= from.size) return false
        piece = from.read(at, next)
        if (piece.isEmpty()) throw EOFException("The file ended early")
        break
      } catch (e: SmbException) { throw e } catch (e: IOException) { file = null; if (again) throw e }
    }
    at += piece.size
    used = 0
    // Players often look at a few bytes and go elsewhere, so it starts small.
    next = minOf(next * 2, 1 shl 20)
    return true
  }
  override fun read(): Int = if (fill()) piece[used++].toInt() and 255 else -1
  override fun read(to: ByteArray, offset: Int, length: Int): Int {
    if (length == 0) return 0
    if (!fill()) return -1
    val n = minOf(length, piece.size - used)
    piece.copyInto(to, offset, used, used + n)
    used += n
    return n
  }
  override fun close() { file?.close(); file = null }
}
