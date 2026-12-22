import ExpoModulesCore

/// Installs globalThis.__utopiaSandbox (cpp/UtopiaSandbox.cpp) when the JS runtime is up. The API lives on that global, not on
/// this module: packages/runtime/wasm/native.ts talks to it directly (JSI, synchronous). TODO(native lane): confirm the runtime pointer accessor for the pinned expo-modules-core.
public class UtopiaSandboxModule: Module {
  public func definition() -> ModuleDefinition {
    Name("UtopiaSandbox")
    OnCreate {
      guard let rt = try? appContext?.runtime else { return }
      rt.withUnsafePointee { UtopiaSandboxInstall.install(into: $0) }
    }
    Function("available") { () -> Bool in true }
  }
}
