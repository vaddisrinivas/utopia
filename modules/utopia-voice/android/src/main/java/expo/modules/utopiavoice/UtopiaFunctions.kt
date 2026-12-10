package expo.modules.utopiavoice

import androidx.appfunctions.AppFunctionAppUnknownException
import androidx.appfunctions.AppFunctionDeclaration
import androidx.appfunctions.AppFunctionInvalidArgumentException
import androidx.appfunctions.AppFunctionSerializable
import androidx.appfunctions.AppFunctionService
import androidx.appfunctions.AppFunctionServiceEntryPoint
import org.json.JSONObject

/** One action an app can run without its screen; `args` are the values it reads (the first takes what was said). */
@AppFunctionSerializable(isDescribedByKDoc = true) data class UtopiaAction(val id: String, val name: String, val args: List<String>)
/** One app inside Utopia; `list` is where addItem puts things ("" when it has none). */
@AppFunctionSerializable(isDescribedByKDoc = true) data class UtopiaApp(val id: String, val name: String, val list: String, val actions: List<UtopiaAction>)

/**
 * Gemini's tools for every app inside Utopia (Android 16+ AppFunctions; docs/guide/voice.md), the same three the MCP server and Siri
 * offer. The apps come from the index the JS side writes; a change runs in Utopia's JS through VoiceBridge, like an AppFunction from the
 * system is a tap of the person's own. The compiler makes UtopiaFunctionService (declared in this module's manifest) and its XML.
 */
@AppFunctionServiceEntryPoint(serviceName = "UtopiaFunctionService", appFunctionXmlFileName = "utopia_functions")
abstract class UtopiaFunctions : AppFunctionService() {
  /** The apps in Utopia on this phone, each with its list (for addItem) and the actions runAction can run. */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  fun listApps(): List<UtopiaApp> {
    val apps = VoiceBridge.apps(this)
    return (0 until apps.length()).map { i ->
      val a = apps.getJSONObject(i)
      val acts = a.optJSONArray("actions")
      UtopiaApp(a.getString("id"), a.getString("name"), a.optString("list"), (0 until (acts?.length() ?: 0)).map { j ->
        val x = acts!!.getJSONObject(j)
        val args = x.optJSONArray("args")
        UtopiaAction(x.getString("id"), x.getString("name"), (0 until (args?.length() ?: 0)).map { args!!.getString(it) })
      })
    }
  }

  /**
   * Runs one action of one app without opening it, like water_up in the water log.
   * @param app The app's id or name, from listApps.
   * @param action The action's id or name, from listApps.
   * @param text What the action needs, like a name or an amount; it fills the action's first value.
   * @return What happened, in a few words.
   */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  suspend fun runAction(app: String, action: String, text: String?): String = ask(JSONObject().put("do", "run").put("app", app).put("action", action).put("text", text ?: ""))

  /**
   * Adds one item to an app's list, like milk to Groceries.
   * @param app The app's id or name, from listApps.
   * @param text The item, as said.
   * @return What happened, in a few words.
   */
  @AppFunctionDeclaration(isDescribedByKDoc = true)
  suspend fun addItem(app: String, text: String): String = ask(JSONObject().put("do", "add").put("app", app).put("text", text))

  private suspend fun ask(req: JSONObject): String {
    val r = VoiceBridge.ask(req) ?: throw AppFunctionAppUnknownException("Utopia isn't running: open it once, then ask again.")
    if (!r.optBoolean("ok")) throw AppFunctionInvalidArgumentException(r.optString("text"))
    return r.optString("text")
  }
}
