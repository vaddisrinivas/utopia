package dev.utopia.wear

import android.app.PendingIntent
import android.content.Intent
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
import androidx.wear.watchface.complications.data.ShortTextComplicationData
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceService
import androidx.wear.watchface.complications.datasource.ComplicationRequest
import com.google.common.util.concurrent.ListenableFuture

private fun <T> done(v: T): ListenableFuture<T> = ResolvableFuture.create<T>().apply { set(v) }

/** The tile: how many are left today and the first three; a tap opens the list, "Speak" opens it listening. */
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
    val col = LayoutElementBuilders.Column.Builder().setWidth(expand())
      .addContent(text(if (!g.has("at")) "Utopia" else if (items.isEmpty()) "All done today" else "${items.size} left today", 16f, 0xFFFFFFFF.toInt(), bold = true))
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

/** The complication: how many are left today (a short text), tap opens the list. */
class TodayCount : ComplicationDataSourceService() {
  private fun data(n: Int): ComplicationData = ShortTextComplicationData.Builder(PlainComplicationText.Builder("$n").build(), PlainComplicationText.Builder("$n left today in Utopia").build())
    .setTitle(PlainComplicationText.Builder("today").build())
    .setTapAction(PendingIntent.getActivity(this, 0, Intent(this, Today::class.java), PendingIntent.FLAG_IMMUTABLE))
    .build()

  override fun onComplicationRequest(request: ComplicationRequest, listener: ComplicationRequestListener) =
    listener.onComplicationData(if (request.complicationType == ComplicationType.SHORT_TEXT) data(Phone.items(Phone.glance(this)).size) else null)

  override fun getPreviewData(type: ComplicationType) = if (type == ComplicationType.SHORT_TEXT) data(3) else null
}
