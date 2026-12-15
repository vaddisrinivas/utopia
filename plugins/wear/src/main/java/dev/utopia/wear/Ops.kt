package dev.utopia.wear

import android.Manifest
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.VibrationEffect
import android.os.VibratorManager

/**
 * What this watch does itself (docs/decisions/0033-watch-companions.md, 0055): a tap on the wrist for each answer (a click when it worked, a double
 * buzz when it did not), timers (an alarm that posts a notification with "+1 min" and "Done" actions), alarm clocks (AlarmManager.setAlarmClock, with
 * "Snooze" and "Stop"), a notification's "Done" on an item (asked back to the phone), and heart rate through Health Services (Pad's MeasureClient,
 * behind the BODY_SENSORS permission; nothing leaves the watch). Dictation is Today's Speak (RecognizerIntent); workouts are Workout.kt.
 */
object Ops {
  private const val CHANNEL = "utopia.timer"

  fun haptic(ctx: Context, ok: Boolean) {
    val v = ctx.getSystemService(VibratorManager::class.java)?.defaultVibrator ?: return
    v.vibrate(VibrationEffect.createPredefined(if (ok) VibrationEffect.EFFECT_CLICK else VibrationEffect.EFFECT_DOUBLE_CLICK))
  }

  /** A timer: when it ends the notification below tells the wrist. */
  fun timer(ctx: Context, minutes: Int) {
    val at = System.currentTimeMillis() + minutes * 60_000L
    ctx.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, PendingIntent.getBroadcast(ctx, 0, Intent(ctx, TimerDone::class.java).putExtra("min", minutes), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    Phone.say(ctx, "Timer: $minutes min")
    haptic(ctx, true)
  }

  /** An alarm clock at the next hh:mm (today if it is still ahead, else tomorrow); it shows in the system's alarm indicator and offers Snooze and Stop. */
  fun alarm(ctx: Context, hour: Int, minute: Int) {
    val at = java.util.Calendar.getInstance().apply { set(java.util.Calendar.HOUR_OF_DAY, hour); set(java.util.Calendar.MINUTE, minute); set(java.util.Calendar.SECOND, 0); if (timeInMillis <= System.currentTimeMillis()) add(java.util.Calendar.DAY_OF_YEAR, 1) }.timeInMillis
    val fire = PendingIntent.getBroadcast(ctx, 7, Intent(ctx, TimerDone::class.java).putExtra("alarm", true), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    ctx.getSystemService(AlarmManager::class.java).setAlarmClock(AlarmManager.AlarmClockInfo(at, fire), fire)
    Phone.say(ctx, "Alarm %02d:%02d".format(hour, minute))
    haptic(ctx, true)
  }

  fun notify(ctx: Context, title: String, text: String) {
    if (ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    val nm = ctx.getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(NotificationChannel(CHANNEL, "Timers", NotificationManager.IMPORTANCE_HIGH))
    fun act(label: String, extra: String) = Notification.Action.Builder(null, label, PendingIntent.getBroadcast(ctx, extra.hashCode(), Intent(ctx, TimerDone::class.java).putExtra(extra, true), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build()
    nm.notify(1, Notification.Builder(ctx, CHANNEL).setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentTitle(title).setContentText(text).setAutoCancel(true)
      .addAction(act("+1 min", "again")).addAction(act("Done", "done")).build())
  }
}

/** The timer's end, and what its notification's actions say: "+1 min" starts another minute, "Done" clears it. */
class TimerDone : BroadcastReceiver() {
  override fun onReceive(ctx: Context, i: Intent) {
    val nm = ctx.getSystemService(NotificationManager::class.java)
    if (i.getBooleanExtra("done", false)) return nm.cancel(1)
    if (i.getBooleanExtra("alarm", false)) { // an alarm went off: its notification offers Snooze (9 more minutes) and Stop
      nm.createNotificationChannel(NotificationChannel("utopia.alarm", "Alarms", NotificationManager.IMPORTANCE_HIGH))
      fun act(label: String, extra: String) = Notification.Action.Builder(null, label, PendingIntent.getBroadcast(ctx, extra.hashCode(), Intent(ctx, TimerDone::class.java).putExtra(extra, true), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build()
      if (ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
        nm.notify(2, Notification.Builder(ctx, "utopia.alarm").setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentTitle("Alarm").setCategory(Notification.CATEGORY_ALARM).setAutoCancel(true).addAction(act("Snooze 9 min", "snooze")).addAction(act("Stop", "stop")).build())
      return Ops.haptic(ctx, true)
    }
    if (i.getBooleanExtra("stop", false)) return nm.cancel(2)
    if (i.getBooleanExtra("snooze", false)) { nm.cancel(2); val c = java.util.Calendar.getInstance().apply { add(java.util.Calendar.MINUTE, 9) }; return Ops.alarm(ctx, c.get(java.util.Calendar.HOUR_OF_DAY), c.get(java.util.Calendar.MINUTE)) }
    if (i.hasExtra("item")) { // an item's reminder from the phone: "Done" checks it off there
      nm.cancel(i.getIntExtra("id", 3))
      return Phone.ask(ctx, org.json.JSONObject().put("do", "check").put("app", i.getStringExtra("app")).put("item", i.getStringExtra("item")))
    }
    if (i.getBooleanExtra("again", false)) { nm.cancel(1); return Ops.timer(ctx, 1) }
    Ops.notify(ctx, "Timer", "${i.getIntExtra("min", 0)} min is up")
    Ops.haptic(ctx, true)
  }
}
