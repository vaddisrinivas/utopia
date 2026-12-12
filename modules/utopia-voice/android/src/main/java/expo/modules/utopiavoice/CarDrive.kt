package expo.modules.utopiavoice

import android.app.Activity
import android.car.Car
import android.car.drivingstate.CarUxRestrictionsManager
import android.content.pm.PackageManager
import android.os.Build
import android.view.Display

/**
 * Whether the car says this screen may not be used right now (ADR 0035): `CarUxRestrictions.isRequiresDistractionOptimization`, read for the
 * display the activity is on, never worked out from gear or speed, since the car decides per screen (a passenger's can stay free). Only touched on
 * Android Automotive. The shell covers itself with a plain message while it is true (src/shell/car.tsx), on top of the system's own block.
 */
object CarDrive {
  fun isCar(a: Activity) = a.packageManager.hasSystemFeature(PackageManager.FEATURE_AUTOMOTIVE)
  fun passenger(a: Activity) = isCar(a) && Build.VERSION.SDK_INT >= 30 && a.display?.displayId != Display.DEFAULT_DISPLAY

  /** Calls `on` with the current state and every change; returns what stops it. A car that can't be reached counts as restricted. */
  fun watch(a: Activity, on: (Boolean) -> Unit): () -> Unit {
    val car = runCatching { Car.createCar(a) }.getOrNull()
    val ux = car?.getCarManager(Car.CAR_UX_RESTRICTION_SERVICE) as? CarUxRestrictionsManager
    if (ux == null) { on(true); return { car?.disconnect() } }
    on(ux.currentCarUxRestrictions.isRequiresDistractionOptimization)
    ux.registerListener { on(it.isRequiresDistractionOptimization) }
    return { runCatching { ux.unregisterListener() }; car.disconnect() }
  }
}
