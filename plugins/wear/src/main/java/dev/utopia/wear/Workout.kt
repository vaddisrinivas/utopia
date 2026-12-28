package dev.utopia.wear

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.health.services.client.ExerciseUpdateCallback
import androidx.health.services.client.HealthServices
import androidx.health.services.client.data.Availability
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.DeltaDataType
import androidx.health.services.client.data.ExerciseConfig
import androidx.health.services.client.data.ExerciseLapSummary
import androidx.health.services.client.data.ExerciseTrackedStatus
import androidx.health.services.client.data.ExerciseType
import androidx.health.services.client.data.ExerciseUpdate
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import java.io.File
import org.json.JSONObject

/**
 * A workout of the watch's own (docs/decisions/0057-the-watch-on-its-own.md): Health Services' ExerciseClient with GPS, heart rate, distance and energy. Nothing leaves
 * the watch. Save keeps the workout and its route as a GPX file in the app's own files (`workouts/`), Discard drops it; either way the sensors stop with the screen's End.
 * The screen only shows it: Track, below, is what runs.
 */
class Workout : ComponentActivity() {
  private val kinds = listOf("Run" to ExerciseType.RUNNING, "Walk" to ExerciseType.WALKING, "Cycle" to ExerciseType.BIKING, "Other" to ExerciseType.WORKOUT)
  private var pick = ExerciseType.RUNNING
  private val phase get() = Track.phase
  private val bpm get() = Track.bpm
  private val meters get() = Track.meters
  private val kcal get() = Track.kcal

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    Track.restore(this) // one that was running when this screen (or the app) was closed
    Ambient.attach(this)
    setContent {
      androidx.compose.runtime.LaunchedEffect(phase) { while (phase == "running") { Track.tick(); kotlinx.coroutines.delay(1000) } }
      Ambient.Frame {
        RotaryColumn(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
          when (phase) {
            "running" -> {
              item { Text(elapsed(), fontSize = 34.sp, fontWeight = FontWeight.Bold) }
              item { Text(if (bpm > 0) "❤ $bpm bpm" else "❤ -- bpm", fontSize = 16.sp) }
              item { Text("%.2f km · %d kcal".format(meters / 1000, kcal.toInt()), fontSize = 14.sp) }
              item { Chip(onClick = ::stop, label = { Text("End") }, modifier = Modifier.fillMaxWidth(0.9f)) }
            }
            "ended" -> {
              item { Text("%.2f km · ${elapsed()}".format(meters / 1000), fontSize = 16.sp, fontWeight = FontWeight.Bold) }
              item { Chip(onClick = { save(true) }, label = { Text("Save") }, modifier = Modifier.fillMaxWidth(0.9f)) }
              item { Chip(onClick = { save(false) }, label = { Text("Discard") }, modifier = Modifier.fillMaxWidth(0.9f)) }
            }
            else -> {
              item { Text(if (phase == "saved") "Saved" else "Workout", fontSize = 16.sp, fontWeight = FontWeight.Bold) }
              for ((name, type) in kinds) item { Chip(onClick = { pick = type; start() }, label = { Text(name) }, modifier = Modifier.fillMaxWidth(0.9f)) }
            }
          }
        }
      }
    }
  }

  private fun elapsed(): String { val s = Track.seconds; return "%d:%02d".format(s / 60, s % 60) }

  private fun granted(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

  private fun start(ask: Boolean = true) {
    val need = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Ops.HEART, Manifest.permission.ACTIVITY_RECOGNITION).filterNot(::granted)
    if (ask && need.isNotEmpty()) return requestPermissions(need.toTypedArray(), 3)
    if (!granted(Manifest.permission.ACCESS_FINE_LOCATION) && !granted(Manifest.permission.ACTIVITY_RECOGNITION)) return Phone.say(this, "Allow location or physical activity to track a workout").let {}
    startForegroundService(Intent(this, Track::class.java).putExtra("kind", pick.id))
  }

  private fun stop() = Track.end(this)

  private fun save(keep: Boolean) = Track.save(this, keep)

  override fun onRequestPermissionsResult(code: Int, perms: Array<String>, results: IntArray) {
    super.onRequestPermissionsResult(code, perms, results)
    if (code == 3 && results.isNotEmpty()) start(ask = false) // with whatever was allowed
  }
}

/**
 * The running workout: a foreground service, so it goes on when the screen is swiped away or the activity is killed. The route is written to
 * disk as it comes (`workouts/current.*`), and a restarted app reads it back and listens to Health Services again.
 */
class Track : Service() {
  override fun onBind(i: Intent?): IBinder? = null

  override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
    getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("utopia.workout", "Workout", NotificationManager.IMPORTANCE_LOW))
    val open = PendingIntent.getActivity(this, 0, Intent(this, Workout::class.java), PendingIntent.FLAG_IMMUTABLE)
    val note = Notification.Builder(this, "utopia.workout").setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("Workout running").setContentIntent(open).setOngoing(true).build()
    val location = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val health = checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED
    val types = (if (location) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0) or (if (health && Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH else 0)
    runCatching { startForeground(9, note, types) }.onFailure { Phone.say(this, "This watch couldn't start the workout"); stopSelf(); return START_NOT_STICKY }
    restore(this)
    val kind = i?.getIntExtra("kind", -1) ?: -1
    if (kind >= 0 && phase != "running") begin(this, ExerciseType.fromId(kind), location)
    return START_STICKY
  }

  companion object {
    var phase by mutableStateOf("idle") // idle, running, ended, saved
    var bpm by mutableIntStateOf(0)
    var meters by mutableDoubleStateOf(0.0)
    var kcal by mutableDoubleStateOf(0.0)
    private var started = 0L
    private var app: Context? = null
    private var listening = false

    /** How long it has run; from End on, how long it was. */
    var seconds by mutableLongStateOf(0L)
      private set
    private var asking = false // whether the workout on disk still runs
    fun tick() { if (phase == "running" && !asking) seconds = (System.currentTimeMillis() - started) / 1000 }
    private fun dir(ctx: Context) = File(ctx.filesDir, "workouts").apply { mkdirs() }
    private fun route(ctx: Context) = File(dir(ctx), "current.route")
    private fun meta(ctx: Context) = File(dir(ctx), "current.json")
    private fun client(ctx: Context) = HealthServices.getClient(ctx).exerciseClient

    private val callback = object : ExerciseUpdateCallback {
      override fun onExerciseUpdateReceived(update: ExerciseUpdate) {
        val ctx = app?.takeIf { listening } ?: return
        val m = update.latestMetrics
        m.getData(DataType.HEART_RATE_BPM).lastOrNull()?.let { bpm = it.value.toInt() }
        m.getData(DataType.DISTANCE_TOTAL)?.let { meters = it.total }
        m.getData(DataType.CALORIES_TOTAL)?.let { kcal = it.total }
        val points = m.getData(DataType.LOCATION).joinToString("") { "<trkpt lat=\"${it.value.latitude}\" lon=\"${it.value.longitude}\"><ele>${it.value.altitude}</ele></trkpt>" }
        if (points.isNotEmpty()) route(ctx).appendText(points)
        write(ctx)
        if (phase == "ended" && update.exerciseStateInfo.state.isEnded) hush(ctx) // the last readings came with it
      }
      override fun onLapSummaryReceived(lapSummary: ExerciseLapSummary) {}
      override fun onRegistered() {}
      override fun onRegistrationFailed(throwable: Throwable) { app?.let { Phone.say(it, "No workout sensors here") } }
      override fun onAvailabilityChanged(dataType: androidx.health.services.client.data.DataType<*, *>, availability: Availability) {}
    }

    private fun write(ctx: Context) { tick(); meta(ctx).writeText(JSONObject().put("phase", phase).put("start", started).put("seconds", seconds).put("meters", meters).put("kcal", kcal).toString()) }

    private fun hush(ctx: Context) { if (!listening) return; listening = false; client(ctx).clearUpdateCallbackAsync(callback) }

    private fun listen(ctx: Context) {
      app = ctx.applicationContext
      if (!listening) { listening = true; client(ctx).setUpdateCallback(callback) }
    }

    private fun begin(ctx: Context, type: ExerciseType, location: Boolean) {
      route(ctx).delete(); bpm = 0; meters = 0.0; kcal = 0.0; seconds = 0; started = System.currentTimeMillis()
      val heart = ctx.checkSelfPermission(Ops.HEART) == PackageManager.PERMISSION_GRANTED
      val active = ctx.checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED
      val data = buildSet<DeltaDataType<*, *>> { if (heart) add(DataType.HEART_RATE_BPM); if (location) add(DataType.LOCATION) }
      val totals = if (active) setOf(DataType.DISTANCE_TOTAL, DataType.CALORIES_TOTAL) else emptySet()
      listen(ctx)
      val result = client(ctx).startExerciseAsync(ExerciseConfig(type, data + totals, isAutoPauseAndResumeEnabled = false, isGpsEnabled = location))
      result.addListener({
        runCatching { result.get() }
          .onSuccess { phase = "running"; write(ctx); Ops.haptic(ctx, true) }
          .onFailure { Phone.say(ctx, "The workout didn't start"); ctx.stopService(Intent(ctx, Track::class.java)) }
      }, ctx.mainExecutor)
    }

    /** What was on disk: after the app was killed, the totals come back and Health Services is heard again. One it no longer runs (the battery was empty) ended where it was last written. */
    fun restore(ctx: Context) {
      app = ctx.applicationContext
      if (phase != "idle") return
      val o = runCatching { JSONObject(meta(ctx).readText()) }.getOrNull() ?: return
      phase = o.optString("phase", "idle"); started = o.optLong("start"); seconds = o.optLong("seconds"); meters = o.optDouble("meters", 0.0); kcal = o.optDouble("kcal", 0.0)
      if (phase != "running") return
      asking = true
      listen(ctx)
      val now = client(ctx).getCurrentExerciseInfoAsync()
      now.addListener({
        asking = false
        val runs = runCatching { now.get().exerciseTrackedStatus == ExerciseTrackedStatus.OWNED_EXERCISE_IN_PROGRESS }.getOrDefault(true) // no answer: as it was
        if (!runs && phase == "running") { hush(ctx); phase = "ended"; write(ctx); ctx.stopService(Intent(ctx, Track::class.java)) }
      }, ctx.mainExecutor)
    }

    fun end(ctx: Context) {
      tick()
      phase = "ended"; write(ctx)
      client(ctx).endExerciseAsync()
      ctx.stopService(Intent(ctx, Track::class.java))
    }

    /** Erasing: a running workout ends and nothing more is written. */
    fun drop(ctx: Context) {
      restore(ctx) // one from before the app was started again
      if (phase == "running") client(ctx).endExerciseAsync()
      hush(ctx)
      phase = "idle"
      ctx.stopService(Intent(ctx, Track::class.java))
    }

    /** Save: the route as a GPX file in the app's own files. Discard: nothing is kept. */
    fun save(ctx: Context, keep: Boolean) {
      if (keep) {
        val points = route(ctx).takeIf { it.exists() }?.readText().orEmpty()
        File(dir(ctx), "$started.gpx").writeText("<?xml version=\"1.0\"?><gpx version=\"1.1\" creator=\"Utopia\"><trk><trkseg>$points</trkseg></trk></gpx>")
        File(dir(ctx), "$started.json").writeText(meta(ctx).readText())
        Phone.say(ctx, "Workout saved")
      }
      hush(ctx)
      route(ctx).delete(); meta(ctx).delete()
      phase = if (keep) "saved" else "idle"
    }
  }
}
