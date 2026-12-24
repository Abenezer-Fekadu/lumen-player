package app.lumen.media

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** Little-endian bytes, as Windows writes them. */
internal class Bytes {
  private val out = ByteArrayOutputStream()
  val size get() = out.size()
  fun u8(v: Int) = apply { out.write(v) }
  fun u16(v: Int) = u8(v and 255).u8(v ushr 8 and 255)
  fun u32(v: Int) = u16(v and 0xffff).u16(v ushr 16)
  fun u32(v: Long) = u32(v.toInt())
  fun u64(v: Long) = u32(v.toInt()).u32((v ushr 32).toInt())
  fun raw(v: ByteArray) = apply { out.write(v, 0, v.size) }
  fun zeros(n: Int) = raw(ByteArray(n))
  fun align(n: Int) = zeros((n - size % n) % n)
  fun done(): ByteArray = out.toByteArray()
}
internal fun ByteArray.little(): ByteBuffer = ByteBuffer.wrap(this).order(ByteOrder.LITTLE_ENDIAN)
internal fun ByteArray.u16(at: Int) = (this[at].toInt() and 255) or (this[at + 1].toInt() and 255 shl 8)
internal fun ByteArray.i32(at: Int) = little().getInt(at)
internal fun ByteArray.i64(at: Int) = little().getLong(at)
internal val String.wide get() = toByteArray(Charsets.UTF_16LE)
internal fun hmac(kind: String, key: ByteArray, vararg parts: ByteArray): ByteArray =
  Mac.getInstance(kind).run { init(SecretKeySpec(key, kind)); parts.forEach { update(it) }; doFinal() }

/** Android has no MD4, which Windows still keeps passwords in. Only used for that. */
internal fun md4(data: ByteArray): ByteArray {
  val zeros = ((55 - data.size) % 64 + 64) % 64
  val text = Bytes().raw(data).u8(0x80).zeros(zeros).u64(data.size * 8L).done().little()
  var a = 0x67452301; var b = 0xefcdab89.toInt(); var c = 0x98badcfe.toInt(); var d = 0x10325476
  val x = IntArray(16)
  while (text.hasRemaining()) {
    for (i in x.indices) x[i] = text.getInt()
    val (a0, b0, c0, d0) = listOf(a, b, c, d)
    fun step(mix: Int, k: Int, add: Int, by: Int) { val t = (a + mix + x[k] + add).rotateLeft(by); a = d; d = c; c = b; b = t }
    for (i in 0..15) step((b and c) or (b.inv() and d), i, 0, intArrayOf(3, 7, 11, 19)[i % 4])
    for (i in 0..15) step((b and c) or (b and d) or (c and d), i % 4 * 4 + i / 4, 0x5a827999, intArrayOf(3, 5, 9, 13)[i % 4])
    for (i in 0..15) step(b xor c xor d, intArrayOf(0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15)[i], 0x6ed9eba1, intArrayOf(3, 9, 11, 15)[i % 4])
    a += a0; b += b0; c += c0; d += d0
  }
  return Bytes().u32(a).u32(b).u32(c).u32(d).done()
}

internal fun rc4(key: ByteArray, data: ByteArray): ByteArray {
  val s = IntArray(256) { it }
  var j = 0
  for (i in 0..255) { j = (j + s[i] + (key[i % key.size].toInt() and 255)) and 255; s[i] = s[j].also { s[j] = s[i] } }
  var i = 0; j = 0
  return ByteArray(data.size) { n -> i = (i + 1) and 255; j = (j + s[i]) and 255; s[i] = s[j].also { s[j] = s[i] }; (data[n].toInt() xor s[(s[i] + s[j]) and 255]).toByte() }
}

/** Proves to a computer that the viewer knows the password, without sending it. NTLM version 2 only. An empty name means nobody in particular. */
internal class Ntlm(user: String, private val password: String, domain: String = "") {
  private val nobody = user.isEmpty()
  // DOMAIN\name, as Windows writes it.
  private val domain = domain.ifEmpty { user.substringBefore('\\', "") }
  private val user = user.substringAfter('\\')
  /** Signs what follows. */
  var key = ByteArray(16)
    private set
  private val flags = if (nobody) 0x22888a15 else 0x62888215

  val hello: ByteArray = Bytes().raw(MARK).u32(1).u32(flags).zeros(16).u32(0).u32(0).done()

  /** `challenge` may have other bytes before it. */
  fun answer(challenge: ByteArray, random: SecureRandom = SecureRandom()): ByteArray {
    val start = challenge.find(MARK)
    require(start >= 0) { "The computer did not answer as expected" }
    val said = challenge.copyOfRange(start, challenge.size)
    val task = said.copyOfRange(24, 32)
    val info = said.copyOfRange(said.i32(44), said.i32(44) + said.u16(40))
    val nt: ByteArray
    val lm: ByteArray
    var secret = ByteArray(0)
    if (nobody) { nt = ByteArray(0); lm = ByteArray(1); key = ByteArray(16) } else {
      val own = ByteArray(8).also(random::nextBytes)
      // What the computer told, with its time and a promise that the whole talk is sealed below.
      val told = Bytes()
      var time = (System.currentTimeMillis() + 11_644_473_600_000L) * 10_000
      var at = 0
      while (at + 4 <= info.size) {
        val id = info.u16(at)
        val size = info.u16(at + 2)
        if (id == 0) break
        if (id == 7) time = info.i64(at + 4)
        if (id != 6) told.raw(info.copyOfRange(at, at + 4 + size))
        at += 4 + size
      }
      told.u16(6).u16(4).u32(2).u32(0)
      val base = hmac("HmacMD5", md4(password.wide), (user.uppercase() + domain).wide)
      val blob = Bytes().u8(1).u8(1).zeros(6).u64(time).raw(own).u32(0).raw(told.done()).u32(0).done()
      val proof = hmac("HmacMD5", base, task, blob)
      nt = proof + blob
      lm = ByteArray(24)
      val sealing = hmac("HmacMD5", base, proof)
      key = ByteArray(16).also(random::nextBytes)
      secret = rc4(sealing, key)
    }
    val parts = listOf(lm, nt, domain.wide, user.wide, "LUMEN".wide, secret)
    val order = listOf(2, 3, 4, 0, 1, 5) // names first, as Windows does
    val places = IntArray(parts.size)
    var next = 88
    for (i in order) { places[i] = next; next += parts[i].size }
    val head = Bytes().raw(MARK).u32(3)
    parts.forEachIndexed { i, p -> head.u16(p.size).u16(p.size).u32(places[i]) }
    head.u32(flags).raw(byteArrayOf(10, 0, 0, 0, 0, 0, 0, 15)).zeros(16)
    val all = head.also { h -> order.forEach { h.raw(parts[it]) } }.done()
    if (!nobody) hmac("HmacMD5", key, hello, said.copyOfRange(0, sizeOf(said)), all).copyInto(all, 72)
    return all
  }

  /** The first signature with the new key, over something both sides know. Only for a person with a password. */
  fun seal(text: ByteArray): ByteArray? {
    if (nobody) return null
    fun derived(use: String) = MessageDigest.getInstance("MD5").digest(key + "session key to client-to-server $use key magic constant\u0000".toByteArray())
    return Bytes().u32(1).raw(rc4(derived("sealing"), hmac("HmacMD5", derived("signing"), ByteArray(4), text).copyOf(8))).u32(0).done()
  }

  companion object {
    val MARK = "NTLMSSP\u0000".toByteArray()
    /** The name of the computer that asks, or ''. */
    fun nameIn(challenge: ByteArray): String = runCatching {
      val said = challenge.copyOfRange(challenge.find(MARK), challenge.size)
      var at = said.i32(44)
      while (said.u16(at) !in 0..1) at += 4 + said.u16(at + 2)
      if (said.u16(at) == 1) String(said, at + 4, said.u16(at + 2), Charsets.UTF_16LE) else ""
    }.getOrDefault("")
    /** The challenge ends with the last thing it points to. */
    private fun sizeOf(said: ByteArray) = maxOf(48, said.i32(16) + said.u16(12), said.i32(44) + said.u16(40))
  }
}
internal fun ByteArray.find(what: ByteArray): Int = (0..size - what.size).firstOrNull { i -> what.indices.all { this[i + it] == what[it] } } ?: -1

/** The envelope around it, in which both sides agree on NTLM. */
internal object Spnego {
  private fun der(tag: Int, vararg inside: ByteArray): ByteArray {
    val n = inside.sumOf { it.size }
    val length = when { n < 128 -> byteArrayOf(n.toByte()); n < 256 -> byteArrayOf(0x81.toByte(), n.toByte()); else -> byteArrayOf(0x82.toByte(), (n shr 8).toByte(), n.toByte()) }
    return inside.fold(byteArrayOf(tag.toByte()) + length) { all, x -> all + x }
  }
  private fun hex(text: String) = text.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
  private val SPNEGO = hex("06062b0601050502")
  private val NTLM = hex("060a2b06010401823702020a")
  /** What was offered, which is sealed at the end so that nobody could take the better ways out. */
  val offer = der(0x30, NTLM)
  fun first(token: ByteArray) = der(0x60, SPNEGO, der(0xa0, der(0x30, der(0xa0, offer), der(0xa2, der(0x04, token)))))
  fun then(token: ByteArray, seal: ByteArray?) = der(0xa1, der(0x30, der(0xa2, der(0x04, token)), seal?.let { der(0xa3, der(0x04, it)) } ?: ByteArray(0)))
}
