package dev.utopia.wear

import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.wear.tiles.TileService
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceUpdateRequester
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import java.io.File
import org.json.JSONObject

/** The glance the phone sent last (kept, so the tile and list show it with the phone away), and the way to ask the phone for a change. */
object Phone {
  private const val PATH = "/utopia/glance"
  private const val ASK = "/utopia/ask"
  var shown: (() -> Unit)? = null

  private fun file(ctx: Context) = File(ctx.filesDir, "glance.json")
  fun glance(ctx: Context): JSONObject = runCatching { JSONObject(file(ctx).readText()) }.getOrDefault(JSONObject())
  fun items(g: JSONObject) = g.optJSONArray("items")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.orEmpty()
  fun apps(g: JSONObject) = g.optJSONArray("apps")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.orEmpty()

  /** Keeps a new glance and redraws the tile, the complication and the list. */
  fun keep(ctx: Context, json: String) {
    file(ctx).writeText(json)
    TileService.getUpdater(ctx).requestUpdate(TodayTile::class.java)
    ComplicationDataSourceUpdateRequester.create(ctx, ComponentName(ctx, TodayCount::class.java)).requestUpdateAll()
    Handler(Looper.getMainLooper()).post { shown?.invoke() }
  }

  /** The latest glance in the Data Layer, for when this app was installed after the phone sent it. */
  fun fetch(ctx: Context) {
    Wearable.getDataClient(ctx).getDataItems(Uri.parse("wear://*$PATH")).addOnSuccessListener { items ->
      items.maxByOrNull { DataMapItem.fromDataItem(it).dataMap.getString("json")?.let { j -> JSONObject(j).optLong("at") } ?: 0 }
        ?.let { DataMapItem.fromDataItem(it).dataMap.getString("json") }?.let { keep(ctx, it) }
      items.release()
    }
  }

  /** Sends a request ({do, app, item, action, text}) to the phone(s) running Utopia; the answer comes back to FromPhone. */
  fun ask(ctx: Context, req: JSONObject) {
    val body = req.put("id", System.currentTimeMillis().toString()).toString().toByteArray()
    Wearable.getNodeClient(ctx).connectedNodes.addOnSuccessListener { nodes ->
      if (nodes.isEmpty()) say(ctx, "Your phone isn't connected")
      nodes.forEach { Wearable.getMessageClient(ctx).sendMessage(it.id, ASK, body) }
    }.addOnFailureListener { say(ctx, "Your phone isn't connected") }
  }

  fun say(ctx: Context, text: String) = Handler(Looper.getMainLooper()).post { Toast.makeText(ctx, text, Toast.LENGTH_SHORT).show() }
}

/** The phone's new glance, and its answer to what was asked. */
class FromPhone : WearableListenerService() {
  override fun onDataChanged(events: DataEventBuffer) {
    events.forEach { e ->
      val m = DataMapItem.fromDataItem(e.dataItem).dataMap
      if (e.dataItem.uri.path == Pad.CTL) Pad.take(m, this) // a live game's session and layout (Controller.kt)
      else m.getString("json")?.let { Phone.keep(this, it) }
    }
  }
  override fun onMessageReceived(e: MessageEvent) {
    Phone.say(this, JSONObject(String(e.data)).optString("text"))
  }
}
