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
  /// `JSON.stringify(arScene(doc))`: sounds, physics bodies, persist (ArScene.swift).
  var scene = ""
  private var spec = ArScene.empty
  private let audio = ArSpatialAudio()
  private var imageAnchors: [String: ARImageAnchor] = [:]
  private var audioLive = false
  /// The view the module's saveWorld() acts on.
  static weak var active: UtopiaArView?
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
    UtopiaArView.active = self
    arView.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped(_:))))
    NotificationCenter.default.addObserver(self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(returned), name: UIApplication.didBecomeActiveNotification, object: nil)
  }

  @objc private func left() { audio.pause() }
  @objc private func returned() { audio.resume() }

  deinit { arView.session.pause(); audio.stop() }

  private var alignment: ARRaycastQuery.TargetAlignment { planes == "vertical" ? .vertical : planes == "both" ? .any : .horizontal }

  /// Starts (or restarts, when the files changed) the session.
  func restart() {
    let id = files.map { $0.path }.joined(separator: "|") + images.map { $0.id }.joined(separator: ",") + planes + scene
    guard !files.isEmpty, id != started else { return }
    started = id
    spec = ArScene.decode(scene) ?? .empty
    guard ARWorldTrackingConfiguration.isSupported else { return status("error", "This device can't do AR") }
    let config = ARWorldTrackingConfiguration()
    config.planeDetection = planes == "vertical" ? [.vertical] : planes == "both" ? [.horizontal, .vertical] : [.horizontal]
    config.environmentTexturing = .automatic
    if ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) { // LiDAR: the room hides what is behind it
      config.sceneReconstruction = .mesh
      arView.environment.sceneUnderstanding.options.insert(.occlusion)
      if !spec.bodies.isEmpty { arView.environment.sceneUnderstanding.options.insert(.physics) } // the room's mesh collides with what falls
    }
    var restoring = false
    if let p = spec.persist, let map = ArWorldStore.load(key: p.key, scope: p.scope) { config.initialWorldMap = map; restoring = true } // the room as it was left: pins reappear in place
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
    imageAnchors.removeAll()
    arView.session.run(config, options: [.resetTracking, .removeExistingAnchors])
    if files.contains(where: { $0.anchor == "world" }) { // things at the session's origin (pins): the restored map puts the origin back
      let origin = AnchorEntity(world: .zero)
      arView.scene.addAnchor(origin)
      load("world", into: origin)
    }
    startAudio()
    status(refs.isEmpty ? "scanning" : "tracking", restoring ? "relocalizing" : nil)
  }

  private func startAudio() {
    audio.stop()
    audioLive = !spec.audio.isEmpty && audio.load(spec.audio) > 0 && audio.start()
  }

  /// Saves the room (ARWorldMap) under the scene's persist key; `done(false)` when there is no key or the session hasn't mapped enough yet.
  func saveWorld(_ done: @escaping (Bool) -> Void) {
    // tracking is only normal once a saved room is recognised, so its good map is never replaced by a strange one. How much is mapped doesn't matter: a small room stays "limited"
    guard let p = spec.persist, let frame = arView.session.currentFrame, case .normal = frame.camera.trackingState, frame.worldMappingStatus != .notAvailable else { return done(false) }
    arView.session.getCurrentWorldMap { map, _ in
      guard let map = map else { return done(false) }
      done((try? ArWorldStore.save(map, key: p.key, scope: p.scope)) != nil)
    }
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
      if !self.spec.bodies.isEmpty {
        ArPhysics.gravity(self.spec.gravity, on: parent)
        let set = ArPhysics.apply(self.spec.bodies, ids: ids, to: holder)
        if set.contains(where: { id in self.spec.bodies.first { $0.id == id }?.body == "dynamic" }) { parent.addChild(ArPhysics.floor()) } // something falls: it lands on the anchor's level
      }
      if self.gestures, anchor == "plane" { self.arView.installGestures([.translation, .rotation, .scale], for: holder) }
      then?()
    })
    loads.append(c)
  }

  /// Tap: a node of what is placed reports its id; a surface places (or moves) the "plane" file there.
  @objc private func tapped(_ g: UITapGestureRecognizer) {
    let point = g.location(in: arView)
    if let id = arView.hitTest(point, query: .all, mask: .all).lazy.compactMap({ self.nodeId($0.entity) }).first { return onTap(["id": id]) } // the whole model's box is hit before its parts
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
        imageAnchors[name] = image
        let anchor = AnchorEntity(anchor: image)
        arView.scene.addAnchor(anchor)
        load("image:\(name)", into: anchor)
        status("placed", nil)
      }
    }
  }
  func session(_ session: ARSession, didUpdate frame: ARFrame) {
    guard audioLive else { return }
    var at: [String: simd_float4x4] = ["world": matrix_identity_float4x4]
    if let p = placed { at["plane"] = p.transformMatrix(relativeTo: nil) }
    for (name, a) in imageAnchors { at["image:\(name)"] = a.transform }
    audio.update(listener: frame.camera.transform, anchors: at)
  }
  func session(_ session: ARSession, didFailWithError error: Error) { status("error", error.localizedDescription) }
}

struct IdsComponent: Component { var ids: [String] }
