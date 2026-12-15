package expo.modules.utopiavoice

import android.content.Context
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import java.io.File
import kotlinx.coroutines.runBlocking
import org.json.JSONObject

/**
 * What the watch and Android Auto show (packages/device/glance.ts): the shell writes it here when it changes; it is kept in the app's files
 * for the car and put in the Wear Data Layer for the watch app (plugins/wear), which keeps the last one it got. No watch: nothing happens.
 */
object Glance {
  const val PATH = "/utopia/glance"
  const val ASK = "/utopia/ask"
  const val DONE = "/utopia/done"
  private var listeners = mutableListOf<() -> Unit>()

  fun file(ctx: Context) = File(ctx.filesDir, "glance.json")
  fun read(ctx: Context): JSONObject = runCatching { JSONObject(file(ctx).readText()) }.getOrDefault(JSONObject())
  fun onChange(f: () -> Unit) = synchronized(this) { listeners += f }
  fun off(f: () -> Unit) = synchronized(this) { listeners -= f }

  fun set(ctx: Context, json: String) {
    file(ctx).writeText(json)
    runCatching { CarMessages.post(ctx, JSONObject(json)) } // new inbox notes are read out in a car (ADR 0035)
    synchronized(this) { listeners.toList() }.forEach { it() }
    val req = PutDataMapRequest.create(PATH).apply { dataMap.putString("json", json) }.asPutDataRequest().setUrgent()
    runCatching { Wearable.getDataClient(ctx).putDataItem(req) }
  }

  /** What the watch or the car asks ({do, app, item, action, text}), answered by Utopia's JS (VoiceBridge); null JS: say so. */
  suspend fun ask(req: JSONObject): JSONObject =
    VoiceBridge.ask(req) ?: JSONObject().put("ok", false).put("text", "Open Utopia on your phone once, then try again.")
}

/** The watch's requests: each message on /utopia/ask carries {id, ...VoiceAsk}; the answer goes back to that watch on /utopia/done. */
class WearAsks : WearableListenerService() {
  override fun onMessageReceived(e: MessageEvent) {
    if (e.path != Glance.ASK) return
    val req = JSONObject(String(e.data))
    val done = runBlocking { Glance.ask(req) }.put("id", req.optString("id"))
    runCatching { Tasks.await(Wearable.getMessageClient(this).sendMessage(e.sourceNodeId, Glance.DONE, done.toString().toByteArray())) }
  }
}
