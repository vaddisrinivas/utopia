// pickFolder → { name } from the system open panel (nil: cancelled); folderList / folderRead / folderWrite / folderRemove { name } → the files of
// that folder, the page's Store (packages/sync/macFolder.ts); folderForget. utopiaMac.call only. The page never sends a path: one file name, and
// every call opens the chosen folder again, checks it is the same one and never follows a link out of it (ADR 0170). checkFolder.swift tests it.
import AppKit
import Foundation

/// The chosen folder. A failure is Refused("folder:<code>"), which the page words in the person's language.
struct ChosenFolder: Sendable {
  let path: String
  /// The folder's file number (nil on a network disk, where it may change) and its disk's id: another folder at the same path isn't this one.
  let inode: UInt64?
  let volume: String?

  /// Files read or written whole, so one has a ceiling.
  static let limit = 512 << 20
  private static let dataless: UInt32 = 0x4000_0000 // SF_DATALESS: iCloud (or another provider) holds the content
  /// write(2), so checkFolder.swift can play a full disk.
  nonisolated(unsafe) static var put: (Int32, UnsafeRawPointer, Int) -> Int = { Darwin.write($0, $1, $2) }

  static func fail(_ code: String) -> Refused { Refused(why: "folder:\(code)") }

  init(path: String, inode: UInt64?, volume: String?) { (self.path, self.inode, self.volume) = (path, inode, volume) }

  /// What is kept of a folder the person just chose.
  init(chosen url: URL) throws {
    guard let real = realpath(url.path, nil) else { throw ChosenFolder.fail("gone") }
    defer { free(real) }
    let path = String(cString: real)
    var st = stat()
    guard lstat(path, &st) == 0, st.st_mode & S_IFMT == S_IFDIR else { throw ChosenFolder.fail("gone") }
    let v = try? URL(fileURLWithPath: path).resourceValues(forKeys: [.volumeUUIDStringKey, .volumeIsLocalKey])
    self.init(path: path, inode: v?.volumeIsLocal == false ? nil : UInt64(st.st_ino), volume: v?.volumeUUIDString)
  }

  var saved: [String: String] { ["path": path, "inode": inode.map(String.init) ?? "", "volume": volume ?? ""] }
  init?(saved s: [String: String]) {
    guard let p = s["path"], p.hasPrefix("/") else { return nil }
    self.init(path: p, inode: s["inode"].flatMap(UInt64.init), volume: s["volume"].flatMap { $0.isEmpty ? nil : $0 })
  }

  /// The names Utopia itself makes (packages/sync: folder.ts, blobs.ts, device/backups.ts): the only ones written or removed.
  static func own(_ n: String) -> Bool {
    n.range(of: #"^(utopia(\.crdt)?\.json|[a-z0-9][a-z0-9-]*\.(utopia|data)\.json|utopia-backup-\d{4}-\d\d-\d\d(-\d{6})?\.json|f-[a-z0-9][a-z0-9-]*-[0-9a-f]{16}\.[a-z0-9]{1,5}|u-[0-9a-f]{32}\.bin)\z"#, options: .regularExpression) != nil
  }
  /// One file directly in the folder, not hidden: no separator, so no "..", no sub-folder and no path.
  static func plain(_ n: String) -> Bool { !n.isEmpty && n.utf8.count <= 255 && !n.hasPrefix(".") && !n.utf8.contains(0) && !n.utf8.contains(UInt8(ascii: "/")) }

  /// The folder, opened, if it is still the chosen one. Never makes it.
  private func open<T>(_ body: (Int32) throws -> T) throws -> T {
    let fd = Darwin.open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW)
    guard fd >= 0 else {
      if errno == EPERM || errno == EACCES { throw ChosenFolder.fail("denied") }
      let parts = path.split(separator: "/")
      var st = stat()
      if parts.count > 1, parts[0] == "Volumes", lstat("/Volumes/\(parts[1])", &st) != 0 { throw ChosenFolder.fail("disk") }
      throw ChosenFolder.fail("gone")
    }
    defer { close(fd) }
    var st = stat()
    guard fstat(fd, &st) == 0 else { throw ChosenFolder.fail("gone") }
    let now = (try? URL(fileURLWithPath: path).resourceValues(forKeys: [.volumeUUIDStringKey]))?.volumeUUIDString
    if let inode, inode != UInt64(st.st_ino) { throw ChosenFolder.fail("other") }
    if let volume, let now, volume != now { throw ChosenFolder.fail("other") }
    return try body(fd)
  }

  /// lstat of `n` in the folder; nil if there is nothing by that name. Throws for a file that is only in the cloud.
  private func look(_ dir: Int32, _ n: String) throws -> stat? {
    var st = stat()
    if fstatat(dir, n, &st, AT_SYMLINK_NOFOLLOW) == 0 {
      if st.st_flags & ChosenFolder.dataless != 0 { try cloud(n) }
      return st
    }
    guard errno == ENOENT else { throw ChosenFolder.fail(errno == EPERM || errno == EACCES ? "denied" : "io") }
    if fstatat(dir, ".\(n).icloud", &st, AT_SYMLINK_NOFOLLOW) == 0 { try cloud(n) } // the older iCloud placeholder
    return nil
  }
  private func cloud(_ n: String) throws -> Never {
    try? FileManager.default.startDownloadingUbiquitousItem(at: URL(fileURLWithPath: path).appendingPathComponent(n))
    throw ChosenFolder.fail("cloud")
  }

  /// The files directly in the folder. A link or a sub-folder under one of Utopia's names is listed, so reading it is refused rather than taken as missing.
  func list() throws -> [String] {
    try open { fd in
      let copy = openat(fd, ".", O_RDONLY | O_DIRECTORY)
      guard copy >= 0, let d = fdopendir(copy) else { if copy >= 0 { close(copy) }; throw ChosenFolder.fail("denied") }
      defer { closedir(d) }
      var names: Set<String> = []
      errno = 0
      while let e = readdir(d) {
        var n = withUnsafeBytes(of: e.pointee.d_name) { String(decoding: $0.prefix(Int(e.pointee.d_namlen)), as: UTF8.self) }
        let placeholder = n.hasPrefix(".") && n.hasSuffix(".icloud")
        if placeholder { n = String(n.dropFirst().dropLast(7)) }
        guard ChosenFolder.plain(n) else { continue }
        var st = stat()
        if ChosenFolder.own(n) || (!placeholder && fstatat(fd, n, &st, AT_SYMLINK_NOFOLLOW) == 0 && st.st_mode & S_IFMT == S_IFREG) { names.insert(n) }
        errno = 0
      }
      if errno != 0 { throw ChosenFolder.fail("io") } // half a list would look like deletions
      return names.sorted()
    }
  }

  /// The file's bytes; nil only if there is no file by that name.
  func read(_ n: String) throws -> Data? {
    guard ChosenFolder.plain(n) else { throw ChosenFolder.fail("name") }
    return try open { dir in
      guard let seen = try look(dir, n) else { return nil }
      guard seen.st_mode & S_IFMT == S_IFREG else { throw ChosenFolder.fail("link") }
      let fd = openat(dir, n, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
      guard fd >= 0 else { throw ChosenFolder.fail(errno == ELOOP ? "link" : errno == EPERM || errno == EACCES ? "denied" : "io") }
      let h = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
      var st = stat()
      guard fstat(fd, &st) == 0, st.st_mode & S_IFMT == S_IFREG else { throw ChosenFolder.fail("link") }
      guard st.st_size <= ChosenFolder.limit else { throw ChosenFolder.fail("big") }
      do { return try h.readToEnd() ?? Data() } catch { throw ChosenFolder.fail("io") }
    }
  }

  private static func writeFail(_ e: Int32) -> Refused { fail(e == ENOSPC || e == EDQUOT ? "full" : e == EACCES || e == EPERM || e == EROFS ? "readonly" : "io") }

  /// A new hidden file, then renamed over the old one: a reader never sees half, and a failure keeps the old file.
  func write(_ n: String, _ data: Data) throws {
    guard ChosenFolder.plain(n), ChosenFolder.own(n) else { throw ChosenFolder.fail("name") }
    guard data.count <= ChosenFolder.limit else { throw ChosenFolder.fail("big") }
    try open { dir in
      if let st = try look(dir, n) {
        guard st.st_mode & S_IFMT == S_IFREG else { throw ChosenFolder.fail("link") }
        guard faccessat(dir, n, W_OK, 0) == 0 else { throw ChosenFolder.writeFail(errno) }
      }
      let tmp = ".utopia-tmp-\(UUID().uuidString)"
      let fd = openat(dir, tmp, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o666)
      guard fd >= 0 else { throw ChosenFolder.writeFail(errno) }
      var done = false
      defer { if !done { unlinkat(dir, tmp, 0) } }
      let failed: Int32 = data.withUnsafeBytes { b in
        var at = 0
        while at < b.count {
          let w = ChosenFolder.put(fd, b.baseAddress! + at, b.count - at)
          if w <= 0 { return errno }
          at += w
        }
        return fsync(fd) == 0 ? 0 : errno
      }
      let closed = close(fd) == 0 ? 0 : errno // a network disk may only say it is full here
      if failed != 0 || closed != 0 { throw ChosenFolder.writeFail(failed != 0 ? failed : closed) }
      guard renameat(dir, tmp, dir, n) == 0 else { throw ChosenFolder.writeFail(errno) }
      done = true
    }
  }

  func remove(_ n: String) throws {
    guard ChosenFolder.plain(n), ChosenFolder.own(n) else { throw ChosenFolder.fail("name") }
    try open { dir in
      guard let st = try look(dir, n) else { return }
      guard st.st_mode & S_IFMT == S_IFREG else { throw ChosenFolder.fail("link") }
      guard unlinkat(dir, n, 0) == 0 || errno == ENOENT else { throw ChosenFolder.writeFail(errno) }
    }
  }

  private static let key = "utopia.folder"
  static func current() throws -> ChosenFolder {
    guard let s = UserDefaults.standard.dictionary(forKey: key) as? [String: String], let f = ChosenFolder(saved: s) else { throw fail("none") }
    return f
  }
  static func keep(_ f: ChosenFolder?) { UserDefaults.standard.set(f?.saved, forKey: key) }
}

/// Disk work off the main thread: a big file or a slow network disk must not hold the window.
private func offMain<T: Sendable>(_ work: @escaping @Sendable (ChosenFolder) throws -> T) async throws -> T {
  let folder = try ChosenFolder.current()
  return try await Task.detached { try work(folder) }.value
}

enum PickFolder: MacOp {
  static let name = "pickFolder"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let p = NSOpenPanel()
    p.canChooseDirectories = true
    p.canChooseFiles = false
    p.canCreateDirectories = true
    p.allowsMultipleSelection = false
    guard p.runModal() == .OK, let url = p.url else { return nil }
    let folder = try ChosenFolder(chosen: url)
    ChosenFolder.keep(folder)
    return ["name": url.lastPathComponent]
  }
}

enum FolderForget: MacOp {
  static let name = "folderForget"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    ChosenFolder.keep(nil)
    return true
  }
}

enum FolderList: MacOp {
  static let name = "folderList"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? { try await offMain { try $0.list() } }
}

/// { name, bytes? } → the text, or with `bytes` the content as base64; nil if there is no such file.
enum FolderRead: MacOp {
  static let name = "folderRead"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let file: String = try need(a, "name", name), bytes = a["bytes"] as? Bool == true
    return try await offMain { folder -> String? in
      guard let d = try folder.read(file) else { return nil }
      if bytes { return d.base64EncodedString() }
      guard let text = String(data: d, encoding: .utf8) else { throw ChosenFolder.fail("text") }
      return text
    }
  }
}

/// { name, text } or { name, data: base64 }.
enum FolderWrite: MacOp {
  static let name = "folderWrite"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let file: String = try need(a, "name", name)
    guard let data = (a["text"] as? String).map({ Data($0.utf8) }) ?? (a["data"] as? String).flatMap({ Data(base64Encoded: $0) }) else { throw Refused(why: "folderWrite needs text or data") }
    try await offMain { try $0.write(file, data) }
    return true
  }
}

enum FolderRemove: MacOp {
  static let name = "folderRemove"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let file: String = try need(a, "name", name)
    try await offMain { try $0.remove(file) }
    return true
  }
}
