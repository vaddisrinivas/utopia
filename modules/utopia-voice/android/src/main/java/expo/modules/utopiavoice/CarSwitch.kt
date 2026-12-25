package expo.modules.utopiavoice

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper

/**
 * Settings' "Use in cars" (ADR 0035): the manifest ships both car services disabled, so no car can see or start Utopia until the person asks.
 * The component's own state is the setting. Switching off also lets go of whatever a connected car holds now.
 */
object CarSwitch {
  fun on(ctx: Context) = ctx.packageManager.getComponentEnabledSetting(ComponentName(ctx, UtopiaMedia::class.java)) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED

  fun set(ctx: Context, on: Boolean) {
    val state = if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
    for (part in listOf(UtopiaCar::class.java, UtopiaMedia::class.java))
      ctx.packageManager.setComponentEnabledSetting(ComponentName(ctx, part), state, PackageManager.DONT_KILL_APP)
    if (!on) Handler(Looper.getMainLooper()).post {
      UtopiaMedia.release()
      UtopiaCar.release()
      CarMessages.clear(ctx)
    }
  }
}
