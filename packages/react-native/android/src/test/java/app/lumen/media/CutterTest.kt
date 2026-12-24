package app.lumen.media

import org.junit.Assert.assertEquals
import org.junit.Test

class CutterTest {
  @Test fun namesAreSafe() {
    assertEquals("Trip to Axum 0.10-0.20.mp4", Cutter.fileName("Trip to Axum 0.10-0.20", false))
    assertEquals("etc passwd.m4a", Cutter.fileName("../etc/passwd", true).replace(". ", ""))
    assertEquals("ትዝታ 1.02-1.09.m4a", Cutter.fileName("ትዝታ 1.02-1.09", true))
    assertEquals("Clip.mp4", Cutter.fileName("///", false))
  }
}
