package expo.modules.utopiawatch

import android.content.Context
import android.os.Bundle
import com.google.android.gms.tasks.Task
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import org.json.JSONObject

/**
 * The Android end of the Wear OS companion (src/shell/watch.ts; docs/decisions/0033-watch-companions.md). It carries text and parses none
 * of it: what the watch sends on /utopia/watch/in goes to JS as a "message" event, and what JS sends is kept per type (`session`, `layout`)
 * in one Data Layer item (an app's data: `sync:<app>`), so a watch that wakes up later reads the latest of each. No watch paired: nothing happens.
 */
class UtopiaWatchModule : Module() {
  private val last = HashMap<String, String>()
  private val MOST = 100_000

  override fun definition() = ModuleDefinition {
    Name("UtopiaWatch")
    Events("message")
    OnStartObserving { WatchIn.listen { json -> sendEvent("message", Bundle().apply { putString("json", json) }) } }
    OnStopObserving { WatchIn.listen(null) }
    Function("held") { appContext.reactContext?.let { WatchIn.held(it) } ?: emptyList<String>() }
    Function("forget") { n: Int -> appContext.reactContext?.let { WatchIn.forget(it, n) } }
    // Erasing (packages/native/erase.ts): the letters kept here go, and a watch with Utopia on it is told to erase itself. 0 only once it has said it did.
    AsyncFunction("wipe") {
      val ctx = appContext.reactContext ?: throw IllegalStateException("Utopia is not running")
      for (n in listOf("watch-inbox.jsonl", "watch-inbox.jsonl.tmp")) File(ctx.filesDir, n).delete()
      val has = runCatching { Tasks.await(Wearable.getCapabilityClient(ctx).getCapability("utopia_watch", CapabilityClient.FILTER_ALL)).nodes.isNotEmpty() }.getOrDefault(false)
      if (!has || File(ctx.filesDir, "watch-erased").exists()) return@AsyncFunction 0
      last.clear()
      last["erase"] = "{\"v\":1,\"t\":\"erase\"}"
      val req = PutDataMapRequest.create("/utopia/watch/ctl").apply { dataMap.putString("erase", last["erase"]!!); dataMap.putLong("at", System.currentTimeMillis()) }
      Tasks.await(Wearable.getDataClient(ctx).putDataItem(req.asPutDataRequest().setUrgent()))
      1
    }
    // False: the letters together are more than one Data Layer item holds (100 KB; the system would refuse them later and tell nobody), so JS knows it did not go. The iPhone's end answers the same.
    Function("send") { json: String ->
      val ctx = appContext.reactContext ?: return@Function true
      val o = runCatching { JSONObject(json) }.getOrNull() ?: return@Function true
      val t = o.optString("t").ifEmpty { return@Function true }
      last.remove("erase")
      File(ctx.filesDir, "watch-erased").delete() // it is being given something new
      val key = if (t == "sync") "sync:" + o.optString("app") else t // an app's data is kept per app (ADR 0074)
      val before = last.put(key, json)
      val req = PutDataMapRequest.create("/utopia/watch/ctl").apply {
        last.forEach { (k, v) -> dataMap.putString(k, v) }
        dataMap.putLong("at", System.currentTimeMillis())
      }.asPutDataRequest().setUrgent()
      if ((req.data?.size ?: 0) > MOST) {
        if (before == null) last.remove(key) else last[key] = before
        return@Function false
      }
      runCatching { Wearable.getDataClient(ctx).putDataItem(req) }
      true
    }
  }
}

/**
 * Takes what the watch sends. With no JS listening (Utopia closed) a letter is written to a file that JS reads at its next start, before the
 * watch is told it arrived (onRequest's answer). Live input is stale by then and is not kept.
 */
class WatchIn : WearableListenerService() {
  override fun onMessageReceived(e: MessageEvent) {
    if (e.path == PATH) take(this, String(e.data))
  }

  override fun onRequest(nodeId: String, path: String, request: ByteArray): Task<ByteArray>? {
    if (path != PATH) return null
    take(this, String(request))
    return Tasks.forResult(ByteArray(0))
  }

  companion object {
    private const val PATH = "/utopia/watch/in"
    private var on: ((String) -> Unit)? = null
    private fun box(ctx: Context) = LetterBox(File(ctx.filesDir, "watch-inbox.jsonl"))

    @Synchronized fun listen(f: ((String) -> Unit)?) { on = f }
    @Synchronized fun held(ctx: Context): List<String> = box(ctx).held()
    @Synchronized fun forget(ctx: Context, n: Int) = box(ctx).forget(n)

    @Synchronized private fun take(ctx: Context, json: String) {
      if (JSONObject(json).optString("t") == "erased") return File(ctx.filesDir, "watch-erased").writeText("")
      val f = on
      if (f != null) f(json)
      else if (JSONObject(json).optString("t") != "in") box(ctx).add(json)
    }
  }
}
