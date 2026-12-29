package expo.modules.utopiamodes

import android.app.NotificationManager
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat
import androidx.core.os.bundleOf
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

/**
 * The phone's own modes for Utopia's modes and workflows (packages/device/osModes.ts; docs/guide/modes.md): Do Not Disturb's interruption
 * filter (any app may read it; Samsung's Modes and Android's Modes that silence the phone show here, though not by name) and the
 * connected Bluetooth devices' names. "change" fires while Utopia runs: the system sends these broadcasts only to receivers registered
 * at runtime, so a closed Utopia catches up in its background run.
 */
class UtopiaModesModule : Module() {
  private var receiver: BroadcastReceiver? = null

  override fun definition() = ModuleDefinition {
    Name("UtopiaModes")
    Events("change")
    OnStartObserving {
      val ctx = appContext.reactContext ?: return@OnStartObserving
      val r = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) = sendEvent("change", bundleOf("what" to i.action)) }
      val f = IntentFilter().apply {
        addAction(NotificationManager.ACTION_INTERRUPTION_FILTER_CHANGED)
        addAction(BluetoothDevice.ACTION_ACL_CONNECTED)
        addAction(BluetoothDevice.ACTION_ACL_DISCONNECTED)
      }
      ContextCompat.registerReceiver(ctx, r, f, ContextCompat.RECEIVER_EXPORTED) // system broadcasts
      receiver = r
    }
    OnStopObserving { quiet() }
    OnDestroy { quiet() } // a reload stops no listening first

    AsyncFunction("state") Coroutine { ->
      val ctx = appContext.reactContext ?: return@Coroutine mapOf("focus" to "", "bluetooth" to emptyList<String>())
      val nm = ctx.getSystemService(NotificationManager::class.java)
      val focus = when (nm.currentInterruptionFilter) {
        NotificationManager.INTERRUPTION_FILTER_PRIORITY -> "priority"
        NotificationManager.INTERRUPTION_FILTER_ALARMS -> "alarms"
        NotificationManager.INTERRUPTION_FILTER_NONE -> "none"
        NotificationManager.INTERRUPTION_FILTER_ALL -> "off"
        else -> ""
      }
      mapOf("focus" to focus, "bluetooth" to bluetooth(ctx))
    }
  }

  private fun quiet() { receiver?.let { r -> runCatching { appContext.reactContext?.unregisterReceiver(r) } }; receiver = null }

  /** Names of the devices connected for calls, audio or LE audio; none without Bluetooth or its permission. */
  private suspend fun bluetooth(ctx: Context): List<String> {
    val adapter = ctx.getSystemService(BluetoothManager::class.java)?.adapter ?: return emptyList()
    val names = mutableSetOf<String>()
    for (p in listOf(BluetoothProfile.HEADSET, BluetoothProfile.A2DP, BluetoothProfile.LE_AUDIO)) {
      withTimeoutOrNull(1500) {
        suspendCancellableCoroutine { c ->
          val asked = runCatching {
            adapter.getProfileProxy(ctx, object : BluetoothProfile.ServiceListener {
              override fun onServiceConnected(profile: Int, proxy: BluetoothProfile) {
                runCatching { proxy.connectedDevices.forEach { d -> d.name?.let(names::add) } }
                adapter.closeProfileProxy(profile, proxy)
                if (c.isActive) c.resume(Unit)
              }
              override fun onServiceDisconnected(profile: Int) {}
            }, p)
          }.getOrDefault(false)
          if (!asked && c.isActive) c.resume(Unit)
        }
      }
    }
    return names.toList()
  }
}
