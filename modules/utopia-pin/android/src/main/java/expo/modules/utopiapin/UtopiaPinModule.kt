package expo.modules.utopiapin

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Android screen pinning: keeps the phone in Utopia until it is unpinned (lock-to-app mode). */
class UtopiaPinModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("UtopiaPin")

    Function("start") {
      val activity = appContext.currentActivity ?: return@Function false
      activity.runOnUiThread { runCatching { activity.startLockTask() } }
      true
    }

    Function("stop") {
      val activity = appContext.currentActivity ?: return@Function false
      activity.runOnUiThread { runCatching { activity.stopLockTask() } }
      true
    }
  }
}
