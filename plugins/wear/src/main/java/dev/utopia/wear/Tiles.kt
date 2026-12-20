package dev.utopia.wear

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
import com.google.common.util.concurrent.ListenableFuture

/**
 * A tile for each app: the Nth app of the glance (the pinned ones, else those with something today), its name, its first number and the first three things open. A tile service is
 * declared in the manifest, so there are six (AppTile0 to AppTile5); one with no app behind it says so. A tap opens that app's glance (Glance.kt).
 */
open class AppTile(private val n: Int) : TileService() {
  private fun text(s: String, size: Float, color: Int, bold: Boolean = false) = LayoutElementBuilders.Text.Builder().setText(s).setMaxLines(2)
    .setFontStyle(LayoutElementBuilders.FontStyle.Builder().setSize(sp(size)).setColor(argb(color)).apply { if (bold) setWeight(LayoutElementBuilders.FONT_WEIGHT_BOLD) }.build()).build()

  override fun onTileRequest(req: RequestBuilders.TileRequest): ListenableFuture<TileBuilders.Tile> {
    Mailbox.sync(this)
    val app = Phone.apps(Phone.glance(this)).getOrNull(n)
    val view = app?.optJSONArray("view")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.orEmpty()
    val stat = view.firstOrNull { it.optString("t") == "stat" }
    val open = view.firstOrNull { it.optString("t") == "list" }?.optJSONArray("items")?.let { a -> (0 until minOf(a.length(), 3)).map { a.optString(it) } }.orEmpty()
    val col = LayoutElementBuilders.Column.Builder().setWidth(expand())
      .addContent(text(if (app == null) "No app here" else "${app.optString("icon")} ${app.optString("name")}".trim(), 14f, 0xFFA0A8B8.toInt()))
    if (stat != null) col.addContent(text("${stat.optString("value")} ${stat.optString("label")}", 22f, 0xFFFFFFFF.toInt(), bold = true))
    open.filter { it.isNotEmpty() }.forEach { col.addContent(text(it, 14f, 0xFFC8CEDA.toInt())) }
    val tap = ModifiersBuilders.Clickable.Builder().setId("open").setOnClick(ActionBuilders.LaunchAction.Builder().setAndroidActivity(
      ActionBuilders.AndroidActivity.Builder().setPackageName(packageName).setClassName((if (app == null) Today::class.java else AppGlance::class.java).name)
        .apply { if (app != null) addKeyToExtraMapping("app", ActionBuilders.AndroidStringExtra.Builder().setValue(app.optString("id")).build()) }.build()).build()).build()
    val root = LayoutElementBuilders.Box.Builder().setWidth(expand()).setHeight(expand()).addContent(col.build()).setModifiers(ModifiersBuilders.Modifiers.Builder().setClickable(tap).build()).build()
    return done(TileBuilders.Tile.Builder().setResourcesVersion("1").setFreshnessIntervalMillis(30 * 60_000L).setTileTimeline(TimelineBuilders.Timeline.fromLayoutElement(root)).build())
  }

  override fun onTileResourcesRequest(req: RequestBuilders.ResourcesRequest): ListenableFuture<ResourceBuilders.Resources> = done(ResourceBuilders.Resources.Builder().setVersion("1").build())
}
class AppTile0 : AppTile(0)
class AppTile1 : AppTile(1)
class AppTile2 : AppTile(2)
class AppTile3 : AppTile(3)
class AppTile4 : AppTile(4)
class AppTile5 : AppTile(5)
