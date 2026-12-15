package expo.modules.utopiaar

import com.google.ar.core.ArCoreApk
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

/** The native AR view (packages/native/arNative.ts): `files` (a glb per anchor), `images` to track, `planes`, `gestures`; events `onTap` (a node's id) and `onStatus`. */
class UtopiaArModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("UtopiaAr")
    // "ready", "install" (ARCore can be installed from the Play Store; the view asks) or "no"
    AsyncFunction("support") {
      val context = appContext.reactContext ?: return@AsyncFunction "no"
      when (ArCoreApk.getInstance().checkAvailability(context)) {
        ArCoreApk.Availability.SUPPORTED_INSTALLED -> "ready"
        ArCoreApk.Availability.SUPPORTED_APK_TOO_OLD, ArCoreApk.Availability.SUPPORTED_NOT_INSTALLED -> "install"
        else -> "no"
      }
    }
    View(UtopiaArView::class) {
      Events("onTap", "onStatus")
      Prop("files") { view: UtopiaArView, v: List<ArFile> -> view.files = v }
      Prop("images") { view: UtopiaArView, v: List<ArImage> -> view.images = v }
      Prop("planes") { view: UtopiaArView, v: String -> view.planes = v }
      Prop("gestures") { view: UtopiaArView, v: Boolean -> view.gestures = v }
      OnViewDidUpdateProps { view: UtopiaArView -> view.restart() }
      OnViewDestroys { view: UtopiaArView -> view.stop() }
    }
  }
}
