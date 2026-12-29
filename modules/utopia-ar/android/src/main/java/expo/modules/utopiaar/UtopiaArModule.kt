package expo.modules.utopiaar

import com.google.ar.core.ArCoreApk
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class ArFile : Record {
  @Field val anchor: String = "plane"
  @Field val path: String = ""
  @Field val ids: List<String> = emptyList()
}

class ArImage : Record {
  @Field val id: String = ""
  @Field val path: String = ""
  @Field val width: Float = 0.1f
}

/** The native AR view (src/parts/ar/view.ts): `files` (a glb per anchor), `images` to track, `planes`, `gestures`; events `onTap` (a node's id) and `onStatus`. */
class UtopiaArModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("UtopiaAr")
    // "ready", "install" (ARCore can be installed from the Play Store; the view asks) or "no"
    AsyncFunction("support") {
      val context = appContext.reactContext ?: return@AsyncFunction "no"
      var found = ArCoreApk.getInstance().checkAvailability(context)
      for (i in 0 until 15) { if (!found.isTransient) break; Thread.sleep(200); found = ArCoreApk.getInstance().checkAvailability(context) } // the first ask of a new install is still being looked up
      when (found) {
        ArCoreApk.Availability.SUPPORTED_INSTALLED -> "ready"
        ArCoreApk.Availability.SUPPORTED_APK_TOO_OLD, ArCoreApk.Availability.SUPPORTED_NOT_INSTALLED -> "install"
        else -> "no"
      }
    }
    // Non-camera paths, for a check without a session: what the native side makes of a scene string, its audio graph, and whether the room-frame folder works.
    AsyncFunction("inspect") { scene: String -> (ArScene.parse(scene) ?: ArScene.EMPTY).summary() }
    AsyncFunction("audioGraph") { scene: String ->
      val g = ArSpatialAudio(appContext.reactContext ?: return@AsyncFunction "{}")
      g.load((ArScene.parse(scene) ?: ArScene.EMPTY).audio)
      g.summary().also { g.stop() }
    }
    AsyncFunction("storeProbe") { key: String, scope: String ->
      val context = appContext.reactContext ?: return@AsyncFunction "no context"
      val store = ArWorldStore(java.io.File(context.filesDir, "utopia-ar"))
      val frame = ArWorldFrame("probe", floatArrayOf(1f, 2f, 3f, 0f, 0f, 0f, 1f))
      store.save(frame, key, scope)
      val back = store.load(key, scope)
      store.remove(key, scope)
      if (back != null && back.reference == frame.reference && back.offset.contentEquals(frame.offset)) "ok" else "read back differs"
    }
    // Erasing (packages/native/erase.ts): every room's frame; how many are still there
    AsyncFunction("wipe") {
      val dir = java.io.File((appContext.reactContext ?: throw IllegalStateException("Utopia is not running")).filesDir, "utopia-ar")
      dir.deleteRecursively()
      if (dir.exists()) 1 else 0
    }
    AsyncFunction("saveWorld") { UtopiaArView.active?.get()?.saveWorld() ?: false }.runOnQueue(Queues.MAIN) // the view changes what it reads there, frame by frame
    View(UtopiaArView::class) {
      Events("onTap", "onStatus")
      Prop("files") { view: UtopiaArView, v: List<ArFile> -> view.files = v }
      Prop("images") { view: UtopiaArView, v: List<ArImage> -> view.images = v }
      Prop("planes") { view: UtopiaArView, v: String -> view.planes = v }
      Prop("gestures") { view: UtopiaArView, v: Boolean -> view.gestures = v }
      Prop("scene") { view: UtopiaArView, v: String -> view.scene = v }
      OnViewDidUpdateProps { view: UtopiaArView -> view.restart() }
      OnViewDestroys { view: UtopiaArView -> view.stop() }
    }
  }
}
