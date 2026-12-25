package app.lumen.media

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetTest {
  @Test fun arrangementsFitTheirPlace() {
    assertEquals(Arrangement.STRIP, shapeOf(130, 60))
    assertEquals(Arrangement.ROW, shapeOf(250, 60))
    assertEquals(Arrangement.WIDE, shapeOf(320, 60))
    assertEquals(Arrangement.SQUARE, shapeOf(150, 150))
    assertEquals(Arrangement.CARD, shapeOf(297, 112))
    assertEquals(Arrangement.BROAD, shapeOf(400, 150))
    assertEquals(Arrangement.FULL, shapeOf(350, 150))
    assertEquals(Arrangement.TALL, shapeOf(350, 200))
    assertEquals(Arrangement.STRIP, shapeOf(0, 0))
    assertEquals(Arrangement.TALL, shapeOf(300, 200))
    assertEquals(Arrangement.GRAND, shapeOf(400, 260))
    assertEquals(Arrangement.SMALL, shapeOf(240, 260))
  }

  private fun light(c: Int) = 0.299 * (c shr 16 and 255) + 0.587 * (c shr 8 and 255) + 0.114 * (c and 255)
  @Test fun washesKeepWordsReadable() {
    for (mood in listOf(0xffffffff, 0xff000000, 0xffff0000, 0xffffff00, 0xff0000ff, 0xff808080)) {
      assertTrue(light(washOf(mood.toInt(), 0xff17181c.toInt())) in 55.0..97.0)
      assertTrue(light(washOf(mood.toInt(), 0xfff7f4ee.toInt())) >= 185)
    }
    // A strong colour wins over the grey around it.
    val mood = moodOf(IntArray(256) { if (it < 80) 0xffd02020.toInt() else 0xff606060.toInt() })
    assertTrue((mood shr 16 and 255) > 2 * (mood and 255))
  }

  /** The numbers are those of the layouts: nothing may be cut off, and a line keeps room for the title. */
  @Test fun buttonsFit() = Arrangement.entries.filter { it != Arrangement.SQUARE }.forEach {
    val buttons = 48 + 44 * it.buttons
    val rest = it.width - buttons - if (it.deep) 14 + 14 else if (!it.line) 14 + 96 + 14 + 14 else if (it == Arrangement.STRIP) 10 + 12 + 4 + 8 else 10 + 48 + 12 + 4 + 8
    assertTrue("$it: $rest", rest >= if (it.line && it != Arrangement.STRIP) 40 else 0)
  }
}
