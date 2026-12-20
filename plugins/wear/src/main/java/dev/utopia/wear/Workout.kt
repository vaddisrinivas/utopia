package dev.utopia.wear

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.concurrent.futures.CallbackToFutureAdapter
import androidx.health.services.client.ExerciseUpdateCallback
import androidx.health.services.client.HealthServices
import androidx.health.services.client.data.Availability
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.ExerciseConfig
import androidx.health.services.client.data.ExerciseLapSummary
import androidx.health.services.client.data.ExerciseType
import androidx.health.services.client.data.ExerciseUpdate
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import java.io.File
import java.util.concurrent.Executors

/**
 * A workout of the watch's own (docs/decisions/0057-the-watch-on-its-own.md): Health Services' ExerciseClient with GPS, heart rate, distance and energy. Nothing leaves
 * the watch. Save keeps the workout and its route as a GPX file in the app's own files (`workouts/`), Discard drops it; either way the sensors stop with the screen's End.
 */
class Workout : ComponentActivity() {
  private val client by lazy { HealthServices.getClient(this).exerciseClient }
  private val pool = Executors.newSingleThreadExecutor()
  private var phase by mutableStateOf("idle") // idle, running, ended, saved
  private var bpm by mutableIntStateOf(0)
  private var meters by mutableDoubleStateOf(0.0)
  private var kcal by mutableDoubleStateOf(0.0)
  private var started = 0L
  private val route = ArrayList<Triple<Double, Double, Double>>()
  private val kinds = listOf("Run" to ExerciseType.RUNNING, "Walk" to ExerciseType.WALKING, "Cycle" to ExerciseType.BIKING, "Other" to ExerciseType.WORKOUT)
  private var pick = ExerciseType.RUNNING

  private val callback = object : ExerciseUpdateCallback {
    override fun onExerciseUpdateReceived(update: ExerciseUpdate) {
      val m = update.latestMetrics
      m.getData(DataType.HEART_RATE_BPM).lastOrNull()?.let { bpm = it.value.toInt() }
      m.getData(DataType.DISTANCE_TOTAL)?.let { meters = it.total }
      m.getData(DataType.CALORIES_TOTAL)?.let { kcal = it.total }
      m.getData(DataType.LOCATION).forEach { route += Triple(it.value.latitude, it.value.longitude, it.value.altitude) }
    }
    override fun onLapSummaryReceived(lapSummary: ExerciseLapSummary) {}
    override fun onRegistered() {}
    override fun onRegistrationFailed(throwable: Throwable) { Phone.say(this@Workout, "No workout sensors here") }
    override fun onAvailabilityChanged(dataType: androidx.health.services.client.data.DataType<*, *>, availability: Availability) {}
  }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    Ambient.attach(this)
    setContent {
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

  private fun elapsed(): String { val s = (System.currentTimeMillis() - started) / 1000; return "%d:%02d".format(s / 60, s % 60) }

  private fun start() {
    val need = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.BODY_SENSORS, Manifest.permission.ACTIVITY_RECOGNITION).filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
    if (need.isNotEmpty()) return requestPermissions(need.toTypedArray(), 3)
    route.clear(); bpm = 0; meters = 0.0; kcal = 0.0; started = System.currentTimeMillis()
    client.setUpdateCallback(callback)
    val cfg = ExerciseConfig(pick, setOf(DataType.HEART_RATE_BPM, DataType.DISTANCE_TOTAL, DataType.CALORIES_TOTAL, DataType.LOCATION), isAutoPauseAndResumeEnabled = false, isGpsEnabled = true)
    client.startExerciseAsync(cfg).addListener({ phase = "running"; Ops.haptic(this, true) }, pool)
  }

  private fun stop() { client.endExerciseAsync(); client.clearUpdateCallbackAsync(callback); phase = "ended" }

  /** Save: the route as a GPX file in the app's own files. Discard: nothing is kept. */
  private fun save(keep: Boolean) {
    if (keep) {
      val dir = File(filesDir, "workouts").apply { mkdirs() }
      val gpx = route.joinToString("") { (la, lo, al) -> "<trkpt lat=\"$la\" lon=\"$lo\"><ele>$al</ele></trkpt>" }
      File(dir, "$started.gpx").writeText("<?xml version=\"1.0\"?><gpx version=\"1.1\" creator=\"Utopia\"><trk><trkseg>$gpx</trkseg></trk></gpx>")
      File(dir, "$started.json").writeText("""{"start":$started,"seconds":${(System.currentTimeMillis() - started) / 1000},"meters":$meters,"kcal":$kcal}""")
      Phone.say(this, "Workout saved")
    }
    phase = if (keep) "saved" else "idle"
  }

  override fun onRequestPermissionsResult(code: Int, perms: Array<String>, results: IntArray) {
    super.onRequestPermissionsResult(code, perms, results)
    if (code == 3 && results.isNotEmpty() && results.all { it == PackageManager.PERMISSION_GRANTED }) start()
  }

  override fun onDestroy() { super.onDestroy(); if (phase == "running") { client.endExerciseAsync(); client.clearUpdateCallbackAsync(callback) } }
}
