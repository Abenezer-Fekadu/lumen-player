package app.lumen.media

import java.io.File
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.Proxy
import java.net.URL
import java.util.concurrent.CopyOnWriteArrayList
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Test

class HomesTest {
  @Test fun readsWhatAMediaServerTells() {
    val all = Homes.Library.read("""<DIDL-Lite><container id="64$1" parentID="64" restricted="1"><dc:title>Films &amp; more</dc:title></container>
      <item id="64$1$0" restricted="1"><dc:title>Tom &amp;lt; Jerry &#39;40</dc:title><dc:date>2024-03-05T10:00:00</dc:date><dc:creator>MGM</dc:creator>
        <res protocolInfo="http-get:*:image/jpeg:*">http://tv/art.jpg</res>
        <res protocolInfo="http-get:*:video/mp4:DLNA.ORG_CI=1">http://tv/small.mp4</res>
        <res size="123" duration="1:02:03.500" resolution="1920x800" protocolInfo="http-get:*:video/x-matroska:DLNA.ORG_OP=01;DLNA.ORG_CI=0">http://tv/a.mkv?x=1&amp;y=2</res>
        <sec:CaptionInfoEx sec:type="srt">http://tv/a.srt</sec:CaptionInfoEx></item></DIDL-Lite>""")
    assertEquals(listOf("Films & more", "Tom &lt; Jerry '40"), all.map { it.name })
    assertTrue(all[0].folder)
    all[1].let { assertEquals("http://tv/a.mkv?x=1&y=2", it.address); assertEquals(3723.5, it.duration, 0.01); assertEquals(1920 to 800, it.width to it.height); assertEquals("http://tv/a.srt", it.captions); assertEquals("MGM", it.artist) }
  }

  @Test fun readsOldSubtitlesToo() {
    assertEquals("ሰላም é", Homes.textOf("\ufeffሰላም é".toByteArray()))
    assertEquals("é", Homes.textOf(byteArrayOf(0xe9.toByte())))
    assertEquals("ሰላም", Homes.textOf(byteArrayOf(0xff.toByte(), 0xfe.toByte()) + "ሰላም".toByteArray(Charsets.UTF_16LE)))
  }

  private val server = System.getenv("LUMEN_SMB")?.split(':')
  @Test fun playsFromAComputer() {
    assumeTrue(server != null)
    val (host, port, name, word) = server!!
    val found = CopyOnWriteArrayList<Home>()
    Homes.search(InetAddress.getByName(host), port.toInt()) { found.add(it) }
    assertEquals(listOf("smb:study"), found.filter { it.kind == "smb" }.map { it.id })
    val home = found.first { it.kind == "smb" }.copy(user = name, password = word)
    assertEquals(listOf("Films", "Open"), Homes.list(home, "").map { it.path }.sorted())
    assertTrue(Homes.list(home, "Films").any { it.path == "Films/ትዝታ.mp3" })
    assertEquals("song\n", Homes.text(home, "Films/ትዝታ.mp3"))
    val address = Homes.address(home, "Films/big.mp4")
    assertEquals(address, Homes.address(home, "Films/big.mp4"))
    // Also where everything goes through a proxy.
    val proxy = Homes.Direct(object : java.net.ProxySelector() {
      override fun select(uri: java.net.URI) = listOf(Proxy(Proxy.Type.HTTP, java.net.InetSocketAddress.createUnresolved("proxy", 80)))
      override fun connectFailed(uri: java.net.URI, address: java.net.SocketAddress, e: java.io.IOException) {}
    })
    assertEquals(listOf(Proxy.NO_PROXY), proxy.select(java.net.URI(address)))
    // The player asks without the path.
    assertEquals(listOf(Proxy.NO_PROXY), proxy.select(java.net.URI(address).resolve("/")))
    assertEquals(Proxy.Type.HTTP, proxy.select(java.net.URI("http://127.0.0.1:1/")).single().type())
    val whole = File(System.getenv("LUMEN_SMB_FILES"), "films/big.mp4").readBytes()
    fun open(range: String?) = (URL(address).openConnection(Proxy.NO_PROXY) as HttpURLConnection).apply { range?.let { setRequestProperty("Range", it) } }
    assertArrayEquals(whole, open(null).inputStream.readBytes())
    open("bytes=59999000-").let { assertEquals(206, it.responseCode); assertArrayEquals(whole.copyOfRange(59_999_000, 60_000_000), it.inputStream.readBytes()) }
    try { Homes.list(home.copy(user = "", password = ""), "Films"); fail() } catch (e: SmbException) { assertTrue(e.denied) }
    assertEquals(1, Homes.list(home.copy(user = "", password = ""), "Open").size)
    Homes.forget(home.id)
  }

  /** Any media server in this network: LUMEN_DLNA=address of this computer. */
  @Test fun looksIntoAMediaServer() {
    val here = System.getenv("LUMEN_DLNA")
    assumeTrue(here != null)
    val found = CopyOnWriteArrayList<Home>()
    Homes.search(InetAddress.getByName(here), 1) { found.add(it) }
    val home = found.first { it.kind == "dlna" }
    fun films(path: String, deep: Int): List<HomeFile> = Homes.list(home, path).flatMap { if (it.folder && deep > 0) films(it.path, deep - 1) else listOf(it) }
    val film = films("", 3).first { !it.folder && it.name == "clip" }
    println("SMB: ${home.name}: ${film.name} ${film.duration} s ${film.width}x${film.height} ${film.size} ${film.address}")
    assertEquals(200, (URL(film.address).openConnection(Proxy.NO_PROXY) as HttpURLConnection).responseCode)
  }
}
