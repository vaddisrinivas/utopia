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

  /** The one number the tile and the complication show (`stat`: label, value, and `pct` when it has a progress). */
  fun stat(g: JSONObject): JSONObject = g.optJSONObject("stat") ?: JSONObject()

  /** Keeps a new glance, sends what was asked while the phone was away, and redraws the tile, the complication and the list. */
  fun keep(ctx: Context, json: String) {
    file(ctx).writeText(json)
    flush(ctx)
    TileService.getUpdater(ctx).requestUpdate(TodayTile::class.java)
    for (c in listOf(TodayCount::class.java, WaterComplication::class.java, TasksComplication::class.java)) ComplicationDataSourceUpdateRequester.create(ctx, ComponentName(ctx, c)).requestUpdateAll()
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

  private fun queue(ctx: Context) = File(ctx.filesDir, "asks.jsonl")

  /** Sends a request ({do, app, item, action, text}) to the phone(s) running Utopia; the answer comes back to FromPhone. With the phone away it is kept and sent when the phone is back. */
  fun ask(ctx: Context, req: JSONObject) {
    req.put("id", System.currentTimeMillis().toString())
    send(ctx, req) {
      if (Mailbox.pairing(ctx) != null && Mailbox.able) { Mailbox.send(ctx, req.getString("id"), req.toString()); say(ctx, "Sent by the relay: it runs when your phone is online") } // a watch on its own network
      else { synchronized(this) { queue(ctx).appendText(req.toString() + "\n") }; say(ctx, "Queued: it runs when your phone is back") }
    }
  }

  private fun send(ctx: Context, req: JSONObject, away: () -> Unit) {
    val body = req.toString().toByteArray()
    Wearable.getNodeClient(ctx).connectedNodes.addOnSuccessListener { nodes ->
      if (nodes.isEmpty()) away()
      nodes.forEach { Wearable.getMessageClient(ctx).sendMessage(it.id, ASK, body) }
    }.addOnFailureListener { away() }
  }

  /** What was asked while the phone was away, in order (kept again if it is still away). */
  fun flush(ctx: Context) {
    val lines = synchronized(this) { queue(ctx).takeIf { it.exists() }?.readLines().orEmpty().also { queue(ctx).delete() } }
    lines.filter { it.isNotBlank() }.forEach { l -> send(ctx, JSONObject(l)) { synchronized(this) { queue(ctx).appendText(l + "\n") } } }
  }

  /** Sends one JSON message to the phone's watch module on the live-input path (the pairing request for the relay mailbox goes this way). */
  fun tell(ctx: Context, json: JSONObject) {
    Wearable.getNodeClient(ctx).connectedNodes.addOnSuccessListener { n -> n.forEach { Wearable.getMessageClient(ctx).sendMessage(it.id, "/utopia/watch/in", json.toString().toByteArray()) } }
  }

  fun say(ctx: Context, text: String) = Handler(Looper.getMainLooper()).post { Toast.makeText(ctx, text, Toast.LENGTH_SHORT).show() }
}

/** The phone's new glance, and its answer to what was asked. */
class FromPhone : WearableListenerService() {
  override fun onDataChanged(events: DataEventBuffer) {
    events.forEach { e ->
      val m = DataMapItem.fromDataItem(e.dataItem).dataMap
      if (e.dataItem.uri.path == Pad.CTL) { Pad.take(m, this); m.getString("mailbox")?.let { Mailbox.keep(this, it) }; m.keySet().filter { it.startsWith("sync:") }.forEach { k -> m.getString(k)?.let { Mailbox.joined(this, it) } } } // a live game's session and layout (Controller.kt), and the relay mailbox the phone paired
      else m.getString("json")?.let { Phone.keep(this, it) }
    }
  }
  override fun onMessageReceived(e: MessageEvent) {
    val done = JSONObject(String(e.data))
    Phone.say(this, done.optString("text"))
    Ops.haptic(this, done.optBoolean("ok", true))
  }
}
