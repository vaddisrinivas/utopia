package expo.modules.utopiavoice

import android.content.Context
import java.io.File
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject

/** What the native side asks Utopia's JS (src/shell/voice.ts) and the index it reads; AppFunctions (UtopiaFunctions) go through here. */
object VoiceBridge {
  private var send: ((String, String) -> Unit)? = null
  private val waiting = mutableMapOf<String, CompletableDeferred<String>>()

  fun file(ctx: Context) = File(ctx.filesDir, "voice.json")
  /** The apps in the index, or none before Utopia first ran. */
  fun apps(ctx: Context): JSONArray = runCatching { JSONObject(file(ctx).readText()).getJSONArray("apps") }.getOrDefault(JSONArray())

  /** Utopia's JS is there: no answer from it means it is still at it. */
  val listening get() = synchronized(this) { send != null }
  @Synchronized fun listen(f: ((String, String) -> Unit)?) { send = f }
  @Synchronized fun reply(id: String, json: String) { waiting.remove(id)?.complete(json) }

  /** Asks JS and waits for the answer ({ok, text, open?}); null when Utopia's JS isn't running. */
  suspend fun ask(req: JSONObject, wait: Long = 30_000): JSONObject? {
    val id = UUID.randomUUID().toString()
    val d = CompletableDeferred<String>()
    val s = synchronized(this) { send?.also { waiting[id] = d } } ?: return null
    s(id, req.toString())
    return withTimeoutOrNull(wait) { JSONObject(d.await()) }.also { synchronized(this) { waiting.remove(id) } }
  }
}
