import ARKit

/// Where the room's map is kept between sessions: an ARWorldMap archive per scene `persist` key, under Application Support/utopia-ar/<scope>/. Pins and every other entity of the scene
/// are stored in the scene itself (relative to its world anchor); restoring the map puts the session's origin back where it was, so they reappear where they were left.
/// A map only restores on the device that made it, so scope "workspace" names the folder, not a sync (the scene file is what syncs).
enum ArWorldStore {
  static var root: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("utopia-ar", isDirectory: true)

  /// A key is a file name: letters, digits, dot, dash and underscore only, never a path.
  static func clean(_ s: String) -> String {
    let k = String(s.map { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" ? $0 : "_" }.prefix(80))
    return k.isEmpty ? "_" : k
  }
  static func url(key: String, scope: String) -> URL {
    root.appendingPathComponent(scope == "workspace" ? "workspace" : "device", isDirectory: true).appendingPathComponent(clean(key) + ".worldmap")
  }

  static func archive(_ map: ARWorldMap) throws -> Data { try NSKeyedArchiver.archivedData(withRootObject: map, requiringSecureCoding: true) }
  static func unarchive(_ data: Data) -> ARWorldMap? { try? NSKeyedUnarchiver.unarchivedObject(ofClass: ARWorldMap.self, from: data) }

  static func saveData(_ data: Data, key: String, scope: String) throws {
    let u = url(key: key, scope: scope)
    try FileManager.default.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
    try data.write(to: u, options: .atomic)
  }
  static func loadData(key: String, scope: String) -> Data? { try? Data(contentsOf: url(key: key, scope: scope)) }
  static func save(_ map: ARWorldMap, key: String, scope: String) throws { try saveData(archive(map), key: key, scope: scope) }
  static func load(key: String, scope: String) -> ARWorldMap? { loadData(key: key, scope: scope).flatMap(unarchive) }
  static func exists(key: String, scope: String) -> Bool { FileManager.default.fileExists(atPath: url(key: key, scope: scope).path) }
  /// Every room's map; how many are still there.
  static func wipe() -> Int { try? FileManager.default.removeItem(at: root); return FileManager.default.fileExists(atPath: root.path) ? 1 : 0 }
  static func remove(key: String, scope: String) { try? FileManager.default.removeItem(at: url(key: key, scope: scope)) }
}
