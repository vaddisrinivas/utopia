import ARKit
import ExpoModulesCore

struct ArFile: Record {
  @Field var anchor: String = "plane"
  @Field var path: String = ""
  @Field var ids: [String] = []
}
struct ArImage: Record {
  @Field var id: String = ""
  @Field var path: String = ""
  @Field var width: Double = 0.1
}

/// The native AR view (src/parts/ar/view.ts): `files` (a USDZ per anchor: "plane", "world" or "image:<id>"), `images` to track, `planes`, `gestures`, `scene` (sounds, physics, persist); events `onTap` (a node's id) and `onStatus`.
public class UtopiaArModule: Module {
  public func definition() -> ModuleDefinition {
    Name("UtopiaAr")
    // The iPad build on Apple Vision Pro ("Designed for iPad") has no world-tracking camera for apps: "no", so the scene opens through WebXR or the visionOS viewer (ADR 0056).
    AsyncFunction("support") { () -> String in
      if #available(iOS 26.1, *), ProcessInfo.processInfo.isiOSAppOnVision { return "no" }
      return ARWorldTrackingConfiguration.isSupported ? "ready" : "no"
    }
    // Non-camera paths, for a check without a session: what the native side makes of a scene string, its audio graph, and whether the map folder works.
    AsyncFunction("inspect") { (scene: String) -> String in (ArScene.decode(scene) ?? .empty).summary }
    AsyncFunction("audioGraph") { (scene: String) -> String in
      let g = ArSpatialAudio()
      g.load((ArScene.decode(scene) ?? .empty).audio)
      return g.summary
    }
    AsyncFunction("storeProbe") { (key: String, scope: String) -> String in
      let bytes = Data("utopia-ar".utf8)
      do { try ArWorldStore.saveData(bytes, key: key, scope: scope) } catch { return "write failed: \(error.localizedDescription)" }
      defer { ArWorldStore.remove(key: key, scope: scope) }
      return ArWorldStore.loadData(key: key, scope: scope) == bytes ? "ok" : "read back differs"
    }
    // Erasing (packages/native/erase.ts)
    AsyncFunction("wipe") { () -> Int in ArWorldStore.wipe() }
    AsyncFunction("saveWorld") { (promise: Promise) in
      DispatchQueue.main.async {
        guard let view = UtopiaArView.active else { return promise.resolve(false) }
        view.saveWorld { promise.resolve($0) }
      }
    }
    View(UtopiaArView.self) {
      Events("onTap", "onStatus")
      Prop("files") { (view: UtopiaArView, v: [ArFile]) in view.files = v }
      Prop("images") { (view: UtopiaArView, v: [ArImage]) in view.images = v }
      Prop("planes") { (view: UtopiaArView, v: String) in view.planes = v }
      Prop("gestures") { (view: UtopiaArView, v: Bool) in view.gestures = v }
      Prop("scene") { (view: UtopiaArView, v: String) in view.scene = v }
      OnViewDidUpdateProps { (view: UtopiaArView) in view.restart() }
    }
  }
}
