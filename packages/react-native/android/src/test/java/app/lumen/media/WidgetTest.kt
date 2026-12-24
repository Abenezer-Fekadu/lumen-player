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
    assertEquals(Arrangement.FULL, shapeOf(400, 150))
    assertEquals(Arrangement.STRIP, shapeOf(0, 0))
  }

  /** The numbers are those of the layouts: nothing may be cut off, and a line keeps room for the title. */
  @Test fun buttonsFit() = Arrangement.entries.filter { it != Arrangement.SQUARE }.forEach {
    val buttons = 48 + 44 * it.buttons
    val rest = it.width - buttons - if (!it.line) 14 + 96 + 14 + 14 else if (it == Arrangement.STRIP) 10 + 12 + 4 + 8 else 10 + 48 + 12 + 4 + 8
    assertTrue("$it: $rest", rest >= if (it.line && it != Arrangement.STRIP) 40 else 0)
  }
}
