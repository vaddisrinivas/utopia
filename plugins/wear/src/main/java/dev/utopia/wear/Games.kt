package dev.utopia.wear

import android.app.Activity
import android.content.Context
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import kotlinx.coroutines.delay
import kotlin.math.abs
import kotlin.random.Random

/**
 * Three small games that run on the watch alone (docs/guide/devices.md "Games on the watch"): Sweetspot (one-tap timing), Drift (crown or
 * bezel dodge) and Glow (tap the tile that lights). No phone, no network; only each game's best score is kept, in this app's preferences.
 */
class Games : ComponentActivity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    setContent { MaterialTheme { Hub(this) } }
  }
}

private fun best(c: Context, k: String) = c.getSharedPreferences("games", Context.MODE_PRIVATE).getInt(k, 0)
private fun save(c: Context, k: String, n: Int) = c.getSharedPreferences("games", Context.MODE_PRIVATE).edit().putInt(k, n).apply()

private val GAMES = listOf("sweetspot" to ("Sweetspot" to Color(0xFF3B6FE0)), "drift" to ("Drift" to Color(0xFF2E9E5B)), "glow" to ("Glow" to Color(0xFFD9A400)))

@Composable
private fun Hub(a: Activity) {
  var game by remember { mutableStateOf<String?>(null) }
  var run by remember { mutableIntStateOf(0) }
  BackHandler(game != null) { game = null }
  Box(Modifier.fillMaxSize().background(Color.Black)) {
    val g = game
    if (g == null) Column(Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 26.dp), Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally) {
      for ((id, v) in GAMES) Box(Modifier.weight(1f).fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(v.second)
        .pointerInput(id) { detectTapGestures { game = id } }, Alignment.Center) {
        Text("${v.first}\nbest ${best(a, id)}", fontSize = 15.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
      }
    } else key(run) {
      val again: () -> Unit = { run += 1 }
      when (g) { "sweetspot" -> Sweetspot(a, again); "drift" -> Drift(a, again); else -> Glow(a, again) }
    }
  }
}

/** Game over: saves the best, shows it, and a tap plays again. */
@Composable
private fun Over(a: Activity, key: String, score: Int, again: () -> Unit) {
  val prev = remember { best(a, key).also { if (score > it) save(a, key, score) } }
  Column(Modifier.fillMaxSize().background(Color(0xCC000000)).pointerInput(Unit) { detectTapGestures { again() } }.padding(28.dp), Arrangement.Center, Alignment.CenterHorizontally) {
    Text("$score", fontSize = 44.sp, fontWeight = FontWeight.Bold)
    Text(if (score > prev) "New best!" else "Best $prev", fontSize = 14.sp)
    Text("Tap to play again", fontSize = 12.sp, color = Color.Gray)
  }
}

/** One tap: stop the bar inside the zone. Each hit speeds it up and narrows and moves the zone. */
@Composable
private fun Sweetspot(a: Activity, again: () -> Unit) {
  val haptic = LocalHapticFeedback.current
  var score by remember { mutableIntStateOf(0) }
  var dead by remember { mutableStateOf(false) }
  var pos by remember { mutableFloatStateOf(0f) }
  var zone by remember { mutableFloatStateOf(0.5f) }
  val half = maxOf(0.04f, 0.16f - score * 0.008f)
  LaunchedEffect(dead) {
    var dir = 1f
    var last = 0L
    while (!dead) withFrameNanos { n ->
      if (last > 0) pos += dir * (0.6f + score * 0.12f) * (n - last) / 1e9f
      if (pos > 1f) { pos = 1f; dir = -1f } else if (pos < 0f) { pos = 0f; dir = 1f }
      last = n
    }
  }
  Box(Modifier.fillMaxSize().pointerInput(Unit) {
    detectTapGestures(onPress = {
      if (dead) return@detectTapGestures
      if (abs(pos - zone) <= half) { score++; zone = 0.25f + Random.nextFloat() * 0.5f; haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove) }
      else { dead = true; haptic.performHapticFeedback(HapticFeedbackType.LongPress) }
    })
  }, Alignment.Center) {
    Canvas(Modifier.fillMaxSize().padding(horizontal = 28.dp)) {
      val y = size.height / 2 - 12.dp.toPx()
      drawRoundRect(Color(0xFF262C3A), Offset(0f, y), Size(size.width, 24.dp.toPx()), CornerRadius(12.dp.toPx()))
      drawRoundRect(Color(0xFF2E9E5B), Offset((zone - half) * size.width, y), Size(2 * half * size.width, 24.dp.toPx()), CornerRadius(12.dp.toPx()))
      drawRoundRect(Color.White, Offset(pos * size.width - 3.dp.toPx(), y - 8.dp.toPx()), Size(6.dp.toPx(), 40.dp.toPx()), CornerRadius(3.dp.toPx()))
    }
    Text("$score", Modifier.padding(bottom = 90.dp), fontSize = 28.sp, fontWeight = FontWeight.Bold)
    if (dead) Over(a, "sweetspot", score, again)
  }
}

/** Turn the crown or bezel (or drag) to steer along the bottom; blocks fall faster and faster. Score is blocks dodged. */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun Drift(a: Activity, again: () -> Unit) {
  val haptic = LocalHapticFeedback.current
  var score by remember { mutableIntStateOf(0) }
  var dead by remember { mutableStateOf(false) }
  var frame by remember { mutableIntStateOf(0) }
  var px by remember { mutableFloatStateOf(0.5f) }
  val blocks = remember { ArrayList<FloatArray>() } // x, y
  val focus = remember { FocusRequester() }
  LaunchedEffect(Unit) { focus.requestFocus() }
  LaunchedEffect(dead) {
    var last = 0L
    var spawn = 0f
    while (!dead) withFrameNanos { n ->
      val dt = if (last > 0) minOf(0.1f, (n - last) / 1e9f) else 0f // a lowered wrist is a pause, not one long step
      last = n
      spawn -= dt
      if (spawn <= 0f) { blocks.add(floatArrayOf(0.2f + Random.nextFloat() * 0.6f, -0.1f)); spawn = maxOf(0.35f, 0.9f - score * 0.03f) }
      val v = 0.45f + score * 0.02f
      val each = blocks.iterator()
      while (each.hasNext()) {
        val b = each.next()
        b[1] += v * dt
        if (abs(b[0] - px) < 0.15f && abs(b[1] - 0.84f) < 0.08f) { dead = true; haptic.performHapticFeedback(HapticFeedbackType.LongPress) }
        else if (b[1] > 1f) { each.remove(); score++; if (score % 5 == 0) haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove) }
      }
      frame++
    }
  }
  Box(Modifier.fillMaxSize()
    .onRotaryScrollEvent { e -> px = (px + e.verticalScrollPixels / 1200f).coerceIn(0.2f, 0.8f); true }
    .focusRequester(focus).focusable()
    .pointerInput(Unit) { detectHorizontalDragGestures { _, d -> px = (px + d / size.width).coerceIn(0.2f, 0.8f) } }, Alignment.TopCenter) {
    Canvas(Modifier.fillMaxSize()) {
      if (frame < 0) return@Canvas // reading frame redraws the canvas each tick
      for (b in blocks) drawRoundRect(Color(0xFFD64545), Offset((b[0] - 0.1f) * size.width, b[1] * size.height - 8.dp.toPx()), Size(0.2f * size.width, 16.dp.toPx()), CornerRadius(6.dp.toPx()))
      drawCircle(Color(0xFF4F9DFF), 0.05f * size.width, Offset(px * size.width, 0.84f * size.height))
    }
    Text("$score", Modifier.padding(top = 26.dp), fontSize = 22.sp, fontWeight = FontWeight.Bold)
    if (dead) Over(a, "drift", score, again)
  }
}

/** Tap the tile that lights, before it goes out. The time allowed shrinks with each hit. A wrong tile or a miss ends it. */
@Composable
private fun Glow(a: Activity, again: () -> Unit) {
  val haptic = LocalHapticFeedback.current
  var score by remember { mutableIntStateOf(0) }
  var dead by remember { mutableStateOf(false) }
  var lit by remember { mutableIntStateOf(Random.nextInt(4)) }
  LaunchedEffect(score) {
    delay(maxOf(500L, 1500L - score * 50L))
    if (!dead) { dead = true; haptic.performHapticFeedback(HapticFeedbackType.LongPress) }
  }
  val tint = listOf(Color(0xFF3B6FE0), Color(0xFFD9A400), Color(0xFF2E9E5B), Color(0xFFD64545))
  Box(Modifier.fillMaxSize(), Alignment.Center) {
    Column(Modifier.fillMaxSize().padding(horizontal = 26.dp, vertical = 28.dp), Arrangement.spacedBy(8.dp)) {
      for (r in 0..1) Row(Modifier.weight(1f).fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
        for (c in 0..1) {
          val i = r * 2 + c
          Box(Modifier.weight(1f).fillMaxSize().clip(RoundedCornerShape(16.dp)).background(if (i == lit) tint[i] else tint[i].copy(alpha = 0.18f))
            .pointerInput(i) {
              detectTapGestures(onPress = {
                if (dead) return@detectTapGestures
                if (i == lit) { score++; lit = (lit + 1 + Random.nextInt(3)) % 4; haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove) }
                else { dead = true; haptic.performHapticFeedback(HapticFeedbackType.LongPress) }
              })
            })
        }
      }
    }
    if (dead) Over(a, "glow", score, again) else Text("$score", fontSize = 20.sp, fontWeight = FontWeight.Bold)
  }
}
