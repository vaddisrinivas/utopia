package expo.modules.utopiavoice

import android.content.Intent
import android.net.Uri
import android.content.pm.ApplicationInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.car.app.CarAppService
import androidx.car.app.CarContext
import androidx.car.app.CarToast
import androidx.car.app.constraints.ConstraintManager
import androidx.car.app.Screen
import androidx.car.app.Session
import androidx.car.app.model.Action
import androidx.car.app.model.ActionStrip
import androidx.car.app.model.CarLocation
import androidx.car.app.model.Metadata
import androidx.car.app.model.Place
import androidx.car.app.model.PlaceListMapTemplate
import androidx.car.app.model.PlaceMarker
import androidx.car.app.model.CarIcon
import androidx.car.app.model.ItemList
import androidx.car.app.model.ListTemplate
import androidx.car.app.model.MessageTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.SearchTemplate
import androidx.car.app.model.SectionedItemList
import androidx.car.app.model.Template
import androidx.car.app.validation.HostValidator
import androidx.core.graphics.drawable.IconCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Android Auto (docs/guide/devices.md): list and message templates only, so the car decides what a driver may see and tap. Today's items
 * (tap one to check it off), the pinned apps' quick actions, read aloud (the speaker), and "Say" (the car's keyboard or its mic, where it lets you):
 * "add milk to groceries" adds, anything else asks Utopia's assistant and reads the answer out. All of it is the glance (Glance.kt)
 * and the same requests Siri and Gemini make (VoiceBridge).
 */
class UtopiaCar : CarAppService() {
  override fun createHostValidator(): HostValidator =
    if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) HostValidator.ALLOW_ALL_HOSTS_VALIDATOR
    else HostValidator.Builder(this).addAllowedHosts(androidx.car.app.R.array.hosts_allowlist_sample).build()

  override fun onCreateSession() = object : Session() {
    override fun onCreateScreen(intent: Intent): Screen = Today(carContext, Voice(carContext).also { lifecycle.addObserver(it) })
  }
}

/** Says text through the car's speakers, ducking what plays (and lets go of the audio when done). */
class Voice(private val car: CarContext) : DefaultLifecycleObserver {
  private val audio = car.getSystemService(AudioManager::class.java)
  private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
    .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()).build()
  private var ready = false
  private val tts = TextToSpeech(car) { ready = it == TextToSpeech.SUCCESS }.apply {
    setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
    setOnUtteranceProgressListener(object : UtteranceProgressListener() {
      override fun onStart(id: String?) = Unit
      override fun onDone(id: String?) { audio.abandonAudioFocusRequest(focus) }
      @Deprecated("") override fun onError(id: String?) { audio.abandonAudioFocusRequest(focus) }
    })
  }
  fun say(text: String) {
    if (!ready) return CarToast.makeText(car, text, CarToast.LENGTH_LONG).show()
    if (audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "utopia")
  }
  override fun onDestroy(owner: LifecycleOwner) { tts.shutdown(); audio.abandonAudioFocusRequest(focus) }
}

internal fun Screen.ask(voice: Voice, req: JSONObject, then: (JSONObject) -> Unit = {}) = lifecycleScope.launch {
  val r = Glance.ask(req.put("via", "car")) // the action engine's caller is "car"
  CarToast.makeText(carContext, r.optString("text"), CarToast.LENGTH_SHORT).show()
  then(r)
}

private fun quickRows(apps: List<JSONObject>, places: Int) = (if (apps.isNotEmpty()) 1 else 0) + (if (places > 0) 1 else 0)

class Today(car: CarContext, private val voice: Voice) : Screen(car) {
  private val main = Handler(Looper.getMainLooper())
  private val changed: () -> Unit = { main.post { invalidate() } }
  init {
    lifecycle.addObserver(object : DefaultLifecycleObserver {
      override fun onStart(owner: LifecycleOwner) = Glance.onChange(changed)
      override fun onStop(owner: LifecycleOwner) = Glance.off(changed)
    })
  }

  override fun onGetTemplate(): Template {
    val g = Glance.read(carContext)
    val items = g.optJSONArray("items")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.orEmpty()
    val apps = g.optJSONArray("apps")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.orEmpty()
    val places = g.optJSONArray("places")?.length() ?: 0
    val cap = CarGlance.limit(carContext, ConstraintManager.CONTENT_LIMIT_TYPE_LIST) // what the car lets a driver see: less while moving
    val today = ItemList.Builder() // a section can't be empty: no items is a plain row
    if (items.isEmpty()) today.addItem(Row.Builder().setTitle(if (g.has("at")) CarGlance.word(g, "nothing", "Nothing left for today") else CarGlance.word(g, "empty", "Open Utopia on your phone once")).build())
    for (i in items.take(cap * 2 / 3)) today.addItem(Row.Builder()
      .setTitle("${i.optString("icon")} ${i.optString("text")}".trim())
      .apply { if (i.optBoolean("late")) addText("From before today") }
      .setOnClickListener { ask(voice, JSONObject().put("do", "check").put("app", i.optString("app")).put("item", i.optString("key"))) }
      .build())
    val quick = ItemList.Builder()
    if (apps.isNotEmpty()) quick.addItem(Row.Builder().setTitle(CarGlance.word(g, "apps", "Your apps")).addText("${apps.size}").setBrowsable(true).setOnClickListener { screenManager.push(CarApps(carContext, voice)) }.build())
    if (places > 0) quick.addItem(Row.Builder().setTitle("Saved places").addText("$places from your apps").setBrowsable(true).setOnClickListener { screenManager.push(Places(carContext)) }.build())
    var room = cap - minOf(items.size, cap * 2 / 3).coerceAtLeast(1) - quickRows(apps, places)
    for (a in apps) {
      val acts = a.optJSONArray("actions") ?: continue
      for (j in 0 until acts.length()) {
        if (room-- <= 0) break
        val x = acts.getJSONObject(j)
        quick.addItem(Row.Builder().setTitle("${a.optString("icon")} ${x.optString("name")}".trim()).addText(a.optString("name"))
          .setOnClickListener { ask(voice, JSONObject().put("do", "run").put("app", a.optString("id")).put("action", x.optString("id"))) }.build())
      }
    }
    // a template's header takes one titled action; the rest are icons (the system's speaker)
    val speaker = CarIcon.Builder(IconCompat.createWithResource(carContext, android.R.drawable.ic_lock_silent_mode_off)).build()
    val read = Action.Builder().setIcon(speaker).setOnClickListener {
      voice.say(if (items.isEmpty()) "Nothing left for today." else "${items.size} for today: " + items.joinToString(". ") { it.optString("text") })
    }.build()
    val say = Action.Builder().setTitle("Say").setOnClickListener { screenManager.push(Say(carContext, voice)) }.build()
    return ListTemplate.Builder()
      .setTitle(CarGlance.word(g, "today", "Today")).setHeaderAction(Action.APP_ICON).setActionStrip(ActionStrip.Builder().addAction(read).addAction(say).build())
      .addSectionedList(SectionedItemList.create(today.build(), CarGlance.word(g, "today", "Today")))
      .apply { if (places > 0 || apps.isNotEmpty()) addSectionedList(SectionedItemList.create(quick.build(), "Quick actions")) }
      .build()
  }
}

/** "add milk to groceries", a note or a question: typed or dictated with the car's keyboard while parked. */
class Say(car: CarContext, private val voice: Voice) : Screen(car) {
  override fun onGetTemplate(): Template = SearchTemplate.Builder(object : SearchTemplate.SearchCallback {
    override fun onSearchSubmitted(text: String) {
      if (text.isBlank()) return
      ask(voice, JSONObject().put("do", "say").put("text", text)) { r ->
        voice.say(r.optString("text"))
        screenManager.push(Answer(carContext, r.optString("text")))
      }
    }
  }).setHeaderAction(Action.BACK).setSearchHint("Add milk to groceries, or ask").setShowKeyboardByDefault(true).build()
}

class Answer(car: CarContext, private val text: String) : Screen(car) {
  override fun onGetTemplate(): Template = MessageTemplate.Builder(text.ifBlank { "Done" })
    .setTitle("Utopia").setHeaderAction(Action.BACK)
    .addAction(Action.Builder().setTitle("Today").setOnClickListener { screenManager.popToRoot() }.build())
    .build()
}

/** Saved places from any app's list with a latitude and longitude (the glance's `places`): the point-of-interest template; a tap starts directions in the car's navigation app. */
class Places(car: CarContext) : Screen(car) {
  override fun onGetTemplate(): Template {
    val a = Glance.read(carContext).optJSONArray("places")
    val list = ItemList.Builder()
    for (i in 0 until minOf(a?.length() ?: 0, 6)) { // the template's own cap
      val p = a!!.getJSONObject(i)
      val spot = CarLocation.create(p.getDouble("lat"), p.getDouble("lon"))
      list.addItem(Row.Builder().setTitle(p.optString("name")).addText(p.optString("app"))
        .setMetadata(Metadata.Builder().setPlace(Place.Builder(spot).setMarker(PlaceMarker.Builder().build()).build()).build())
        .setOnClickListener { carContext.startCarApp(Intent(CarContext.ACTION_NAVIGATE, Uri.parse("geo:${p.getDouble("lat")},${p.getDouble("lon")}"))) }.build())
    }
    return PlaceListMapTemplate.Builder().setTitle("Saved places").setHeaderAction(Action.BACK).setItemList(list.build()).build()
  }
}
