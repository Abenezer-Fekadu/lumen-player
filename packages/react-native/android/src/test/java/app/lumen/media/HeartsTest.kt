package app.lumen.media

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HeartsTest {
  private fun Hearts.press(uri: String) = toggle(uri, "T $uri", "", 60.0, 5)

  @Test fun givesAndTakesBack() {
    val hearts = Hearts(setOf("a"))
    val one = hearts.press("b")
    assertTrue(one.has("a") && one.has("b"))
    assertEquals(listOf("b" to true), one.changed.map { it.uri to it.on })
    assertEquals(hearts, one.press("b")) // twice is no change
    val gone = one.press("a")
    assertFalse(gone.has("a"))
    assertEquals(Hearts(setOf("b")), gone.taken())
  }
  @Test fun showsInTheCar() {
    val list = CarShelf("p", "Mine", listOf("a"))
    assertEquals(listOf(CarShelf("hearts", "Favourites", listOf("b")), list), Hearts().press("b").into(listOf(list)))
    val old = listOf(CarShelf("hearts", "Loved", listOf("a", "c")), list)
    assertEquals(listOf("b", "c"), Hearts(setOf("a", "c")).press("a").press("b").into(old)[0].songs)
    assertEquals(listOf(list), Hearts(setOf("a")).press("a").into(listOf(CarShelf("hearts", "Loved", listOf("a")), list)))
    assertEquals(old, Hearts().into(old))
  }
  @Test fun sleepsInSteps() = assertEquals(listOf(15, 30, 60, 0), generateSequence(nextSleep(0)) { nextSleep(it) }.take(4).toList())
}
