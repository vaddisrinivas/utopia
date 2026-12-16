package expo.modules.utopiawatch

import android.os.Bundle
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

/**
 * The Android end of the Wear OS companion (src/shell/watch.ts; docs/decisions/0033-watch-companions.md). It carries text and parses none
 * of it: what the watch sends on /utopia/watch/in goes to JS as a "message" event, and what JS sends is kept per type (`session`, `layout`)
 * in one Data Layer item (an app's data: `sync:<app>`), so a watch that wakes up later reads the latest of each. No watch paired: nothing happens.
 */
class UtopiaWatchModule : Module() {
  private val last = HashMap<String, String>()

  override fun definition() = ModuleDefinition {
    Name("UtopiaWatch")
    Events("message")
    OnStartObserving { WatchIn.listen { json -> sendEvent("message", Bundle().apply { putString("json", json) }) } }
    OnStopObserving { WatchIn.listen(null) }
    Function("send") { json: String ->
      val ctx = appContext.reactContext ?: return@Function
      val o = runCatching { JSONObject(json) }.getOrNull() ?: return@Function
      val t = o.optString("t").ifEmpty { return@Function }
      last[if (t == "sync") "sync:" + o.optString("app") else t] = json // an app's data is kept per app (ADR 0074)
      val req = PutDataMapRequest.create("/utopia/watch/ctl").apply {
        last.forEach { (k, v) -> dataMap.putString(k, v) }
        dataMap.putLong("at", System.currentTimeMillis())
      }.asPutDataRequest().setUrgent()
      runCatching { Wearable.getDataClient(ctx).putDataItem(req) }
    }
  }
}

class WatchIn : WearableListenerService() {
  override fun onMessageReceived(e: MessageEvent) {
    if (e.path == "/utopia/watch/in") on?.invoke(String(e.data))
  }

  companion object {
    @Volatile private var on: ((String) -> Unit)? = null
    fun listen(f: ((String) -> Unit)?) { on = f }
  }
}
