package app.lumen.media

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SharingTest {
  private fun rgb(r: Int, g: Int, b: Int) = (255 shl 24) or (r shl 16) or (g shl 8) or b

  @Test fun theStrongestColourWins() {
    // Mostly grey, some dull brown and a red that stands out.
    val tone = Sharing.toneOf(IntArray(1000) { when { it < 600 -> rgb(120, 122, 119); it < 750 -> rgb(110, 100, 80); else -> rgb(210, 40, 50) } })!!
    assertEquals(210, tone shr 16 and 255)
    assertEquals(40, tone shr 8 and 255)
  }
  @Test fun greyHasNoColour() = assertNull(Sharing.toneOf(IntArray(500) { rgb(it % 255, it % 255, it % 255) }))
  @Test fun whiteWordsCanBeReadOnEverything() {
    for (colour in listOf(rgb(255, 255, 0), rgb(255, 255, 255), rgb(120, 230, 255), rgb(20, 20, 60), rgb(0, 0, 0)))
      assertTrue(1.05 / (Sharing.light(Sharing.deep(colour)) + 0.05) >= 4.5)
    assertEquals(rgb(20, 20, 60), Sharing.deep(rgb(20, 20, 60)))
  }
}
