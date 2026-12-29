package dev.utopia.wear

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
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

  /** The heart-rate permission: Wear OS 6 (API 36) replaced BODY_SENSORS. */
  val HEART: String get() = if (Build.VERSION.SDK_INT >= 36) "android.permission.health.READ_HEART_RATE" else "android.permission.BODY_SENSORS"

  fun mayNotify(ctx: Context) = Build.VERSION.SDK_INT < 33 || ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

  /** Asks for notifications, which say a timer or alarm ended; true while the question is on screen (answered with code 4). */
  fun askToNotify(a: Activity): Boolean {
    if (mayNotify(a)) return false
    a.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 4)
    return true
  }

  /** Ten seconds of buzzing: the system plays an alarm's from the background, but no other. */
  fun ring(ctx: Context) {
    val beat = LongArray(20) { if (it % 2 == 0) 400L else 600L }
    ctx.getSystemService(VibratorManager::class.java)?.defaultVibrator?.vibrate(VibrationEffect.createWaveform(beat, -1), android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ALARM).build())
  }

  fun hush(ctx: Context) { ctx.getSystemService(VibratorManager::class.java)?.defaultVibrator?.cancel() }

  private fun saved(ctx: Context) = ctx.getSharedPreferences("alarms", Context.MODE_PRIVATE)

  /** Hands the system one timer or alarm, kept on disk so Rearm can set it again. Exact when allowed; else it may ring a few minutes late. */
  private fun arm(ctx: Context, kind: String, at: Long, minutes: Int = 0): Boolean {
    saved(ctx).edit().putLong(kind, at).putInt("$kind.min", minutes).apply()
    val alarm = kind == "alarm"
    val fire = PendingIntent.getBroadcast(ctx, if (alarm) 7 else 0, Intent(ctx, TimerDone::class.java).putExtra(if (alarm) "alarm" else "min", if (alarm) 1 else minutes), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val am = ctx.getSystemService(AlarmManager::class.java)
    val exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
    if (!exact) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire)
    else if (alarm) am.setAlarmClock(AlarmManager.AlarmClockInfo(at, fire), fire)
    else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire)
    return exact
  }

  fun fired(ctx: Context, kind: String) = saved(ctx).edit().remove(kind).apply()

  /** After a restart, a change of the clock or the time zone (or once exact alarms are allowed): sets again what has not rung; one missed by under an hour rings now. */
  fun rearm(ctx: Context) {
    for (kind in listOf("timer", "alarm")) {
      val now = System.currentTimeMillis()
      val at = ringsAt(saved(ctx).getLong(kind, 0), if (kind == "alarm") saved(ctx).getInt("alarm.clock", -1) else -1, now)
      if (stillDue(at, now)) arm(ctx, kind, at, saved(ctx).getInt("$kind.min", 0))
    }
  }

  /** A timer: when it ends the notification below tells the wrist. */
  fun timer(ctx: Context, minutes: Int) {
    val before = placed(ctx, "timer")
    val exact = arm(ctx, "timer", System.currentTimeMillis() + minutes * 60_000L, minutes)
    Phone.say(ctx, (if (exact) "Timer: $minutes min" else "Timer: $minutes min. It may ring a few minutes late") + before)
    haptic(ctx, true)
  }

  /** There is one timer and one alarm: a second says it takes the first's place. */
  private fun placed(ctx: Context, kind: String) = if (saved(ctx).getLong(kind, 0) > System.currentTimeMillis()) ", in place of the one before" else ""

  /** An alarm clock at the next hh:mm (today if it is still ahead, else tomorrow); it shows in the system's alarm indicator and offers Snooze and Stop. */
  fun alarm(ctx: Context, hour: Int, minute: Int, snooze: Boolean = false) {
    val at = nextAt(hour, minute, System.currentTimeMillis())
    val before = placed(ctx, "alarm")
    saved(ctx).edit().putInt("alarm.clock", if (snooze) -1 else hour * 60 + minute).apply()
    if (arm(ctx, "alarm", at)) Phone.say(ctx, "Alarm %02d:%02d".format(hour, minute) + before)
    else {
      Phone.say(ctx, "Alarm %02d:%02d may ring late. Allow alarms for Utopia".format(hour, minute))
      runCatching { ctx.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        .onFailure { Phone.say(ctx, "Allow alarms for Utopia in the watch's Settings") }
    }
    haptic(ctx, true)
  }

  fun notify(ctx: Context, title: String, text: String) {
    if (!mayNotify(ctx)) return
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
    if (listOf("done", "again", "stop", "snooze").any { i.hasExtra(it) }) Ops.hush(ctx) // a button pressed: it has been noticed
    if (i.getBooleanExtra("done", false)) return nm.cancel(1)
    if (i.hasExtra("alarm")) { // an alarm went off: its notification offers Snooze (9 more minutes) and Stop
      nm.createNotificationChannel(NotificationChannel("utopia.alarm", "Alarms", NotificationManager.IMPORTANCE_HIGH))
      fun act(label: String, extra: String) = Notification.Action.Builder(null, label, PendingIntent.getBroadcast(ctx, extra.hashCode(), Intent(ctx, TimerDone::class.java).putExtra(extra, true), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build()
      Ops.fired(ctx, "alarm")
      Ops.ring(ctx)
      if (Ops.mayNotify(ctx)) nm.notify(2, Notification.Builder(ctx, "utopia.alarm").setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentTitle("Alarm").setCategory(Notification.CATEGORY_ALARM).setAutoCancel(true).addAction(act("Snooze 9 min", "snooze")).addAction(act("Stop", "stop")).build())
      return
    }
    if (i.getBooleanExtra("stop", false)) return nm.cancel(2)
    if (i.getBooleanExtra("snooze", false)) { nm.cancel(2); val c = java.util.Calendar.getInstance().apply { add(java.util.Calendar.MINUTE, 9) }; return Ops.alarm(ctx, c.get(java.util.Calendar.HOUR_OF_DAY), c.get(java.util.Calendar.MINUTE), snooze = true) }
    if (i.hasExtra("item")) { // an item's reminder from the phone: "Done" checks it off there
      nm.cancel(i.getIntExtra("id", 3))
      return Phone.ask(ctx, org.json.JSONObject().put("do", "check").put("app", i.getStringExtra("app")).put("item", i.getStringExtra("item")))
    }
    if (i.getBooleanExtra("again", false)) { nm.cancel(1); return Ops.timer(ctx, 1) }
    Ops.fired(ctx, "timer")
    Ops.ring(ctx)
    Ops.notify(ctx, "Timer", "${i.getIntExtra("min", 0)} min is up")
  }
}

/** A restart drops what AlarmManager held, and another time zone moves it: set it again. */
class Rearm : BroadcastReceiver() {
  override fun onReceive(ctx: Context, i: Intent) = Ops.rearm(ctx)
}
