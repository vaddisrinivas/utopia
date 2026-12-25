package dev.utopia.wear

import android.content.Context
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Colors
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import androidx.wear.ambient.AmbientLifecycleObserver
import androidx.wear.compose.foundation.rotary.RotaryScrollableDefaults
import androidx.wear.compose.foundation.rotary.rotaryScrollable
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/** The pure rules of rotary, ambient and screen shape; mirrored in test/wear-rules.test.ts, which also checks these constants. */
object Rules {
  const val PX_PER_DETENT = 120f     // fallback: one bezel click as scroll pixels (the emulator reports ~120 at 320 dpi); the screens use ViewConfiguration's own factor
  const val EPS_PX = 0.5f            // float noise: 0.999 of a click is a click
  const val SHIFT_PX = 6             // burn-in: ambient content wanders within +-SHIFT_PX
  const val AMBIENT_GRAY = 0.55f     // ambient colours are grayscale at this share of their brightness
  const val ROUND_PAD = 0.15f        // a round screen's corners
  const val SQUARE_PAD = 0.04f

  /** Whole detents in the accumulated rotary pixels, and the pixels left over (sign kept), so a slow turn still counts. */
  fun detents(acc: Float, delta: Float, perDetent: Float = PX_PER_DETENT): Pair<Int, Float> {
    val sum = acc + delta
    val n = ((sum + (if (sum >= 0) EPS_PX else -EPS_PX)) / perDetent).toInt()
    return n to (sum - n * perDetent)
  }

  /** A value moved by n detents of `step` from where it stands, to three decimals, kept in lo..hi. */
  fun stepped(value: Float, n: Int, step: Float, lo: Float, hi: Float): Float =
    (((value + n * step.coerceAtLeast(0.001f).toDouble()) * 1000).roundToLong() / 1000.0).toFloat().coerceIn(lo, hi)

  /** Ambient colour: alpha kept, red, green and blue to one gray at AMBIENT_GRAY of the luminance. */
  fun dim(argb: Int): Int {
    val a = argb ushr 24
    val l = (0.299 * ((argb shr 16) and 255) + 0.587 * ((argb shr 8) and 255) + 0.114 * (argb and 255)) * AMBIENT_GRAY
    val g = l.roundToInt().coerceIn(0, 255)
    return (a shl 24) or (g shl 16) or (g shl 8) or g
  }

  /** Where ambient content sits at this minute of the day: a 3x3 walk of +-SHIFT_PX, moving every minute so no pixel stays lit. */
  fun shift(minuteOfDay: Int): Pair<Int, Int> {
    val k = ((minuteOfDay % 9) + 9) % 9
    return (k % 3 - 1) * SHIFT_PX to (k / 3 - 1) * SHIFT_PX
  }

  /** The share of the width kept clear at each side. */
  fun pad(round: Boolean) = if (round) ROUND_PAD else SQUARE_PAD
}

/** Always-on: the system tells an activity it is dimmed (AmbientLifecycleObserver); screens then draw black, gray, shifted, and redraw once a minute. */
object Ambient {
  var on by mutableStateOf(false)
  var minute by mutableIntStateOf(0)

  fun attach(a: ComponentActivity, changed: () -> Unit = {}) {
    a.lifecycle.addObserver(AmbientLifecycleObserver(a, a.mainExecutor, object : AmbientLifecycleObserver.AmbientLifecycleCallback {
      override fun onEnterAmbient(ambientDetails: AmbientLifecycleObserver.AmbientDetails) { on = true; minute = now(); changed() }
      override fun onExitAmbient() { on = false; changed() }
      override fun onUpdateAmbient() { minute = now(); changed() }
    }))
  }

  private fun now() = java.util.Calendar.getInstance().let { it.get(java.util.Calendar.HOUR_OF_DAY) * 60 + it.get(java.util.Calendar.MINUTE) }

  private val gray = Color(0xFFB0B0B0)
  private val grayColors = Colors(primary = Color.Black, primaryVariant = Color.Black, secondary = gray, secondaryVariant = gray, background = Color.Black, surface = Color.Black,
    onPrimary = gray, onSecondary = gray, onBackground = gray, onSurface = gray, onSurfaceVariant = gray)

  /** Wraps a screen: interactive as is; ambient in black and gray, shifted, with no animation to run. */
  @Composable
  fun Frame(content: @Composable () -> Unit) {
    if (!on) return MaterialTheme(content = content)
    val (dx, dy) = Rules.shift(minute)
    MaterialTheme(colors = grayColors) { Box(Modifier.fillMaxSize().background(Color.Black).offset { IntOffset(dx, dy) }) { content() } }
  }

  /** The same for a view screen (Today): every text and button colour dimmed, the background black, the column shifted. */
  fun tint(v: android.view.View) {
    if (v.parent == null || v.parent !is android.view.ViewGroup || v.parent is android.widget.ScrollView) { // the root of the column: colour emoji ignore text colour, so a gray layer takes the colour out of everything under it
      v.setLayerType(android.view.View.LAYER_TYPE_HARDWARE, android.graphics.Paint().apply { colorFilter = android.graphics.ColorMatrixColorFilter(android.graphics.ColorMatrix().apply { setSaturation(0f) }) })
    }
    if (v is android.view.ViewGroup) for (i in 0 until v.childCount) tint(v.getChildAt(i))
    if (v is android.widget.TextView) v.setTextColor(Rules.dim(v.currentTextColor))
    if (v is android.widget.Button) v.background = android.graphics.drawable.GradientDrawable().apply { cornerRadius = 48f; setColor(0xFF000000.toInt()); setStroke(2, 0xFF606060.toInt()) } // outline, not fill
  }
}

/** Round or square: a debug build also honours `settings put global utopia_square 1`, so the layouts can be seen square on a round emulator. */
object Shape {
  fun round(ctx: Context): Boolean {
    val debug = ctx.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0
    if (debug && android.provider.Settings.Global.getInt(ctx.contentResolver, "utopia_square", 0) == 1) return false
    return ctx.resources.configuration.isScreenRound
  }
}

/**
 * A value the rotary bezel turns, one `step` per click (with a tick of haptics), and that − and + buttons turn on a watch without one.
 * Own rotary handling, not Stepper's: Stepper maps the whole range onto a turn, which makes a 0..100000 range useless.
 */
@Composable
fun RotaryStepper(value: Float, lo: Float, hi: Float, step: Float, onValue: (Float) -> Unit, content: @Composable () -> Unit) {
  val focus = remember { FocusRequester() }
  val haptic = LocalHapticFeedback.current
  val per = android.view.ViewConfiguration.get(androidx.compose.ui.platform.LocalContext.current).scaledVerticalScrollFactor.takeIf { it > 0f } ?: Rules.PX_PER_DETENT // one bezel click
  var acc by remember { mutableStateOf(0f) }
  LaunchedEffect(Unit) { focus.requestFocus() }
  Column(Modifier.fillMaxSize().onRotaryScrollEvent { e ->
    val (n, rest) = Rules.detents(acc, e.verticalScrollPixels, per)
    acc = rest
    if (n != 0) { val next = Rules.stepped(value, n, step, lo, hi); if (next != value) { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onValue(next) } }
    true
  }.focusRequester(focus).focusable(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
    content()
    Row(Modifier.fillMaxWidth(0.7f), horizontalArrangement = Arrangement.SpaceBetween) {
      Text("−", fontSize = 28.sp, modifier = Modifier.clickable { onValue(Rules.stepped(value, -1, step, lo, hi)) }.padding(horizontal = 16.dp, vertical = 4.dp))
      Text("+", fontSize = 28.sp, modifier = Modifier.clickable { onValue(Rules.stepped(value, 1, step, lo, hi)) }.padding(horizontal = 16.dp, vertical = 4.dp))
    }
  }
}


/** What the water and tasks complications show, from the glance the phone sent: water is the app's stats (glasses) and goal ring, tasks is what is left today. */
object Face {
  fun app(g: JSONObject, id: String): JSONObject? = Phone.apps(g).firstOrNull { it.optString("id") == id }

  /** (value, label, 0..1 or null): the water app's first stat; with a goal in its `goal` or a ring node, the share of it. */
  fun water(g: JSONObject): Triple<String, String, Double?> {
    val a = app(g, "water") ?: return Triple("-", "glasses", null)
    val s = a.optJSONArray("stats")?.optJSONObject(0)
    val v = s?.optString("value").orEmpty().ifEmpty { "0" }
    val label = s?.optString("label") ?: "glasses"
    val goal = a.optDouble("goal", Double.NaN).takeIf { !it.isNaN() && it > 0 }
    return Triple(v, label, if (goal != null) ((v.toDoubleOrNull() ?: 0.0) / goal).coerceIn(0.0, 1.0) else ringPct(a))
  }

  private fun ringPct(a: JSONObject): Double? = a.optJSONArray("view")?.let { n -> (0 until n.length()).map { n.getJSONObject(it) }.firstOrNull { it.optString("t") == "ring" }?.optDouble("pct") }

  fun tasks(g: JSONObject): Triple<String, String, Double?> = Triple(Phone.items(g).count { it.optString("app") == "tasks" }.toString(), "tasks", null)
}

/** A ScalingLazyColumn the rotary bezel scrolls (with haptics): the default behaviour did not reach a column with no focused child on the emulator, so the focus is taken here. */
@Composable
fun RotaryColumn(modifier: Modifier = Modifier, state: androidx.wear.compose.foundation.lazy.ScalingLazyListState = androidx.wear.compose.foundation.lazy.rememberScalingLazyListState(), horizontalAlignment: Alignment.Horizontal = Alignment.CenterHorizontally, verticalArrangement: Arrangement.Vertical = Arrangement.Top, content: androidx.wear.compose.foundation.lazy.ScalingLazyListScope.() -> Unit) {
  val focus = remember { FocusRequester() }
  LaunchedEffect(Unit) { focus.requestFocus() }
  androidx.wear.compose.foundation.lazy.ScalingLazyColumn(modifier.rotaryScrollable(RotaryScrollableDefaults.behavior(state), focus), state = state, horizontalAlignment = horizontalAlignment, verticalArrangement = verticalArrangement, content = content)
}

/** The rotary bezel for a list that keeps its own state type (the material Scaffold's ScalingLazyListState): scrolls it, with haptics, and takes the focus. */
@Composable
fun Modifier.rotary(state: androidx.compose.foundation.gestures.ScrollableState): Modifier {
  val focus = remember { FocusRequester() }
  LaunchedEffect(Unit) { focus.requestFocus() }
  return rotaryScrollable(RotaryScrollableDefaults.behavior(state), focus)
}
