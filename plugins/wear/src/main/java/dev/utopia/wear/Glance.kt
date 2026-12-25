package dev.utopia.wear

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.activity.result.contract.ActivityResultContracts
import android.content.Intent
import android.net.Uri
import android.speech.RecognizerIntent
import androidx.compose.foundation.layout.Column
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.ToggleChip
import androidx.wear.compose.material.ToggleChipDefaults
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.PositionIndicator
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.TimeText
import androidx.wear.compose.material.Vignette
import androidx.wear.compose.material.VignettePosition
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.CircularProgressIndicator
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import org.json.JSONObject

/**
 * One app's glance (packages/device/glance.ts): the node kinds the phone builds from the app's own data, each an A2UI component, drawn in Compose for Wear:
 * text (Text), stat (Stat), ring (Ring), a list whose items are check rows (List, CheckBox), a chart (Chart, a Canvas line), a saved place (Map: the
 * distance and heading to it, and the system's map on a tap, since a map view needs a key of the builder's own, ADR 0057), a one-value action as a
 * stepper (Slider: the rotary bezel through Stepper) or a text box (TextField: dictation), and a button (Button) that asks the phone to run the
 * app's action. The phone's last glance is kept (Phone.kt), so this draws with the phone away; an ask then queues and runs when the phone is back
 * (or goes through the relay mailbox of a watch on its own network, Mailbox.kt).
 */
object Spec {
  val component = mapOf("text" to "Text", "stat" to "Stat", "ring" to "Ring", "list" to "List", "check" to "CheckBox", "chart" to "Chart", "map" to "Map", "stepper" to "Slider", "input" to "TextField", "button" to "Button")
}

class AppGlance : ComponentActivity() {
  private var tick by mutableIntStateOf(0)
  private var stepping by mutableStateOf<JSONObject?>(null) // a stepper node open full-screen: the rotary bezel sets its value
  private var spoken: JSONObject? = null
  private val dictate = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
    val said = r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.takeIf { it.isNotBlank() } ?: return@registerForActivityResult
    spoken?.let { n -> Phone.ask(this, JSONObject().put("do", "run").put("app", n.optString("app")).put("action", n.optString("action")).put("text", said)) }
  }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    Ambient.attach(this)
    val app = intent.getStringExtra("app").orEmpty()
    setContent {
      Ambient.Frame {
        tick // redrawn when the phone sends a newer glance
        val nodes = Phone.apps(Phone.glance(this)).firstOrNull { it.optString("id") == app }?.optJSONArray("view")
        val step = stepping
        if (step != null) Dial(step, app) { stepping = null }
        else {
          val list = rememberScalingLazyListState()
          val info = Phone.apps(Phone.glance(this)).firstOrNull { it.optString("id") == app }
          Scaffold(timeText = { TimeText() }, positionIndicator = { PositionIndicator(scalingLazyListState = list) }, vignette = { Vignette(VignettePosition.TopAndBottom) }) {
            RotaryColumn(Modifier.fillMaxWidth(), state = list, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
              info?.optString("name")?.takeIf { it.isNotEmpty() }?.let { n -> item { Text("${info.optString("icon")} $n".trim(), fontWeight = FontWeight.Bold, fontSize = 15.sp, textAlign = TextAlign.Center) } }
              for (i in 0 until (nodes?.length() ?: 0)) item { Node(nodes!!.getJSONObject(i), app) }
            }
          }
        }
      }
    }
  }

  override fun onResume() { super.onResume(); Phone.shown = { tick++ }; Mailbox.sync(this) }
  override fun onPause() { super.onPause(); Phone.shown = null }

  /** The Digital-Crown-like value: the rotary bezel turns it one step a click (RotaryStepper), Send runs the action with it. */
  @Composable
  private fun Dial(n: JSONObject, app: String, close: () -> Unit) {
    var value by remember { mutableStateOf(n.optDouble("value", 0.0).toFloat()) }
    val low = remember { if (value < 0f) -Float.MAX_VALUE else 0f } // only a number that began below zero goes below it
    val stepSize = n.optDouble("step", 1.0).toFloat().coerceAtLeast(0.001f)
    RotaryStepper(value, low, Float.MAX_VALUE, stepSize, { value = it }) {
      Column(horizontalAlignment = Alignment.CenterHorizontally) {
        val said = if (value % 1f == 0f) value.toInt().toString() else value.toString()
        val send = { Phone.ask(this@AppGlance, JSONObject().put("do", "run").put("app", n.optString("app", app)).put("action", n.optString("action")).put("text", said)); close() }
        Text(n.optString("label") + " · tap to send", fontSize = 12.sp, color = MaterialTheme.colors.onSurfaceVariant, textAlign = TextAlign.Center)
        Text(said, fontSize = 32.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clickable { send() })
      }
    }
  }

  @Composable
  private fun Node(n: JSONObject, app: String) = when (n.optString("t")) {
    "text" -> Text(n.optString("text"), fontWeight = FontWeight.Bold, fontSize = 16.sp, textAlign = TextAlign.Center)
    "stat" -> Row(Modifier.fillMaxWidth(0.8f), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
      Text(n.optString("value"), fontSize = 20.sp, fontWeight = FontWeight.Bold)
      Text(" " + n.optString("label"), fontSize = 14.sp, color = MaterialTheme.colors.onSurfaceVariant)
    }
    "ring" -> Box(Modifier.size(72.dp), contentAlignment = Alignment.Center) {
      CircularProgressIndicator(progress = n.optDouble("pct").toFloat().coerceIn(0f, 1f), modifier = Modifier.size(72.dp), strokeWidth = 6.dp, indicatorColor = if (Ambient.on) MaterialTheme.colors.onSurface else MaterialTheme.colors.primary) // ambient: primary is black so chips are outline-weight, the ring keeps gray
      Text("${(n.optDouble("pct") * 100).toInt()}%", fontSize = 14.sp)
    }
    "list" -> n.optJSONArray("items")?.let { a ->
      val keys = n.optJSONArray("keys")
      Column(Modifier.fillMaxWidth(0.95f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        for (i in 0 until a.length()) {
          val key = keys?.optString(i).orEmpty()
          if (key.isEmpty()) Text("• ${a.getString(i)}", fontSize = 12.sp, modifier = Modifier.padding(horizontal = 8.dp))
          else { // a check row: a tap checks the item off on the phone
            var on by remember(key) { mutableStateOf(false) }
            ToggleChip(checked = on, onCheckedChange = { if (it) { on = true; Phone.ask(this@AppGlance, JSONObject().put("do", "check").put("app", app).put("item", key)) } },
              label = { Text(a.getString(i), fontSize = 12.sp, maxLines = 2) }, toggleControl = { Icon(ToggleChipDefaults.checkboxIcon(checked = on), contentDescription = null) }, modifier = Modifier.fillMaxWidth().height(48.dp))
          }
        }
      }
    } ?: Unit
    "chart" -> Column(Modifier.fillMaxWidth(0.8f)) {
      Text(n.optString("label"), fontSize = 11.sp, color = MaterialTheme.colors.onSurfaceVariant)
      val pts = n.optJSONArray("points")?.let { a -> (0 until a.length()).map { a.getDouble(it).toFloat() } }.orEmpty()
      val line = MaterialTheme.colors.primary
      Canvas(Modifier.fillMaxWidth().height(60.dp)) {
        if (pts.size < 2) return@Canvas
        val lo = pts.min()
        val span = (pts.max() - lo).takeIf { it > 0f } ?: 1f
        val at = { i: Int -> Offset(size.width * i / (pts.size - 1), size.height * (1f - (pts[i] - lo) / span)) }
        val p = Path().apply { moveTo(at(0).x, at(0).y); for (i in 1 until pts.size) lineTo(at(i).x, at(i).y) }
        drawPath(p, line, style = Stroke(width = 4f))
        for (i in pts.indices) drawCircle(line, 5f, at(i))
      }
    }
    "map" -> Chip(onClick = { runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("geo:${n.optDouble("lat")},${n.optDouble("lon")}?q=${n.optDouble("lat")},${n.optDouble("lon")}(${Uri.encode(n.optString("name"))})"))) }
        .onFailure { Phone.say(this@AppGlance, "No maps app on this watch") } },
      label = { Text(n.optString("name")) }, secondaryLabel = { Text(Places.away(this@AppGlance, n.optDouble("lat"), n.optDouble("lon"))) }, modifier = Modifier.fillMaxWidth(0.9f))
    "stepper" -> Chip(onClick = { stepping = n }, label = { Text(n.optString("label")) }, secondaryLabel = { Text("Turn the bezel") }, modifier = Modifier.fillMaxWidth(0.9f))
    "input" -> Chip(onClick = {
      spoken = n
      runCatching { dictate.launch(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_PROMPT, n.optString("label"))) }
        .onFailure { Phone.say(this@AppGlance, "No speech input on this watch") }
    }, label = { Text(n.optString("label")) }, secondaryLabel = { Text("Say it") }, modifier = Modifier.fillMaxWidth(0.9f))
    "button" -> Chip(onClick = { Phone.ask(this, JSONObject().put("do", "run").put("app", n.optString("app", app)).put("action", n.optString("action"))) },
      label = { Text(n.optString("label")) }, modifier = Modifier.fillMaxWidth(0.9f))
    else -> Unit
  }
}

/** How far and which way a saved place is from the last place this watch knew (a rough 8-point heading), or its coordinates when it knows none. */
object Places {
  @android.annotation.SuppressLint("MissingPermission")
  fun away(ctx: android.content.Context, lat: Double, lon: Double): String {
    val lm = ctx.getSystemService(android.location.LocationManager::class.java)
    val here = if (ctx.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED) runCatching { lm.getLastKnownLocation(android.location.LocationManager.GPS_PROVIDER) ?: lm.getLastKnownLocation(android.location.LocationManager.NETWORK_PROVIDER) }.getOrNull() else null
    if (here == null) return "%.4f, %.4f".format(lat, lon)
    val there = android.location.Location("").apply { latitude = lat; longitude = lon }
    val m = here.distanceTo(there)
    val dir = listOf("N", "NE", "E", "SE", "S", "SW", "W", "NW")[(((here.bearingTo(there) + 360 + 22.5f) % 360) / 45).toInt() % 8]
    return (if (m < 1000) "${m.toInt()} m" else "%.1f km".format(m / 1000)) + " $dir"
  }
}
