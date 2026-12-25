package expo.modules.utopiawatch

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class LetterBoxTest {
  @get:Rule val dir = TemporaryFolder()
  private fun box() = LetterBox(File(dir.root, "watch-inbox.jsonl"))

  @Test fun whatCameWhileUtopiaWasClosedIsThereAtItsNextStart() {
    box().add("a"); box().add("b")
    assertEquals(listOf("a", "b"), box().held()) // another start: read from the file
  }
  @Test fun aLetterThatCameAfterJsReadTheBoxStays() {
    box().add("a")
    val read = box().held().size
    box().add("b"); box().forget(read)
    assertEquals(listOf("b"), box().held())
  }
  @Test fun aTextWithALineBreakIsOneLetter() { box().add("{\n}"); assertEquals(1, box().held().size) }
  @Test fun anEmptyBoxLeavesNoFile() { box().add("a"); box().forget(1); assertEquals(emptyList<String>(), box().held()); assertFalse(File(dir.root, "watch-inbox.jsonl").exists()) }
}
