package expo.modules.utopiavoice

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.net.Uri
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.core.os.bundleOf
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import org.json.JSONObject

/**
 * Google Assistant and Gemini's way into Utopia's apps (src/shell/voice.ts; docs/guide/voice.md): writes the index of apps and actions to
 * the app's files (Gemini's AppFunctions read it), pushes one dynamic shortcut per app ("Hey Google, open Habits in Utopia", the launcher's
 * long-press), and hands what an AppFunction asks to JS and the answer back (VoiceBridge).
 */
class UtopiaVoiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("UtopiaVoice")
    Events("ask")
    OnStartObserving { VoiceBridge.listen { id, json -> sendEvent("ask", bundleOf("id" to id, "json" to json)) } }
    OnStopObserving { VoiceBridge.listen(null) }

    Function("setIndex") { json: String, scheme: String ->
      val ctx = appContext.reactContext ?: return@Function
      VoiceBridge.file(ctx).writeText(json)
      runCatching { shortcuts(ctx, JSONObject(json), scheme) }
    }
    Function("reply") { id: String, json: String -> VoiceBridge.reply(id, json) }
  }

  /** One shortcut per app, pushed only when its name or icon changed; apps gone are removed. The launcher shows the first few. */
  private fun shortcuts(ctx: Context, index: JSONObject, scheme: String) {
    val apps = index.getJSONArray("apps")
    val prefs = ctx.getSharedPreferences("utopia-voice", Context.MODE_PRIVATE)
    val had = prefs.getStringSet("pushed", emptySet())!!
    val now = mutableSetOf<String>()
    for (i in 0 until apps.length()) {
      val a = apps.getJSONObject(i)
      val id = a.getString("id"); val name = a.getString("name"); val icon = a.optString("icon")
      val key = "$id\t$name\t$icon"
      now += key
      if (key in had) continue
      val s = ShortcutInfoCompat.Builder(ctx, "app:$id")
        .setShortLabel(name)
        .setLongLabel("Open $name")
        .setIntent(Intent(Intent.ACTION_VIEW, Uri.parse("$scheme://app/$id")).setPackage(ctx.packageName))
        .addCapabilityBinding("actions.intent.OPEN_APP_FEATURE", "feature.name", listOf(name))
        .apply { if (icon.isNotEmpty()) setIcon(IconCompat.createWithAdaptiveBitmap(glyph(icon))) }
        .build()
      ShortcutManagerCompat.pushDynamicShortcut(ctx, s)
    }
    val ids = now.map { it.substringBefore('\t') }.toSet()
    val gone = had.map { it.substringBefore('\t') }.filter { it !in ids }.map { "app:$it" }
    if (gone.isNotEmpty()) ShortcutManagerCompat.removeDynamicShortcuts(ctx, gone)
    prefs.edit().putStringSet("pushed", now).apply()
  }

  /** An app's emoji, drawn in the middle of an adaptive icon's 108 dp square (its inner 72 stay visible). */
  private fun glyph(s: String): Bitmap {
    val b = Bitmap.createBitmap(216, 216, Bitmap.Config.ARGB_8888)
    Canvas(b).apply {
      drawColor(0xFFF2F4F8.toInt())
      val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 88f; textAlign = Paint.Align.CENTER }
      drawText(s, 108f, 108f - (p.descent() + p.ascent()) / 2, p)
    }
    return b
  }
}
