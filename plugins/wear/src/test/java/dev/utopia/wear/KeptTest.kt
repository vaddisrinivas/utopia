package dev.utopia.wear

import java.util.Calendar
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KeptTest {
  private val now = Calendar.getInstance().apply { set(2026, Calendar.DECEMBER, 23, 21, 30, 15); set(Calendar.MILLISECOND, 0) }.timeInMillis
  private val minute = 60_000L

  @Test fun aTimerStillToComeIsSetAgainAfterARestart() = assertTrue(stillDue(now + 5 * minute, now))
  @Test fun oneMissedWhileTheWatchWasOffRingsNow() = assertTrue(stillDue(now - 59 * minute, now))
  @Test fun anOldOneOrNoneDoesNot() { assertFalse(stillDue(now - 60 * minute, now)); assertFalse(stillDue(0, now)) }

  private fun hhmm(at: Long) = Calendar.getInstance().run { timeInMillis = at; listOf(get(Calendar.DAY_OF_MONTH), get(Calendar.HOUR_OF_DAY), get(Calendar.MINUTE)) }
  @Test fun anAlarmLaterTodayIsToday() = assertEquals(listOf(23, 22, 0), hhmm(nextAt(22, 0, now)))
  @Test fun anAlarmForAMinuteAlreadyBegunIsTomorrow() = assertEquals(listOf(24, 21, 30), hhmm(nextAt(21, 30, now)))
  @Test fun anAlarmForTheMorningIsTomorrow() = assertEquals(listOf(24, 7, 5), hhmm(nextAt(7, 5, now)))

  @Test fun anAlarmKeepsItsTimeOfDayInAnotherTimeZone() {
    val set = nextAt(7, 0, now)
    assertEquals(set, ringsAt(set, 7 * 60, now)) // a restart moves nothing
    assertEquals(set, ringsAt(set + 9 * 60 * minute, 7 * 60, now)) // set nine hours west of here
    assertEquals(set + 9 * minute, ringsAt(set + 9 * minute, -1, now)) // a snooze is a moment
    assertEquals(now - minute, ringsAt(now - minute, 21 * 60 + 29, now)) // just missed: rings now, not tomorrow
    assertEquals(set + 48 * 60 * minute, ringsAt(set + 48 * 60 * minute, 7 * 60, now)) // the clock was wrong
  }

  @Test fun onlyTheAnsweredAskIsDropped() = assertEquals(listOf("1 a", "3 c"), unanswered(listOf("1 a", "2 b", "", "3 c"), "2") { it.substringBefore(' ') })
  @Test fun aPairingIsTakenOnceAndNotAgainAfterItWasEnded() {
    assertTrue(newPairing("p", null, null))
    assertFalse(newPairing("p", "p", null))
    assertFalse(newPairing("p", null, "p"))
    assertTrue(newPairing("q", null, "p"))
  }
  @Test fun onlyANewerGlanceReplacesTheKeptOne() {
    assertEquals(listOf(false, false, true), listOf(5L, 4L, 6L).map { newer(it, 5, 10) })
    assertTrue(newer(now, now + 48 * 60 * minute, now)) // kept while the phone's clock was wrong
  }
  @Test fun theTileCountsAllThatIsLeft() = assertEquals(listOf("25 left today", "All done today", "3 glasses", "3 glasses 37%"),
    listOf(tileLine("25", "today", null), tileLine("0", "today", null), tileLine("3", "glasses", null), tileLine("3", "glasses", 37)))
  @Test fun aRoundAskedForDuringARoundRunsAfterIt() {
    val rounds = Rounds(); var n = 0
    rounds.run { if (++n == 1) { rounds.run { n = 100 }; rounds.run { n = 100 } } }
    assertEquals(2, n)
    rounds.run { n++ }
    assertEquals(3, n)
  }
  @Test fun aStepStartsFromTheNumberItself() = assertEquals(listOf(250001f, 73.5f, -4f, 0.3f), listOf(250000f, 72.5f, -5f, 0.2f).map { Rules.stepped(it, 1, if (it == 0.2f) 0.1f else 1f, -10f, 1e6f) })

  @Test fun anAnswerToSomethingElseDropsNothing() = assertEquals(listOf("1 a"), unanswered(listOf("1 a"), "9") { it.substringBefore(' ') })
}
