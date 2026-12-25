package expo.modules.utopiavoice

import org.junit.Assert.assertEquals
import org.junit.Test

class CarRowsTest {
  private fun rows(before: List<String>, now: List<String>, ticked: Set<String> = emptySet(), shown: Int = 4) = keepTicked(before, now, ticked, shown) { it }

  @Test fun aTickedItemKeepsItsPlace() = assertEquals(listOf("a", "b", "c"), rows(listOf("a", "b", "c"), listOf("a", "c"), setOf("b")))
  @Test fun anItemRemovedElsewhereLeaves() = assertEquals(listOf("a"), rows(listOf("a", "b"), listOf("a")))
  @Test fun aNewItemComesLast() = assertEquals(listOf("a", "b", "n"), rows(listOf("a", "b"), listOf("n", "b"), setOf("a")))

  private val ten = ('a'..'j').map { it.toString() }
  @Test fun whenAllRowsInViewAreDoneTheOpenOnesCome() = assertEquals(ten.drop(4), rows(ten, ten.drop(4), ten.take(4).toSet()))
  @Test fun withOneInViewStillOpenNothingMoves() = assertEquals(ten, rows(ten, ten.drop(3), ten.take(3).toSet()))
}
