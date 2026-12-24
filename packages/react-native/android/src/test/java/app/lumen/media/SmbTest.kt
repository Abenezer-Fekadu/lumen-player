package app.lumen.media

import java.io.File
import java.security.MessageDigest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Test

class SmbTest {
  private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

  @Test fun hashesAsWritten() {
    assertEquals("31d6cfe0d16ae931b73c59d7e0c089c0", hex(md4(ByteArray(0))))
    assertEquals("a448017aaf21d8525fc10ae87aa6729d", hex(md4("abc".toByteArray())))
    assertEquals("e33b4ddc9c38f2199c3e7b164fcc0536", hex(md4("12345678901234567890123456789012345678901234567890123456789012345678901234567890".toByteArray())))
    assertEquals("bbf316e8d940af0ad3", hex(rc4("Key".toByteArray(), "Plaintext".toByteArray())))
    // The example of Microsoft: a password, and what it becomes for a person of a domain.
    assertEquals("0c868a403bfd7a93a3001ef22ef02e3f", hex(hmac("HmacMD5", md4("Password".wide), ("USER" + "Domain").wide)))
  }

  /** Against a real server: LUMEN_SMB=host:port:person:password with the shares that tests/smb.sh makes. */
  private val server = System.getenv("LUMEN_SMB")?.split(':')
  private fun connect(user: String? = null, password: String? = null): Smb {
    assumeTrue(server != null)
    val (host, port, name, word) = server!!
    return Smb(host, port.toInt(), user ?: name, password ?: word)
  }
  private fun sum(b: ByteArray) = hex(MessageDigest.getInstance("MD5").digest(b))

  @Test fun listsAndReads() = connect().use { smb ->
    assertEquals(listOf("Films", "Open"), smb.shares().sorted())
    val films = smb.list("Films")
    assertEquals(listOf("Old ones", "big.mp4", "ትዝታ.mp3"), films.map { it.name }.sorted())
    assertTrue(films.first { it.name == "Old ones" }.folder)
    assertEquals(500, smb.list("Films/Old ones").size)
    val file = File(System.getenv("LUMEN_SMB_FILES"), "films/big.mp4")
    val big = films.first { it.name == "big.mp4" }
    assertEquals(file.length(), big.size)
    assertEquals(file.lastModified() / 1000, big.modified / 1000)
    val began = System.nanoTime()
    val all = SmbStream(0) { smb.open("Films/big.mp4") }.use { it.readBytes() }
    println("SMB: ${all.size / 1e6} MB in ${(System.nanoTime() - began) / 1e9} s")
    assertEquals(sum(file.readBytes()), sum(all))
    val from = 12_345_678L
    assertArrayEquals(file.readBytes().copyOfRange(from.toInt(), from.toInt() + 5000), SmbStream(from) { smb.open("Films/big.mp4") }.use { s -> ByteArray(5000).also { java.io.DataInputStream(s).readFully(it) } })
  }

  @Test fun servesSeveralAtOnce() = connect().use { smb ->
    val whole = File(System.getenv("LUMEN_SMB_FILES"), "films/big.mp4").readBytes()
    val wrong = java.util.concurrent.atomic.AtomicInteger()
    (0 until 6).map { n -> kotlin.concurrent.thread { runCatching { SmbStream(n * 1_000_000L) { smb.open("Films/big.mp4") }.use { s -> val part = ByteArray(8_000_000).also { java.io.DataInputStream(s).readFully(it) }; if (!part.contentEquals(whole.copyOfRange(n * 1_000_000, n * 1_000_000 + part.size))) error("different") } }.onFailure { wrong.incrementAndGet() } } }.forEach { it.join() }
    assertEquals(0, wrong.get())
  }

  @Test fun goesOnAfterALostConnection() {
    var smb = connect()
    val stream = SmbStream(0) { again -> if (again) smb = connect(); smb.open("Films/big.mp4") }
    val bytes = java.io.ByteArrayOutputStream()
    stream.use { s -> val piece = ByteArray(100_000); while (true) { val n = s.read(piece); if (n < 0) break; bytes.write(piece, 0, n); if (bytes.size() in 3_000_000..3_099_999) smb.close() } }
    smb.close()
    assertEquals(sum(File(System.getenv("LUMEN_SMB_FILES"), "films/big.mp4").readBytes()), sum(bytes.toByteArray()))
  }

  @Test fun saysWhoMayNot() {
    for ((name, word) in listOf(server?.get(2) to "wrong", "stranger" to "wrong")) try { connect(name, word).use { fail("let $name in") } } catch (e: SmbException) { assertTrue(e.denied) }
    // Without a name, only what is for everyone.
    connect("", "").use { smb ->
      assertEquals(listOf("free.mp4"), smb.list("Open").map { it.name })
      try { smb.list("Films"); fail("showed the films") } catch (e: SmbException) { assertTrue(e.message, e.denied) }
      assertTrue(smb.open)
    }
    connect("Guest", "").use { assertEquals(1, it.list("Open").size); assertEquals(listOf("Films", "Open"), it.shares().sorted()) }
    connect("", "").use { assertEquals(listOf("Films", "Open"), it.shares().sorted()) }
    connect().use { try { it.list("Films/Nothing"); fail() } catch (e: SmbException) { assertTrue(e.message, e.gone && !e.denied) } }
  }
}
