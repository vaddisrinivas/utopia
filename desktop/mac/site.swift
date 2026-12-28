// Where the app's pages come from: the copy inside the app, or the hosted web build kept in a folder of its own (~/Library/Application Support/<bundle id>/web:
// not in Caches, which macOS may empty, so the last good build opens offline too).
// Both are served through utopia-app:// (main.swift), so a hosted page never gets its own origin and never reaches native ops (Bridge.trusted).
// The page reaches native ops, so a hosted build is taken only with a signed list of its files (site.json, scripts/site-sign.mts): Ed25519 over the list,
// SHA-256 of every file, checked at download, at launch and at each request. No key in the app, no list or a bad one: the app keeps what it has.
// A download goes to a temp folder, is checked, then swapped in with renames: a half-downloaded build is never served. A build made for an older version
// of this app, signed before one this Mac took or before the app was built, or one that needs a newer shell is neither fetched nor served. The first start after
// an install loads no page until a signed build is here (`gated`, ADR 0174). Tested by check.swift.
import CryptoKit
import Foundation

enum Site {
  struct Stamp: Codable { var build: String, fetched: Date, app: String, host: String }

  /// What this app can run. A list that needs more is left alone.
  static let shell = 1
  static let listName = "site.json"
  /// Far above a real list (a line per file).
  static let listMax = 2_000_000

  struct File: Codable { var sha256: String, size: Int }
  /// The signed list; fields it doesn't know are ignored. `at` (ms, the signer's clock, never this Mac's) is its date and what orders builds.
  struct List: Codable { var v: Int, at: Int, version: String, build: String, shell: Int, files: [String: File]; var next: String? }
  /// A cache folder that passed: its stamp, list and the key that signed it.
  struct Held { var stamp: Stamp, list: List, key: String }

  /// The app's two public keys (hex: the one in use, then the spare whose private half is offline), the time the app was built, and what this Mac
  /// remembers outside the cache. The spare's signature retires the key in use for good, and what was seen under that key stops counting.
  /// A spare-signed list must name the key in use from then on (`next`), so the spare goes back offline. The memory belongs to one pair of keys: an app
  /// that ships another pair starts fresh.
  final class Trust {
    struct Memory: Codable, Equatable {
      var pair: [String] = [], retired: [String] = [], seen: [String: Int] = [:], next: String?
      /// Builds by their `at`: the last one that drew a screen and stayed up, the one that didn't, and how many launches of a new one ended without either.
      var good: Int?, bad: Int?, tries = 0
      init() {}
      /// A field this memory was written without is empty, never a reason to forget the rest.
      init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        pair = try c.decodeIfPresent([String].self, forKey: .pair) ?? []
        retired = try c.decodeIfPresent([String].self, forKey: .retired) ?? []
        seen = try c.decodeIfPresent([String: Int].self, forKey: .seen) ?? [:]
        next = try c.decodeIfPresent(String.self, forKey: .next)
        good = try c.decodeIfPresent(Int.self, forKey: .good)
        bad = try c.decodeIfPresent(Int.self, forKey: .bad)
        tries = try c.decodeIfPresent(Int.self, forKey: .tries) ?? 0
      }
    }
    let keys: [String], built: Int, save: (Memory) -> Void
    private(set) var memory: Memory { didSet { if memory != oldValue { save(memory) } } }
    init(keys: [String], built: Int, memory: Memory = Memory(), save: @escaping (Memory) -> Void = { _ in }) {
      var m = memory
      if m.pair != keys { m = Memory(); m.pair = keys }
      (self.keys, self.built, self.memory, self.save) = (keys, built, m, save)
    }

    /// site.json is {"body": base64 of the list, "signature": {"key", "sig"}}: packages/spec/sign.ts `sign({ body })`, so the signed bytes are {"body":"..."} exactly.
    func open(_ data: Data) throws -> (list: List, key: String) {
      struct Envelope: Codable { struct Signature: Codable { var key: String, sig: String }; var body: String, signature: Signature }
      let spare = keys.count == 2 && keys[0] != keys[1] ? keys[1] : nil, use = memory.next ?? keys.first
      guard let e = try? JSONDecoder().decode(Envelope.self, from: data), e.signature.key == use || e.signature.key == spare, !memory.retired.contains(e.signature.key),
            let raw = Site.bytes(e.signature.key), let key = try? Curve25519.Signing.PublicKey(rawRepresentation: raw), let sig = Site.bytes(e.signature.sig),
            let body = Data(base64Encoded: e.body), body.base64EncodedString() == e.body,
            key.isValidSignature(sig, for: Data("{\"body\":\"\(e.body)\"}".utf8)),
            let list = try? JSONDecoder().decode(List.self, from: body), list.v == 1 else { throw Failure.unsigned }
      if let spare, let use, e.signature.key == spare {
        guard let next = list.next, next != spare, Site.bytes(next)?.count == 32, !memory.retired.contains(next) else { throw Failure.unsigned }
        if list.at >= floor(spare) {
          var m = memory
          m.seen[spare] = list.at
          if next != use { m.next = next; m.retired.append(use); m.seen[next] = max(list.at, m.seen[next] ?? 0) }
          memory = m
        }
      }
      return (list, e.signature.key)
    }

    /// The oldest `at` still taken from this key.
    func floor(_ key: String) -> Int { max(built, memory.seen[key] ?? 0) }
    /// After a list's build is in place. The tries were those of the build before it.
    func took(_ key: String, _ at: Int) { memory.seen[key] = max(at, memory.seen[key] ?? 0); memory.tries = 0 }

    /// A build that hasn't proved itself starts: false when it already ended twice before it could, so it isn't tried again.
    func tried(_ at: Int) -> Bool {
      if at == memory.good { return true }
      if memory.tries >= 2 { failed(at); return false }
      memory.tries += 1
      return true
    }
    /// It drew a screen and stayed up, or the person quit it once it had drawn one: only the first makes it the one to go back to.
    func worked(_ at: Int) { memory.good = at; memory.tries = 0 }
    func quit(drew: Bool) { if drew { memory.tries = 0 } }
    /// It is never served again; a newer one is.
    func failed(_ at: Int) { memory.bad = at; memory.tries = 0 }
  }

  static let hosted = Brand.hosted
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

  /// Signed data the page checks itself, not code: served from the app's own copy when a hosted build in the cache lacks it (a download doesn't fetch these).
  static func signed(_ path: String) -> Bool { ["/catalog/", "/catalog-games/", "/toolpack/"].contains(where: path.hasPrefix) }

  /// Made by this version of Utopia or a later one. `app` is this app's own version.
  static func current(html: String, app: String) -> Bool {
    guard let r = html.range(of: #"name="utopia-version" content="[0-9.]+""#, options: .regularExpression) else { return false }
    return app.compare(String(html[r].split(separator: "\"").last ?? ""), options: .numeric) != .orderedDescending
  }

  static func bytes(_ hex: String) -> Data? {
    let c = Array(hex.utf8)
    guard !c.isEmpty, c.count % 2 == 0 else { return nil }
    let out = stride(from: 0, to: c.count, by: 2).compactMap { UInt8(String(decoding: c[$0...$0 + 1], as: UTF8.self), radix: 16) }
    return out.count * 2 == c.count ? Data(out) : nil
  }

  static func matches(_ d: Data, _ f: File) -> Bool { d.count == f.size && SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined() == f.sha256 }

  /// A file of a held build, only if it is in the signed list and still has the listed bytes (the folder may have changed since launch).
  static func read(_ file: URL, in root: URL, _ list: List) -> Data? {
    let base = root.standardizedFileURL.path + "/", path = file.standardizedFileURL.path
    guard path.hasPrefix(base), let want = list.files[String(path.dropFirst(base.count))], let d = try? Data(contentsOf: file), matches(d, want) else { return nil }
    return d
  }

  /// A list this app may use: not older than what was taken or built in, made for this version or a later one, and no newer shell needed.
  /// `last`: the build kept to go back to may be older than the newest taken, and only that one; a server can't offer it.
  static func accept(_ data: Data, app: String, trust: Trust, last: Bool = false) throws -> (list: List, key: String) {
    let (list, key) = try trust.open(data)
    guard list.at >= trust.floor(key) || (last && list.at == trust.memory.good && list.at >= trust.built), app.compare(list.version, options: .numeric) != .orderedDescending else { throw Failure.older }
    guard list.shell <= shell else { throw Failure.needsShell }
    return (list, key)
  }

  /// The folder holds a whole build made for this version of the app: stamp, the signed list, and every file it names, byte for byte.
  static func complete(_ dir: URL, app: String, trust: Trust, last: Bool = false) -> Held? {
    guard let data = try? Data(contentsOf: dir.appendingPathComponent(stampName)), let stamp = try? JSONDecoder.iso.decode(Stamp.self, from: data), stamp.app == app,
          let signed = try? Data(contentsOf: dir.appendingPathComponent(listName)), let (list, key) = try? accept(signed, app: app, trust: trust, last: last),
          list.files["index.html"] != nil, list.files.keys.allSatisfy({ read(dir.appendingPathComponent($0), in: dir, list) != nil }),
          let index = try? String(contentsOf: dir.appendingPathComponent("index.html"), encoding: .utf8), current(html: index, app: app) else { return nil }
    return Held(stamp: stamp, list: list, key: key)
  }

  /// The build to serve and its folder: the one held, unless it failed here; then the last good one, kept beside it. Neither: the app's own copy.
  static func pick(_ cache: URL, app: String, trust: Trust) -> (held: Held, dir: URL)? {
    if let h = complete(cache, app: app, trust: trust), h.list.at != trust.memory.bad { return (h, cache) }
    let prev = cache.deletingLastPathComponent().appendingPathComponent("web.prev")
    return complete(prev, app: app, trust: trust, last: true).map { ($0, prev) }
  }

  /// Asks once a second whether the page shows something: true after ten yeses in a row, false once `limit` is over, also when an answer never comes. nil: called off.
  @MainActor static func proves(limit: Int = 60, second: UInt64 = 1_000_000_000, ask: @escaping (@escaping (Bool) -> Void) -> Void) async -> Bool? {
    var up = 0, waits = false
    for _ in 0..<limit {
      try? await Task.sleep(nanoseconds: second)
      if Task.isCancelled { return nil }
      if up >= 10 { return true }
      if waits { continue }
      waits = true
      ask { shows in waits = false; up = shows ? up + 1 : 0 }
    }
    return up >= 10
  }

  /// Which build a folder holds, by its signed list alone.
  static func at(_ dir: URL, _ trust: Trust) -> Int? { (try? Data(contentsOf: dir.appendingPathComponent(listName))).flatMap { try? trust.open($0).list.at } }
  /// web.prev is the last good build, and the one in the cache hasn't proved itself.
  static func keepsPrev(_ parent: URL, _ trust: Trust) -> Bool {
    guard let good = trust.memory.good else { return false }
    return at(parent.appendingPathComponent("web.prev"), trust) == good && at(parent.appendingPathComponent("web"), trust) != good
  }

  /// Launch housekeeping: a leftover temp download, or the build a session was still serving last time (unless it is the one to go back to). A quit between `swap`'s two renames
  /// left that build as the only one: it goes back instead. The one to go back to stays where it is: only there may it be older than the newest taken.
  static func tidy(_ parent: URL, _ trust: Trust) {
    let fm = FileManager.default, web = parent.appendingPathComponent("web")
    if !fm.fileExists(atPath: web.path), !keepsPrev(parent, trust) { try? fm.moveItem(at: parent.appendingPathComponent("web.prev"), to: web) }
    let keep = keepsPrev(parent, trust)
    for n in (try? fm.contentsOfDirectory(atPath: parent.path)) ?? [] where n.hasPrefix("tmp-") || (n == "web.prev" && !keep) { try? fm.removeItem(at: parent.appendingPathComponent(n)) }
  }

  enum Failure: Error, Equatable { case unsigned, older, needsShell, tooLarge, changed(String), incomplete }

  /// Where a listed file is fetched. The CDN in front of the site adds its own scripts to every *.html, which breaks the signed hash, so pages.yml serves each
  /// listed page a second time under a name the CDN leaves alone (the phones' updates do the same, scripts/update.mts). The hash in it keeps an older copy out.
  static func served(_ path: String, _ f: File) -> String { path.hasSuffix(".html") ? "\(path).\(f.sha256.prefix(12)).bin" : path }

  /// Stops as soon as more than `max` bytes arrive, whatever the server says the length is.
  static func get(_ url: URL, max: Int) async throws -> Data {
    guard allowed(url) else { throw URLError(.unsupportedURL) }
    let c = URLSessionConfiguration.ephemeral
    c.timeoutIntervalForRequest = 15; c.timeoutIntervalForResource = 180
    let session = URLSession(configuration: c)
    defer { session.invalidateAndCancel() }
    let (bytes, response) = try await session.bytes(from: url)
    guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
    var data = Data()
    for try await b in bytes {
      if data.count >= max { throw Failure.tooLarge }
      data.append(b)
    }
    return data
  }

  /// Downloads the files of the hosted signed list into a temp folder beside the cache and checks them; returns that folder, or nil if the cache holds this
  /// very list (`have`: its `at`), or there is no cache and the list is of the build inside the app (`inside`), whose time is then remembered. Nothing is served from it until `swap`.
  static func download(base: URL, into parent: URL, app: String, trust: Trust, have: Int?, inside: String? = nil) async throws -> URL? {
    func fetch(_ path: String, max: Int) async throws -> Data {
      let enc = path.split(separator: "/").map { $0.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? String($0) }.joined(separator: "/")
      return try await get(URL(string: enc, relativeTo: base)!.absoluteURL, max: max)
    }
    let signed = try await fetch(listName, max: listMax)
    let (list, key) = try accept(signed, app: app, trust: trust)
    if list.at == have { return nil }
    if have == nil, list.build == inside { trust.took(key, list.at); return nil }
    guard list.files["index.html"] != nil, list.files.keys.allSatisfy({ local($0) == $0 && $0 != listName && $0 != stampName }) else { throw Failure.incomplete }
    let fm = FileManager.default, tmp = parent.appendingPathComponent("tmp-\(UUID().uuidString)")
    do {
      try fm.createDirectory(at: tmp, withIntermediateDirectories: true)
      for (n, want) in list.files.sorted(by: { $0.key < $1.key }) {
        let d = try await fetch(served(n, want), max: want.size), to = tmp.appendingPathComponent(n)
        guard matches(d, want) else { throw Failure.changed(n) }
        try fm.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
        try d.write(to: to)
      }
      try signed.write(to: tmp.appendingPathComponent(listName))
      try JSONEncoder.iso.encode(Stamp(build: list.build, fetched: Date(), app: app, host: base.host ?? "")).write(to: tmp.appendingPathComponent(stampName))
      guard complete(tmp, app: app, trust: trust) != nil else { throw Failure.incomplete }
      return tmp
    } catch { try? fm.removeItem(at: tmp); throw error }
  }

  /// tmp → cache by rename. What was there moves to web.prev, which this run may still be serving from (main.swift); a launch after the new one proved
  /// itself removes it. A last good build already there stays instead, and the unproven one goes.
  static func swap(_ tmp: URL, cache: URL, trust: Trust) throws {
    let fm = FileManager.default, parent = cache.deletingLastPathComponent(), prev = parent.appendingPathComponent("web.prev"), keeps = keepsPrev(parent, trust)
    try? fm.removeItem(at: keeps ? cache : prev)
    if fm.fileExists(atPath: cache.path) { try fm.moveItem(at: cache, to: prev) }
    do { try fm.moveItem(at: tmp, to: cache) } catch { if !keeps, fm.fileExists(atPath: prev.path) { try? fm.moveItem(at: prev, to: cache) }; throw error }
  }

  /// The first start after an install: no page is loaded, so nothing opens the person's data, until a signed build for this shell has been fetched
  /// (`fetched`: the shell it was last done for) or is held. An app without keys takes no updates and has no gate.
  static func gated(_ trust: Trust, fetched: Int, held: Held?) -> Bool { !trust.keys.isEmpty && fetched != shell && held == nil }

  /// One refresh: download, put in place, remember. true: a newer build is in place; false: what is here, or inside the app, is the newest.
  /// Throws when that couldn't be told (offline, unsigned, broken off): what was there stays.
  @MainActor static func update(base: URL, cache: URL, app: String, trust: Trust, inside: String?, put: ((URL, URL) throws -> Void)? = nil) async throws -> Bool {
    let parent = cache.deletingLastPathComponent()
    try FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true)
    guard let tmp = try await download(base: base, into: parent, app: app, trust: trust, have: complete(cache, app: app, trust: trust)?.list.at, inside: inside) else { return false }
    do { try put?(tmp, cache) ?? swap(tmp, cache: cache, trust: trust) } catch { try? FileManager.default.removeItem(at: tmp); throw error }
    guard let h = complete(cache, app: app, trust: trust) else { throw Failure.incomplete }
    trust.took(h.key, h.list.at)
    return true
  }

  /// For the app menu.
  static func label(_ s: Stamp?, version: String, built: String? = nil, newerNeeded: Bool = false) -> String {
    let more = newerNeeded ? " · A newer \(Brand.name) app is needed for the latest update" : ""
    guard let s else { return "Version \(version) (built in\(built.map { ", build \($0)" } ?? ""))" + more }
    return "Version \(version), hosted build \(s.build) from \(s.fetched.formatted(date: .abbreviated, time: .omitted))" + more
  }
}

extension JSONEncoder { static var iso: JSONEncoder { let e = JSONEncoder(); e.dateEncodingStrategy = .iso8601; return e } }
extension JSONDecoder { static var iso: JSONDecoder { let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601; return d } }
