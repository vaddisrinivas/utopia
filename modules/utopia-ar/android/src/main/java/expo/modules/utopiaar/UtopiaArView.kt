package expo.modules.utopiaar

import android.content.Context
import android.graphics.BitmapFactory
import android.view.MotionEvent
import androidx.activity.ComponentActivity
import com.google.ar.core.AugmentedImage
import com.google.ar.core.AugmentedImageDatabase
import com.google.ar.core.Config
import com.google.ar.core.Plane
import com.google.ar.core.TrackingState
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import io.github.sceneview.ar.ARSceneView
import io.github.sceneview.ar.arcore.createAnchorOrNull
import io.github.sceneview.ar.arcore.getUpdatedAugmentedImages
import io.github.sceneview.ar.arcore.getUpdatedPlanes
import io.github.sceneview.ar.node.AnchorNode
import io.github.sceneview.ar.node.AugmentedImageNode
import io.github.sceneview.node.ModelNode
import io.github.sceneview.node.Node
import java.io.File

/**
 * ARCore through SceneView: finds surfaces (`planes`), puts each "plane" file where the person taps (real size, move/turn/scale with `gestures`), puts each "image:<id>" file on its
 * picture (an AugmentedImageDatabase), uses the depth sensor to hide what is behind things where the phone has one, and reports a tap on a node by its id.
 */
class UtopiaArView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onTap by EventDispatcher<Map<String, String>>()
  private val onStatus by EventDispatcher<Map<String, String>>()
  var files: List<ArFile> = emptyList()
  var images: List<ArImage> = emptyList()
  var planes = "horizontal"
  var gestures = true
  private var sceneView: ARSceneView? = null
  private var started = ""
  private var placed: AnchorNode? = null
  private val tracked = HashSet<String>()

  private fun status(state: String, note: String = "") = onStatus(mapOf("state" to state, "note" to note))

  /** Starts (or restarts, when the files changed) the session. */
  fun restart() {
    val id = files.joinToString("|") { it.path } + images.joinToString(",") { it.id } + planes
    if (files.isEmpty() || id == started) return
    started = id
    stop()
    val activity = appContext.currentActivity as? ComponentActivity ?: return status("error", "AR needs an open screen")
    val view = ARSceneView(
      context, sharedActivity = activity, sharedLifecycle = activity.lifecycle,
      sessionConfiguration = { session, config -> configure(session, config) },
      onSessionFailed = { status("error", it.message ?: "AR couldn't start") },
      onSessionUpdated = { _, frame ->
        seen(frame.getUpdatedAugmentedImages())
        if (!sawPlane && placed == null && frame.getUpdatedPlanes().any { it.trackingState == TrackingState.TRACKING }) { sawPlane = true; status("ready") }
      },
    )
    view.cameraStream?.isDepthOcclusionEnabled = true // only where the session's depth mode is on
    view.setOnGestureListener(onSingleTapConfirmed = { e, node -> tapped(view, e, node) })
    sceneView = view
    addView(view, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    status(if (images.isEmpty()) "scanning" else "tracking")
  }

  private var sawPlane = false

  private fun configure(session: com.google.ar.core.Session, config: Config) {
    config.planeFindingMode = when (planes) {
      "vertical" -> Config.PlaneFindingMode.VERTICAL
      "both" -> Config.PlaneFindingMode.HORIZONTAL_AND_VERTICAL
      else -> Config.PlaneFindingMode.HORIZONTAL
    }
    if (session.isDepthModeSupported(Config.DepthMode.AUTOMATIC)) config.depthMode = Config.DepthMode.AUTOMATIC
    config.lightEstimationMode = Config.LightEstimationMode.ENVIRONMENTAL_HDR
    if (images.isNotEmpty()) {
      val db = AugmentedImageDatabase(session)
      for (im in images) BitmapFactory.decodeFile(path(im.path))?.let { runCatching { db.addImage(im.id, it, im.width) } }
      config.augmentedImageDatabase = db
    }
  }

  private fun path(p: String) = if (p.startsWith("file://")) android.net.Uri.parse(p).path ?: p else p

  /** A copy of the file for this anchor, with the node that stands for the whole of it. */
  private fun model(view: ARSceneView, anchor: String): ModelNode? {
    val file = files.firstOrNull { it.anchor == anchor } ?: return null
    val instance = runCatching { view.modelLoader.createModelInstance(File(path(file.path))) }.getOrNull() ?: return null.also { status("error", "Couldn't open this scene in AR") }
    return ModelNode(modelInstance = instance, autoAnimate = true).apply { isEditable = gestures && anchor == "plane"; isPositionEditable = isEditable; name = file.path }
  }

  /** The id of the node a tap landed on: the nearest ancestor named n<i>, looked up in the file's ids. */
  private fun idOf(node: Node?): String? {
    var n = node
    var file: String? = null
    val chain = ArrayList<Node>()
    while (n != null) { chain.add(n); n = n.parent }
    file = chain.firstOrNull { f -> files.any { it.path == f.name } }?.name
    val ids = files.firstOrNull { it.path == file }?.ids ?: return null
    for (c in chain) {
      val m = Regex("^n(\\d+)").find(c.name ?: continue) ?: continue
      return ids.getOrNull(m.groupValues[1].toInt())
    }
    return null
  }

  private fun tapped(view: ARSceneView, e: MotionEvent, node: Node?) {
    idOf(node)?.let { return onTap(mapOf("id" to it)) }
    val types = when (planes) { "vertical" -> setOf(Plane.Type.VERTICAL); "both" -> setOf(Plane.Type.HORIZONTAL_UPWARD_FACING, Plane.Type.HORIZONTAL_DOWNWARD_FACING, Plane.Type.VERTICAL); else -> setOf(Plane.Type.HORIZONTAL_UPWARD_FACING) }
    val hit = view.hitTestAR(e.x, e.y, planeTypes = types) ?: return status("scanning")
    val anchor = hit.createAnchorOrNull() ?: return
    val content = model(view, "plane") ?: return
    placed?.let { view.removeChildNode(it); it.destroy() }
    val holder = AnchorNode(view.engine, anchor).also { it.addChildNode(content) }
    view.addChildNode(holder)
    placed = holder
    status("placed")
  }

  private fun seen(found: Collection<AugmentedImage>) {
    val view = sceneView ?: return
    for (im in found) {
      if (im.trackingState != TrackingState.TRACKING || !tracked.add(im.name)) continue
      val content = model(view, "image:${im.name}") ?: continue
      view.addChildNode(AugmentedImageNode(view.engine, im).also { it.addChildNode(content) })
      status("placed")
    }
  }

  fun stop() {
    sceneView?.let { removeView(it); it.destroy() }
    sceneView = null; placed = null; tracked.clear(); sawPlane = false
  }
}
