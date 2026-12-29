package dev.utopia.wear

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.health.services.client.HealthServices
import androidx.health.services.client.MeasureCallback
import androidx.health.services.client.data.Availability
import androidx.health.services.client.data.DataPointContainer
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.DeltaDataType
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import com.google.android.gms.wearable.DataMap
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import org.json.JSONObject

/**
 * What a live game sees of this watch (docs/decisions/0033-watch-companions.md): the phone's `session` and `layout` come in over the
 * Data Layer; input goes out as ADR 0032's JSON on /utopia/watch/in. Tilt and heart rate run only inside a session the phone says is
 * live (heart rate only when it says `hr`), and a phone out of reach for 15 seconds ends the session here. Nothing is stored.
 */
object Pad {
  const val IN = "/utopia/watch/in"
  const val CTL = "/utopia/watch/ctl"
  var parts by mutableStateOf(listOf("buttons", "tap", "crown"))
  var live by mutableStateOf(false)
  var near by mutableStateOf(false)
  var bpm by mutableIntStateOf(0)
  private var wantHr = false
  var open = false // the controller is on screen: the phone repeats its last session with every glance, also to a closed one
  var mine = false // the readout the person turned on (Today): a session's end isn't its end
  private var nodes = emptyList<String>()
  private var seen = System.currentTimeMillis()
  private val main = Handler(Looper.getMainLooper())
  private var tilt: SensorEventListener? = null
  private var pulse: MeasureCallback? = null

  /** The phone's word, from the Data Layer item the phone keeps (one entry per message type). */
  fun take(m: DataMap, ctx: Context) {
    m.getString("layout")?.let { l -> runCatching { JSONObject(l).getJSONArray("parts") }.getOrNull()?.let { a -> parts = (0 until a.length()).map { a.getString(it) } } }
    m.getString("session")?.let { s -> runCatching { JSONObject(s) }.getOrNull()?.let { apply(ctx, it.optBoolean("on"), it.optBoolean("hr")) } }
  }

  fun fetch(ctx: Context) {
    Wearable.getDataClient(ctx).getDataItems(android.net.Uri.parse("wear://*$CTL")).addOnSuccessListener { items ->
      items.firstOrNull()?.let { take(DataMapItem.fromDataItem(it).dataMap, ctx) }
      items.release()
    }
  }

  /** Looks for the phone every few seconds, and lets go of the session when it has been away for 15. */
  fun watch(ctx: Context) {
    Wearable.getNodeClient(ctx).connectedNodes.addOnSuccessListener { n ->
      nodes = n.map { it.id }
      near = nodes.isNotEmpty()
      if (near) seen = System.currentTimeMillis() else if (live && System.currentTimeMillis() - seen > 15_000) apply(ctx, false, false)
    }
  }

  /** One input for the phone: `k` and its fields, with this watch's clock. Dropped when the phone is out of reach (stale input is worthless). */
  fun send(ctx: Context, k: String, vararg f: Pair<String, Any>) {
    val m = JSONObject().put("v", 1).put("t", "in").put("k", k).put("ms", System.currentTimeMillis()).put("src", "watch")
    f.forEach { m.put(it.first, it.second) }
    android.util.Log.d("UtopiaWatch", "in $k") // the kind only, never a reading
    val bytes = m.toString().toByteArray()
    nodes.forEach { Wearable.getMessageClient(ctx).sendMessage(it, IN, bytes) }
  }

  fun apply(ctx: Context, on: Boolean, hr: Boolean) {
    live = on
    wantHr = on && hr
    if (on) seen = System.currentTimeMillis()
    main.post { sensors(ctx) }
  }

  /** Starts or stops tilt and heart rate to match the session. Called on the main thread, and again when the permission is granted. */
  fun sensors(from: Context) {
    val ctx = from.applicationContext // one SensorManager for all: a listener is let go only by the one that took it
    val live = live && open
    val wantHr = wantHr && open
    val sm = ctx.getSystemService(SensorManager::class.java)
    if (live && "tilt" in parts && tilt == null) {
      val l = object : SensorEventListener {
        var last = 0L
        override fun onSensorChanged(e: SensorEvent) {
          val now = System.currentTimeMillis()
          if (now - last < 50) return
          last = now
          send(ctx, "tilt", "x" to (e.values[0] / 9.81f).coerceIn(-1f, 1f).toDouble(), "y" to (e.values[1] / 9.81f).coerceIn(-1f, 1f).toDouble())
        }
        override fun onAccuracyChanged(s: Sensor?, a: Int) {}
      }
      tilt = l
      sm.registerListener(l, sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER), SensorManager.SENSOR_DELAY_GAME)
    } else if ((!live || "tilt" !in parts) && tilt != null) {
      sm.unregisterListener(tilt)
      tilt = null
    }
    val client = HealthServices.getClient(ctx).measureClient
    if ((wantHr || mine) && pulse == null && ctx.checkSelfPermission(Ops.HEART) == PackageManager.PERMISSION_GRANTED) {
      val cb = object : MeasureCallback {
        override fun onAvailabilityChanged(type: DeltaDataType<*, *>, a: Availability) {}
        override fun onDataReceived(data: DataPointContainer) {
          val n = data.getData(DataType.HEART_RATE_BPM).lastOrNull()?.value?.toInt() ?: return
          bpm = n
          if (n >= 20) send(ctx, "hr", "bpm" to n)
        }
      }
      pulse = cb
      client.registerMeasureCallback(DataType.HEART_RATE_BPM, cb)
    } else if (!wantHr && !mine && pulse != null) {
      client.unregisterMeasureCallbackAsync(DataType.HEART_RATE_BPM, pulse!!)
      pulse = null
      bpm = 0
    }
  }

  fun stop(ctx: Context) {
    open = false
    live = false
    wantHr = false
    sensors(ctx)
  }
}

/** The controller: one page per part the game asks for. Crown or bezel turns, button down and up, taps, and the heart-rate readout. */
class Controller : ComponentActivity() {
  private val tick = Handler(Looper.getMainLooper())
  private val poll = object : Runnable { override fun run() { Pad.watch(this@Controller); tick.postDelayed(this, 3000) } }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    setContent { MaterialTheme { Screen(this) } }
  }

  override fun onResume() {
    super.onResume()
    Pad.open = true
    Pad.fetch(this)
    poll.run()
  }

  override fun onPause() {
    super.onPause()
    tick.removeCallbacks(poll)
    Pad.stop(this)
  }

  override fun onRequestPermissionsResult(code: Int, p: Array<String>, r: IntArray) {
    super.onRequestPermissionsResult(code, p, r)
    Pad.sensors(this)
  }
}

private val KEYS = listOf("x" to Color(0xFF3B6FE0), "y" to Color(0xFFD9A400), "a" to Color(0xFF2E9E5B), "b" to Color(0xFFD64545))

@OptIn(ExperimentalFoundationApi::class, ExperimentalComposeUiApi::class)
@Composable
private fun Screen(a: ComponentActivity) {
  val pages = buildList {
    if ("buttons" in Pad.parts) add("buttons")
    if ("tap" in Pad.parts) add("tap")
    if ("hr" in Pad.parts) add("hr")
    if (!Pad.live) add("wait")
  }
  val pager = rememberPagerState { pages.size }
  val focus = remember { FocusRequester() }
  LaunchedEffect(Unit) { focus.requestFocus() }
  LaunchedEffect(Pad.live, Pad.parts) {
    if (Pad.live && a.checkSelfPermission(Ops.HEART) != PackageManager.PERMISSION_GRANTED && "hr" in Pad.parts) a.requestPermissions(arrayOf(Ops.HEART), 1)
  }
  Box(Modifier.fillMaxSize().background(Color.Black)
    .onRotaryScrollEvent { e -> if ("crown" in Pad.parts) Pad.send(a, "axis", "id" to "crown", "x" to (e.verticalScrollPixels / 200f).coerceIn(-1f, 1f).toDouble()); true }
    .focusRequester(focus).focusable()) {
    HorizontalPager(pager, Modifier.fillMaxSize()) { i ->
      when (pages[i]) {
        "buttons" -> Column(Modifier.fillMaxSize().padding(horizontal = 22.dp, vertical = 26.dp), Arrangement.spacedBy(6.dp)) {
          for (row in KEYS.chunked(2)) Row(Modifier.weight(1f).fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
            for ((id, tint) in row) Box(Modifier.weight(1f).fillMaxSize().clip(RoundedCornerShape(16.dp)).background(tint)
              .pointerInput(id) { detectTapGestures(onPress = { Pad.send(a, "btn", "id" to id, "down" to true); tryAwaitRelease(); Pad.send(a, "btn", "id" to id, "down" to false) }) },
              Alignment.Center) { Text(id.uppercase(), fontSize = 22.sp, fontWeight = FontWeight.Bold) }
          }
        }
        "tap" -> Box(Modifier.fillMaxSize().padding(24.dp).clip(RoundedCornerShape(24.dp)).background(Color(0xFF3A3F8F))
          .pointerInput(Unit) { detectTapGestures { p -> Pad.send(a, "tap", "x" to (p.x / size.width * 2 - 1).toDouble(), "y" to (p.y / size.height * 2 - 1).toDouble()) } }, Alignment.Center) { Text("Tap") }
        "hr" -> Column(Modifier.fillMaxSize(), Arrangement.Center, Alignment.CenterHorizontally) {
          Text("❤", fontSize = 28.sp, color = Color(0xFFE5484D))
          Text(if (Pad.bpm > 0) "${Pad.bpm}" else "--", fontSize = 44.sp, fontWeight = FontWeight.Bold)
          Text("bpm", fontSize = 12.sp, color = Color.Gray)
        }
        else -> Box(Modifier.fillMaxSize().padding(28.dp), Alignment.Center) {
          Text(if (Pad.near) "Join a live game on your phone." else "Open Utopia on your phone.", textAlign = TextAlign.Center, fontSize = 14.sp)
        }
      }
    }
  }
}
