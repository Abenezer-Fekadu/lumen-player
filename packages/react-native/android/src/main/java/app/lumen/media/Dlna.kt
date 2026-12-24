package app.lumen.media

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.SocketTimeoutException
import java.net.URL
import kotlin.math.roundToInt

/** A TV or box that understands DLNA, which most Samsung, LG, Sony and other smart TVs do. */
class Renderer(val id: String, val name: String, val maker: String, private val transport: String, private val sound: String?) {
  fun load(uri: String, type: String, title: String) {
    val data = """<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">""" +
      """<item id="0" parentID="-1" restricted="1"><dc:title>${escape(title)}</dc:title><upnp:class>object.item.${if (type.startsWith("audio")) "audioItem.musicTrack" else "videoItem.movie"}</upnp:class>""" +
      """<res protocolInfo="http-get:*:$type:DLNA.ORG_OP=01;DLNA.ORG_CI=0">${escape(uri)}</res></item></DIDL-Lite>"""
    av("SetAVTransportURI", "CurrentURI" to uri, "CurrentURIMetaData" to data)
  }
  fun play() { av("Play", "Speed" to "1") }
  fun pause() { av("Pause") }
  fun stop() { av("Stop") }
  fun seek(seconds: Double) { av("Seek", "Unit" to "REL_TIME", "Target" to clock(seconds)) }
  /** PLAYING, PAUSED_PLAYBACK, TRANSITIONING, STOPPED or NO_MEDIA_PRESENT. */
  fun state(): String = tag(av("GetTransportInfo"), "CurrentTransportState") ?: ""
  /** Position and length in seconds. */
  fun position(): Pair<Double, Double> = av("GetPositionInfo").let { seconds(tag(it, "RelTime")) to seconds(tag(it, "TrackDuration")) }
  fun volume(level: Double) {
    if (sound != null) soap(sound, "RenderingControl", "SetVolume", "Channel" to "Master", "DesiredVolume" to (level * 100).roundToInt().toString())
  }

  private fun av(action: String, vararg args: Pair<String, String>) = soap(transport, "AVTransport", action, *args)

  private fun soap(url: String, service: String, action: String, vararg args: Pair<String, String>) = soapTo(url, "urn:schemas-upnp-org:service:$service:1", action, "InstanceID" to "0", *args)
}

/** Asks a device to do something, in the way of UPnP. `kind` is its service with the version. */
internal fun soapTo(url: String, kind: String, action: String, vararg args: Pair<String, String>): String {
  val body = """<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:$action xmlns:u="$kind">""" +
    args.joinToString("") { (k, v) -> "<$k>${escape(v)}</$k>" } + "</u:$action></s:Body></s:Envelope>"
  val http = URL(url).openConnection() as HttpURLConnection
  try {
    http.connectTimeout = 4000
    http.readTimeout = 8000
    http.requestMethod = "POST"
    http.doOutput = true
    http.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"")
    http.setRequestProperty("SOAPAction", "\"$kind#$action\"")
    http.outputStream.use { it.write(body.toByteArray()) }
    if (http.responseCode !in 200..299) throw IllegalStateException("$action: ${http.responseCode}")
    return http.inputStream.bufferedReader().use { it.readText() }
  } finally { http.disconnect() }
}

object Dlna {
  const val RENDERER = "urn:schemas-upnp-org:device:MediaRenderer:1"
  const val SERVER = "urn:schemas-upnp-org:device:MediaServer:1"

  /** Asks the network once and reports the descriptions that answer, for about three seconds. */
  fun search(from: InetAddress, to: InetSocketAddress = InetSocketAddress("239.255.255.250", 1900), what: String = RENDERER, found: (String) -> Unit) {
    DatagramSocket(InetSocketAddress(from, 0)).use { socket ->
      socket.soTimeout = 500
      val ask = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: $what\r\n\r\n".toByteArray()
      repeat(2) { socket.send(DatagramPacket(ask, ask.size, to)) }
      val end = System.nanoTime() + 3_000_000_000L
      val buffer = ByteArray(4096)
      while (System.nanoTime() < end) {
        val packet = DatagramPacket(buffer, buffer.size)
        try { socket.receive(packet) } catch (_: SocketTimeoutException) { continue }
        val location = String(packet.data, 0, packet.length).lines().firstOrNull { it.startsWith("location:", ignoreCase = true) }?.substringAfter(':')?.trim() ?: continue
        // Only believe a device about itself.
        if (runCatching { URL(location).host == packet.address.hostAddress }.getOrDefault(false)) found(location)
      }
    }
  }

  /** Reads the description a device gave. Null when it cannot play videos. */
  fun describe(location: String): Renderer? {
    val about = read(location)
    return Renderer(about.id, about.name.ifEmpty { "TV" }, about.maker, about.control("AVTransport")?.second ?: return null, about.control("RenderingControl")?.second)
  }

  internal class About(val id: String, val name: String, val maker: String, /** The version of a service, and where to ask it. */ val control: (String) -> Pair<String, String>?)
  internal fun read(location: String): About {
    val http = URL(location).openConnection() as HttpURLConnection
    val xml = try {
      http.connectTimeout = 3000
      http.readTimeout = 3000
      http.inputStream.bufferedReader().use { it.readText() }
    } finally { http.disconnect() }
    val base = tag(xml, "URLBase")?.takeIf { it.isNotBlank() } ?: location
    return About(tag(xml, "UDN") ?: location, tag(xml, "friendlyName").orEmpty(), tag(xml, "manufacturer").orEmpty()) { service ->
      Regex("<service>(.*?)</service>", RegexOption.DOT_MATCHES_ALL).findAll(xml).map { it.groupValues[1] }.firstOrNull { ":service:$service:" in it }
        ?.let { found -> tag(found, "controlURL")?.let { tag(found, "serviceType")!! to URL(URL(base), it).toString() } }
    }
  }
}

/** What stands in an element, as it was written. */
internal fun inner(xml: String, name: String): String? =
  Regex("<(?:\\w+:)?$name(?:\\s[^>]*)?>(.*?)</(?:\\w+:)?$name>", RegexOption.DOT_MATCHES_ALL).find(xml)?.groupValues?.get(1)?.trim()
internal fun tag(xml: String, name: String): String? = inner(xml, name)
    ?.replace("&lt;", "<")?.replace("&gt;", ">")?.replace("&quot;", "\"")?.replace("&apos;", "'")?.replace("&amp;", "&")
internal fun escape(text: String) = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")
internal fun clock(seconds: Double) = seconds.toLong().coerceAtLeast(0).let { "%d:%02d:%02d".format(java.util.Locale.ROOT, it / 3600, it / 60 % 60, it % 60) }
internal fun seconds(text: String?): Double {
  val parts = text?.split(':')?.map { it.toDoubleOrNull() ?: return 0.0 } ?: return 0.0
  return parts.fold(0.0) { sum, p -> sum * 60 + p }
}
