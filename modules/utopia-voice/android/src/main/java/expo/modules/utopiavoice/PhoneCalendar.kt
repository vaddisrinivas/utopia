package expo.modules.utopiavoice

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.provider.CalendarContract
import android.provider.CalendarContract.Events

/** The phone calendar's repeat rules as they are written there (RRULE), which expo-calendar shortens to how often and until when. */
object PhoneCalendar {
  fun rules(ctx: Context, ids: List<String>): Map<String, String> {
    val out = mutableMapOf<String, String>()
    for (part in ids.filter { it.toLongOrNull() != null }.chunked(200)) {
      ctx.contentResolver.query(Events.CONTENT_URI, arrayOf(Events._ID, Events.RRULE), "${Events._ID} IN (${part.joinToString(",")})", null, null)?.use { c ->
        while (c.moveToNext()) c.getString(1)?.takeIf { it.isNotBlank() }?.let { out[c.getLong(0).toString()] = it }
      }
    }
    return out
  }

  /** Opens the calendar's own form, filled in: the person saves it there. */
  fun insert(a: Activity, e: Map<String, Any?>): Boolean {
    val go = Intent(Intent.ACTION_INSERT, Events.CONTENT_URI)
      .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, (e["begin"] as Number).toLong()).putExtra(CalendarContract.EXTRA_EVENT_END_TIME, (e["end"] as Number).toLong())
      .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, e["allDay"] == true)
    for ((from, to) in listOf("title" to Events.TITLE, "rule" to Events.RRULE, "notes" to Events.DESCRIPTION, "place" to Events.EVENT_LOCATION, "tz" to Events.EVENT_TIMEZONE))
      (e[from] as? String)?.takeIf { it.isNotBlank() }?.let { go.putExtra(to, it) }
    a.startActivity(go)
    return true
  }
}
