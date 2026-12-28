package dev.utopia.wear

import androidx.activity.ComponentActivity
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
 * The glance list: today's items (tap to check one off), a row per pinned app that opens its glance (Glance.kt), a timer (rotary), an alarm, a workout,
 * the now-playing remote, heart rate, the relay mailbox for a watch on its own network, and Speak: "add milk to groceries" adds, anything else asks Utopia's assistant. Plain views on a round-safe column; the phone does the work.
 */
class Today : ComponentActivity() {
  private lateinit var list: LinearLayout
  private lateinit var scroll: ScrollView

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    val pad = (resources.displayMetrics.widthPixels * Rules.pad(Shape.round(this))).toInt() // a round screen's corners; a square one keeps almost the whole width
    list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad / 2, pad, pad) }
    scroll = ScrollView(this).apply { isVerticalScrollBarEnabled = false; addView(list); requestFocus() } // focused: the rotary bezel scrolls it
    setContentView(scroll)
    Ambient.attach(this) { draw() }
    if (intent.getBooleanExtra("speak", false)) speak()
  }

  /** The tile's Speak while this is already open. */
  override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); if (intent.getBooleanExtra("speak", false)) speak() }

  override fun onResume() {
    super.onResume()
    Phone.shown = ::draw
    draw()
    Phone.fetch(this)
  }

  override fun onPause() {
    super.onPause()
    if (measuring) { measuring = false; Pad.mine = false; Pad.stop(this) }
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
    list.addView(button("🎮 Games") { startActivity(android.content.Intent(this, Games::class.java)) }) // one icon on the watch: Games and the controller open from here
    list.addView(button("📱 Apps") { startActivity(android.content.Intent(this, Apps::class.java)) }) // run here, on this watch's own data (ADR 0074)
    list.addView(button("🕹 Controller") { startActivity(android.content.Intent(this, Controller::class.java)) })
    if (!g.has("at")) list.addView(text("Open Utopia on your phone to see your day here.", 13f, dim = true))
    else if (items.isEmpty()) list.addView(text("Nothing left for today", 13f, dim = true))
    for (i in items) list.addView(button("${i.optString("icon")} ${i.optString("text")}".trim()) {
      Phone.ask(this, JSONObject().put("do", "check").put("app", i.optString("app")).put("item", i.optString("key")))
    })
    for (a in apps) list.addView(button("${a.optString("icon")} ${a.optString("name")}".trim()) { // each app's glance: Glance.kt
      startActivity(Intent(this, AppGlance::class.java).putExtra("app", a.optString("id")))
    })
    list.addView(button("⏱ Timer") { startActivity(Intent(this, TimerSet::class.java)) }) // the rotary bezel sets the minutes
    list.addView(button("⏰ Alarm") { android.app.TimePickerDialog(this, { _, h, m -> Ops.alarm(this, h, m); Ops.askToNotify(this) }, 7, 0, true).show() })
    list.addView(button("🏃 Workout") { startActivity(Intent(this, Workout::class.java)) })
    list.addView(button("🎵 Now playing") { startActivity(Intent(this, Media::class.java)) })
    list.addView(button(if (Mailbox.pairing(this) != null) "🌐 Own network: on" else "🌐 Use without phone") { own() })
    list.addView(button(if (Pad.bpm > 0) "❤ ${Pad.bpm} bpm" else "❤ Heart rate") { pulse() })
    scroll.setBackgroundColor(if (Ambient.on) 0xFF000000.toInt() else 0)
    list.translationX = 0f; list.translationY = 0f
    list.setLayerType(android.view.View.LAYER_TYPE_NONE, null)
    if (Ambient.on) { Ambient.tint(list); Rules.shift(Ambient.minute).let { (x, y) -> list.translationX = x.toFloat(); list.translationY = y.toFloat() } }
  }

  /** Heart rate outside a live game: asks for the sensor permission once, then Pad measures and the button shows the reading; nothing leaves the watch. */
  private var measuring = false
  private fun pulse() {
    if (measuring) { measuring = false; Pad.mine = false; Pad.stop(this); return draw() } // the sensor runs only while this is on
    if (checkSelfPermission(Ops.HEART) != android.content.pm.PackageManager.PERMISSION_GRANTED) return requestPermissions(arrayOf(Ops.HEART), 2)
    measuring = true
    Pad.mine = true
    Pad.sensors(this)
    list.postDelayed({ draw() }, 4000)
  }

  override fun onRequestPermissionsResult(code: Int, perms: Array<String>, results: IntArray) {
    super.onRequestPermissionsResult(code, perms, results)
    if (code == 4 && !Ops.mayNotify(this)) Phone.say(this, "Without notifications a timer or alarm only buzzes")
    if (code == 2 && results.firstOrNull() == android.content.pm.PackageManager.PERMISSION_GRANTED) pulse()
  }

  /** A watch with its own network: pair once while the phone is near (Mailbox.kt); tapping again unpairs. */
  private fun own() {
    if (!Mailbox.able) { Phone.say(this, "Needs Wear OS 4 or newer"); return }
    if (Mailbox.pairing(this) != null) { Mailbox.unpair(this); return draw() }
    Phone.tell(this, Mailbox.request(this)); Phone.say(this, "Asking your phone")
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
