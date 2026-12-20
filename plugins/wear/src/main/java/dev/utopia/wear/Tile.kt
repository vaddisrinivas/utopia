package dev.utopia.wear

import android.app.PendingIntent
import android.content.Intent
import android.graphics.drawable.Icon
import androidx.concurrent.futures.ResolvableFuture
import androidx.wear.protolayout.ActionBuilders
import androidx.wear.protolayout.ColorBuilders.argb
import androidx.wear.protolayout.DimensionBuilders.expand
import androidx.wear.protolayout.DimensionBuilders.sp
import androidx.wear.protolayout.LayoutElementBuilders
import androidx.wear.protolayout.ModifiersBuilders
import androidx.wear.protolayout.ResourceBuilders
import androidx.wear.protolayout.TimelineBuilders
import androidx.wear.tiles.RequestBuilders
import androidx.wear.tiles.TileBuilders
import androidx.wear.tiles.TileService
import androidx.wear.watchface.complications.data.ComplicationData
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.data.PlainComplicationText
import androidx.wear.watchface.complications.data.RangedValueComplicationData
import androidx.wear.watchface.complications.data.ShortTextComplicationData
import androidx.wear.watchface.complications.data.SmallImage
import androidx.wear.watchface.complications.data.SmallImageComplicationData
import androidx.wear.watchface.complications.data.SmallImageType
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceService
import androidx.wear.watchface.complications.datasource.ComplicationRequest
import com.google.common.util.concurrent.ListenableFuture

internal fun <T> done(v: T): ListenableFuture<T> = ResolvableFuture.create<T>().apply { set(v) }

/** The tile: the glance's one number (`stat`, as a ring when it has a progress) or how many are left today, and the first three; a tap opens the list, "Speak" opens it listening. */
class TodayTile : TileService() {
  private fun open(id: String, speak: Boolean) = ModifiersBuilders.Clickable.Builder().setId(id).setOnClick(
    ActionBuilders.LaunchAction.Builder().setAndroidActivity(ActionBuilders.AndroidActivity.Builder().setPackageName(packageName).setClassName(Today::class.java.name)
      .apply { if (speak) addKeyToExtraMapping("speak", ActionBuilders.AndroidBooleanExtra.Builder().setValue(true).build()) }.build()).build()).build()

  private fun text(s: String, size: Float, color: Int, bold: Boolean = false) = LayoutElementBuilders.Text.Builder().setText(s).setMaxLines(1)
    .setFontStyle(LayoutElementBuilders.FontStyle.Builder().setSize(sp(size)).setColor(argb(color))
      .apply { if (bold) setWeight(LayoutElementBuilders.FONT_WEIGHT_BOLD) }.build()).build()

  override fun onTileRequest(req: RequestBuilders.TileRequest): ListenableFuture<TileBuilders.Tile> {
    val g = Phone.glance(this)
    val items = Phone.items(g)
    val stat = Phone.stat(g)
    val col = LayoutElementBuilders.Column.Builder().setWidth(expand())
      .addContent(text(if (!g.has("at")) "Utopia" else if (stat.has("pct")) "${stat.optString("value")} ${stat.optString("label")} ${(stat.optDouble("pct") * 100).toInt()}%" else if (stat.optString("label") != "today" && stat.has("value")) "${stat.optString("value")} ${stat.optString("label")}" else if (items.isEmpty()) "All done today" else "${items.size} left today", 16f, 0xFFFFFFFF.toInt(), bold = true))
    items.take(3).forEach { col.addContent(text("${it.optString("icon")} ${it.optString("text")}".trim(), 14f, 0xFFC8CEDA.toInt())) }
    if (!g.has("at")) col.addContent(text("Open it on your phone", 13f, 0xFFA0A8B8.toInt()))
    col.addContent(LayoutElementBuilders.Spacer.Builder().setHeight(androidx.wear.protolayout.DimensionBuilders.dp(8f)).build())
    col.addContent(LayoutElementBuilders.Box.Builder().addContent(text("🎤 Speak", 14f, 0xFF8FB0FF.toInt()))
      .setModifiers(ModifiersBuilders.Modifiers.Builder().setClickable(open("speak", true)).build()).build())
    val root = LayoutElementBuilders.Box.Builder().setWidth(expand()).setHeight(expand()).addContent(col.build())
      .setModifiers(ModifiersBuilders.Modifiers.Builder().setClickable(open("open", false)).build()).build()
    return done(TileBuilders.Tile.Builder().setResourcesVersion("1").setFreshnessIntervalMillis(30 * 60_000L)
      .setTileTimeline(TimelineBuilders.Timeline.fromLayoutElement(root)).build())
  }

  override fun onTileResourcesRequest(req: RequestBuilders.ResourcesRequest): ListenableFuture<ResourceBuilders.Resources> =
    done(ResourceBuilders.Resources.Builder().setVersion("1").build())
}

/**
 * The complications (ComplicationDataSourceService): SHORT_TEXT (the number and its label), RANGED_VALUE (when there is a progress) and SMALL_IMAGE (the
 * Utopia icon), pushed by Phone.keep when a glance arrives (UPDATE_PERIOD_SECONDS 0). Three providers with their own picker names (res/values/strings.xml):
 * "Utopia today" (the glance's one number), "Utopia water" (glasses against the goal; a tap opens the water app) and "Utopia tasks" (what is left; a tap opens the list).
 */
abstract class AppComplication : ComplicationDataSourceService() {
  /** The glance's number for this provider: value, label, 0..1 progress or null. */
  abstract fun now(g: org.json.JSONObject): Triple<String, String, Double?>
  /** Where a tap goes: an app's glance, or the list. */
  protected open fun target(): Intent = Intent(this, Today::class.java)
  private fun tap() = PendingIntent.getActivity(this, 0, target(), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  private fun plain(s: String) = PlainComplicationText.Builder(s).build()

  private fun data(type: ComplicationType, v: Triple<String, String, Double?>): ComplicationData? {
    val (value, label, pct) = v
    val desc = plain("$value $label in Utopia")
    return when {
      type == ComplicationType.RANGED_VALUE && pct != null -> RangedValueComplicationData.Builder(pct.toFloat() * 100f, 0f, 100f, desc).setText(plain(value)).setTitle(plain(label)).setTapAction(tap()).build()
      type == ComplicationType.SHORT_TEXT -> ShortTextComplicationData.Builder(plain(value), desc).setTitle(plain(label)).setTapAction(tap()).build()
      type == ComplicationType.SMALL_IMAGE -> SmallImageComplicationData.Builder(SmallImage.Builder(Icon.createWithResource(this, R.mipmap.ic_launcher), SmallImageType.ICON).build(), desc).setTapAction(tap()).build()
      else -> null
    }
  }

  override fun onComplicationRequest(request: ComplicationRequest, listener: ComplicationRequestListener) {
    listener.onComplicationData(data(request.complicationType, now(Phone.glance(this))))
  }

  override fun getPreviewData(type: ComplicationType) = data(type, preview())
  protected open fun preview(): Triple<String, String, Double?> = Triple("3", "today", 0.5)
}

class TodayCount : AppComplication() {
  override fun now(g: org.json.JSONObject): Triple<String, String, Double?> {
    val s = Phone.stat(g)
    return Triple(s.optString("value", Phone.items(g).size.toString()), s.optString("label", "today"), if (s.has("pct")) s.optDouble("pct") else null)
  }
}

class WaterComplication : AppComplication() {
  override fun now(g: org.json.JSONObject) = Face.water(g)
  override fun target() = Intent(this, AppGlance::class.java).putExtra("app", "water")
  override fun preview(): Triple<String, String, Double?> = Triple("3", "glasses", 0.5)
}

class TasksComplication : AppComplication() {
  override fun now(g: org.json.JSONObject) = Face.tasks(g)
  override fun preview(): Triple<String, String, Double?> = Triple("4", "tasks", null)
}
