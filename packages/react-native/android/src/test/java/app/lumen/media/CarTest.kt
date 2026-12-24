package app.lumen.media

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CarTest {
  private val songs = listOf(
    CarSong("u1", "Yesterday", "The Beatles", "Help!", "7", "f1"), CarSong("u2", "help!", "The Beatles", "Help!", "7", "f1"),
    CarSong("u3", "ትዝታ", "ማህሙድ አህመድ", "", "", "f1"), CarSong("u4", "Voice 12", "", "", "", "f2")
  )
  private val library = CarLibrary(songs, listOf(CarShelf("hearts", "Favourites", listOf("u3", "gone", "u1")), CarShelf("p", "Films only", listOf("v1"))), setOf("f2"))

  @Test fun showsLists() {
    assertEquals(listOf("Songs", "Favourites", "Artists", "Albums"), library.places(CarLibrary.ROOT)!!.map { it.title })
    assertEquals(listOf("help!", "Yesterday", "ትዝታ"), library.songs("songs")!!.map { it.title }) // the hidden folder stays hidden
    assertEquals(listOf("The Beatles" to "2 songs", "ማህሙድ አህመድ" to "1 song"), library.places("artists")!!.map { it.title to it.about })
    assertEquals(listOf("u2", "u1"), library.songs(library.places("albums")!!.single().id)!!.map { it.uri })
    assertEquals(listOf("u3", "u1"), library.songs("shelf/hearts")!!.map { it.uri }) // as the viewer ordered them
    assertNull(library.songs("artist/Nobody"))
    assertEquals(0, CarLibrary(emptyList(), emptyList()).top.size)
  }
  @Test fun playsTheListAroundASong() {
    assertEquals(1, library.queue(CarLibrary.id("shelf/hearts", songs[0]))!!.second)
    assertEquals(3, library.queue(CarLibrary.id("songs", songs[2]))!!.first.size)
    // A list that is gone still has its song.
    assertEquals(listOf("u1"), library.queue(CarLibrary.id("shelf/old", songs[0]))!!.first.map { it.uri })
    assertNull(library.queue("file:///etc/hosts"))
    assertNull(library.queue(CarLibrary.id("songs", songs[3])))
  }
  @Test fun findsWhatIsSaid() {
    assertEquals(listOf("u1"), library.search("yesterday by the beatles").map { it.uri })
    assertEquals("u2", library.search("Help!").first().uri)
    assertEquals(listOf("u3"), library.search("ማህሙድ").map { it.uri })
    assertEquals(3, library.search("").size)
    assertTrue(library.search("voice").isEmpty())
  }
}
