package expo.modules.utopiavoice

import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.constraints.ConstraintManager
import androidx.car.app.model.Action
import androidx.car.app.model.CarIcon
import androidx.car.app.model.GridItem
import androidx.car.app.model.GridTemplate
import androidx.car.app.model.ItemList
import androidx.car.app.model.ListTemplate
import androidx.car.app.model.MessageTemplate
import androidx.car.app.model.Pane
import androidx.car.app.model.PaneTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.SectionedItemList
import androidx.car.app.model.Template
import org.json.JSONArray
import org.json.JSONObject

/**
 * Every app in a car, from its own glance view (packages/device/glance.ts; ADR 0035; UTOPIA.md Phase 4 "Template"): the five watch nodes drawn as Car App Library
 * templates, so an app needs no car code. A grid of apps (GridTemplate), then one app as a PaneTemplate (its numbers and what is open, one or two actions) or, with
 * more actions, a ListTemplate. Counts are cut to what the car allows right now (ConstraintManager, which is lower while driving); nothing here takes text. An
 * action runs in the action engine as the caller "car" (Car.kt's `ask`); one that needs a yes (delete, remove) is held for the phone and says so.
 */
object CarGlance {
  /** The nodes' names as the component kit has them: text, stat, ring, list and button are drawn here (the first-class matrix reads this). */
  val component = mapOf("text" to "Text", "stat" to "Stat", "ring" to "Ring", "list" to "List", "button" to "Button")

  fun limit(c: CarContext, type: Int): Int = runCatching { c.getCarService(ConstraintManager::class.java).getContentLimit(type) }.getOrDefault(6)
  fun word(g: JSONObject, key: String, fallback: String): String = g.optJSONObject("words")?.optString(key)?.takeIf { it.isNotBlank() } ?: fallback
  fun list(a: JSONArray?): List<JSONObject> = (0 until (a?.length() ?: 0)).map { a!!.getJSONObject(it) }

  /** An app's view as rows of title and text, in the order the app built it. */
  fun rows(nodes: List<JSONObject>): Triple<List<Pair<String, String>>, List<Pair<String, String>>, List<JSONObject>> {
    val numbers = mutableListOf<Pair<String, String>>(); val open = mutableListOf<Pair<String, String>>(); val buttons = mutableListOf<JSONObject>()
    for (n in nodes) when (n.optString("t")) {
      "ring" -> numbers += n.optString("label") to "${Math.round(n.optDouble("pct", 0.0) * 100)}%"
      "stat" -> numbers += n.optString("label") to n.optString("value")
      "list" -> n.optJSONArray("items")?.let { a -> for (i in 0 until a.length()) open += a.getString(i) to "" }
      "button" -> if (n.optString("label").isNotBlank()) buttons += n
    }
    // a row or pane title can't be blank: a number with no label shows as its value, and a blank line is left out
    val titled = numbers.map { (k, v) -> if (k.isBlank()) v to "" else k to v }.filter { it.first.isNotBlank() }
    return Triple(titled, open.filter { it.first.isNotBlank() }, buttons)
  }
}

/** The apps with a view, as a grid. */
class CarApps(car: CarContext, private val voice: Voice) : Screen(car) {
  override fun onGetTemplate(): Template {
    val g = Glance.read(carContext)
    val apps = CarGlance.list(g.optJSONArray("apps")).take(CarGlance.limit(carContext, ConstraintManager.CONTENT_LIMIT_TYPE_GRID))
    val title = CarGlance.word(g, "apps", "Your apps")
    if (apps.isEmpty()) return MessageTemplate.Builder(CarGlance.word(g, "empty", "Open Utopia on your phone once")).setTitle(title).setHeaderAction(Action.BACK).build()
    val grid = ItemList.Builder()
    for (a in apps) grid.addItem(GridItem.Builder().setTitle("${a.optString("icon")} ${a.optString("name")}".trim()).setImage(CarIcon.APP_ICON)
      .setOnClickListener { screenManager.push(CarApp(carContext, voice, a.optString("id"))) }.build())
    return GridTemplate.Builder().setTitle(title).setHeaderAction(Action.BACK).setSingleList(grid.build()).build()
  }
}

/** One app's glance view. */
class CarApp(car: CarContext, private val voice: Voice, private val id: String) : Screen(car) {
  override fun onGetTemplate(): Template {
    val g = Glance.read(carContext)
    val app = CarGlance.list(g.optJSONArray("apps")).firstOrNull { it.optString("id") == id }
      ?: return MessageTemplate.Builder(CarGlance.word(g, "empty", "Open Utopia on your phone once")).setTitle(id).setHeaderAction(Action.BACK).build()
    val name = app.optString("name")
    val (numbers, open, buttons) = CarGlance.rows(CarGlance.list(app.optJSONArray("view")))
    val phone = CarGlance.word(g, "phone", "On your phone")
    fun press(b: JSONObject) = ask(voice, JSONObject().put("do", "run").put("app", b.optString("app")).put("action", b.optString("action")))
    fun label(b: JSONObject) = if (b.optBoolean("risky")) "${b.optString("label")} · $phone" else b.optString("label")
    if (buttons.size > 2) { // a pane takes two actions: more go in a list
      val cap = CarGlance.limit(carContext, ConstraintManager.CONTENT_LIMIT_TYPE_LIST)
      val facts = ItemList.Builder(); val acts = ItemList.Builder()
      for ((k, v) in (numbers + open).take(cap / 2)) facts.addItem(Row.Builder().setTitle(k).apply { if (v.isNotBlank()) addText(v) }.build())
      for (b in buttons.take(cap - minOf(cap / 2, numbers.size + open.size))) acts.addItem(Row.Builder().setTitle(label(b)).setOnClickListener { press(b) }.build())
      return ListTemplate.Builder().setTitle(name).setHeaderAction(Action.BACK)
        .apply { if (numbers.size + open.size > 0) addSectionedList(SectionedItemList.create(facts.build(), CarGlance.word(g, "numbers", "Numbers"))) }
        .addSectionedList(SectionedItemList.create(acts.build(), CarGlance.word(g, "actions", "Actions"))).build()
    }
    val pane = Pane.Builder()
    val facts = (numbers + open).take(CarGlance.limit(carContext, ConstraintManager.CONTENT_LIMIT_TYPE_PANE))
    if (facts.isEmpty()) pane.addRow(Row.Builder().setTitle(name).build())
    for ((k, v) in facts) pane.addRow(Row.Builder().setTitle(k).apply { if (v.isNotBlank()) addText(v) }.build())
    for (b in buttons) pane.addAction(Action.Builder().setTitle(label(b)).setOnClickListener { press(b) }.build())
    return PaneTemplate.Builder(pane.build()).setTitle(name).setHeaderAction(Action.BACK).build()
  }
}
