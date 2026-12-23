package app.lumen.media

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.URL
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A pretend TV and a real file server, on this computer. */
class CastTest {
  private val here = InetAddress.getByName("127.0.0.1")
  private fun open(url: String, method: String = "GET", range: String? = null) =
    (URL(url).openConnection(java.net.Proxy.NO_PROXY) as HttpURLConnection).apply { requestMethod = method; range?.let { setRequestProperty("Range", it) } }

  @Test fun servesWholeFilesAndParts() {
    val film = ByteArray(1_000_000) { (it % 251).toByte() }
    val server = FileServer(here)
    try {
      assertEquals(false, server.asked)
      val url = server.share(Shared("video/mp4", film.size.toLong()) { from -> film.inputStream().apply { skip(from) } }, "mp4")
      open(url).let { assertEquals(200, it.responseCode); assertEquals("video/mp4", it.contentType); assertArrayEquals(film, it.inputStream.readBytes()) }
      open(url, range = "bytes=1000-1999").let {
        assertEquals(206, it.responseCode)
        assertEquals("bytes 1000-1999/1000000", it.getHeaderField("Content-Range"))
        assertArrayEquals(film.copyOfRange(1000, 2000), it.inputStream.readBytes())
      }
      open(url, range = "bytes=999990-").let { assertArrayEquals(film.copyOfRange(999_990, 1_000_000), it.inputStream.readBytes()) }
      open(url, range = "bytes=-5").let { assertArrayEquals(film.copyOfRange(999_995, 1_000_000), it.inputStream.readBytes()) }
      assertEquals(416, open(url, range = "bytes=2000000-").responseCode)
      open(url, "HEAD").let { assertEquals(200, it.responseCode); assertEquals("1000000", it.getHeaderField("Content-Length")) }
      assertEquals(404, open(url.replaceAfterLast('/', "2.mp4")).responseCode)
      assertEquals(404, open(url.substringBefore("//") + "//" + url.substringAfter("//").substringBefore('/') + "/").responseCode)
    } finally { server.close() }
  }

  @Test fun letsAPageOnTheTvIn() {
    val server = FileServer(here)
    try {
      val url = server.share(Shared("video/mp4", 1) { byteArrayOf(1).inputStream() }, "mp4")
      open(url, "OPTIONS").let { assertEquals(204, it.responseCode); assertEquals("true", it.getHeaderField("Access-Control-Allow-Private-Network")) }
      assertEquals(false, server.asked) // only asking whether it may
      open(url).responseCode
      assertEquals(true, server.asked)
    } finally { server.close() }
    assertEquals(listOf("video/x-matroska", "video/mp4"), namesFor("video/x-matroska"))
    assertEquals(listOf("audio/mpeg"), namesFor("audio/mpeg"))
  }

  @Test fun findsAndControlsATv() {
    val asked = CopyOnWriteArrayList<Pair<String, String>>()
    val tv = ServerSocket(0, 5, here)
    val base = "http://127.0.0.1:${tv.localPort}"
    thread(isDaemon = true) {
      while (true) {
        val client = try { tv.accept() } catch (_: Exception) { break }
        client.use {
          val input = it.getInputStream().bufferedReader()
          val first = input.readLine() ?: return@use
          var length = 0
          var action = ""
          while (true) {
            val h = input.readLine()
            if (h.isNullOrEmpty()) break
            if (h.startsWith("content-length", true)) length = h.substringAfter(':').trim().toInt()
            if (h.startsWith("soapaction", true)) action = h.substringAfter('#').trim('"', ' ')
          }
          val body = CharArray(length).also { b -> var n = 0; while (n < length) n += input.read(b, n, length - n) }.concatToString()
          val answer = if (first.startsWith("GET")) """<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device><friendlyName>Mum &amp; Dad's TV</friendlyName><manufacturer>LG</manufacturer><UDN>uuid:1</UDN><serviceList>
            <service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service>
            <service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>av/control</controlURL></service></serviceList></device></root>"""
          else {
            asked.add("${first.split(' ')[1]} $action" to body)
            "<s:Envelope><s:Body><u:x>" + when (action) {
              "GetTransportInfo" -> "<CurrentTransportState>PLAYING</CurrentTransportState>"
              "GetPositionInfo" -> "<TrackDuration>1:02:03</TrackDuration><RelTime>0:01:05.500</RelTime>"
              else -> ""
            } + "</u:x></s:Body></s:Envelope>"
          }
          it.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: ${answer.toByteArray().size}\r\nConnection: close\r\n\r\n$answer".toByteArray())
        }
      }
    }
    // Answers a search the way devices do, with one that points somewhere else as well.
    val network = DatagramSocket(InetSocketAddress(here, 0))
    thread(isDaemon = true) {
      val packet = DatagramPacket(ByteArray(2000), 2000)
      network.receive(packet)
      assertTrue(String(packet.data, 0, packet.length).contains("ST: urn:schemas-upnp-org:device:MediaRenderer:1"))
      for (location in listOf("$base/dmr/desc.xml", "http://10.9.9.9/evil.xml")) {
        val text = "HTTP/1.1 200 OK\r\nLOCATION: $location\r\nST: x\r\n\r\n".toByteArray()
        network.send(DatagramPacket(text, text.size, packet.socketAddress))
      }
    }
    val found = CopyOnWriteArrayList<String>()
    Dlna.search(here, InetSocketAddress(here, network.localPort)) { found.add(it) }
    assertEquals(listOf("$base/dmr/desc.xml"), found.distinct())

    val renderer = Dlna.describe(found.first())!!
    assertEquals("Mum & Dad's TV", renderer.name)
    renderer.load("http://phone/a.mp4?x=1&y=2", "video/mp4", "Tom & <Jerry>")
    renderer.seek(3725.4)
    renderer.volume(0.35)
    assertEquals("PLAYING", renderer.state())
    assertEquals(65.5 to 3723.0, renderer.position())
    assertEquals("/dmr/av/control SetAVTransportURI", asked[0].first)
    assertEquals("http://phone/a.mp4?x=1&y=2", tag(asked[0].second, "CurrentURI"))
    val about = tag(asked[0].second, "CurrentURIMetaData")!!
    assertEquals("Tom & <Jerry>", tag(about, "title"))
    assertEquals("http://phone/a.mp4?x=1&y=2", tag(about, "res"))
    assertEquals("1:02:05", tag(asked[1].second, "Target"))
    assertEquals("/rc SetVolume", asked[2].first)
    assertEquals("35", tag(asked[2].second, "DesiredVolume"))
    tv.close()
    network.close()
  }

  @Test fun readsTimes() {
    assertEquals(0.0, seconds("NOT_IMPLEMENTED"), 0.0)
    assertEquals(0.0, seconds(null), 0.0)
    assertEquals("0:00:00", clock(-3.0))
    assertNull(tag("<a>1</a>", "b"))
  }
}
