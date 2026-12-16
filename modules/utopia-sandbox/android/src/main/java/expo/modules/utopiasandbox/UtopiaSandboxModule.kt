package expo.modules.utopiasandbox

import com.facebook.react.bridge.ReactContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Installs globalThis.__utopiaSandbox (cpp/UtopiaSandbox.cpp) on the JS runtime. The pointer is the React context's JavaScriptContextHolder (what expo-modules-core itself installs on; there is no appContext.jsRuntimePointer in Expo 58). */
class UtopiaSandboxModule : Module() {
  private external fun nativeInstall(runtime: Long)
  override fun definition() = ModuleDefinition {
    Name("UtopiaSandbox")
    OnCreate {
      System.loadLibrary("utopiasandbox")
      (appContext.reactContext as? ReactContext)?.javaScriptContextHolder?.get()?.let { ptr: Long -> if (ptr != 0L) nativeInstall(ptr) }
    }
    Function("available") { true }
  }
}
