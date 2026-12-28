package dev.utopia.wear

import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.wear.compose.material.scrollAway
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.ChipDefaults
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.ScalingLazyColumn
import androidx.wear.compose.material.Text
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Callable
import java.util.concurrent.FutureTask
import org.json.JSONArray
import org.json.JSONObject

/** The watch engine (targets/watch/engine/uw.c, quickjs-ng; cpp/uwjni.c): strings cross as UTF-8 bytes. One runtime, always used from the main thread. */
object Engine {
  fun interface Host { fun op(op: ByteArray, a: ByteArray, b: ByteArray): ByteArray? }
  init { System.loadLibrary("uwjni") }
  @JvmStatic external fun open(host: Host): Long
  @JvmStatic external fun load(h: Long, src: ByteArray, name: ByteArray): ByteArray?
  @JvmStatic external fun call(h: Long, fn: ByteArray, a: ByteArray, b: ByteArray): ByteArray?
}

/**
 * The watch runs apps on its own (ADR 0074; the Apple Watch's twin is targets/watch/Runtime.swift): the headless runtime (packages/runtime/watch.ts, built into assets/runtime.js)
 * runs under quickjs-ng and hands back a plain tree that Compose draws (Apps below). Each app's data, what is agreed with the phone, what is queued to send and the apps the phone
 * sent live in files in this app's own storage; sync goes through the relay and the Data Layer (Mailbox.kt).
 */
object Watch {
  private var h = 0L
  private val main = Handler(Looper.getMainLooper())
  private val notes = HashMap<String, String>() // what the runtime says to itself (the last toast), kept in memory only
  private val waiting = HashMap<String, Runnable>()
  var error = ""
  /** An app's data changed here (the runtime queued it): Mailbox sends what is queued. */
  var changed: (() -> Unit)? = null

  private fun dir(ctx: Context) = File(ctx.filesDir, "utopia").apply { mkdirs() }
  private fun file(ctx: Context, key: String) = File(dir(ctx), key.replace('/', '_').replace(':', '-') + ".json")
  private val keep = setOf("said", "failed", "buzz")

  private fun start(ctx: Context) {
    if (h != 0L) return
    val c = ctx.applicationContext
    val src = c.assets.open("runtime.js").use { it.readBytes() }
    val host = Engine.Host { op, a, b ->
      val o = String(op); val k = String(a)
      when (o) {
        "get" -> if (k == "lang") java.util.Locale.getDefault().toLanguageTag().toByteArray() else if (k in keep) notes[k]?.toByteArray() else file(c, k).takeIf { it.exists() }?.readBytes()
        "set" -> { if (k in keep) notes[k] = String(b) else { val f = file(c, k); val t = File(f.path + ".tmp"); t.writeBytes(b); t.renameTo(f); if (k.startsWith("data:")) main.post { changed?.invoke() } }; null }
        "zone" -> java.util.TimeZone.getDefault().id.toByteArray()
        "fetch" -> { fetch(c, k, String(b)); null }
        else -> null
      }
    }
    h = Engine.open(host)
    Engine.load(h, src, "runtime.js".toByteArray())?.let { error = String(it); h = 0 }
  }

  /** The watch has its own network: https only, 200 KB at most; the answer goes back in through `fetched`. */
  private fun fetch(ctx: Context, id: String, req: String) {
    Thread {
      var out = JSONObject().put("status", 0).put("body", "")
      runCatching {
        val r = JSONObject(req); val u = r.getString("url"); val how = r.optJSONObject("init") ?: JSONObject()
        if (!u.startsWith("https://")) return@runCatching
        val c = URL(u).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000; c.readTimeout = 20_000
        c.requestMethod = how.optString("method", "GET").uppercase()
        how.optJSONObject("headers")?.let { h -> h.keys().forEach { k -> c.setRequestProperty(k, h.getString(k)) } }
        if (how.has("body")) { c.doOutput = true; c.outputStream.use { it.write(how.getString("body").toByteArray()) } }
        out = JSONObject().put("status", c.responseCode).put("body", String(c.inputStream.use { it.readBytes() }.take(200_000).toByteArray()))
      }
      main.post { call(ctx, "fetched", id, out.toString()); redraw?.invoke() }
    }.start()
  }

  /** Runs on the main thread whoever asks (a sync round runs on its own thread). */
  private fun <T> onMain(f: () -> T): T = if (Looper.myLooper() == Looper.getMainLooper()) f() else FutureTask(Callable { f() }).also { main.post(it) }.get()

  /** Erasing (Phone.kt): the open app closes, the engine that holds its data is let go (the next app starts a new one), and `erase` runs before anything else can. */
  fun forget(erase: () -> Unit) = onMain { h = 0L; notes.clear(); error = ""; openId = null; erase(); redraw?.invoke() }

  fun call(ctx: Context, fn: String, a: String = "", b: String = ""): String = onMain {
    start(ctx)
    if (h == 0L) "!error: engine not started" else Engine.call(h, fn.toByteArray(), a.toByteArray(), b.toByteArray())?.let { String(it) } ?: ""
  }

  /** What is on this watch: the apps built in (assets/apps) and the ones the phone sent over the relay (`pkg-<id>.json`). */
  fun apps(ctx: Context): List<String> = ((ctx.assets.list("apps") ?: emptyArray()).filter { it.endsWith(".json") }.map { it.removeSuffix(".json") } +
    (dir(ctx).list() ?: emptyArray()).filter { it.startsWith("pkg-") && it.endsWith(".json") }.map { it.removePrefix("pkg-").removeSuffix(".json") }).distinct().sorted()

  fun open(ctx: Context, id: String): JSONObject? {
    val bundled = runCatching { ctx.assets.open("apps/$id.json").use { String(it.readBytes()) } }.getOrNull()
    val sent = file(ctx, "pkg:$id").takeIf { it.exists() && (bundled == null || Mailbox.fed(ctx)) }?.readText() // the version the phone runs; unpaired, or with another phone than it was paired with, no newer one comes: the one built in then
    var r = call(ctx, "open", sent ?: bundled ?: return null.also { error = "No app $id" })
    if (r.startsWith("!error") && sent != null && bundled != null) r = call(ctx, "open", bundled) // the one sent asks for a newer watch app
    if (r.startsWith("!error")) { error = r; return null }
    error = ""
    return runCatching { JSONObject(r) }.getOrNull()
  }

  fun screen(ctx: Context): JSONObject? = call(ctx, "screen").takeIf { !it.startsWith("!error") }?.let { runCatching { JSONObject(it) }.getOrNull() }
  var redraw: (() -> Unit)? = null
  var openId: String? = null

  /** Another device's data for `id` (Mailbox, the Data Layer): joined into the open app and redrawn, or held until that app is opened. Never over this watch's own. */
  fun mergeIn(ctx: Context, id: String, data: String) = onMain {
    if (openId == id) { if ((call(ctx, "merge", data).toIntOrNull() ?: 0) > 0) redraw?.invoke() } else call(ctx, "hold", id, data)
  }
}

/** An app's icon buttons arrive named (`skip-next`, `delete`): drawn as a glyph, never as the raw name. Anything else is the label. */
private val glyphs = mapOf("skip-next" to "\u23ED", "delete" to "\uD83D\uDDD1", "share" to "\u21AA", "edit" to "\u270E", "add" to "+", "close" to "\u2715", "pause" to "\u23F8", "play" to "\u25B6", "check" to "\u2713")
private fun glyph(label: String) = glyphs[label] ?: label

/** One thing the watch draws (`t`: col/row `kids`; text; button; check; list `rows`; num; fallback) as flat items a scrolling column can show. */
private fun flat(n: JSONObject, out: MutableList<JSONObject> = ArrayList()): List<JSONObject> {
  fun kids(a: JSONArray?) { for (i in 0 until (a?.length() ?: 0)) flat(a!!.getJSONObject(i), out) }
  when (n.optString("t")) {
    "col", "row" -> kids(n.optJSONArray("kids"))
    "list" -> n.optJSONArray("rows")?.let { rows ->
      for (i in 0 until rows.length()) {
        val r = rows.getJSONObject(i)
        flat(r.getJSONObject("node"), out)
        r.optJSONArray("acts")?.let { a -> for (j in 0 until a.length()) out.add(JSONObject().put("t", "button").put("label", a.getJSONObject(j).optString("label")).put("ev", a.getJSONObject(j).optInt("ev")).put("small", true)) }
      }
    }
    else -> out.add(n)
  }
  return out
}

/** The apps this watch runs on its own data (ADR 0074), drawn with Compose for Wear: the same app JSON as the Apple Watch, no phone needed. */
class Apps : ComponentActivity() {
  private var apps by mutableStateOf(emptyList<String>())
  private var info by mutableStateOf<JSONObject?>(null)
  private var screen by mutableStateOf<JSONObject?>(null)
  private var tick by mutableStateOf(0)

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    Watch.changed = { Mailbox.flush(this) }
    Ambient.attach(this)
    setContent { Ambient.Frame { Column(Modifier.fillMaxWidth()) { Body() } } }
    intent.getStringExtra("open")?.let { open(it); if (debuggable) smoke() } // the emulator and tests open an app straight
  }

  private val debuggable get() = applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0

  /** Debug builds only, like the Apple Watch simulator's: `--es tap <label>` taps the first button or box with that label, `--es merge <base64 json>` joins in data as if the phone sent it; each prints what is then on screen and what is queued. */
  private fun smoke() {
    fun say(what: String) = android.util.Log.i("UtopiaWatch", "NW $what")
    fun shown() = say("screen: " + flat(screen!!.getJSONObject("tree")).joinToString(" | ") { it.optString("text", it.optString("label", it.optString("value"))) })
    intent.getStringExtra("tap")?.let { label -> flat(screen!!.getJSONObject("tree")).firstOrNull { it.optString("label") == label && it.has("ev") }?.let { act(it.getInt("ev")); say("tapped: $label"); shown() } }
    intent.getStringExtra("merge")?.let { b -> say("merged: " + Watch.call(this, "merge", String(android.util.Base64.decode(b, 0)))); screen = Watch.screen(this); shown() }
    say("pending: " + Watch.call(this, "pending"))
  }

  override fun onResume() {
    super.onResume()
    apps = Watch.apps(this)
    Watch.redraw = { if (Watch.openId == null) { info = null; screen = null; apps = Watch.apps(this) } else screen = Watch.screen(this); tick++ }
    if (info != null) Watch.redraw?.invoke() // what came in while this was away
    Mailbox.flush(this) // what was changed before the last stop and not yet sent
    Mailbox.sync(this)  // and what the phone left in the mailbox
  }

  override fun onPause() { super.onPause(); Watch.redraw = null }

  override fun onDestroy() { super.onDestroy(); Watch.changed = null; Watch.openId = null }

  private fun open(id: String) {
    info = Watch.open(this, id)
    Watch.openId = if (info != null) id else null
    screen = if (info != null) Watch.screen(this) else null
    if (screen != null && debuggable) android.util.Log.i("UtopiaWatch", "NW screen: " + flat(screen!!.getJSONObject("tree")).joinToString(" | ") { it.optString("text", it.optString("label", it.optString("value"))) })
  }

  private fun act(ev: Int) { Watch.call(this, "act", ev.toString()); screen = Watch.screen(this); tick++ }

  @androidx.compose.runtime.Composable
  private fun Body() {
    val s = screen
    val list = androidx.wear.compose.material.rememberScalingLazyListState()
    androidx.wear.compose.material.Scaffold(timeText = { androidx.wear.compose.material.TimeText(modifier = Modifier.scrollAway(list)) }, positionIndicator = { androidx.wear.compose.material.PositionIndicator(scalingLazyListState = list) }) {
    ScalingLazyColumn(modifier = Modifier.fillMaxWidth().rotary(list), state = list) {
      if (s == null || info == null) {
        item { Text(if (Watch.error.isEmpty()) "Apps" else Watch.error, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) }
        items(apps.size) { i -> Chip(onClick = { open(apps[i]) }, label = { Text(apps[i].replace('-', ' ').replaceFirstChar { it.uppercase() }) }, colors = ChipDefaults.secondaryChipColors(), modifier = Modifier.fillMaxWidth()) }
      } else {
        item { Text("\u2039 ${info?.optString("name")}", fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, color = MaterialTheme.colors.primary, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { if (s.optBoolean("canBack")) { Watch.call(this@Apps, "back"); screen = Watch.screen(this@Apps); tick++ } else { Watch.openId = null; info = null; screen = null } }.padding(top = 12.dp)) }
        val rows = flat(s.getJSONObject("tree"))
        items(rows.size) { i -> Item(rows[i]) }
        Watch.call(this@Apps, "status", Watch.openId ?: "").takeIf { it.isNotEmpty() }?.let { st -> item { Text(st, fontSize = 12.sp, color = Color(0xFFFFB454), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) } } // data waiting to reach the phone: never silent
        if (s.optString("said").isNotEmpty()) item { Text(s.optString("said"), fontSize = 12.sp, color = Color(0xFFA0A8B8), textAlign = TextAlign.Center) }
      }
    }
    }
  }

  @androidx.compose.runtime.Composable
  private fun Item(n: JSONObject) {
    val tap = Modifier.fillMaxWidth()
    val small = Modifier.fillMaxWidth().heightIn(min = 48.dp) // a touch target is 48dp at least, however small the label
    when (n.optString("t")) {
      "text" -> Text(n.optString("text").replace("**", ""), fontWeight = if (n.optString("style") == "title") FontWeight.Bold else FontWeight.Normal, fontSize = if (n.optString("style") == "caption") 12.sp else 14.sp, textAlign = TextAlign.Center, modifier = tap.padding(vertical = 2.dp))
      "button" -> Chip(onClick = { act(n.optInt("ev")) }, label = { Text(glyph(n.optString("label")), fontSize = if (n.optBoolean("small")) 14.sp else 16.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) }, colors = if (n.optBoolean("small")) ChipDefaults.secondaryChipColors() else ChipDefaults.primaryChipColors(), modifier = small)
      "check" -> Chip(onClick = { if (n.has("ev")) act(n.optInt("ev")) else { Watch.call(this, "write", n.optString("w"), (!n.optBoolean("on")).toString()); screen = Watch.screen(this); tick++ } }, label = { Text(n.optString("label").ifBlank { if (n.optBoolean("on")) "\u2713" else "\u25CB" }, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) }, colors = ChipDefaults.secondaryChipColors(), modifier = small)
      "num" -> Text("${n.optString("label")} ${n.optString("value")}".trim(), textAlign = TextAlign.Center, modifier = tap.padding(vertical = 2.dp))
      "image" -> if (n.optString("alt").isNotEmpty()) Text(n.optString("alt"), fontSize = 12.sp, textAlign = TextAlign.Center, modifier = tap)
      "divider" -> androidx.compose.foundation.layout.Spacer(Modifier.padding(2.dp))
      else -> Text(n.optString("text"), fontSize = 12.sp, color = Color(0xFFA0A8B8), textAlign = TextAlign.Center, modifier = tap)
    }
  }
}
