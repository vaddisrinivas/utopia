package expo.modules.utopiadevice

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

private const val CHANNEL = "utopia-alarm"
private const val STOP = "stop"
private const val RINGS_FOR = 10 * 60_000L

/** Alarms through AlarmManager.setAlarmClock: they wake the phone and ring on the alarm volume, which silent mode leaves on. The sound belongs to the notification, so it goes on if the system ends Utopia. */
object Alarms {
  private fun prefs(c: Context) = c.getSharedPreferences("utopia-alarms", Context.MODE_PRIVATE)
  private fun all(c: Context) = JSONObject(prefs(c).getString("all", null) ?: "{}")
  private fun keep(c: Context, all: JSONObject) = prefs(c).edit().putString("all", all.toString()).apply()
  private fun manager(c: Context) = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
  private fun notices(c: Context) = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  /** The id is the intent's address, so two alarms are never one. */
  private fun intent(c: Context, id: String, action: String?): PendingIntent =
    PendingIntent.getBroadcast(c, 0, address(c, id, action), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  private fun address(c: Context, id: String, action: String?) = Intent(c, AlarmReceiver::class.java).setAction(action).setData(Uri.fromParts("utopia-alarm", id, null))

  private fun openApp(c: Context): PendingIntent? = c.packageManager.getLaunchIntentForPackage(c.packageName)?.let { PendingIntent.getActivity(c, 0, it, PendingIntent.FLAG_IMMUTABLE) }

  fun allowed(c: Context) = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager(c).canScheduleExactAlarms()

  /** The next `hour`:`minute` after `from` on one of `days` (1 = Sunday to 7 = Saturday), on the clock the phone shows. */
  fun next(hour: Int, minute: Int, days: List<Int>, from: Long): Long {
    val c = Calendar.getInstance().apply { timeInMillis = from; set(Calendar.HOUR_OF_DAY, hour); set(Calendar.MINUTE, minute); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }
    while (c.timeInMillis <= from || c.get(Calendar.DAY_OF_WEEK) !in days) c.add(Calendar.DAY_OF_MONTH, 1)
    return c.timeInMillis
  }

  @Synchronized fun set(c: Context, id: String, at: Long, title: String, days: List<Int>) {
    if (!allowed(c)) throw IllegalStateException("Turn on Alarms & reminders for Utopia in Settings")
    val clock = Calendar.getInstance().apply { timeInMillis = at }
    val o = JSONObject().put("title", title).put("at", at).put("hour", clock.get(Calendar.HOUR_OF_DAY)).put("minute", clock.get(Calendar.MINUTE)).put("days", JSONArray(days.filter { it in 1..7 }))
    keep(c, all(c).put(id, o))
    schedule(c, id, o)
  }

  private fun daysOf(o: JSONObject) = o.getJSONArray("days").let { d -> (0 until d.length()).map { d.getInt(it) } }

  /** False when a single alarm's time has passed. */
  private fun schedule(c: Context, id: String, o: JSONObject): Boolean {
    val days = daysOf(o)
    val now = System.currentTimeMillis()
    val at = if (days.isEmpty()) o.getLong("at") else next(o.getInt("hour"), o.getInt("minute"), days, now)
    if (at <= now) return false
    manager(c).setAlarmClock(AlarmManager.AlarmClockInfo(at, openApp(c)), intent(c, id, null))
    return true
  }

  @Synchronized fun cancel(c: Context, id: String) {
    manager(c).cancel(intent(c, id, null))
    keep(c, all(c).apply { remove(id) })
    stop(c, id)
  }

  /** Another title for one already set: read again when it rings. */
  @Synchronized fun name(c: Context, id: String, title: String) { val all = all(c); all.optJSONObject(id)?.put("title", title)?.let { keep(c, all) } }

  fun ids(c: Context): List<String> = all(c).keys().asSequence().toList()

  /**
   * After a restart, an update, or a change of the clock or the time zone, the system's own list is empty or wrong. `lost`: at Utopia's start only those the system
   * doesn't know, as after a move to another phone. One it knows is left alone: it may be about to ring. A single one whose time has just passed (the restart or the new
   * time went over it) rings now: the system's own word for it would find nothing kept.
   */
  @Synchronized fun restore(c: Context, lost: Boolean = false) {
    if (!allowed(c)) return
    val all = all(c)
    val late = all.keys().asSequence().toList().filter { !(lost && known(c, it)) && !schedule(c, it, all.getJSONObject(it)) }
    val (now, old) = late.partition { System.currentTimeMillis() - all.getJSONObject(it).getLong("at") < RINGS_FOR }
    old.forEach(all::remove)
    keep(c, all)
    now.forEach { ring(c, it) }
  }

  private fun known(c: Context, id: String) = PendingIntent.getBroadcast(c, 0, address(c, id, null), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE) != null

  @Synchronized fun ring(c: Context, id: String) {
    val all = all(c)
    val o = all.optJSONObject(id) ?: return
    if (daysOf(o).isEmpty()) { all.remove(id); keep(c, all) } else if (allowed(c)) schedule(c, id, o)
    val sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
    notices(c).createNotificationChannel(NotificationChannel(CHANNEL, "Alarms", NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(sound, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
      enableVibration(true)
    })
    val shown = NotificationCompat.Builder(c, CHANNEL).setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentTitle(o.getString("title")).setCategory(NotificationCompat.CATEGORY_ALARM)
      .setPriority(NotificationCompat.PRIORITY_MAX).setOngoing(true).setAutoCancel(true).setTimeoutAfter(RINGS_FOR).setContentIntent(openApp(c)).setDeleteIntent(intent(c, id, STOP))
      .addAction(0, c.getString(android.R.string.ok), intent(c, id, STOP)).build()
    shown.flags = shown.flags or Notification.FLAG_INSISTENT // rings until it is stopped
    notices(c).notify(id, 1, shown)
  }

  fun stop(c: Context, id: String) = notices(c).cancel(id, 1)
}

class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    val id = i.data?.schemeSpecificPart ?: return
    if (i.action == STOP) Alarms.stop(c, id) else Alarms.ring(c, id)
  }
}

class AlarmRestore : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) = Alarms.restore(c)
}
