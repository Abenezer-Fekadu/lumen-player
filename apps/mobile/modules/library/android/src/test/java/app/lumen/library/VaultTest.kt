package app.lumen.library

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VaultTest {
  @Test fun namesStayAsTheyWere() {
    assertEquals("Trip to Axum (2).mp4", Vault.safe("Trip to Axum (2).mp4"))
    assertEquals("ትዝታ.mp3", Vault.safe("ትዝታ.mp3"))
    assertEquals("etc passwd", Vault.safe("../etc/passwd"))
    assertEquals("_info.json", Vault.safe("info.json"))
    assertEquals("File", Vault.safe(".."))
  }
  @Test fun longNamesFit() {
    val name = Vault.safe("ት".repeat(300) + ".mp4")
    assertTrue(name.toByteArray().size <= 240 && name.endsWith("ት.mp4"))
  }
  @Test fun goesBackWhereItWas() {
    assertEquals("DCIM/Camera", Vault.placeFor("DCIM/Camera", false))
    assertEquals("Movies/Lumen", Vault.placeFor("Download", false)) // Android takes no videos there
    assertEquals("Music/Lumen", Vault.placeFor("Movies/Songs", true))
    assertEquals("Movies/Lumen", Vault.placeFor("Movies/../../x", false))
    assertEquals("Movies/Lumen", Vault.placeFor("", false))
  }
}
