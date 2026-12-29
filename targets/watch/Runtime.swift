import Foundation
import SwiftUI
import WatchKit

// The watch runs apps on its own (docs/decisions/0074-independent-devices.md): the headless runtime (packages/runtime/watch.ts, built by
// scripts/watch-bundle.mjs into Resources/runtime.js) runs under quickjs-ng (engine/uw.c, ADR 0071). It hands back a plain tree; A2UIView.swift draws it.

@_silgen_name("uw_open") private func uw_open(_ host: @convention(c) (UnsafePointer<CChar>?, UnsafePointer<CChar>?, UnsafePointer<CChar>?) -> UnsafeMutablePointer<CChar>?) -> OpaquePointer?
@_silgen_name("uw_load") private func uw_load(_ w: OpaquePointer?, _ src: UnsafePointer<CChar>?, _ name: UnsafePointer<CChar>?) -> UnsafeMutablePointer<CChar>?
@_silgen_name("uw_call") private func uw_call(_ w: OpaquePointer?, _ fn: UnsafePointer<CChar>?, _ a: UnsafePointer<CChar>?, _ b: UnsafePointer<CChar>?) -> UnsafeMutablePointer<CChar>?
@_silgen_name("uw_free") private func uw_free(_ s: UnsafeMutablePointer<CChar>?)

/// The watch's own copy of each app's data: one file per key in the app's container, written atomically (a stop mid-write keeps the last good file).
struct LocalStore {
  static let dir: URL = {
    let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("utopia", isDirectory: true)
    try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
    return d
  }()
  private static func file(_ key: String) -> URL { dir.appendingPathComponent(key.replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: ":", with: "-") + ".json") }
  /// Everything the runtime keeps is on disk (an app's data, what is agreed with the phone, what is queued to send, the apps sent here) except its notes to itself (what it last said).
  private static var memory: [String: String] = [:]
  private static let notes: Set<String> = ["said", "failed", "buzz"]
  static func get(_ key: String) -> String? { notes.contains(key) ? memory[key] : try? String(contentsOf: file(key), encoding: .utf8) }
  static func set(_ key: String, _ value: String) { if notes.contains(key) { memory[key] = value } else { try? value.write(to: file(key), atomically: true, encoding: .utf8) } }
  /// Erasing: every file goes, and the folder is there again for what is kept next.
  static func wipe() { memory = [:]; try? FileManager.default.removeItem(at: dir); try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true) }
  /// The ids of the apps the phone sent here (`pkg:<id>`, Mailbox letters of kind `app`).
  static func sentApps() -> [String] { ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).filter { $0.hasPrefix("pkg-") && $0.hasSuffix(".json") }.map { String($0.dropFirst(4).dropLast(5)) } }
}

/// One thing the watch draws. Fields by kind (`t`): col/row `kids`; text `text` `style`; button `label` `ev`; check `label` `on` `ev`|`w`; list `rows`; image `url` `alt`; num `label` `value` `n` `max`; fallback `text`.
struct WNode: Decodable {
  struct Act: Decodable { let label: String; let ev: Int }
  struct Row: Decodable { let node: WNode; let acts: [Act] }
  let t: String
  var kids: [WNode]?
  var text: String?
  var style: String?
  var label: String?
  var icon: String?
  var ev: Int?
  var on: Bool?
  var w: String?
  var rows: [Row]?
  var url: String?
  var alt: String?
  var value: String?
  var n: Double?
  var max: Double?
}
struct Screen: Decodable { let tree: WNode; let canBack: Bool; let said: String }
struct AppInfo: Decodable { let name: String; let id: String; let current: String }

@MainActor
final class WatchRuntime: ObservableObject {
  static let shared = WatchRuntime()
  @Published var screen: Screen?
  @Published var app: AppInfo?
  @Published var error = ""
  private var w: OpaquePointer?
  /// Called when an app's data changed here: the sender looks at what is queued (Mailbox.flush).
  var changed: (() -> Void)?

  /// The host the runtime calls: storage, and the watch's own network. Runs on whatever thread the engine runs on (always main here).
  private static let host: @convention(c) (UnsafePointer<CChar>?, UnsafePointer<CChar>?, UnsafePointer<CChar>?) -> UnsafeMutablePointer<CChar>? = { op, a, b in
    guard let op = op.map(String.init(cString:)), let a = a.map(String.init(cString:)) else { return nil }
    switch op {
    case "zone": TimeZone.ReferenceType.resetSystemTimeZone(); return strdup(TimeZone.current.identifier)
    case "get": return a == "lang" ? strdup(Locale.preferredLanguages.first ?? "en") : LocalStore.get(a).flatMap { strdup($0) }
    case "set":
      let v = b.map(String.init(cString:)) ?? ""
      if a == "buzz" { WKInterfaceDevice.current().play(.click); return nil }
      LocalStore.set(a, v)
      if a.hasPrefix("data:") { DispatchQueue.main.async { WatchRuntime.shared.changed?() } }
      return nil
    case "fetch": // the watch has its own network (ADR 0074): the answer goes back in through `fetched`
      let req = b.map(String.init(cString:)) ?? "{}"
      Task.detached { await WatchRuntime.fetch(id: a, req: req) }
      return nil
    default: return nil
    }
  }

  nonisolated static func fetch(id: String, req: String) async {
    var out: [String: Any] = ["status": 0, "body": ""]
    if let o = (try? JSONSerialization.jsonObject(with: Data(req.utf8))) as? [String: Any], let s = o["url"] as? String, let url = URL(string: s), url.scheme == "https", let (d, r) = try? await URLSession.shared.data(for: request(url, o["init"] as? [String: Any] ?? [:])) {
      out = ["status": (r as? HTTPURLResponse)?.statusCode ?? 0, "body": String(decoding: d.prefix(200_000), as: UTF8.self)] // a cut in the middle of a letter must not empty the whole answer
    }
    let json = (try? JSONSerialization.data(withJSONObject: out)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
    await MainActor.run { _ = WatchRuntime.shared.call("fetched", id, json); WatchRuntime.shared.refresh() }
  }

  nonisolated private static func request(_ url: URL, _ o: [String: Any]) -> URLRequest {
    var r = URLRequest(url: url)
    r.httpMethod = o["method"] as? String ?? "GET"
    for (k, v) in o["headers"] as? [String: Any] ?? [:] { r.setValue("\(v)", forHTTPHeaderField: k) }
    r.httpBody = (o["body"] as? String).map { Data($0.utf8) }
    return r
  }

  /// Starts the engine and loads the runtime bundle once.
  func start() {
    guard w == nil else { return }
    guard let url = Bundle.main.url(forResource: "runtime", withExtension: "js"), let src = try? String(contentsOf: url, encoding: .utf8) else { error = "No runtime"; return }
    w = uw_open(Self.host)
    if let e = uw_load(w, src, "runtime.js") { error = String(cString: e); uw_free(e); w = nil }
  }

  @discardableResult func call(_ fn: String, _ a: String = "", _ b: String = "") -> String {
    guard w != nil else { return "!error: engine not started" }
    guard let r = uw_call(w, fn, a, b) else { return "" }
    defer { uw_free(r) }
    return String(cString: r)
  }

  /// Opens an app on this watch's own data: the package (a compiled app, JSON) the iPhone sent, which is the version it runs, or the one in the bundle. Unpaired, or with another iPhone than it was paired with, no newer one comes: the bundle's then.
  func open(_ id: String) {
    start()
    error = ""
    let bundled = (Bundle.main.url(forResource: id, withExtension: "json", subdirectory: "apps") ?? Bundle.main.url(forResource: id, withExtension: "json")).flatMap { try? String(contentsOf: $0, encoding: .utf8) }
    let sent = bundled == nil || Mailbox.fed ? LocalStore.get("pkg:\(id)") : nil
    guard w != nil, let pkg = sent ?? bundled else { if error.isEmpty { error = "No app \(id)" }; return }
    var r = call("open", pkg)
    if r.hasPrefix("!error"), sent != nil, let bundled { r = call("open", bundled) } // the one sent asks for a newer watch app
    if r.hasPrefix("!error") { error = r; return }
    app = try? JSONDecoder().decode(AppInfo.self, from: Data(r.utf8))
    refresh()
  }

  func refresh() {
    let r = call("screen")
    if r.hasPrefix("!error") { error = r; return }
    screen = try? JSONDecoder().decode(Screen.self, from: Data(r.utf8))
    syncNote = app.map { call("status", $0.id) } ?? ""
  }

  func tap(_ ev: Int) {
    let r = call("act", String(ev))
    if r.hasPrefix("!error") { error = r }
    refresh()
  }
  func toggle(_ path: String, _ on: Bool) { call("write", path, on ? "true" : "false"); refresh() }
  func back() { call("back"); refresh() }
  func close() { app = nil; screen = nil }
  /// Erasing: the open app closes and the engine that holds its data is let go; the next app starts a new one. (Not freed: quickjs ends the process if anything is still held.)
  func reset() { close(); w = nil; error = "This watch was erased"; syncNote = "" }
  /// What another device sent for the open app, joined in (Sync.swift).
  func merge(_ json: String) -> Int { Int(call("merge", json)) ?? 0 }
  func data() -> String { call("data") }
  /// A letter from the phone (Mailbox): an app file's part (kept when whole, then it shows in `installedApps`), a part of an app's data, or an ack. Returns `app`, or `data` + `ack`.
  func receive(_ json: String) -> [String: Any] { start(); return (try? JSONSerialization.jsonObject(with: Data(call("receive", json).utf8))) as? [String: Any] ?? [:] }
  /// Never silent: what to say about the open app's data ("Syncing…", "Not synced yet", or nothing).
  @Published var syncNote = ""

  /// Another device's data for `app` arrived (Mailbox.onSync): joined into the open app, which redraws, or held until that app is opened (its file may not be here yet). Never over this watch's copy.
  func mergeIn(_ id: String, _ json: String) {
    if app?.id == id { if merge(json) > 0 { refresh() } } else { start(); call("hold", id, json) }
  }
}

/// The apps this watch carries: the packages in the bundle's `apps` folder, and the ones the iPhone sent over the relay (ADR 0074).
func installedApps() -> [String] {
  let urls = (Bundle.main.urls(forResourcesWithExtension: "json", subdirectory: "apps") ?? []) + (Bundle.main.urls(forResourcesWithExtension: "json", subdirectory: nil) ?? [])
  return Array(Set(urls.map { $0.deletingPathExtension().lastPathComponent }.filter { $0 != "Info" && $0 != "Assets" } + LocalStore.sentApps())).sorted()
}

#if targetEnvironment(simulator)
/// `xcrun simctl` has no taps for a watch: launched with `-open habits -tap "⬜️"` the simulator build taps the first button or box with that label, and
/// prints what the screen then holds, so a test can check a change survives a restart; `-merge` joins in data as if the phone sent it. Simulator builds only.
enum Simulated {
  @MainActor static func run(_ id: String) {
    let d = UserDefaults.standard
    Task { @MainActor in
      let rt = WatchRuntime.shared
      try? await Task.sleep(nanoseconds: 1_500_000_000)
      print("NW screen:", flat(rt.screen?.tree).joined(separator: " | "))
      if let label = d.string(forKey: "tap"), let ev = find(rt.screen?.tree, label) {
        rt.tap(ev)
        print("NW tapped:", label)
        print("NW screen:", flat(rt.screen?.tree).joined(separator: " | "))
      }
      print("NW pending:", rt.call("pending")) // the queue of changes not yet sent: a watch never paired keeps them
      if let b = d.string(forKey: "merge"), let raw = Data(base64Encoded: b), let theirs = String(data: raw, encoding: .utf8) { // `-merge <base64 of {"habits":[...]}>`: what the phone sent, joined in cell by cell
        print("NW merged:", rt.merge(theirs))
        rt.refresh()
        print("NW screen:", flat(rt.screen?.tree).joined(separator: " | "))
      }
    }
  }
  static func find(_ n: WNode?, _ label: String) -> Int? {
    guard let n else { return nil }
    if (n.t == "button" || n.t == "check"), n.label == label, let e = n.ev { return e }
    for k in n.kids ?? [] { if let e = find(k, label) { return e } }
    for r in n.rows ?? [] { if let e = find(r.node, label) { return e }; if let a = r.acts.first(where: { $0.label == label }) { return a.ev } }
    return nil
  }
  static func flat(_ n: WNode?) -> [String] {
    guard let n else { return [] }
    var out = [n.t == "text" ? (n.text ?? "") : (n.label ?? n.value ?? "")]
    for k in n.kids ?? [] { out += flat(k) }
    for r in n.rows ?? [] { out += flat(r.node) }
    return out.filter { !$0.isEmpty }
  }
}
#endif
