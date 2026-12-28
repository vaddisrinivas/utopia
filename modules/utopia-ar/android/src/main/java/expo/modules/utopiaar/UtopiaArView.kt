package expo.modules.utopiaar

import android.content.Context
import android.graphics.BitmapFactory
import android.view.MotionEvent
import androidx.activity.ComponentActivity
import com.google.ar.core.AugmentedImage
import com.google.ar.core.AugmentedImageDatabase
import com.google.ar.core.Config
import com.google.ar.core.Frame
import com.google.ar.core.Plane
import com.google.ar.core.Pose
import com.google.ar.core.Session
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
import io.github.sceneview.math.Position
import io.github.sceneview.node.ModelNode
import io.github.sceneview.node.Node
import java.io.File
import java.lang.ref.WeakReference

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
  /** `JSON.stringify(arScene(doc))`: sounds, physics bodies, persist (ArScene.kt). */
  var scene = ""
  private var spec = ArScene.EMPTY
  private var audio: ArSpatialAudio? = null
  private var physics: ArPhysics? = null
  private val bodyNodes = HashMap<String, Node>()
  private val store = ArWorldStore(File(context.filesDir, "utopia-ar"))
  private val seenImages = HashMap<String, AugmentedImage>()
  private var restore: ArWorldFrame? = null
  private var worldPlaced = false
  private var worldMatrix = ArAudioMix.IDENTITY
  private var lastNs = 0L
  private var sceneView: ARSceneView? = null
  private var started = ""
  private var placed: AnchorNode? = null
  private val tracked = HashSet<String>()

  private fun status(state: String, note: String = "") = onStatus(mapOf("state" to state, "note" to note))

  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(visibility)
    if (visibility == VISIBLE) audio?.resume() else audio?.pause()
  }

  /** Starts (or restarts, when the files changed) the session. */
  fun restart() {
    val id = files.joinToString("|") { it.path } + images.joinToString(",") { it.id } + planes + scene
    if (files.isEmpty() || id == started) return
    started = id
    stop()
    spec = ArScene.parse(scene) ?: ArScene.EMPTY
    restore = spec.persist?.let { store.load(it.key, it.scope) } // the room as it was left: pins reappear in place once the reference picture is seen again
    physics = spec.bodies.takeIf { b -> b.any { it.body == "dynamic" } }?.let { ArPhysics(it, spec.gravity) }
    audio = if (spec.audio.isEmpty()) null else ArSpatialAudio(context).also { if (it.load(spec.audio) > 0) it.start() }
    active = WeakReference(this)
    val activity = appContext.currentActivity as? ComponentActivity ?: return status("error", "AR needs an open screen")
    val view = ARSceneView(
      context, sharedActivity = activity, sharedLifecycle = activity.lifecycle,
      sessionConfiguration = { session, config -> configure(session, config) },
      onSessionFailed = { status("error", it.message ?: "AR couldn't start") },
      onSessionUpdated = { session, frame ->
        seen(frame.getUpdatedAugmentedImages())
        tick(session, frame)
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
  private var worldPose = Pose.IDENTITY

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
  private fun findNode(root: Node, name: String): Node? {
    if (root.name == name) return root
    for (c in root.childNodes) findNode(c, name)?.let { return it }
    return null
  }

  private fun model(view: ARSceneView, anchor: String): ModelNode? {
    val file = files.firstOrNull { it.anchor == anchor } ?: return null
    val instance = runCatching { view.modelLoader.createModelInstance(File(path(file.path))) }.getOrNull() ?: return null.also { status("error", "Couldn't open this scene in AR") }
    return ModelNode(modelInstance = instance, autoAnimate = true).apply { isEditable = gestures && anchor == "plane"; isPositionEditable = isEditable; name = file.path }
      .also { m -> for (b in spec.bodies) file.ids.indexOf(b.id).takeIf { it >= 0 }?.let { i -> findNode(m, "n$i")?.let { n -> bodyNodes[b.id] = n; physics?.placed(b.id) } } } // physics moves these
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

  /** Each frame: the world content is placed once (at the origin, or where the saved reference picture puts it), physics steps, sound follows the camera. */
  private fun tick(session: Session, frame: Frame) {
    val view = sceneView ?: return
    if (!worldPlaced && files.any { it.anchor == "world" } && (restore?.reference == null)) placeWorld(view, session, Pose.IDENTITY)
    physics?.let { p ->
      val dt = if (lastNs == 0L) 0f else (frame.timestamp - lastNs) / 1e9f
      p.step(dt) { it in bodyNodes }
      for (f in p.falling) bodyNodes[f.body.id]?.position = Position(f.pos[0], f.pos[1], f.pos[2])
    }
    lastNs = frame.timestamp
    audio?.let { a ->
      val cam = frame.camera.pose
      val at = HashMap<String, FloatArray>()
      at["world"] = worldMatrix
      placed?.anchor?.pose?.let { at["plane"] = matrix(it) }
      for ((name, im) in seenImages) if (im.trackingState == TrackingState.TRACKING) at["image:$name"] = matrix(im.centerPose)
      a.update(floatArrayOf(cam.tx(), cam.ty(), cam.tz()), cam.xAxis, at)
    }
  }

  private fun matrix(p: Pose) = FloatArray(16).also { p.toMatrix(it, 0) }

  /** The "world" file at `pose` (the session's origin, or the restored one). */
  private fun placeWorld(view: ARSceneView, session: Session, pose: Pose) {
    val content = model(view, "world") ?: return
    worldPlaced = true
    worldMatrix = matrix(pose)
    worldPose = pose
    view.addChildNode(AnchorNode(view.engine, session.createAnchor(pose)).also { it.addChildNode(content) })
    status("placed")
  }

  /**
   * Saves the room's frame under the scene's persist key: where the world's content is relative to a picture being tracked now (none: the origin as it is). false: no key, or a frame
   * tied to a picture is there and this session has nothing as good: that picture isn't found yet, or none is in sight.
   */
  fun saveWorld(): Boolean {
    val p = spec.persist ?: return false
    val ref = seenImages.values.firstOrNull { it.trackingState == TrackingState.TRACKING }
    if (restore?.reference != null && (!worldPlaced || ref == null)) return false
    val o = ref?.centerPose?.inverse()?.compose(worldPose)
    store.save(ArWorldFrame(ref?.name, if (o == null) ArWorldFrame.ORIGIN else floatArrayOf(o.tx(), o.ty(), o.tz(), o.qx(), o.qy(), o.qz(), o.qw())), p.key, p.scope)
    return true
  }

  private fun seen(found: Collection<AugmentedImage>) {
    val view = sceneView ?: return
    for (im in found) {
      if (im.trackingState == TrackingState.TRACKING) {
        seenImages[im.name] = im
        val r = restore
        if (!worldPlaced && r != null && r.reference == im.name && files.any { it.anchor == "world" }) {
          val o = r.offset
          view.session?.let { placeWorld(view, it, im.centerPose.compose(Pose(floatArrayOf(o[0], o[1], o[2]), floatArrayOf(o[3], o[4], o[5], o[6])))) }
        }
      }
      if (im.trackingState != TrackingState.TRACKING || !tracked.add(im.name)) continue
      val content = model(view, "image:${im.name}") ?: continue
      view.addChildNode(AugmentedImageNode(view.engine, im).also { it.addChildNode(content) })
      status("placed")
    }
  }

  fun stop() {
    sceneView?.let { removeView(it); it.destroy() }
    audio?.stop(); audio = null; physics = null; bodyNodes.clear(); seenImages.clear(); worldPlaced = false; worldMatrix = ArAudioMix.IDENTITY; lastNs = 0L
    sceneView = null; placed = null; tracked.clear(); sawPlane = false
  }

  companion object {
    /** The view the module's saveWorld() acts on. */
    var active: WeakReference<UtopiaArView>? = null
  }
}
