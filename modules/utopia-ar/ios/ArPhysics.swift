import RealityKit

/// The scene's physics hints on RealityKit's own engine: a body per hinted node (found by its name n<i> in the file), gravity and collisions from the OS, nothing added.
enum ArPhysics {
  static func mode(_ body: String) -> PhysicsBodyMode { body == "dynamic" ? .dynamic : body == "kinematic" ? .kinematic : .static }

  /// The node named n<i> under `root`, i being the index of `id` in the file's ids.
  static func node(_ id: String, ids: [String], in root: Entity) -> Entity? {
    guard let i = ids.firstIndex(of: id) else { return nil }
    return root.findEntity(named: "n\(i)")
  }

  /// Gives each body's node a collision shape and a physics body. Returns the ids it set up. A node without a mesh (a group) gets a box or sphere of the scene's size.
  @discardableResult static func apply(_ bodies: [SceneBody], ids: [String], to root: Entity) -> [String] {
    var done: [String] = []
    for b in bodies {
      guard let e = node(b.id, ids: ids, in: root) else { continue }
      let size = SIMD3<Float>(b.size[safe: 0], b.size[safe: 1], b.size[safe: 2])
      let shape = b.shape == "sphere" ? ShapeResource.generateSphere(radius: max(size.x, 0.001) / 2) : ShapeResource.generateBox(size: [max(size.x, 0.001), max(size.y, 0.001), max(size.z, 0.001)])
      e.components.set(CollisionComponent(shapes: [shape]))
      let material = PhysicsMaterialResource.generate(staticFriction: b.friction, dynamicFriction: b.friction, restitution: b.restitution)
      let mass = max(b.mass, 0.001)
      e.components.set(PhysicsBodyComponent(massProperties: .init(shape: shape, mass: mass), material: material, mode: mode(b.body)))
      done.append(b.id)
    }
    return done
  }

  /// The scene's own gravity, for what is under `root` (its floor too). Only another than the Earth's gets a simulation of its own: a LiDAR room's mesh is in the view's. Before iOS 18 there is only the Earth's.
  static func gravity(_ g: SIMD3<Float>?, on root: Entity) {
    guard let g, abs(g.y + 9.81) > 0.01 || g.x != 0 || g.z != 0, #available(iOS 18.0, *) else { return }
    var s = PhysicsSimulationComponent()
    s.gravity = g
    root.components.set(s)
  }

  /// An invisible floor at the anchor's level, so a dropped ball lands where the person tapped (a LiDAR room mesh collides too: `sceneUnderstanding.options.physics`).
  static func floor() -> Entity {
    let e = Entity()
    e.name = "utopia-floor"
    let shape = ShapeResource.generateBox(size: [20, 0.02, 20]).offsetBy(translation: [0, -0.01, 0])
    e.components.set(CollisionComponent(shapes: [shape]))
    e.components.set(PhysicsBodyComponent(massProperties: .default, material: .default, mode: .static))
    return e
  }
}
