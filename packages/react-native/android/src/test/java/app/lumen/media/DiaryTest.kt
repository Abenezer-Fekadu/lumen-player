package app.lumen.media

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DiaryTest {
  private var now = 0L
  private val notes = ArrayList<Listened>()
  private val diary = Diary({ now }, { 1000 + now }) { notes.add(it) }

  @Test fun countsASongOnce() {
    diary.open("a", "Tizita", "Mulatu");
    now = 20_000; diary.note(20_000, 200_000)
    now = 60_000; diary.note(60_000, 200_000)
    now = 120_000; diary.note(120_000, 200_000)
    assertEquals(listOf(false, true, false), notes.map { it.play })
    assertEquals(listOf(20.0, 40.0, 60.0), notes.map { it.seconds })
    assertEquals(120.0, notes.last().heard, 0.0)
    assertTrue(notes.last().counted)
  }
  @Test fun leavesOutPauses() {
    diary.open("a", "", "");
    now = 10_000; diary.note(10_000, 100_000)
    now = 500_000; diary.note(10_000, 100_000)
    diary.note(10_000, 100_000)
    now = 505_000; diary.note(15_000, 100_000)
    assertEquals(listOf(10.0, 5.0), notes.map { it.seconds })
    assertTrue(notes.none { it.play })
  }
  @Test fun beginsAnewWithEachSong() {
    diary.open("a", "", "");
    now = 13_000; diary.note(13_000, 20_000, true) // half of a short one is enough
    diary.open("b", "", "")
    now = 18_000; diary.note(5_000, 200_000)
    assertEquals(listOf("a" to true, "b" to false), notes.map { it.uri to it.play })
    assertEquals(5.0, notes[1].heard, 0.0)
  }
  @Test fun believesTheSmallerStep() {
    diary.open("a", "", "");
    now = 20_000; diary.note(8_000, 200_000) // the sound hesitated
    diary.moved(8_000, 150_000)
    now = 25_000; diary.note(155_000, 200_000)
    now = 28_000; diary.note(190_000, 200_000) // no more than the time that passed
    assertEquals(listOf(8.0, 5.0, 3.0), notes.map { it.seconds })
  }
  @Test fun countsASongAgainThatIsPlayedAgain() {
    diary.open("a", "", "");
    now = 40_000; diary.note(40_000, 40_000, true)
    diary.moved(40_000, 0)
    now = 75_000; diary.note(35_000, 40_000)
    assertEquals(listOf(true, true), notes.map { it.play })
  }
}
