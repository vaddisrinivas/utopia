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

/// The native AR view (packages/native/arNative.ts): `files` (a USDZ per anchor), `images` to track, `planes`, `gestures`; events `onTap` (a node's id) and `onStatus`.
public class UtopiaArModule: Module {
  public func definition() -> ModuleDefinition {
    Name("UtopiaAr")
    // The iPad build on Apple Vision Pro ("Designed for iPad") has no world-tracking camera for apps: "no", so the scene opens through WebXR or the visionOS viewer (ADR 0056).
    AsyncFunction("support") { () -> String in
      if #available(iOS 26.1, *), ProcessInfo.processInfo.isiOSAppOnVision { return "no" }
      return ARWorldTrackingConfiguration.isSupported ? "ready" : "no"
    }
    View(UtopiaArView.self) {
      Events("onTap", "onStatus")
      Prop("files") { (view: UtopiaArView, v: [ArFile]) in view.files = v }
      Prop("images") { (view: UtopiaArView, v: [ArImage]) in view.images = v }
      Prop("planes") { (view: UtopiaArView, v: String) in view.planes = v }
      Prop("gestures") { (view: UtopiaArView, v: Bool) in view.gestures = v }
      OnViewDidUpdateProps { (view: UtopiaArView) in view.restart() }
    }
  }
}
