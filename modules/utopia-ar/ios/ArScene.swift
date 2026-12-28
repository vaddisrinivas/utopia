import Foundation

/// What the native view reads from a scene (packages/scene/native.ts `arScene`, passed as the view's `scene` JSON string): sound sources, physics bodies, what to persist.
/// Positions are metres relative to `anchor`: "image:<id>" (the tracked picture), "plane" (where the person tapped), "world" or nil (the session's origin).
struct SceneAudio: Codable, Equatable {
  var id: String
  var anchor: String?
  var uri: String
  var position: [Float]
  var spatial: Bool
  var loop: Bool
  var volume: Float
  var refDistance: Float
  var maxDistance: Float
  var rolloff: Float
}
struct SceneBody: Codable, Equatable {
  var id: String
  var anchor: String?
  var body: String
  var shape: String
  var mass: Float
  var restitution: Float
  var friction: Float
  var position: [Float]
  var size: [Float]
}
struct ScenePersist: Codable, Equatable {
  var key: String
  var scope: String
}
struct ArScene: Codable, Equatable {
  var audio: [SceneAudio] = []
  var bodies: [SceneBody] = []
  var persist: ScenePersist?
  /// m/s2; nil: the Earth's.
  var gravity: SIMD3<Float>?

  init() {}
  init(from d: Decoder) throws { // each part is optional: {} is a scene with nothing native to do
    let c = try d.container(keyedBy: Keys.self)
    audio = try c.decodeIfPresent([SceneAudio].self, forKey: .audio) ?? []
    bodies = try c.decodeIfPresent([SceneBody].self, forKey: .bodies) ?? []
    persist = try c.decodeIfPresent(ScenePersist.self, forKey: .persist)
    gravity = try c.decodeIfPresent(SIMD3<Float>.self, forKey: .gravity)
  }
  enum Keys: String, CodingKey { case audio, bodies, persist, gravity }

  static let empty = ArScene()
  /// nil when `json` isn't a scene string (the view then plays and simulates nothing).
  static func decode(_ json: String) -> ArScene? { json.data(using: .utf8).flatMap { try? JSONDecoder().decode(ArScene.self, from: $0) } }
  /// Counts, for a check that both sides read the same scene.
  var summary: String {
    var o: [String: Any] = ["audio": audio.count, "bodies": bodies.count]
    if let p = persist { o["persist"] = ["key": p.key, "scope": p.scope] }
    return (try? JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
  }
}
