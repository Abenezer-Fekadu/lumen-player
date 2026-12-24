package app.lumen.media

import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class ArtworkTest {
  private fun grey(x: Int) = (255 shl 24) or (x shl 16) or (x shl 8) or x
  private fun picture(w: Int, h: Int, dot: (Int, Int) -> Int) = Artwork(IntArray(w * h) { dot(it % w, it / w) }, w, h)
  private fun Artwork.middle() = dots.map { it and 255 }.average()

  @Test fun takesTheBarsAway() {
    val film = picture(200, 100) { x, y -> if (y < 14 || y > 85) grey(2) else grey(30 + x % 40) }.withoutBars()
    assertEquals(200, film.width)
    assertTrue("${film.height}", film.height in 68..72)
    assertTrue(film.dots.all { it and 255 >= 30 })
  }
  @Test fun leavesPicturesWithoutBarsAlone() {
    val dark = picture(80, 60) { x, _ -> grey(24 + x % 8) }
    assertSame(dark, dark.withoutBars())
    val black = picture(80, 60) { _, _ -> grey(0) }
    assertSame(black, black.withoutBars())
  }
  @Test fun looksWhereSomethingIsToBeSeen() {
    val right = picture(200, 100) { x, y -> if (x > 120 && (x + y) % 6 < 3) grey(200) else grey(60) }.square()
    assertEquals(100 to 100, right.width to right.height)
    assertTrue(right.dots.count { it and 255 == 200 } > 3500)
    val even = picture(200, 100) { x, y -> grey(60 + (x + y) % 2 * 40 + if (x in 50..51) 1 else 0) }.square()
    assertEquals(100, even.width)
  }
  @Test fun bringsUpTheDarkOnes() {
    val dark = picture(64, 64) { x, y -> (255 shl 24) or ((10 + x / 2) shl 16) or ((8 + y / 3) shl 8) or 12 }
    val now = dark.lively()
    assertTrue("${now.middle()}", now.dots.map { (it shr 16 and 255) }.average() > dark.dots.map { (it shr 16 and 255) }.average() * 2)
  }
  @Test fun leavesGoodOnesAlone() {
    val good = picture(64, 64) { x, y -> (255 shl 24) or ((x * 4) shl 16) or ((y * 4) shl 8) or (255 - x * 4) }
    val now = good.lively()
    val light = { all: IntArray -> all.map { 0.3 * (it shr 16 and 255) + 0.59 * (it shr 8 and 255) + 0.11 * (it and 255) }.average() }
    assertEquals(1.0, light(now.dots) / light(good.dots), 0.12)
    val plain = picture(20, 20) { _, _ -> grey(40) }
    assertSame(plain, plain.lively())
  }
}
