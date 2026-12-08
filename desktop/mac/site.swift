// Where the app's pages come from: the copy inside the app, or the hosted web build kept in a cache folder (~/Library/Caches/<bundle id>/web).
// Both are served through utopia-app:// (main.swift), so a hosted page never gets its own origin and never reaches native ops (Bridge.trusted).
// A download goes to a temp folder, is checked (index.html, sw.js and every file they name, by size), then swapped in with renames:
// a half-downloaded build is never served. Tested by check.swift.
import Foundation

enum Site {
  struct Stamp: Codable { var build: String, fetched: Date, app: String, host: String, files: [String: Int] }

  static let hosted = URL(string: "https://apps.thetechcruise.com/")!
  static let stampName = "stamp.json"

  /// The hosted address to use: the default, or `--hosted <url>` from a check copy (`--screen`) or an automated run. A real launch never reads it.
  static func hostedURL(args: [String], automated: Bool) -> URL {
    guard automated || args.contains("--screen"), let i = args.firstIndex(of: "--hosted"), args.indices.contains(i + 1), let u = URL(string: args[i + 1]), allowed(u) else { return hosted }
    return u
  }

  /// https, or plain http to this Mac only (checks serve a build locally).
  static func allowed(_ u: URL) -> Bool { u.scheme == "https" || (u.scheme == "http" && ["localhost", "127.0.0.1", "::1"].contains(u.host ?? "")) }

  /// A path the build names, kept only if it stays inside the folder: relative or root-relative, no query, no "..", no scheme.
  static func local(_ ref: String) -> String? {
    if ref.hasPrefix("#") { return nil }
    var p = ref.split(whereSeparator: { $0 == "?" || $0 == "#" }).first.map(String.init) ?? ""
    if p.hasPrefix("//") || p.contains(":") || p.contains("\\") { return nil }
    while p.hasPrefix("/") { p.removeFirst() }
    let parts = p.split(separator: "/", omittingEmptySubsequences: false)
    return p.isEmpty || p.hasSuffix("/") || parts.contains(where: { $0 == ".." || $0 == "." || $0.isEmpty }) ? nil : p
  }

  /// Every local file index.html names (src and href).
  static func refs(html: String) -> [String] {
    let re = try! NSRegularExpression(pattern: #"(?:src|href)\s*=\s*["']([^"']+)["']"#)
    let ns = html as NSString
    return Array(Set(re.matches(in: html, range: NSRange(location: 0, length: ns.length)).compactMap { local(ns.substring(with: $0.range(at: 1))) })).sorted()
  }

  /// The files sw.js lists (pwa.mjs: every built file under _expo and assets).
  static func listed(sw: String) -> [String] {
    guard let r = sw.range(of: #"const FILES = \[.*?\];"#, options: .regularExpression) else { return [] }
    let json = sw[r].dropFirst("const FILES = ".count).dropLast()
    return ((try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String] ?? []).compactMap(local)
  }

  /// The build id pwa.mjs puts in index.html.
  static func build(html: String) -> String? {
    html.range(of: #"name="utopia-build" content="[^"]+""#, options: .regularExpression).map { String(html[$0].split(separator: "\"").last ?? "") }
  }

  /// The folder holds a whole build made for this version of the app: stamp, index.html, sw.js, and every file they name, at the size recorded.
  static func complete(_ dir: URL, app: String) -> Stamp? {
    let fm = FileManager.default
    guard let data = try? Data(contentsOf: dir.appendingPathComponent(stampName)), let stamp = try? JSONDecoder.iso.decode(Stamp.self, from: data), stamp.app == app,
          let index = try? String(contentsOf: dir.appendingPathComponent("index.html"), encoding: .utf8),
          let sw = try? String(contentsOf: dir.appendingPathComponent("sw.js"), encoding: .utf8) else { return nil }
    for f in Set(refs(html: index) + listed(sw: sw) + ["index.html", "sw.js"]) {
      guard let want = stamp.files[f], want > 0, let size = (try? fm.attributesOfItem(atPath: dir.appendingPathComponent(f).path))?[.size] as? Int, size == want else { return nil }
    }
    return stamp
  }

  /// Launch housekeeping: a leftover temp download, or the build a session was still serving last time.
  static func tidy(_ parent: URL) {
    let fm = FileManager.default
    for n in (try? fm.contentsOfDirectory(atPath: parent.path)) ?? [] where n.hasPrefix("tmp-") || n == "web.prev" { try? fm.removeItem(at: parent.appendingPathComponent(n)) }
  }

  enum Failure: Error, Equatable { case notHTML, empty(String), incomplete }

  /// Downloads the hosted build into a temp folder beside the cache and checks it; returns that folder, or nil if the cache already has this build.
  /// Nothing is served from it until `swap`. `fetch` is the network (a fake in check.swift).
  static func download(base: URL, into parent: URL, app: String, have: String?, fetch: (URL) async throws -> Data) async throws -> URL? {
    func get(_ path: String) async throws -> Data {
      let enc = path.split(separator: "/").map { $0.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? String($0) }.joined(separator: "/")
      let d = try await fetch(URL(string: enc, relativeTo: base)!.absoluteURL)
      if d.isEmpty { throw Failure.empty(path) }
      return d
    }
    let index = try await get("index.html")
    guard let html = String(data: index, encoding: .utf8), html.lowercased().contains("<html"), let id = build(html: html) else { throw Failure.notHTML }
    if id == have { return nil }
    let sw = try await get("sw.js")
    let names = Set(refs(html: html) + listed(sw: String(decoding: sw, as: UTF8.self))).subtracting(["index.html", "sw.js"]).sorted()
    let fm = FileManager.default, tmp = parent.appendingPathComponent("tmp-\(UUID().uuidString)")
    var sizes: [String: Int] = [:]
    func put(_ path: String, _ d: Data) throws {
      let to = tmp.appendingPathComponent(path)
      try fm.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
      try d.write(to: to)
      sizes[path] = d.count
    }
    do {
      try fm.createDirectory(at: tmp, withIntermediateDirectories: true)
      try put("index.html", index)
      try put("sw.js", sw)
      for n in names { try put(n, try await get(n)) }
      try JSONEncoder.iso.encode(Stamp(build: id, fetched: Date(), app: app, host: base.host ?? "", files: sizes)).write(to: tmp.appendingPathComponent(stampName))
      guard complete(tmp, app: app) != nil else { throw Failure.incomplete }
      return tmp
    } catch { try? fm.removeItem(at: tmp); throw error }
  }

  /// tmp → cache by rename. What was there moves to web.prev, which this run may still be serving from (main.swift); the next launch removes it.
  static func swap(_ tmp: URL, cache: URL) throws {
    let fm = FileManager.default, prev = cache.deletingLastPathComponent().appendingPathComponent("web.prev")
    try? fm.removeItem(at: prev)
    if fm.fileExists(atPath: cache.path) { try fm.moveItem(at: cache, to: prev) }
    do { try fm.moveItem(at: tmp, to: cache) } catch { if fm.fileExists(atPath: prev.path) { try? fm.moveItem(at: prev, to: cache) }; throw error }
  }

  /// For the app menu.
  static func label(_ s: Stamp?, version: String, built: String? = nil) -> String {
    guard let s else { return "Version \(version) (built in\(built.map { ", build \($0)" } ?? ""))" }
    return "Version \(version), hosted build \(s.build) from \(s.fetched.formatted(date: .abbreviated, time: .omitted))"
  }
}

extension JSONEncoder { static var iso: JSONEncoder { let e = JSONEncoder(); e.dateEncodingStrategy = .iso8601; return e } }
extension JSONDecoder { static var iso: JSONDecoder { let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601; return d } }
