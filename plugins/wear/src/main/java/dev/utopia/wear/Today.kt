package dev.utopia.wear

import android.app.Activity
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.speech.RecognizerIntent
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject

/**
 * The glance list: today's items (tap to check one off), each pinned app's numbers and quick actions (log a dose, start a timer), and
 * Speak: "add milk to groceries" adds, anything else asks Utopia's assistant. Plain views on a round-safe column; the phone does the work.
 */
class Today : Activity() {
  private lateinit var list: LinearLayout

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    val pad = (resources.displayMetrics.widthPixels * 0.15).toInt() // a round screen's corners
    list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad / 2, pad, pad) }
    setContentView(ScrollView(this).apply { isVerticalScrollBarEnabled = false; addView(list); requestFocus() })
    if (intent.getBooleanExtra("speak", false)) speak()
  }

  override fun onResume() {
    super.onResume()
    Phone.shown = ::draw
    draw()
    Phone.fetch(this)
  }

  override fun onPause() {
    super.onPause()
    Phone.shown = null
  }

  private fun text(s: String, size: Float, bold: Boolean = false, dim: Boolean = false) = TextView(this).apply {
    text = s; textSize = size; gravity = Gravity.CENTER; setTextColor(if (dim) 0xFFA0A8B8.toInt() else 0xFFFFFFFF.toInt())
    if (bold) typeface = Typeface.DEFAULT_BOLD
    setPadding(0, 6, 0, 6)
  }

  private fun button(s: String, tint: Int = 0xFF262C3A.toInt(), go: () -> Unit) = Button(this).apply {
    text = s; isAllCaps = false; textSize = 14f; setTextColor(0xFFFFFFFF.toInt())
    background = android.graphics.drawable.GradientDrawable().apply { cornerRadius = 48f; setColor(tint) }
    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = 8 }
    setOnClickListener { go() }
  }

  private fun draw() {
    val g = Phone.glance(this)
    val items = Phone.items(g)
    val apps = Phone.apps(g)
    list.removeAllViews()
    list.addView(text("Today", 18f, bold = true))
    list.addView(button("🎤 Speak", 0xFF4F7CFF.toInt()) { speak() })
    if (!g.has("at")) list.addView(text("Open Utopia on your phone to see your day here.", 13f, dim = true))
    else if (items.isEmpty()) list.addView(text("Nothing left for today", 13f, dim = true))
    for (i in items) list.addView(button("${i.optString("icon")} ${i.optString("text")}".trim()) {
      Phone.ask(this, JSONObject().put("do", "check").put("app", i.optString("app")).put("item", i.optString("key")))
    })
    for (a in apps) {
      list.addView(text("${a.optString("icon")} ${a.optString("name")}".trim(), 14f, bold = true).apply { setPadding(0, 18, 0, 0) })
      val stats = a.optJSONArray("stats")
      for (j in 0 until (stats?.length() ?: 0)) stats!!.getJSONObject(j).let { list.addView(text("${it.optString("value")} ${it.optString("label")}", 13f, dim = true)) }
      val acts = a.optJSONArray("actions")
      for (j in 0 until (acts?.length() ?: 0)) acts!!.getJSONObject(j).let { x ->
        list.addView(button(x.optString("name")) { Phone.ask(this, JSONObject().put("do", "run").put("app", a.optString("id")).put("action", x.optString("id"))) })
      }
    }
  }

  private fun speak() = runCatching {
    startActivityForResult(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      .putExtra(RecognizerIntent.EXTRA_PROMPT, "Add milk to groceries, or ask"), 1)
  }.onFailure { Phone.say(this, "No speech input on this watch") }

  @Deprecated("") override fun onActivityResult(req: Int, code: Int, data: Intent?) {
    super.onActivityResult(req, code, data)
    val said = data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.takeIf { it.isNotBlank() } ?: return
    Phone.ask(this, JSONObject().put("do", "say").put("text", said))
  }
}
