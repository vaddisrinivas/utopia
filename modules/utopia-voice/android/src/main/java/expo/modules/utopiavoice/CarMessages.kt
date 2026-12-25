package expo.modules.utopiavoice

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Utopia's notifications read aloud in the car (ADR 0035): each new inbox note in the glance (`messages`) is posted as a messaging notification
 * with the reply and mark-as-read actions Android Auto needs. Android Auto reads it out and takes a spoken reply, which goes to the assistant
 * like any voice ask (VoiceBridge); its answer is read out the same way. The first glance only marks what is there as seen, so old notes aren't read out.
 */
object CarMessages {
  private const val CHANNEL = "utopia-car"
  const val REPLY = "expo.modules.utopiavoice.REPLY"
  const val READ = "expo.modules.utopiavoice.READ"
  const val KEY = "reply"
  const val ID = "id"

  /** Cars switched off: the car's notifications go, and switching on later starts from what is there then. */
  fun clear(ctx: Context) {
    NotificationManagerCompat.from(ctx).deleteNotificationChannel(CHANNEL)
    ctx.getSharedPreferences("utopia.car", Context.MODE_PRIVATE).edit().clear().apply()
  }

  fun post(ctx: Context, glance: JSONObject) {
    if (!CarSwitch.on(ctx)) return
    val seen = ctx.getSharedPreferences("utopia.car", Context.MODE_PRIVATE)
    val first = !seen.contains("seen")
    val old = seen.getStringSet("seen", emptySet())!!
    val list = glance.optJSONArray("messages") ?: return
    val now = (0 until list.length()).map { list.getJSONObject(it) }
    if (!first) now.filter { it.getString("id") !in old }.forEach { show(ctx, it.getString("id").hashCode(), it.optString("from"), it.optString("title"), it.optString("text")) }
    seen.edit().putStringSet("seen", now.map { it.getString("id") }.toSet()).apply()
  }

  fun show(ctx: Context, id: Int, from: String, title: String, text: String) {
    if (!CarSwitch.on(ctx)) return
    val nm = NotificationManagerCompat.from(ctx)
    if (nm.getNotificationChannel(CHANNEL) == null) nm.createNotificationChannel(NotificationChannel(CHANNEL, "Read aloud in the car", NotificationManager.IMPORTANCE_HIGH))
    fun intent(action: String) = Intent(ctx, CarReply::class.java).setAction(action).putExtra(ID, id)
    val reply = NotificationCompat.Action.Builder(android.R.drawable.ic_menu_send, "Reply",
      PendingIntent.getService(ctx, id, intent(REPLY), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE))
      .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).setShowsUserInterface(false)
      .addRemoteInput(RemoteInput.Builder(KEY).build()).build()
    val read = NotificationCompat.Action.Builder(android.R.drawable.ic_menu_view, "Mark as read",
      PendingIntent.getService(ctx, id + 1, intent(READ), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
      .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ).setShowsUserInterface(false).build()
    val style = NotificationCompat.MessagingStyle(Person.Builder().setName("You").build()).setConversationTitle(title)
      .addMessage(text, System.currentTimeMillis(), Person.Builder().setName(from).setKey(from).build())
    val n = NotificationCompat.Builder(ctx, CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_info).setStyle(style)
      .addAction(reply).addInvisibleAction(read).setCategory(NotificationCompat.CATEGORY_MESSAGE).setAutoCancel(true).build()
    runCatching { nm.notify(id, n) } // no notification permission yet: the phone asks with the first reminder
  }
}

/** Reply and mark-as-read, from Android Auto: a service, not an activity, as the platform asks. */
class CarReply : Service() {
  override fun onBind(i: Intent?): IBinder? = null
  override fun onStartCommand(i: Intent?, flags: Int, startId: Int): Int {
    val id = i?.getIntExtra(CarMessages.ID, 0) ?: 0
    NotificationManagerCompat.from(this).cancel(id)
    val say = if (i?.action == CarMessages.REPLY) RemoteInput.getResultsFromIntent(i)?.getCharSequence(CarMessages.KEY)?.toString() else null
    if (say.isNullOrBlank()) { stopSelf(startId); return START_NOT_STICKY }
    CoroutineScope(Dispatchers.Default).launch {
      val r = Glance.ask(JSONObject().put("do", "say").put("text", say).put("via", "car"))
      CarMessages.show(this@CarReply, id + 2, "Utopia", "Utopia", r.optString("text").ifBlank { "Done" })
      stopSelf(startId)
    }
    return START_NOT_STICKY
  }
}
