// Android XR (Samsung Galaxy XR; ADR 0056): a Scene3D or ARScene as a glTF model in the room, from the glb the one 3D engine writes (`engine.arFiles("glb")`, packages/native/sceneExport.ts).
// Jetpack XR SceneCore 1.0 (androidx.xr.scenecore, Apache-2.0). Compiled only in the headset build (UTOPIA_HEADSET=1, see build.gradle): SceneCore needs Android 14 (API 34).
package expo.modules.utopiaar

import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import androidx.xr.runtime.Session
import androidx.xr.runtime.SessionCreateSuccess
import androidx.xr.runtime.math.Pose
import androidx.xr.runtime.math.Vector3
import androidx.xr.scenecore.GltfModel
import androidx.xr.scenecore.GltfModelEntity
import androidx.xr.scenecore.scene
import java.io.File
import kotlinx.coroutines.launch

object UtopiaXrScene {
  const val SPATIAL_FEATURE = "android.software.xr.api.spatial"
  private var session: Session? = null
  private var entity: GltfModelEntity? = null

  /** True on a device with the XR system (Galaxy XR): the phone and tablet builds answer false and keep Scene Viewer or the in-app view. */
  fun supported(activity: ComponentActivity) = activity.packageManager.hasSystemFeature(SPATIAL_FEATURE)

  /** Opens full space (the room stays visible; other apps hide) and puts the scene `metres` in front of the person, at eye height. `onError` gets a plain sentence. */
  fun show(activity: ComponentActivity, glb: File, metres: Float = 1.5f, onError: (String) -> Unit = {}) {
    if (!supported(activity)) return onError("This device has no Android XR")
    activity.lifecycleScope.launch {
      val made = session ?: (Session.create(activity, activity.lifecycleScope.coroutineContext, activity) as? SessionCreateSuccess)?.session
      if (made == null) return@launch onError("Couldn't start Android XR here")
      session = made
      try {
        made.scene.requestFullSpaceMode()
        val model = GltfModel.create(made, Uri.fromFile(glb))
        entity?.dispose()
        entity = GltfModelEntity.create(made, model, Pose(Vector3(0f, 1.2f, -metres)))
      } catch (e: Exception) { onError("Couldn't show this scene in your room") }
    }
  }

  /** Back to the window (home space). */
  fun clear() { entity?.dispose(); entity = null; session?.scene?.requestHomeSpaceMode() }
}
