// Apple Vision Pro (ADR 0056): a Scene3D or ARScene as RealityKit content, in the person's room (a mixed ImmersiveSpace) or in a window-sized volume.
// The file is the USDZ the one 3D engine writes (`engine.arFiles("usdz")`, packages/native/sceneExport.ts), nodes named `n<i>`, in metres; the app target that links this
// (a visionOS target, not the iPad build, which cannot show a RealityKit space) hands it `model.show(url:ids:)` and gets taps back through `onTap`.
import RealityKit
import SwiftUI

@MainActor @Observable public final class UtopiaImmersiveModel {
  public static let shared = UtopiaImmersiveModel()
  public private(set) var url: URL?
  public private(set) var ids: [String] = []
  /// Called with the id of the node a person pinched (`ids[i]` is the id of the node named `n<i>`).
  public var onTap: ((String) -> Void)?
  public func show(url: URL, ids: [String]) { self.url = url; self.ids = ids }
  public func clear() { url = nil; ids = [] }
  func node(named name: String) -> String? { name.hasPrefix("n") ? Int(name.dropFirst()).flatMap { ids.indices.contains($0) ? ids[$0] : nil } : nil }
}

/// The scene's entities, with collision so a look-and-pinch lands on a node; a pinch on `n<i>` or any of its children reports `ids[i]`.
public struct UtopiaSceneView: View {
  let model = UtopiaImmersiveModel.shared
  let origin: SIMD3<Float>
  public init(origin: SIMD3<Float> = [0, 1.2, -1.5]) { self.origin = origin }
  public var body: some View {
    RealityView { content in
      guard let url = model.url, let root = try? await Entity(contentsOf: url) else { return }
      root.position = origin
      root.generateCollisionShapes(recursive: true)
      root.components.set(InputTargetComponent())
      content.add(root)
    }
    .gesture(SpatialTapGesture().targetedToAnyEntity().onEnded { tap in
      var e: Entity? = tap.entity
      while let cur = e { if let id = model.node(named: cur.name) { model.onTap?(id); return }; e = cur.parent }
    })
  }
}

/// `ImmersiveSpace(id: UtopiaImmersive.spaceId)` in the app's `body`: mixed (the room stays) or full (the scene is all there is). Open it with `openImmersiveSpace`.
@MainActor public enum UtopiaImmersive {
  public static let spaceId = "utopia-immersive", volumeId = "utopia-volume"
  @SceneBuilder public static var scenes: some SwiftUI.Scene {
    ImmersiveSpace(id: spaceId) { UtopiaSceneView() }.immersionStyle(selection: .constant(.mixed), in: .mixed, .full)
    WindowGroup(id: volumeId) { UtopiaSceneView(origin: [0, 0, 0]) }.windowStyle(.volumetric).defaultSize(width: 0.8, height: 0.8, depth: 0.8, in: .meters)
  }
}
