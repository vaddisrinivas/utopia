package expo.modules.utopiavoice

/**
 * The car counts a redraw with other rows against a driver's few steps; the same rows with new second lines are free. So an item ticked
 * on this screen stays where it was (shown as done) instead of leaving. `before` is what was on screen, `now` what is still open.
 * Once all `shown` rows are done and more is open, the list starts again from `now` (returned as it is): one counted redraw, and the open ones get a place.
 */
fun <T> keepTicked(before: List<T>, now: List<T>, ticked: Set<String>, shown: Int, key: (T) -> String): List<T> {
  val open = now.associateBy(key)
  val kept = before.mapNotNull { open[key(it)] ?: it.takeIf { row -> key(row) in ticked } }
  val had = kept.map(key).toSet()
  val rows = kept + now.filter { key(it) !in had }
  return if (now.isNotEmpty() && rows.take(shown).none { key(it) in open }) now else rows
}
