package expo.modules.utopiavoice

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import java.lang.ref.WeakReference
import org.json.JSONObject

/** What must work while no JS runs: the picture shown until the first screen is drawn, a link that arrives before it, and a widget tap that opens an app. */
class UtopiaVoicePackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> = listOf(StartScreen())
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> = listOf(object : ApplicationLifecycleListener {
    override fun onCreate(application: Application) = WidgetOpens.watch(application)
  })
}

/** The start picture shows whenever React has drawn nothing: before the first screen, and again during a reload. */
fun covers(children: Int) = children == 0
/** A link is kept as the activity's own only while JS can't hear it yet; later, a reload would open it again. */
fun keepsLink(drawn: Boolean, hasLink: Boolean) = !drawn && hasLink

/**
 * Android takes its start picture away with the activity's first frame, long before JS has drawn anything, and a reload (a changed text size or language) empties the screen again:
 * the person saw plain black for seconds. This lies under React's view and shows whenever that is empty.
 */
class StartScreen : ReactActivityLifecycleListener {
  private var on = WeakReference<Activity>(null)
  private var drawn = false

  override fun onCreate(activity: Activity?, savedInstanceState: Bundle?) {
    val content = activity?.findViewById<ViewGroup>(android.R.id.content) ?: return
    on = WeakReference(activity)
    val cover = cover(activity)
    content.addView(cover, 0)
    fun show(root: ViewGroup) { drawn = covers(root.childCount).not(); cover.visibility = if (drawn) View.GONE else View.VISIBLE }
    fun watch(v: View?) {
      if (v == null || v === cover || v !is ViewGroup) return
      v.setOnHierarchyChangeListener(object : ViewGroup.OnHierarchyChangeListener {
        override fun onChildViewAdded(parent: View, child: View) = show(v)
        override fun onChildViewRemoved(parent: View, child: View) = show(v)
      })
      show(v)
    }
    content.setOnHierarchyChangeListener(object : ViewGroup.OnHierarchyChangeListener {
      override fun onChildViewAdded(parent: View, child: View) = watch(child)
      override fun onChildViewRemoved(parent: View, child: View) = Unit
    })
    for (i in 0 until content.childCount) watch(content.getChildAt(i))
  }

  /** A link that comes while JS still loads has no listener yet: as the activity's own intent, JS finds it when it asks what opened the app. Not later: a reload would open an old link again. */
  override fun onNewIntent(intent: Intent?): Boolean {
    if (keepsLink(drawn, intent?.data != null)) on.get()?.intent = intent
    return false
  }

  private fun cover(a: Activity) = LinearLayout(a).apply {
    val dp = a.resources.displayMetrics.density
    val dark = a.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER
    setBackgroundColor(if (dark) 0xFF0B0F17.toInt() else 0xFFFFFFFF.toInt())
    addView(ImageView(a).apply { setImageDrawable(a.applicationInfo.loadIcon(a.packageManager)) }, LinearLayout.LayoutParams((96 * dp).toInt(), (96 * dp).toInt()))
    addView(ProgressBar(a), LinearLayout.LayoutParams((32 * dp).toInt(), (32 * dp).toInt()).apply { topMargin = (24 * dp).toInt() })
    layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
  }
}

/**
 * A tap on a pinned app's card. expo-widgets answers a tap with a broadcast that starts this process but no JS, so a link opened from JS worked only while Utopia was awake.
 * The widget's press keeps {open: {url, at}} in its props (packages/native/widget.android.tsx); seen here, in the same broadcast, it opens the link.
 */
object WidgetOpens {
  private var last = 0L
  private var hold: SharedPreferences.OnSharedPreferenceChangeListener? = null // SharedPreferences keeps only a weak reference

  /** The link to open: only Utopia's own scheme, each tap once. */
  fun urlIn(props: String?, after: Long): Pair<String, Long>? {
    val open = runCatching { JSONObject(props ?: "").optJSONObject("open") }.getOrNull() ?: return null
    val at = open.optDouble("at", 0.0).toLong()
    return if (at > after && open.optString("url").isNotBlank()) open.optString("url") to at else null
  }

  fun watch(ctx: Context) {
    val prefs = ctx.getSharedPreferences("expo.modules.widgets", Context.MODE_PRIVATE)
    last = System.currentTimeMillis() - 10_000 // one kept from before this start was opened then
    hold = SharedPreferences.OnSharedPreferenceChangeListener { p, key ->
      if (key == null || !key.endsWith("_props")) return@OnSharedPreferenceChangeListener
      val (url, at) = urlIn(p.getString(key, null), last) ?: return@OnSharedPreferenceChangeListener
      last = at
      val go = Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(ctx.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      runCatching { ctx.startActivity(go) }.onFailure { Log.w("UtopiaWidget", "couldn't open the app from its widget", it) }
    }.also { prefs.registerOnSharedPreferenceChangeListener(it) }
  }
}
