package dev.utopia.wear

import java.util.Calendar

// What the watch keeps over a restart or a lost connection, decided without Android so KeptTest.kt can run it.

/** After a restart: a timer or alarm still to come is set again, one missed by under an hour rings now, an older one (or none, 0) is dropped. */
fun stillDue(at: Long, now: Long) = at > now - 3_600_000L

/** The next time the clock shows hh:mm: today if it is still ahead, else tomorrow. */
fun nextAt(hour: Int, minute: Int, now: Long): Long = Calendar.getInstance().run {
  timeInMillis = now
  set(Calendar.HOUR_OF_DAY, hour); set(Calendar.MINUTE, minute); set(Calendar.SECOND, 0)
  if (timeInMillis <= now) add(Calendar.DATE, 1)
  timeInMillis
}

/** When a kept alarm rings: at its hh:mm (`clock`, minutes of the day; -1 for none, as a snooze) on the clock now shown, so 07:00 stays 07:00 in another time zone. Over a day apart it is the clock that was wrong. */
fun ringsAt(at: Long, clock: Int, now: Long): Long {
  if (clock < 0 || at <= now) return at
  val then = nextAt(clock / 60, clock % 60, now)
  return if (kotlin.math.abs(then - at) <= 26 * 3_600_000L) then else at
}

/** A pairing is taken once: not the one in use (the phone's link repeats it with each glance), nor the one that was ended on this watch. */
fun newPairing(offered: String, inUse: String?, ended: String?) = offered != inUse && offered != ended

/** A glance replaces the kept one only when it is newer: the relay's has the same time and fewer apps. One kept from a clock over a day ahead gives way. */
fun newer(at: Long, kept: Long, now: Long) = at > kept || kept > now + 86_400_000L

/** The tile's first line, from the glance's one number: "today" counts all that is left, not only the rows sent along. */
fun tileLine(value: String, label: String, pct: Int?) = when {
  pct != null -> "$value $label $pct%"
  label != "today" -> "$value $label"
  value == "0" -> "All done today"
  else -> "$value left today"
}

/** One round at a time; asked again during a round it runs once more, since what changed meanwhile was not in that round's list. */
class Rounds {
  private var on = false
  private var again = false
  @Synchronized private fun enter() = !on.also { again = it; on = true }
  @Synchronized private fun more() = again.also { again = false; on = it }
  fun run(round: () -> Unit) { if (enter()) do round() while (more()) }
}

/** The asks still to be sent again once the phone has answered `id`, in the order they were made. */
fun unanswered(lines: List<String>, id: String, idOf: (String) -> String) = lines.filter { it.isNotBlank() && idOf(it) != id }
