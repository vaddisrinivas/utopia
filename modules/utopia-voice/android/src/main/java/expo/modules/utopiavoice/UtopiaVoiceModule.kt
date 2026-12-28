package expo.modules.utopiavoice

import com.google.android.gms.wearable.Wearable
import com.google.android.gms.tasks.Tasks
import android.app.UiModeManager
import android.content.Context
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.drawable.IconCompat
import androidx.core.os.bundleOf
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.prompt.Generation
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/**
 * Google Assistant and Gemini's way into Utopia's apps (src/shell/voice.ts; docs/guide/voice.md): writes the index of apps and actions to
 * the app's files (Gemini's AppFunctions read it), pushes one dynamic shortcut per app ("Hey Google, open Habits in Utopia", the launcher's
 * long-press), and hands what an AppFunction asks to JS and the answer back (VoiceBridge). It is also the assistant's on-device brain:
 * Gemini Nano through ML Kit's Prompt API (AICore), where the phone has it (packages/ai/ai.ts' device AI).
 */
class UtopiaVoiceModule : Module() {
  private var ringed = java.lang.ref.WeakReference<android.app.Activity>(null)
  private var unwatch: () -> Unit = {}
  private var restricted = false
  override fun definition() = ModuleDefinition {
    Name("UtopiaVoice")
    Events("ask", "drive")
    OnStartObserving { VoiceBridge.listen { id, json -> sendEvent("ask", bundleOf("id" to id, "json" to json)) } }
    OnStopObserving { VoiceBridge.listen(null) }
    // On a TV (plugins/surfaces.js; docs/guide/devices.md): app.json locks phones to portrait and a TV is landscape only, so the lock
    // goes; and a remote moves focus, so whatever has it gets a ring (React Native's views draw no focus state of their own).
    // In a car (ADR 0035): the car's say on whether this screen may be used, sent to JS as it changes (src/shell/car.tsx)
    OnActivityEntersBackground { unwatch(); unwatch = {} }
    OnActivityEntersForeground {
      val a = appContext.currentActivity ?: return@OnActivityEntersForeground
      if (CarDrive.isCar(a)) { a.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED; unwatch(); unwatch = CarDrive.watch(a) { r -> restricted = r; sendEvent("drive", bundleOf("restricted" to r)) } }
      if (a.getSystemService(UiModeManager::class.java)?.currentModeType != Configuration.UI_MODE_TYPE_TELEVISION || a === ringed.get()) return@OnActivityEntersForeground
      ringed = java.lang.ref.WeakReference(a)
      a.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
      val dp = a.resources.displayMetrics.density
      val ring = GradientDrawable().apply { setStroke((3 * dp).toInt(), 0xFF7AA2FF.toInt()); cornerRadius = 14 * dp }
      var on: android.view.View? = null
      a.window.decorView.viewTreeObserver.addOnGlobalFocusChangeListener { _, now -> on?.foreground = null; now?.foreground = ring; on = now }
    }

    Function("setIndex") { json: String, scheme: String ->
      val ctx = appContext.reactContext ?: return@Function
      VoiceBridge.file(ctx).writeText(json)
      runCatching { shortcuts(ctx, JSONObject(json), scheme) }
    }
    // {car, restricted, passenger}: on Android Automotive, and whether the car restricts this screen now or it is a passenger's
    Function("car") {
      val a = appContext.currentActivity
      JSONObject().put("car", a != null && CarDrive.isCar(a)).put("restricted", restricted).put("passenger", a != null && CarDrive.passenger(a)).toString()
    }
    // Settings' "Use in cars" (CarSwitch.kt)
    Function("carsOn") { appContext.reactContext?.let { CarSwitch.on(it) } ?: false }
    Function("setCars") { on: Boolean -> appContext.reactContext?.let { CarSwitch.set(it, on) } }
    Function("setGlance") { json: String, watch: String -> appContext.reactContext?.let { Glance.set(it, json, watch) } }
    // Erasing (packages/native/erase.ts): the index, the glance (also the watch's copy in the Data Layer), shortcuts, folder access and the car switch go; what is left is counted
    AsyncFunction("wipe") {
      val ctx = appContext.reactContext ?: throw IllegalStateException("Utopia is not running")
      CarSwitch.set(ctx, false)
      CarMessages.clear(ctx)
      val files = listOf(VoiceBridge.file(ctx), Glance.file(ctx), File(ctx.filesDir, "glance.json.tmp"))
      files.forEach { it.delete() }
      ShortcutManagerCompat.removeAllDynamicShortcuts(ctx)
      // a pinned shortcut is the launcher's: an app can't remove one, only turn it off
      val pinned = { ShortcutManagerCompat.getShortcuts(ctx, ShortcutManagerCompat.FLAG_MATCH_PINNED).filter { it.isEnabled && !it.isDeclaredInManifest } }
      // and what stays there greyed says Utopia, not an app's or an entry's name: renamed first, as one turned off can't be changed
      val name = ctx.applicationInfo.loadLabel(ctx.packageManager)
      val blank = pinned().map { ShortcutInfoCompat.Builder(ctx, it.id).setShortLabel(name).setLongLabel(name).setIcon(IconCompat.createWithAdaptiveBitmap(glyph("·"))).setIntent(Intent(Intent.ACTION_MAIN).setPackage(ctx.packageName)).build() }
      if (blank.isNotEmpty()) { runCatching { ShortcutManagerCompat.updateShortcuts(ctx, blank) }; ShortcutManagerCompat.disableShortcuts(ctx, blank.map { it.id }, null) }
      // access to a folder the person picked is handed back; the folder and its files stay theirs
      val held = { ctx.contentResolver.persistedUriPermissions }
      held().forEach { p ->
        val mode = (if (p.isReadPermission) Intent.FLAG_GRANT_READ_URI_PERMISSION else 0) or (if (p.isWritePermission) Intent.FLAG_GRANT_WRITE_URI_PERMISSION else 0)
        runCatching { ctx.contentResolver.releasePersistableUriPermission(p.uri, mode) }
      }
      ctx.getSharedPreferences("utopia-voice", Context.MODE_PRIVATE).edit().clear().commit()
      runCatching { Tasks.await(Wearable.getDataClient(ctx).deleteDataItems(Uri.parse("wear://*/utopia/glance"))) } // no Play services: there is no watch
      files.count { it.exists() } + ShortcutManagerCompat.getDynamicShortcuts(ctx).size + pinned().size + held().size + if (CarSwitch.on(ctx)) 1 else 0
    }
    Function("reply") { id: String, json: String -> VoiceBridge.reply(id, json) }
    // This build opens a tapped card itself (WidgetOpens): JS must not open it a second time
    Constant("widgetOpens") { true }
    // The Actions widget's props as expo-widgets keeps them: its taps outlive a sleeping JS (src/shell/widget.android.tsx)
    // the phone calendar's own repeat rules: expo-calendar drops their days (packages/native/calendarContacts.ts asks for the calendar first)
    Function("eventRules") { ids: List<String> -> appContext.reactContext?.let { PhoneCalendar.rules(it, ids) } ?: emptyMap<String, String>() }
    Function("insertEvent") { event: Map<String, Any?> -> appContext.currentActivity?.let { PhoneCalendar.insert(it, event) } ?: false }

    Function("widgetProps") { name: String ->
      appContext.reactContext?.getSharedPreferences("expo.modules.widgets", Context.MODE_PRIVATE)?.getString("__expo_widgets_${name}_props", null)
    }
    // One quick action on the home screen as its own icon (the launcher asks first); Routines and Bixby can open it too
    Function("pin") { key: String, label: String, url: String ->
      val ctx = appContext.reactContext ?: return@Function false
      ShortcutManagerCompat.isRequestPinShortcutSupported(ctx) && ShortcutManagerCompat.requestPinShortcut(ctx, quick(ctx, key, label, url), null)
    }

    // Gemini Nano: "available", "downloadable" (AICore fetches it on first use) or "" on a phone without it
    AsyncFunction("aiStatus") Coroutine { ->
      runCatching {
        when (Generation.getClient().checkStatus()) {
          FeatureStatus.AVAILABLE -> "available"
          FeatureStatus.DOWNLOADABLE, FeatureStatus.DOWNLOADING -> "downloadable"
          else -> ""
        }
      }.getOrDefault("")
    }
    // One reply: the system words, the turns so far and, when JS wants JSON, the schema it must match, as one prompt (Nano has no chat roles)
    AsyncFunction("aiReply") Coroutine { system: String, messages: String, schema: String ->
      val turns = JSONArray(messages)
      val prompt = buildString {
        if (system.isNotEmpty()) appendLine(system)
        if (schema.isNotEmpty()) appendLine("Reply with JSON only, matching this JSON Schema: $schema")
        for (i in 0 until turns.length()) turns.getJSONObject(i).let { appendLine("${it.getString("role")}: ${it.getString("content")}") }
      }
      Generation.getClient().generateContent(prompt).candidates.firstOrNull()?.text ?: ""
    }
  }

  /** A quick action (packages/device/quick.ts) as a shortcut: its link carries this device's key, so it runs like a tap. */
  private fun quick(ctx: Context, key: String, label: String, url: String) = ShortcutInfoCompat.Builder(ctx, "quick:$key")
    .setShortLabel(label.take(25)).setLongLabel(label)
    .setIntent(Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(ctx.packageName))
    .setIcon(IconCompat.createWithAdaptiveBitmap(glyph("⚡")))
    .build()

  /** One shortcut per app, pushed only when its name or icon changed; apps gone are removed. The launcher shows the first few. */
  private fun shortcuts(ctx: Context, index: JSONObject, scheme: String) {
    val apps = index.getJSONArray("apps")
    val prefs = ctx.getSharedPreferences("utopia-voice", Context.MODE_PRIVATE)
    val had = prefs.getStringSet("pushed", emptySet())!!
    val now = mutableSetOf<String>()
    val face by lazy { iconFont(ctx) }
    for (i in 0 until apps.length()) {
      val a = apps.getJSONObject(i)
      val id = a.getString("id"); val name = a.getString("name"); val icon = a.optString("icon"); val color = a.optString("color")
      if (id == "shell") continue // Utopia's own commands: Gemini runs them (AppFunctions); the launcher already has Utopia
      val key = "$id\t$name\t$icon\t$color"
      now += key
      if (key in had) continue
      val s = ShortcutInfoCompat.Builder(ctx, "app:$id")
        .setShortLabel(name)
        .setLongLabel("Open $name")
        .setIntent(Intent(Intent.ACTION_VIEW, Uri.parse("$scheme://app/$id")).setPackage(ctx.packageName))
        .addCapabilityBinding("actions.intent.OPEN_APP_FEATURE", "feature.name", listOf(name))
        .setIcon(IconCompat.createWithAdaptiveBitmap(glyph(mark(icon, name, face != null), runCatching { Color.parseColor(color) }.getOrDefault(PLAIN), face)))
        .build()
      ShortcutManagerCompat.pushDynamicShortcut(ctx, s)
    }
    // quick actions (packages/device/quick.ts): the launcher's long-press, Samsung Routines and Assistant list them
    val qs = index.optJSONArray("quick") ?: JSONArray()
    for (i in 0 until qs.length()) {
      val q = qs.getJSONObject(i)
      val key = "quick:${q.getString("key")}\t${q.getString("label")}\t${q.getString("url")}"
      now += key
      if (key !in had) ShortcutManagerCompat.pushDynamicShortcut(ctx, quick(ctx, q.getString("key"), q.getString("label"), q.getString("url")))
    }
    val ids = now.map { it.substringBefore('\t') }.toSet()
    val gone = had.map { it.substringBefore('\t') }.filter { it !in ids }.map { if (it.startsWith("quick:")) it else "app:$it" }
    if (gone.isNotEmpty()) ShortcutManagerCompat.removeDynamicShortcuts(ctx, gone)
    prefs.edit().putStringSet("pushed", now).apply()
  }

  /** The icon font the app's own screens draw with, as the build packs it. Null when it isn't there: the letter stands in. */
  private fun iconFont(ctx: Context): Typeface? = runCatching {
    val id = ctx.resources.getIdentifier("node_modules_expo_vectoricons_build_vendor_reactnativevectoricons_fonts_materialcommunityicons", "raw", ctx.packageName)
    val file = File(ctx.cacheDir, "icons.ttf")
    ctx.resources.openRawResource(id).use { from -> file.outputStream().use { from.copyTo(it) } }
    Typeface.createFromFile(file)
  }.getOrNull()

  /** `s` (`mark`), drawn on `bg` in the middle of an adaptive icon's 108 dp square (its inner 72 stay visible). */
  private fun glyph(s: String, bg: Int = PLAIN, face: Typeface? = null): Bitmap {
    val b = Bitmap.createBitmap(216, 216, Bitmap.Config.ARGB_8888)
    Canvas(b).apply {
      drawColor(bg)
      val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textSize = 88f; textAlign = Paint.Align.CENTER
        color = if (ColorUtils.calculateLuminance(bg) < 0.4) Color.WHITE else Color.BLACK
        if (ownDrawing(s)) typeface = face
      }
      drawText(s, 108f, 108f - (p.descent() + p.ascent()) / 2, p)
    }
    return b
  }
}

private const val PLAIN = 0xFFF2F4F8.toInt()
/** The icon font keeps its drawings among the private-use letters, where no other font has any. */
internal fun ownDrawing(s: String) = s.isNotEmpty() && s.codePointAt(0) >= 0xF0000
/** What a shortcut's picture shows: the app's drawing from the icon font, its emoji, or else (no font, no icon, an icon's bare name) the first letter of its name. */
internal fun mark(icon: String, name: String, font: Boolean): String = when {
  ownDrawing(icon) && font -> icon
  !ownDrawing(icon) && icon.isNotEmpty() && icon[0].code > 0x7F -> icon
  name.isBlank() -> "\u00B7"
  else -> String(Character.toChars(name.trim().codePointAt(0))).uppercase()
}
