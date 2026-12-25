import Foundation

/// Which workspaces' groups this phone has asked (packages/native/asked.ts, ADR 0172): one empty file each, in a folder that is in no backup and that iOS never empties.
enum Asked {
  private static var folder: URL { FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("utopia-asked", isDirectory: true) }
  private static func mark(_ ws: String) -> URL { folder.appendingPathComponent("ws-\(ws)") }

  static func has(_ ws: String) -> Bool { FileManager.default.fileExists(atPath: mark(ws).path) }

  /// The folder is out of every backup, and read back as such, before a mark goes in: there is no moment with a mark that a backup would take.
  static func add(_ ws: String) throws {
    var dir = folder, out = URLResourceValues()
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    out.isExcludedFromBackup = true
    try dir.setResourceValues(out)
    dir.removeAllCachedResourceValues()
    guard try dir.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true else { throw CocoaError(.fileWriteUnknown) }
    try Data().write(to: mark(ws))
  }

  /// All of them go; how many are left.
  static func wipe() -> Int {
    try? FileManager.default.removeItem(at: folder)
    return FileManager.default.fileExists(atPath: folder.path) ? 1 : 0
  }
}
