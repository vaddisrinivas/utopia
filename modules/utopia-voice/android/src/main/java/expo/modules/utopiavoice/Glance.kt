package expo.modules.utopiavoice

import android.content.Context
import android.util.Log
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
 * for the car; `watch`, the one without a managed workspace's apps, goes in the Wear Data Layer for the watch app (plugins/wear), which keeps the last one it got. No watch: nothing happens.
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

  fun set(ctx: Context, json: String, watch: String) {
    val tmp = File(ctx.filesDir, "glance.json.tmp") // written aside and renamed: a car never reads half a file
    tmp.writeText(json)
    if (!tmp.renameTo(file(ctx))) Log.w("UtopiaGlance", "glance.json was not replaced")
    runCatching { CarMessages.post(ctx, JSONObject(json)) } // new inbox notes are read out in a car (ADR 0035)
    synchronized(this) { listeners.toList() }.forEach { it() }
    val req = PutDataMapRequest.create(PATH).apply { dataMap.putString("json", watch) }.asPutDataRequest().setUrgent()
    runCatching { Wearable.getDataClient(ctx).putDataItem(req) }
  }

  /** What the watch or the car asks ({do, app, item, action, text}), answered by Utopia's JS (VoiceBridge); null JS: say so. */
  suspend fun ask(req: JSONObject): JSONObject =
    VoiceBridge.ask(req) ?: if (VoiceBridge.listening) JSONObject().put("ok", false).put("text", "That is taking a while. It goes on, so look on your phone before you ask again.") // asked twice, it could be added twice
    else JSONObject().put("ok", false).put("text", "Open Utopia on your phone once, then try again.")
}

/** The watch's requests: each message on /utopia/ask carries {id, ...VoiceAsk}; the answer goes back to that watch on /utopia/done. */
class WearAsks : WearableListenerService() {
  override fun onMessageReceived(e: MessageEvent) {
    if (e.path != Glance.ASK) return
    val req = JSONObject(String(e.data))
    // retry: Utopia's JS didn't answer (closed, or too slow), so the watch keeps the ask and sends it again
    val done = (runBlocking { VoiceBridge.ask(req.put("via", "watch")) } ?: JSONObject().put("ok", false).put("retry", true).put("text", "Open Utopia on your phone once: your watch will send this again.")).put("id", req.optString("id"))
    runCatching { Tasks.await(Wearable.getMessageClient(this).sendMessage(e.sourceNodeId, Glance.DONE, done.toString().toByteArray())) }
  }
}
