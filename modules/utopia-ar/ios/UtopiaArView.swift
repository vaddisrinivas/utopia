import ARKit
import Combine
import ExpoModulesCore
import RealityKit

/// ARView with world tracking: finds surfaces (`planes`), puts each "plane" file where the person taps (real size, move/turn/scale with `gestures`),
/// puts each "image:<id>" file on its picture, hides things behind people and (on LiDAR) the room, and reports a tap on a node by its id.
class UtopiaArView: ExpoView, ARSessionDelegate {
  let onTap = EventDispatcher()
  let onStatus = EventDispatcher()
  var files: [ArFile] = []
  var images: [ArImage] = []
  var planes = "horizontal"
  var gestures = true
  private let arView = ARView(frame: .zero, cameraMode: .ar, automaticallyConfigureSession: false)
  private let coaching = ARCoachingOverlayView()
  private var placed: AnchorEntity?
  private var loads: [AnyCancellable] = []
  private var started = ""

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    IdsComponent.registerComponent()
    arView.frame = bounds
    arView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(arView)
    coaching.session = arView.session
    coaching.frame = bounds
    coaching.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    coaching.activatesAutomatically = true
    arView.addSubview(coaching)
    arView.session.delegate = self
    arView.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped(_:))))
  }

  deinit { arView.session.pause() }

  private var alignment: ARRaycastQuery.TargetAlignment { planes == "vertical" ? .vertical : planes == "both" ? .any : .horizontal }

  /// Starts (or restarts, when the files changed) the session.
  func restart() {
    let id = files.map { $0.path }.joined(separator: "|") + images.map { $0.id }.joined(separator: ",") + planes
    guard !files.isEmpty, id != started else { return }
    started = id
    guard ARWorldTrackingConfiguration.isSupported else { return status("error", "This device can't do AR") }
    let config = ARWorldTrackingConfiguration()
    config.planeDetection = planes == "vertical" ? [.vertical] : planes == "both" ? [.horizontal, .vertical] : [.horizontal]
    config.environmentTexturing = .automatic
    if ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) { // LiDAR: the room hides what is behind it
      config.sceneReconstruction = .mesh
      arView.environment.sceneUnderstanding.options.insert(.occlusion)
    }
    if ARWorldTrackingConfiguration.supportsFrameSemantics(.personSegmentationWithDepth) { config.frameSemantics.insert(.personSegmentationWithDepth) }
    let refs: [ARReferenceImage] = images.compactMap { im in
      guard let data = FileManager.default.contents(atPath: UtopiaArView.path(im.path)), let cg = UIImage(data: data)?.cgImage else { return nil }
      let ref = ARReferenceImage(cg, orientation: .up, physicalWidth: CGFloat(im.width))
      ref.name = im.id
      return ref
    }
    if !refs.isEmpty { config.detectionImages = Set(refs); config.maximumNumberOfTrackedImages = min(refs.count, 4) }
    coaching.goal = refs.isEmpty ? (planes == "vertical" ? .verticalPlane : planes == "both" ? .anyPlane : .horizontalPlane) : .tracking
    arView.scene.anchors.removeAll()
    placed = nil
    arView.session.run(config, options: [.resetTracking, .removeExistingAnchors])
    status(refs.isEmpty ? "scanning" : "tracking", nil)
  }

  static func path(_ p: String) -> String { p.hasPrefix("file://") ? (URL(string: p)?.path ?? p) : p }
  private func status(_ state: String, _ note: String?) { onStatus(["state": state, "note": note ?? ""]) }

  /// The file for an anchor, loaded fresh for each use (an entity can have one parent).
  private func load(_ anchor: String, into parent: Entity, then: (() -> Void)? = nil) {
    guard let file = files.first(where: { $0.anchor == anchor }) else { return }
    let ids = file.ids
    let c = Entity.loadAsync(contentsOf: URL(fileURLWithPath: UtopiaArView.path(file.path))).sink(receiveCompletion: { [weak self] done in
      if case .failure = done { self?.status("error", "Couldn't open this scene in AR") }
    }, receiveValue: { [weak self] entity in
      guard let self = self else { return }
      let holder = ModelEntity()
      holder.name = "holder"
      holder.addChild(entity)
      holder.generateCollisionShapes(recursive: true)
      let b = holder.visualBounds(relativeTo: holder)
      holder.components.set(CollisionComponent(shapes: [ShapeResource.generateBox(size: b.extents).offsetBy(translation: b.center)]))
      holder.components.set(IdsComponent(ids: ids))
      parent.addChild(holder)
      if self.gestures, anchor == "plane" { self.arView.installGestures([.translation, .rotation, .scale], for: holder) }
      then?()
    })
    loads.append(c)
  }

  /// Tap: a node of what is placed reports its id; a surface places (or moves) the "plane" file there.
  @objc private func tapped(_ g: UITapGestureRecognizer) {
    let point = g.location(in: arView)
    if let hit = arView.entity(at: point), let id = nodeId(hit) { return onTap(["id": id]) }
    guard files.contains(where: { $0.anchor == "plane" }) else { return }
    let result = arView.raycast(from: point, allowing: .existingPlaneGeometry, alignment: alignment).first ?? arView.raycast(from: point, allowing: .estimatedPlane, alignment: alignment).first
    guard let hit = result else { return status("scanning", nil) }
    placed?.removeFromParent()
    let anchor = AnchorEntity(raycastResult: hit)
    arView.scene.addAnchor(anchor)
    placed = anchor
    load("plane", into: anchor) { [weak self] in self?.status("placed", nil) }
  }

  /// A node's id: the nearest ancestor named n<i>, looked up in the file's ids.
  private func nodeId(_ entity: Entity) -> String? {
    var e: Entity? = entity
    while let cur = e {
      if let ids = cur.components[IdsComponent.self]?.ids {
        var n: Entity? = entity
        while let x = n, x !== cur {
          if x.name.hasPrefix("n"), let i = Int(x.name.dropFirst().prefix(while: { $0.isNumber })), i < ids.count { return ids[i] }
          n = x.parent
        }
        return nil
      }
      e = cur.parent
    }
    return nil
  }

  func session(_ session: ARSession, didAdd anchors: [ARAnchor]) {
    for a in anchors {
      if a is ARPlaneAnchor, placed == nil { status("ready", nil) }
      if let image = a as? ARImageAnchor, let name = image.referenceImage.name {
        let anchor = AnchorEntity(anchor: image)
        arView.scene.addAnchor(anchor)
        load("image:\(name)", into: anchor)
        status("placed", nil)
      }
    }
  }
  func session(_ session: ARSession, didFailWithError error: Error) { status("error", error.localizedDescription) }
}

struct IdsComponent: Component { var ids: [String] }
