// Checks bridge.swift: the rule on its own, notify / print / links with bad and good input, then in a real (hidden) web view
// with the real shim.js: the app's page gets answers; its iframes and a page from another origin get an error and run nothing.
// Run by scripts/mac.sh before it builds; `scripts/mac.sh check` runs only this. Never touches the real notification centre.
import AVFoundation
import Cocoa
import CryptoKit
import CoreLocation
import EventKit
import UserNotifications
import WebKit

/// Stands in for the notification centre: records what notify did. `allow` is the person's answer.
final class FakeCenter: Center {
  var allow = true, asked = 0, removed: [String] = [], added: [UNNotificationRequest] = []
  func allowed(ask: Bool) async -> Bool { asked += ask ? 1 : 0; return allow }
  func add(_ r: UNNotificationRequest) async throws { added.removeAll { $0.identifier == r.identifier }; added.append(r) }
  func pending() async -> [String] { added.map(\.identifier) }
  func remove(_ ids: [String]) { removed += ids }
}

/// Serves the check's pages: the app's page (with two iframes that try the bridge), an iframe, another site.
final class Pages: NSObject, WKURLSchemeHandler {
  static let tryIt = "<script>webkit.messageHandlers.utopia.postMessage({ op: 'count', args: {} }).then(() => 'answered', (e) => 'refused: ' + e.message).then((r) => parent.postMessage(location.href + ' ' + r, '*'))</script>"
  static let home = "<script>window.got = []; addEventListener('message', (e) => got.push(e.data))</script><iframe src='utopia-app://app/frame'></iframe><iframe src='other-app://x/frame'></iframe>"

  func webView(_ web: WKWebView, start task: WKURLSchemeTask) {
    let url = task.request.url!
    let data = Data((url.path == "/frame" ? Pages.tryIt : url.scheme == "utopia-app" ? Pages.home : "<p>Another site</p>").utf8)
    task.didReceive(URLResponse(url: url, mimeType: "text/html", expectedContentLength: data.count, textEncodingName: "utf-8"))
    task.didReceive(data)
    task.didFinish()
  }

  func webView(_ web: WKWebView, stop task: WKURLSchemeTask) {}
}

final class Nav: NSObject, WKNavigationDelegate {
  var done = false
  func webView(_ web: WKWebView, didFinish nav: WKNavigation!) { done = true }
  func webView(_ web: WKWebView, didFail nav: WKNavigation!, withError error: Error) { print("load failed: \(error)"); done = true }
  func webView(_ web: WKWebView, didFailProvisionalNavigation nav: WKNavigation!, withError error: Error) { print("load failed: \(error)"); done = true }
}

/// A location manager that asks nobody: `status` is the person's answer, and a fix comes only when the check gives one.
final class FakeManager: CLLocationManager {
  var status = CLAuthorizationStatus.authorizedAlways
  override var authorizationStatus: CLAuthorizationStatus { status }
  override func requestWhenInUseAuthorization() {}
  override func requestLocation() {}
}

/// The ops' own rules on made-up input: nothing here opens a window or needs a permission.
@MainActor func checkOps(_ expect: (Bool, String) -> Void, _ spin: (() -> Bool) -> Void) {
  func answer(_ run: @escaping @MainActor () async throws -> Any?) -> (Any?, String?) {
    var out: (Any?, String?)?
    Task { @MainActor in do { out = (try await run(), nil) } catch { out = (nil, (error as? Refused)?.why ?? "\(error)") } }
    spin { out != nil }
    return out ?? (nil, "no reply")
  }
  func rest(_ s: Double) { let end = Date() + s; spin { Date() >= end } }
  expect(["/toolpack/index.json", "/catalog-games/index.json", "/catalog/index.json"].allSatisfy(Site.signed) && !Site.signed("/_expo/static/js/web/a.js") && !Site.signed("/toolpack.js"), "a cached build takes tools, games and the catalog from the app's copy, never code")
  expect(isUUID("180d") && isUUID("0000180d-0000-1000-8000-00805f9b34fb") && !isUUID("heart_rate") && !isUUID("180") && !isUUID(""), "a Bluetooth service id is 4 or 8 hex digits, or a full id")
  expect(answer { try await Ble.run(["do": "scan", "services": ["heart_rate"]], Ctx()) }.1?.hasPrefix("heart_rate isn't") == true, "a scan for a name is refused in words")
  expect(Int(num(1e300, 0)) > 0 && Int(num(-Double.infinity, 0)) < 0 && num(Double.nan, 7) == 7 && num("5", 7) == 7, "a huge number, infinity and no number at all fit an Int")
  expect((try? RepeatRule.parse(["freq": "daily", "interval": 1e300, "until": 1e300] as [String: Any]))?.text.hasPrefix("FREQ=DAILY") == true, "a repeat with huge numbers")
  expect((try? Cal.date(1_700_000_000_000.0)) == Date(timeIntervalSince1970: 1_700_000_000) && (try? Cal.date("2026-12-23T09:00:00Z")) != nil && (try? Cal.date("x")) == nil && (try? Cal.date("2026-12-24")) == nil, "a date it can't read is refused, never now")
  expect(answer { try await Ocr.run(["data": Data([1]).base64EncodedString()], Ctx()) }.1 == "Couldn't read that image", "text recognition on a damaged picture says so")

  let url = FileManager.default.temporaryDirectory.appendingPathComponent("check-rec-\(UUID().uuidString).m4a")
  try? Data([1]).write(to: url)
  let heard = Play.file("audio/mp4;codecs=mp4a"), mp3 = Play.file("audio/mpeg")
  expect(["mp4", "m4a"].contains(heard.pathExtension) && mp3.pathExtension == "mp3", "a sound's file is named by what it is (\(heard.pathExtension), \(mp3.pathExtension))")
  try? Data([1]).write(to: heard)
  Play.held = heard
  Play.stop()
  expect(!FileManager.default.fileExists(atPath: heard.path) && Play.held == nil, "a voice note's file goes when it stops")
  expect(answer { try await Play.run(["data": Data([1, 2]).base64EncodedString(), "mime": "audio/webm;codecs=opus"], Ctx()) }.1 == "This Mac can't play that sound" && Play.held == nil, "a sound it can't open is refused, so the page plays it")
  Record.rec = try? AVAudioRecorder(url: url, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44100, AVNumberOfChannelsKey: 1])
  Play.player = AVPlayer()
  _ = answer { try await Awake.run([:], Ctx()) }
  let had = Record.rec != nil && Awake.hold != 0
  pageGone()
  expect(had && Record.rec == nil && !FileManager.default.fileExists(atPath: url.path) && Play.player == nil && Awake.hold == 0, "a page that goes takes its recording, sound and lit display with it")
  var main: Int32 = 0, side: Int32 = 0, link: Bool?
  openpty(&main, &side, nil, nil, nil) // a made-up serial port
  SerialOpen.port = try? Port(path: String(cString: ttyname(side)), baud: 9600)
  let port = SerialOpen.port
  Task { @MainActor in link = (try? await withCheckedThrowingContinuation { Radio.shared.connecting[UUID()] = $0 }) != nil }
  rest(0.05)
  pageGone()
  rest(0.05)
  expect(port?.source.isCancelled == true && SerialOpen.port == nil && link == false && Radio.shared.connecting.isEmpty, "and its serial port and Bluetooth links")
  close(main); close(side)
  var far: Int32 = 0, near: Int32 = 0
  openpty(&far, &near, nil, nil, nil)
  let pulled = try? Port(path: String(cString: ttyname(near)), baud: 9600)
  close(far) // unplugged: the port stays readable for ever
  rest(0.2)
  expect(pulled?.source.isCancelled == true, "an unplugged serial port is no longer listened to")
  close(near)
  let dev = UUID()
  var failed = 0
  for _ in 0..<2 {
    Task { @MainActor in do { _ = try await withCheckedThrowingContinuation { (k: CheckedContinuation<Data, Error>) in Radio.shared.reads["\(dev)-c", default: []].append(k) } } catch { failed += 1 } }
  }
  Task { @MainActor in do { try await withCheckedThrowingContinuation { (k: CheckedContinuation<Void, Error>) in Radio.shared.writes["\(dev)-c", default: []].append(k) } } catch { failed += 1 } }
  rest(0.05)
  Radio.shared.gone(dev, Refused(why: "Not connected"))
  rest(0.05)
  expect(failed == 3 && Radio.shared.reads.isEmpty && Radio.shared.writes.isEmpty, "every call waiting on a Bluetooth device fails when it disconnects")
  Play.player = AVPlayer()
  _ = answer { try await Play.run(["stop": true], Ctx()) }
  expect(Play.player == nil, "play { stop } ends the sound")

  let fixer = Fixer(), gps = FakeManager(), here = CLLocation(latitude: 1, longitude: 2)
  fixer.manager = gps
  fixer.limit = 600_000_000
  var fixes: [Bool] = []
  func ask() { Task { @MainActor in fixes.append((try? await fixer.fix()) != nil) }; rest(0.05) }
  ask(); fixer.finish(.success(here)); rest(0.35)
  ask(); rest(0.35); fixer.finish(.success(here)); rest(0.05)
  expect(fixes == [true, true], "an earlier request's time doesn't end a later one")
  gps.status = .notDetermined
  ask(); rest(0.8)
  expect(fixes.count == 2, "macOS's question has no time limit")
  gps.status = .authorizedAlways
  fixer.go(); fixer.finish(.success(here)); rest(0.05)
  ask(); rest(0.8)
  expect(fixes == [true, true, true, false], "a yes after a while still gives the fix; no fix at all ends in time")
}

@main
enum Check {
  @MainActor static func main() {
    guard CommandLine.arguments.count > 1, let shim = try? String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8) else {
      print("usage: check <path to shim.js>")
      exit(2)
    }
    var passed = 0, failed = 0
    func expect(_ ok: Bool, _ what: String) {
      if ok { passed += 1 } else { failed += 1; print("FAIL \(what)") }
    }

    func spin(until done: () -> Bool) {
      let end = Date() + 15
      while !done() && Date() < end { RunLoop.main.run(mode: .default, before: Date() + 0.02) }
    }
    checkOps(expect, spin)

    // The rule on its own.
    expect(Bridge.trusted(scheme: "utopia-app", host: "app", mainFrame: true), "the app's top frame is trusted")
    expect(!Bridge.trusted(scheme: "utopia-app", host: "app", mainFrame: false), "the app's own iframe is not")
    expect(!Bridge.trusted(scheme: "https", host: "app", mainFrame: true), "another scheme is not")
    expect(!Bridge.trusted(scheme: "utopia-app", host: "other", mainFrame: true), "another host is not")
    expect(!Bridge.trusted(scheme: "", host: "", mainFrame: true), "an opaque origin (data:, about:) is not")

    let route = Bridge.route
    expect(route("utopia-app", true, true, false) == .stay, "the app's own pages stay")
    expect(route("https", false, false, false) == .stay, "a web page in a frame loads in its frame")
    expect(route("file", false, false, true) == .refuse && route("zoommtg", false, false, false) == .refuse, "a frame opens no file or other app")
    expect(route("zoommtg", nil, false, true) == .refuse && route("file", true, false, true) == .refuse, "nor through a new window or the top frame")
    expect(route("https", nil, false, false) == .outside && route("mailto", false, false, true) == .outside, "its web and mail links still open")
    expect(route("https", true, false, false) == .refuse && route("https", true, false, true) == .outside, "it moves the window only on a click")
    expect(route("https", true, true, false) == .outside && route("tel", true, true, false) == .outside, "the app's page opens links outside, as before")

    let bridge = Bridge(), center = FakeCenter()
    bridge.center = center
    var count = 0
    bridge.ops["count"] = { _, reply in count += 1; reply(count, nil) }
    func ask(_ body: Any, trusted: Bool = true) -> (Any?, String?) {
      var out: (Any?, String?)?
      bridge.handle(body, trusted: trusted) { out = ($0, $1) }
      spin { out != nil } // notify answers on a later turn
      return out ?? (nil, "no reply")
    }
    expect(ask(["op": "count"], trusted: false).1 == "Only Utopia's own pages can use the Mac app" && count == 0, "untrusted: an error, and nothing runs")
    expect(ask(["op": "count"]).0 as? Int == 1, "trusted: the op runs and answers")
    expect(ask(["op": "signIn", "args": [:]]).1 == "signIn isn't in this Mac app yet", "a stub says not yet")
    expect(ask(["op": "nope"]).1 == "Unknown Mac op: nope", "an unknown op is refused")
    expect(ask("ping").1 == "A Mac call needs an op", "a message that isn't { op, args } is refused")
    expect(ask(["op": "count", "args": [1]]).1 == "count: args must be an object" && count == 1, "args that aren't an object are refused")
    let ping = ask(["op": "ping"]).0 as? [String: Any]
    let listed = ping?["ops"] as? [String] ?? []
    expect(ping?["version"] as? String == "dev" && ping?["bridge"] as? Int == Bridge.version && Set(listed).isSuperset(of: ["count", "nearby", "notify", "ocr", "ping", "print"]), "ping gives the version, the bridge version and working ops")
    expect(Set(macOps.map { $0.name }).count == macOps.count && macOps.allSatisfy { !$0.name.isEmpty } && Set(listed).isSuperset(of: macOps.map { $0.name }), "every registered op has its own name and is listed")
    expect(Set(ping?["native"] as? [String] ?? []) == Set(macOps.filter { $0.native }.map { $0.name }) && !(ping?["native"] as? [String] ?? []).contains("ble"), "ping's native list is the ops that take the phones' calls")
    expect(ask(["op": "secretGet", "args": [String: Any]()]).1 == "secretGet needs name" && ask(["op": "clipboard", "args": [String: Any]()]).1 == "clipboard needs text", "a registered op refuses missing args")
    // the secret ops against a fake Keychain: no check touches a real one
    nonisolated(unsafe) var kept: Data?, refuse = false, deletes = 0
    let real = KeychainCalls.live
    KeychainCalls.live.copy = { _, out in
      if refuse { return errSecInteractionNotAllowed }
      guard let d = kept else { return errSecItemNotFound }
      out?.pointee = d as CFData
      return errSecSuccess
    }
    KeychainCalls.live.update = { _, a in if refuse { return errSecAuthFailed }; if kept == nil { return errSecItemNotFound }; kept = (a as NSDictionary)[kSecValueData as String] as? Data; return errSecSuccess }
    KeychainCalls.live.add = { q, _ in if refuse { return errSecAuthFailed }; kept = (q as NSDictionary)[kSecValueData as String] as? Data; return errSecSuccess }
    KeychainCalls.live.delete = { _ in deletes += 1; if refuse { return errSecAuthFailed }; if kept == nil { return errSecItemNotFound }; kept = nil; return errSecSuccess }
    func secretOp(_ op: String, _ value: String? = nil) -> (Any?, String?) { ask(["op": op, "args": value.map { ["name": "sync", "value": $0] } ?? ["name": "sync"]]) }
    let none = secretOp("secretGet")
    expect(none.0 == nil && none.1 == nil, "secretGet: nothing kept is an empty answer, not an error")
    let first = secretOp("secretSet", "one").1, second = secretOp("secretSet", "two").1
    expect(first == nil && second == nil && secretOp("secretGet").0 as? String == "two" && deletes == 0, "secretSet adds, then updates in place without deleting")
    refuse = true
    expect(secretOp("secretGet").1 != nil && secretOp("secretSet", "three").1 != nil && secretOp("secretDel").1 != nil && kept == Data("two".utf8), "a refused Keychain is an error for every secret op, and keeps the value")
    refuse = false
    expect(secretOp("secretDel").1 == nil && kept == nil && secretOp("secretDel").1 == nil, "secretDel removes, and removing nothing is fine")
    KeychainCalls.live = real
    expect(ask(["op": "nearby", "args": ["do": "nope"]]).1 == "nearby: unknown do" && ask(["op": "nearby", "args": ["do": "connect", "id": "gone"]]).0 == nil, "nearby: an unknown step is refused; a peer that isn't there connects to nothing")
    expect(Nearby.name("00fb7f3e01ff" + String(repeating: "a", count: 20)) == "APt/PgH/" && Nearby.tag(named: "APt/PgH/") == "00fb7f3e01ff" && Nearby.tag(named: "My Phone") == nil, "nearby: the tag's start as an 8-letter name, and back")
    expect(ask(["op": "nearby", "args": ["do": "dial", "host": "127.0.0.1", "port": 0]]).0 == nil, "nearby: dialling port 0 connects to nothing")

    // the chosen folder: the ops refuse a call without a name (pickFolder is never called here: it opens a panel), then the logic on temporary folders
    expect(ask(["op": "folderRead", "args": [String: Any]()]).1 == "folderRead needs name" && ask(["op": "folderWrite", "args": [String: Any]()]).1 == "folderWrite needs name", "folder ops refuse missing args")
    checkFolder(expect)

    // notify: bad args are refused before the centre sees anything.
    let later = Date().timeIntervalSince1970 * 1000 + 864e5
    func note(_ trigger: Any, id: Any = "utopia:v:1", title: Any = "Water") -> [String: Any] { ["op": "notify", "args": ["id": id, "title": title, "body": "The plants", "trigger": trigger]] }
    let bad: [(Any, String)] = [
      (["op": "notify", "args": [String: Any]()], "notify needs an id, a title and a trigger"),
      (note(["type": "date", "date": later], id: ""), "notify needs an id, a title and a trigger"),
      (note(["type": "date", "date": later], title: 5), "notify needs an id, a title and a trigger"),
      (note("tomorrow"), "notify needs an id, a title and a trigger"),
      (note(["date": later]), "notify needs an id, a title and a trigger"),
      (note(["type": "hourly", "hour": 9, "minute": 0]), "notify: unknown trigger hourly"),
      (note(["type": "date", "date": "soon"]), "notify: date needs a time in ms"),
      (note(["type": "date", "date": Double.infinity]), "notify: date needs a time in ms"),
      (note(["type": "daily", "hour": 24, "minute": 0]), "notify: daily needs hour in 0...23"),
      (note(["type": "daily", "hour": 9.5, "minute": 0]), "notify: daily needs hour in 0...23"),
      (note(["type": "daily", "hour": 9]), "notify: daily needs minute in 0...59"),
      (note(["type": "weekly", "weekday": 0, "hour": 9, "minute": 0]), "notify: weekly needs weekday in 1...7"),
      (note(["type": "monthly", "day": 32, "hour": 9, "minute": 0]), "notify: monthly needs day in 1...31"),
      (note(["type": "yearly", "month": 12, "day": 1, "hour": 9, "minute": 0]), "notify: yearly needs month in 0...11"),
      (["op": "notify", "args": ["cancel": 5]], "notify: cancel needs an id"),
      (["op": "notify", "args": ["cancel": ""]], "notify: cancel needs an id"),
    ]
    for (body, why) in bad {
      let got = ask(body)
      expect(got.0 == nil && got.1 == why, "notify refuses \(body): \(got.1 ?? "no error")")
    }
    expect(center.asked == 0 && center.added.isEmpty && center.removed.isEmpty, "bad notify args never reach the centre")

    // notify: each trigger kind, replace by id, pending, cancel; turned off says so.
    func trigger(_ t: [String: Any], id: String = "utopia:v:1") -> (repeats: Bool, c: DateComponents)? {
      guard ask(note(t, id: id)).0 as? String == id, let tr = center.added.last?.trigger as? UNCalendarNotificationTrigger else { return nil }
      return (tr.repeats, tr.dateComponents)
    }
    let when = Date(timeIntervalSince1970: 1_900_000_000)
    let once = trigger(["type": "date", "date": when.timeIntervalSince1970 * 1000])
    expect(once?.repeats == false && once?.c == Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: when), "a date: once, at that time")
    expect(center.asked == 1 && center.added.first?.content.title == "Water" && center.added.first?.content.body == "The plants", "a reminder asks first and keeps its words")
    let daily = trigger(["type": "daily", "hour": 9, "minute": 0])
    expect(daily?.repeats == true && daily?.c.hour == 9 && daily?.c.minute == 0 && daily?.c.weekday == nil && daily?.c.day == nil, "daily: every day at 9:00")
    let weekly = trigger(["type": "weekly", "weekday": 5, "hour": 18, "minute": 30])
    expect(weekly?.repeats == true && weekly?.c.weekday == 5 && weekly?.c.hour == 18 && weekly?.c.minute == 30, "weekly: Thursdays at 18:30")
    let monthly = trigger(["type": "monthly", "day": 15, "hour": 7, "minute": 5])
    expect(monthly?.repeats == true && monthly?.c.day == 15 && monthly?.c.month == nil, "monthly: the 15th")
    let yearly = trigger(["type": "yearly", "month": 2, "day": 1, "hour": 9, "minute": 0])
    expect(yearly?.repeats == true && yearly?.c.month == 3 && yearly?.c.day == 1, "yearly: month 0-11 becomes March")
    _ = trigger(["type": "daily", "hour": 8, "minute": 0], id: "utopia:v:2")
    expect(ask(["op": "notify", "args": ["pending": true]]).0 as? [String] == ["utopia:v:1", "utopia:v:2"], "the same id replaces; pending lists ids")
    expect(ask(["op": "notify", "args": ["cancel": "utopia:v:2"]]).0 as? String == "utopia:v:2" && center.removed == ["utopia:v:2"], "cancel by id")
    center.added.removeAll { $0.identifier == "utopia:v:2" }
    expect(ask(["op": "notify", "args": ["ask": true]]).0 as? Bool == true, "ask: allowed")
    center.allow = false
    let off = ask(note(["type": "daily", "hour": 9, "minute": 0], id: "utopia:v:3"))
    expect(off.1 == "Notifications are turned off" && !center.added.contains { $0.identifier == "utopia:v:3" }, "turned off: says so, adds nothing")
    expect(ask(["op": "notify", "args": ["ask": true]]).0 as? Bool == false, "ask: not allowed")
    center.allow = true

    // print: nothing to print without the app's window (never a crash).
    expect(ask(["op": "print"]).1 == "Nothing to print", "print without a window says so")

    // Links and files for the open screen.
    let h = { (s: String) in Bridge.hash(of: URL(string: s)!) }
    let sc = Brand.scheme
    expect(h("\(sc)://open#zAbC-_1") == "zAbC-_1" && h("\(sc):///open#zAbC") == "zAbC" && h("\(sc.uppercased())://open/#eyJ9") == "eyJ9", "a <scheme>://open link gives its hash")
    expect([h("\(sc)://settings#zAbC"), h("\(sc)://open"), h("\(sc)://open#"), h("https://example.com/open#zAbC"), h("\(sc)://open#a'b")].allSatisfy { $0 == nil }, "another route, no hash, another scheme or odd characters: nothing")
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("check-\(ProcessInfo.processInfo.processIdentifier).utopia.json")
    let json = Data(#"{"name":"Notes","utopia":{"id":"notes"}}"#.utf8)
    try? json.write(to: file)
    let fh = Bridge.hash(of: file) ?? ""
    try? FileManager.default.removeItem(at: file)
    let b64 = fh.dropFirst().replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    let raw = Data(base64Encoded: b64.padding(toLength: (b64.count + 3) / 4 * 4, withPad: "=", startingAt: 0))
    expect(fh.hasPrefix("z") && raw.flatMap { try? ($0 as NSData).decompressed(using: .zlib) as Data } == json, "a file becomes a deflated link hash, as shared links are")
    expect(Bridge.hash(of: file) == nil, "a missing file: nothing")

    // Links to an app and to one of its screens (the phones' router takes the same paths).
    func p(_ u: String) -> String? { Bridge.page(of: URL(string: u)!) }
    expect(p("\(sc)://app/habits/stats") == "app/habits/stats" && p("\(sc)://app/habits") == "app/habits" && p("\(sc):///app/my-day/week_2/") == "app/my-day/week_2", "an app link and a screen link give their route")
    expect(p("\(sc)://app/habits?solo=1") == "app/habits?solo=1" && p("\(sc)://app/habits/stats?solo=1&x=2") == "app/habits/stats?solo=1", "only solo=1 is carried")
    expect([p("\(sc)://app"), p("\(sc)://app/a/b/c"), p("\(sc)://app/../settings"), p("\(sc)://app/a%2Fb"), p("\(sc)://app/a%23b"), p("\(sc)://settings"), p("https://app/habits/stats")].allSatisfy { $0 == nil }, "no id, too deep, odd characters, another route or scheme: nothing")
    expect(p("\(sc)://open#zAbC") == "open#zAbC", "a shared link still goes to the open screen")

    // In a web view, with the real shim.
    _ = NSApplication.shared
    let pages = Pages(), nav = Nav(), config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.setURLSchemeHandler(pages, forURLScheme: "utopia-app")
    config.setURLSchemeHandler(pages, forURLScheme: "other-app")
    bridge.install(config, shim: shim)
    let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 400, height: 300), configuration: config)
    web.navigationDelegate = nav
    func open(_ url: String) {
      nav.done = false
      web.load(URLRequest(url: URL(string: url)!))
      spin { nav.done }
    }
    func js(_ code: String) -> String {
      var out: String?
      web.callAsyncJavaScript(code, arguments: [:], in: nil, in: .page) { out = (try? $0.get()) as? String ?? "error: \($0)" }
      spin { out != nil }
      return out ?? "timeout"
    }
    let tryShim = "try { return 'answered ' + JSON.stringify(await utopiaMac.call(op)) } catch (e) { return 'refused: ' + e.message }"

    count = 0
    open("utopia-app://app/")
    expect(js("return JSON.stringify(await utopiaMac.call('ping'))").contains("\"bridge\":\(Bridge.version)") && js("return JSON.stringify((await utopiaMac.call('ping')).ops)").contains("\"nearby\",\"notify\",\"ocr\""), "the app's page: ping answers")
    expect(js("const d = Object.getOwnPropertyDescriptor(window, 'utopiaMac'); return String(Object.isFrozen(d.value) && !d.writable && !d.configurable)") == "true", "window.utopiaMac is frozen and fixed")
    expect(js("return String(Object.keys(window.utopiaMac))") == "call", "window.utopiaMac has only call")
    expect(js("const op = 'count'; " + tryShim) == "answered 1", "the app's page: an op runs")
    expect(js("const op = 'signIn'; " + tryShim) == "refused: signIn isn't in this Mac app yet", "the app's page: a stub says not yet")
    expect(js("return JSON.stringify(await utopiaMac.call('notify', { pending: true }))") == "[\"utopia:v:1\"]", "the app's page: notify answers")
    expect(js("try { await utopiaMac.call('notify', { id: 'x', title: 'T', trigger: { type: 'daily', hour: 25, minute: 0 } }) } catch (e) { return e.message }") == "notify: daily needs hour in 0...23", "the app's page: bad notify args are an error")
    bridge.web = web
    expect(js("try { await utopiaMac.call('print') } catch (e) { return e.message }") == "Nothing to print", "the app's page: print without a window says so")
    let realPrint = bridge.ops["print"]
    var printed = 0
    bridge.ops["print"] = { _, reply in printed += 1; reply(true, nil) }
    _ = js("window.print(); await new Promise((r) => setTimeout(r, 50)); return ''")
    expect(printed == 1, "window.print() goes to the print op")
    bridge.ops["print"] = realPrint
    // Quitting: a page that saves as it is left, and whose save takes a moment.
    _ = js("document.addEventListener('visibilitychange', () => navigator.locks.request('utopia:storage', () => new Promise((r) => setTimeout(() => (window.saved = document.visibilityState, r()), 500))), { once: true }); return ''")
    var left = 0
    Bridge.settle(web, limit: 5) { left += 1 }
    spin { left > 0 }
    expect(js("return window.saved ? 'saved' : 'lost'") == "saved", "quitting waits for what was typed to be saved")
    _ = js("navigator.locks.request('utopia:commit', () => new Promise(() => {})); return ''")
    let asked = Date()
    Bridge.settle(web, limit: 1) { left += 1 }
    spin { left > 1 }
    _ = js("await new Promise((r) => setTimeout(r, 300)); return ''")
    expect(left == 2 && Date().timeIntervalSince(asked) < 2, "a page that never answers is not waited for longer, and it quits once")
    // An update whose page hangs gives way in the same window (main.swift, goBack): with its process still busy a plain load would never come through.
    let room = NSWindow(contentRect: web.frame, styleMask: [.titled], backing: .buffered, defer: true) // never shown
    room.isReleasedWhenClosed = false
    var hung: WKWebView? = WKWebView(frame: web.frame, configuration: config)
    hung!.navigationDelegate = nav; hung!.pageZoom = 1.5; room.contentView = hung
    nav.done = false; hung!.load(URLRequest(url: URL(string: "utopia-app://app/")!)); spin { nav.done }
    hung!.callAsyncJavaScript("localStorage.setItem('typed', 'kept'); await navigator.locks.request('utopia:hang', () => { for (;;) {} })", arguments: [:], in: nil, in: .page) { _ in }
    let held = Date() + 1; spin { Date() > held }
    var next: WKWebView?
    nav.done = false
    Bridge.replace(hung!, limit: 0.5) { next = $0; $0.load(URLRequest(url: URL(string: "utopia-app://app/")!)) }
    hung = nil
    spin { nav.done }
    expect(nav.done && room.contentView === next && next?.pageZoom == 1.5, "a page that hangs gives way to another in the same window")
    var after: String?
    next?.callAsyncJavaScript("await navigator.locks.request('utopia:hang', () => {}); return localStorage.getItem('typed')", arguments: [:], in: nil, in: .page) { after = (try? $0.get()) as? String ?? "error: \($0)" }
    spin { after != nil }
    expect(after == "kept", "and what it had saved, and its locks, are the next page's (\(after ?? "no answer"))")
    let seen = (center.asked, center.added.count, center.removed.count)
    let frames = js("while (got.length < 2) await new Promise((r) => setTimeout(r, 20)); return got.sort().join(' | ')")
    expect(frames == "other-app://x/frame refused: Only Utopia's own pages can use the Mac app | utopia-app://app/frame refused: Only Utopia's own pages can use the Mac app", "iframes, same origin or not, are refused: \(frames)")
    open("other-app://x/")
    expect(js("const op = 'count'; " + tryShim) == "refused: Only Utopia's own pages can use the Mac app", "a page from another origin is refused")
    expect(js("const op = 'ping'; " + tryShim) == "refused: Only Utopia's own pages can use the Mac app", "a page from another origin gets no ping")
    let post = { (m: String) in js("try { await webkit.messageHandlers.utopia.postMessage(\(m)); return 'answered' } catch (e) { return e.message }") }
    expect(post("{ op: 'notify', args: { id: 'x', title: 'T', trigger: { type: 'daily', hour: 9, minute: 0 } } }") == "Only Utopia's own pages can use the Mac app", "a page from another origin can't set a reminder")
    expect(post("{ op: 'notify', args: { cancel: 'utopia:v:1' } }") == "Only Utopia's own pages can use the Mac app", "nor cancel one")
    expect(post("{ op: 'print', args: {} }") == "Only Utopia's own pages can use the Mac app" && printed == 1, "nor print")
    expect(center.asked == seen.0 && center.added.count == seen.1 && center.removed.count == seen.2, "the centre saw nothing from another origin")
    expect(count == 1, "only the app's own call ran (count \(count))")

    // The hosted build (site.swift): the hosted page's origin is never trusted, and the cache is whole or not used.
    expect(!Bridge.trusted(scheme: "https", host: Brand.hosted.host!, mainFrame: true), "a hosted https page is not trusted: it is served through utopia-app://")
    expect(!Bridge.trusted(scheme: "http", host: "localhost", mainFrame: true), "nor a local http page")
    expect(Site.local("/_expo/static/js/web/a.js?x=1") == "_expo/static/js/web/a.js" && Site.local("favicon.ico") == "favicon.ico", "a build path loses its query and leading slash")
    expect(["../x", "/a/../b", "https://x/y.js", "//x/y.js", "a\\b", "data:text/plain,x", "#top", "/", "a//b", ""].allSatisfy { Site.local($0) == nil }, "paths that leave the folder or the build are dropped")
    expect(Site.hostedURL(args: ["x", "--hosted", "http://127.0.0.1:9"], automated: false) == Site.hosted, "a real launch ignores --hosted")
    expect(Site.hostedURL(args: ["x", "--screen", "1", "--hosted", "http://127.0.0.1:9"], automated: false).port == 9, "a check copy may point it at a local port")
    expect(Site.hostedURL(args: ["--screen", "1", "--hosted", "http://example.com/"], automated: false) == Site.hosted, "but not at plain http elsewhere")

    checkSite(expect, spin)

    // Calendar repeat rules (ops/Calendar.swift): parse, text and EventKit round trip, with no calendar touched.
    let repeatWeekly = try? RepeatRule.parse(["freq": "Weekly", "interval": 2.0, "days": [2.0, 4.0], "count": 5.0] as [String: Any])
    expect(repeatWeekly?.text == "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5", "a repeat parses to an RRULE-style string (\(repeatWeekly?.text ?? "nil"))")
    expect(repeatWeekly.map { RepeatRule($0.ek) } == repeatWeekly, "a rule survives the trip through EventKit")
    expect((try? RepeatRule.parse(nil)) == .some(nil), "no repeat is no rule")
    expect((try? RepeatRule.parse(["freq": "hourly"] as [String: Any])) == nil, "an unknown freq is refused")
    expect((try? RepeatRule.parse(["freq": "daily", "interval": 0.0] as [String: Any])) == nil, "interval 0 is refused")
    expect((try? RepeatRule.parse(["freq": "daily", "count": 2.0, "until": 1_700_000_000_000.0] as [String: Any])) == nil, "count and until together are refused")
    expect((try? RepeatRule.parse(["freq": "weekly", "days": [8.0]] as [String: Any])) == nil, "a weekday outside 1-7 is refused")
    let repeatMonthly = try? RepeatRule.parse(["freq": "monthly", "until": 1_700_000_000_000.0] as [String: Any])
    expect(repeatMonthly?.text == "FREQ=MONTHLY;UNTIL=1700000000", "until is written in seconds")

    let secondTuesday = EKRecurrenceRule(recurrenceWith: .monthly, interval: 1, daysOfTheWeek: [EKRecurrenceDayOfWeek(.tuesday, weekNumber: 2)], daysOfTheMonth: nil, monthsOfTheYear: nil, weeksOfTheYear: nil, daysOfTheYear: nil, setPositions: nil, end: nil)
    expect(RepeatRule(secondTuesday).text == "FREQ=MONTHLY;BYDAY=2TU", "the second Tuesday isn't every Tuesday")
    let dates = EKRecurrenceRule(recurrenceWith: .yearly, interval: 1, daysOfTheWeek: nil, daysOfTheMonth: [1, 15], monthsOfTheYear: [3], weeksOfTheYear: nil, daysOfTheYear: nil, setPositions: nil, end: nil)
    expect(RepeatRule(dates).text.hasPrefix("FREQ=YEARLY") && RepeatRule(dates).text.contains("BYMONTH=3"), "months are kept (\(RepeatRule(dates).text))")
    expect(Events.once([("a", true), ("a", true), ("b", false), ("b", false)], max: 500) == [0, 2, 3] && Events.once([("a", true), ("a", true)], max: 50) == [0, 1], "an import counts a repeating event once")

    print("bridge check: \(passed) passed, \(failed) failed")
    exit(failed == 0 ? 0 : 1)
  }
}

// Checks site.swift's signed list against a local server: the files are signed by scripts/site-sign.mts itself, with keys made here and thrown away.
// Run from the repo's root (scripts/mac.sh).

@MainActor func checkSite(_ expect: (Bool, String) -> Void, _ spin: (() -> Bool) -> Void) {
  let fm = FileManager.default, root = fm.temporaryDirectory.appendingPathComponent("utopia-site-\(UUID().uuidString)")
  let site = root.appendingPathComponent("site"), cache = root.appendingPathComponent("web")
  defer { try? fm.removeItem(at: root) }

  func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }
  let use = Curve25519.Signing.PrivateKey(), spare = Curve25519.Signing.PrivateKey(), thief = Curve25519.Signing.PrivateKey()
  let keys = [hex(use.publicKey.rawRepresentation), hex(spare.publicKey.rawRepresentation)]

  let git = Process(), said = Pipe()
  git.executableURL = URL(fileURLWithPath: "/usr/bin/env"); git.arguments = ["git", "log", "-1", "--format=%ct"]; git.standardOutput = said
  try? git.run(); git.waitUntilExit()
  let t0 = (Int(String(decoding: said.fileHandleForReading.availableData, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0) * 1000

  let page = "<html><head><link rel=\"icon\" href=\"/favicon.ico\"/><meta name=\"utopia-version\" content=\"1.0\"/><meta name=\"utopia-build\" content=\"b1\"/></head><body><script src=\"/_expo/static/js/web/entry-1.js\" defer></script></body></html>"
  let entry = "_expo/static/js/web/entry-1.js"
  func put(_ path: String, _ text: String, in dir: URL) {
    let to = dir.appendingPathComponent(path)
    try? fm.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
    try? Data(text.utf8).write(to: to)
  }
  /// The served build, signed: `b` is its build id, `at` its signing time.
  func publish(_ b: String, at: Int, key: Curve25519.Signing.PrivateKey? = use, shell: Int = 1, version: String = "1.0", big: String = "png", next: String = "", off: Int? = nil, signs: Bool = true) {
    try? fm.removeItem(at: site)
    put("index.html", page.replacingOccurrences(of: "b1", with: b).replacingOccurrences(of: "content=\"1.0\"", with: "content=\"\(version)\""), in: site)
    put("sw.js", "const FILES = [\"\(entry)\",\"assets/a b/[id].png\"];", in: site)
    put(entry, "\(b);", in: site); put("favicon.ico", "ico", in: site); put("assets/a b/[id].png", big, in: site)
    guard let key else { return }
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/usr/bin/env")
    p.arguments = ["npx", "--no-install", "tsx", "scripts/site-sign.mts", site.path]
    p.environment = ProcessInfo.processInfo.environment.merging(["UTOPIA_SITE_KEY": hex(key.rawRepresentation), "UTOPIA_SITE_AT": "\(off ?? t0 + at)", "UTOPIA_SITE_SHELL": "\(shell)", "UTOPIA_SITE_NEXT": next, "UTOPIA_SITE_SPARE": keys[1]]) { $1 }
    p.standardOutput = FileHandle.nullDevice; if !signs { p.standardError = FileHandle.nullDevice }
    try? p.run(); p.waitUntilExit()
    expect((p.terminationStatus == 0) == signs, signs ? "site-sign.mts signs the build" : "site-sign.mts refuses to sign this")
    // as it is online: the page as signed under its second name (pages.yml), and the CDN's own script in the *.html
    let signed = (try? Data(contentsOf: site.appendingPathComponent("index.html"))) ?? Data()
    try? fm.moveItem(at: site.appendingPathComponent("index.html"), to: site.appendingPathComponent("index.html.\(hex(Data(SHA256.hash(data: signed))).prefix(12)).bin"))
    put("index.html", page + "<script src=\"/cdn-cgi/x.js\"></script>", in: site)
  }

  func spareList(_ next: String?, at: Int) -> Data {
    let body = Data("{\"v\":1,\"at\":\(at),\"version\":\"1.0\",\"build\":\"x\",\"shell\":1,\"files\":{}\(next.map { ",\"next\":\"\($0)\"" } ?? "")}".utf8).base64EncodedString()
    let sig = (try? spare.signature(for: Data("{\"body\":\"\(body)\"}".utf8))).map(hex) ?? ""
    return Data("{\"body\":\"\(body)\",\"signature\":{\"key\":\"\(keys[1])\",\"sig\":\"\(sig)\"}}".utf8)
  }

  // A local server; `start` again after stopping it serves the same port.
  var server = Process(), port = "0"
  defer { server.terminate() }
  try? fm.createDirectory(at: site, withIntermediateDirectories: true)
  func start() {
    let out = Pipe()
    server = Process()
    server.executableURL = URL(fileURLWithPath: "/usr/bin/env")
    server.arguments = ["python3", "-u", "-m", "http.server", port, "--bind", "127.0.0.1", "--directory", site.path]
    server.standardOutput = out; server.standardError = FileHandle.nullDevice
    try? server.run()
    let hello = String(decoding: out.fileHandleForReading.availableData, as: UTF8.self)
    if let r = hello.range(of: #"port [0-9]+"#, options: .regularExpression) { port = String(hello[r].dropFirst(5)) } else { expect(false, "a local server starts: \(hello)") }
  }
  start()
  let base = URL(string: "http://127.0.0.1:\(port)/")!

  func trust(_ built: Int = 100, keys k: [String]? = nil) -> Site.Trust { Site.Trust(keys: k ?? keys, built: t0 + built) }
  /// One launch's refresh, as main.swift does it: download, swap, remember. Returns what went wrong.
  func take(_ t: Site.Trust, app: String = "1.0", inside: String? = nil) -> Site.Failure? {
    var done = false, failed: Site.Failure?
    Task { @MainActor in
      do { _ = try await Site.update(base: base, cache: cache, app: app, trust: t, inside: inside) } catch { failed = error as? Site.Failure ?? .incomplete }
      done = true
    }
    spin { done }
    return done ? failed : .incomplete
  }
  func held(_ t: Site.Trust, app: String = "1.0") -> String? { Site.complete(cache, app: app, trust: t)?.list.build }
  func leftovers() -> Bool { ((try? fm.contentsOfDirectory(atPath: root.path)) ?? []).contains { $0.hasPrefix("tmp-") } }
  func wipe() { try? fm.removeItem(at: cache); try? fm.removeItem(at: root.appendingPathComponent("web.prev")) }

  // The first start after an install (ADR 0174): the gate stays until a signed build is here.
  let new = trust()
  func gated(_ fetched: Int = 0) -> Bool { Site.gated(new, fetched: fetched, held: Site.complete(cache, app: "1.0", trust: new)) }
  expect(gated() && !Site.gated(trust(keys: []), fetched: 0, held: nil), "a new install waits for the signed version; one without keys doesn't")
  expect(!gated(Site.shell) && gated(Site.shell - 1), "after the first fetch there is no gate, until a new shell asks again")
  server.terminate()
  server.waitUntilExit()
  expect(take(new) != nil && gated() && !leftovers(), "no network: the gate stays")
  start()
  publish("g1", at: 200, key: thief)
  expect(take(new) == .unsigned && gated(), "a bad signature: the gate stays")
  publish("g1", at: 200); try? fm.removeItem(at: site.appendingPathComponent("favicon.ico"))
  expect(take(new) != nil && gated() && !leftovers(), "a download broken off: the gate stays, nothing half is left")
  publish("g1", at: 200)
  expect(take(new) == nil && held(new) == "g1" && !gated(), "trying again succeeds and opens the gate")
  // A quit between swap's two renames leaves only web.prev.
  try? fm.moveItem(at: cache, to: root.appendingPathComponent("web.prev"))
  Site.tidy(root, new)
  expect(held(new) == "g1", "the last good build is put back, not removed")
  wipe()

  let t = trust()
  publish("b1", at: 200, key: nil)
  expect(take(t) != nil && held(t) == nil && !leftovers(), "no list on the site: nothing is taken")
  publish("b1", at: 200)
  expect(take(t) == nil && held(t) == "b1" && t.memory.seen[keys[0]] == t0 + 200, "a signed build is taken and its time remembered")
  publish("b2", at: 300, key: nil)
  expect(take(t) != nil && held(t) == "b1", "the list goes missing: the app keeps what it has")

  publish("b2", at: 300); put(entry, "xx;", in: site)
  expect(take(t) == .changed(entry) && held(t) == "b1" && !leftovers(), "a file changed after signing (same size) is refused, nothing half is left")
  publish("b2", at: 300); put(entry, String(repeating: "x", count: 100_000), in: site)
  expect(take(t) == .tooLarge && held(t) == "b1" && !leftovers(), "a file longer than its listed size is cut off")
  publish("b2", at: 300); put("site.json", String(repeating: " ", count: Site.listMax + 1), in: site)
  expect(take(t) == .tooLarge && held(t) == "b1", "so is an oversized list")
  publish("b2", at: 300); try? fm.removeItem(at: site.appendingPathComponent("favicon.ico"))
  expect(take(t) != nil && held(t) == "b1" && !leftovers(), "a download that stops half way leaves nothing")
  publish("b2", at: 300)
  let listURL = site.appendingPathComponent("site.json"), signed = (try? String(contentsOf: listURL, encoding: .utf8)) ?? ""
  try? signed.replacingOccurrences(of: "\"body\":\"e", with: "\"body\":\"f").write(to: listURL, atomically: true, encoding: .utf8)
  expect(take(t) == .unsigned && held(t) == "b1", "a changed list is refused")
  publish("b2", at: 300, key: thief)
  expect(take(t) == .unsigned && held(t) == "b1", "a list signed with another key is refused")
  publish("b0", at: 150)
  expect(take(t) == .older && held(t) == "b1", "an older list with a good signature is refused")
  publish("b2", at: 300, version: "0.9")
  expect(take(t) == .older && held(t) == "b1", "a build made for an older app is refused")
  publish("b2", at: 300, shell: 2)
  expect(take(t) == .needsShell && held(t) == "b1", "a list that needs a newer app is not taken")
  expect(take(trust(keys: [])) == .unsigned && held(trust(keys: [])) == nil, "an app without keys takes and serves no hosted build")

  // The app itself is newer than what was signed before.
  expect(held(trust(250)) == nil, "a cache signed before the app was built is not served")
  publish("b0", at: 240)
  expect(take(trust(250)) == .older, "nor is such a list downloaded")

  // The cache changed by hand.
  let list = Site.complete(cache, app: "1.0", trust: t)!.list
  put("settings.html", "<script>planted</script>", in: cache)
  expect(Site.read(cache.appendingPathComponent("settings.html"), in: cache, list) == nil, "a file the list doesn't name is never served")
  expect(Site.read(cache.appendingPathComponent(entry), in: cache, list) == Data("b1;".utf8), "a listed file is")
  put(entry, "zz;", in: cache)
  expect(Site.read(cache.appendingPathComponent(entry), in: cache, list) == nil && held(t) == nil, "a file changed on disk (same size) is not served, at once or at the next launch")
  put(entry, "b1;", in: cache)
  expect(held(t) == "b1", "as signed again")
  let cached = cache.appendingPathComponent("site.json"), was = (try? Data(contentsOf: cached)) ?? Data()
  try? fm.removeItem(at: cached)
  expect(held(t) == nil, "a cache without a list (an older app's) is not served")
  try? was.write(to: cached)

  let third0 = Curve25519.Signing.PrivateKey()
  // The spare key: the one in use is stolen, and the thief has sent a build far ahead.
  publish("evil", at: 9_000_000)
  expect(take(t) == nil && held(t) == "evil", "(a stolen key signs what the app takes)")
  publish("b3", at: 400, key: spare, next: hex(third0.publicKey.rawRepresentation))
  expect(take(t) == nil && held(t) == "b3" && t.memory.retired == [keys[0]], "the spare's list is taken, whatever the stolen key's time was")
  publish("evil2", at: 9_900_000)
  expect(take(t) == .unsigned && held(t) == "b3", "from then on the first key counts for nothing")
  publish("b2", at: 390, key: spare, next: hex(third0.publicKey.rawRepresentation))
  expect(take(t) == .older && held(t) == "b3", "an older list of the spare's is refused too")
  var saved = Site.Trust.Memory()
  let keeps = Site.Trust(keys: keys, built: t0 + 100, save: { saved = $0 })
  _ = held(keeps)
  wipe()
  publish("evil", at: 9_000_000)
  expect(saved.retired == [keys[0]] && take(Site.Trust(keys: keys, built: t0 + 100, memory: saved)) == .unsigned, "that is remembered outside the cache")

  // The spare names the next key, once, and goes back in the drawer.
  let second = Curve25519.Signing.PrivateKey(), third = Curve25519.Signing.PrivateKey()
  let secondKey = hex(second.publicKey.rawRepresentation), thirdKey = hex(third.publicKey.rawRepresentation)
  wipe()
  let moved = trust()
  publish("n0", at: 600, next: hex(thief.publicKey.rawRepresentation))
  expect(take(moved) == nil && moved.memory.next == nil, "`next` in a list of the key in use is ignored")
  publish("n1", at: 700, key: spare, next: secondKey)
  expect(take(moved) == nil && held(moved) == "n1" && moved.memory.next == secondKey && moved.memory.retired == [keys[0]], "the spare names the next key")
  publish("n2", at: 800, key: second)
  expect(take(moved) == nil && held(moved) == "n2", "the next key signs the releases that follow")
  publish("n3", at: 750, key: second)
  expect(take(moved) == .older, "and can't go back either")
  publish("n4", at: 900, key: spare, next: thirdKey)
  expect(take(moved) == nil && moved.memory.next == thirdKey && moved.memory.retired == [keys[0], secondKey], "a second theft is cured the same way")
  publish("n5", at: 950, key: second)
  expect(take(moved) == .unsigned && held(moved) == "n4", "retired keys stay retired")
  publish("n6", at: 700, key: spare, next: hex(third0.publicKey.rawRepresentation))
  expect(take(moved) == .older && moved.memory.next == thirdKey, "an old list of the spare's can't switch keys back")

  // What the spare may not do.
  wipe()
  let calm = trust()
  publish("m1", at: 600)
  expect(take(calm) == nil, "(a build of the key in use)")
  publish("m2", at: 700, key: spare, signs: false)
  publish("m2", at: 700, key: spare, next: keys[0])
  expect(take(calm) == nil && held(calm) == "m2" && calm.memory.retired.isEmpty, "the spare naming the key in use retires nothing")
  expect((try? calm.open(spareList(nil, at: t0 + 800))) == nil && calm.memory.retired.isEmpty, "a spare list that names no next key is not taken and retires nothing")
  // Another pair of keys, in a later app: what was remembered about the old pair doesn't follow.
  let newUse = Curve25519.Signing.PrivateKey(), newKeys = [hex(newUse.publicKey.rawRepresentation), keys[1]]
  let later = Site.Trust(keys: newKeys, built: t0 + 100, memory: moved.memory)
  expect(later.memory.next == nil && later.memory.retired.isEmpty, "a later app's own keys replace a key named for the old pair")
  wipe()
  publish("p1", at: 1000, key: third)
  expect(take(later) == .unsigned, "the old pair's next key no longer signs")
  publish("p2", at: 1100, key: newUse)
  expect(take(later) == nil && held(later) == "p2", "the later app's own key does")
  // What the memory is written as may gain fields.
  let short = try? JSONDecoder().decode(Site.Trust.Memory.self, from: Data(#"{"retired":["ab"]}"#.utf8))
  expect(short?.retired == ["ab"] && short?.seen.isEmpty == true, "a memory without a later field keeps what it has")

  // The same build signed again, and the build already inside the app.
  wipe()
  let same = trust()
  publish("q1", at: 1200)
  expect(take(same, inside: "q1") == nil && held(same) == nil && same.memory.seen[keys[0]] == t0 + 1200, "the build inside the app is not downloaded, but its time is remembered")
  publish("q0", at: 1150)
  expect(take(same) == .older, "so an older list of another build is refused after it")

  // A new build that fails here gives way to the last good one, kept beside it.
  wipe()
  let back = trust(), last = root.appendingPathComponent("web.prev")
  func serves(_ t: Site.Trust) -> String? { Site.pick(cache, app: "1.0", trust: t)?.held.list.build }
  publish("w1", at: 2000)
  expect(take(back) == nil && back.tried(t0 + 2000) && serves(back) == "w1", "(a build that works)")
  back.worked(t0 + 2000)
  publish("w2", at: 2100)
  expect(take(back) == nil && serves(back) == "w2", "(the next one)")
  Site.tidy(root, back)
  expect(fm.fileExists(atPath: last.path), "the last good build stays until the new one has proved itself")
  expect(back.tried(t0 + 2100) && back.tried(t0 + 2100) && !back.tried(t0 + 2100) && serves(back) == "w1", "after two launches that ended before it could, the last good one is served")
  back.quit(drew: true)
  expect(serves(back) == "w1" && take(back) == nil && serves(back) == "w1", "for good: the same list again changes nothing")
  publish("w3", at: 2200)
  expect(take(back) == nil && serves(back) == "w3" && Site.at(last, back) == t0 + 2000, "a newer one is tried, and the last good one is still there")
  back.failed(t0 + 2200)
  expect(serves(back) == "w1", "it fails too: the same last good one")
  publish("w1", at: 2000)
  expect(take(back) == .older, "a server still can't offer it")
  put(entry, "zz;", in: last)
  expect(serves(back) == nil, "changed on disk it is not served either: the app's own copy is")
  put(entry, "w1;", in: last)
  publish("w4", at: 2300)
  expect(take(back) == nil && back.tried(t0 + 2300), "(the cure)")
  back.worked(t0 + 2300)
  Site.tidy(root, back)
  expect(serves(back) == "w4" && !fm.fileExists(atPath: last.path), "a build that works ends that: nothing older is kept")
  publish("w5", at: 2400)
  expect(take(back) == nil && back.tried(t0 + 2400) && back.tried(t0 + 2400), "(one that ended two launches)")
  publish("w6", at: 2500)
  expect(take(back) == nil && back.tried(t0 + 2500) && back.memory.bad != t0 + 2500 && serves(back) == "w6", "a newer build that never ran doesn't inherit the tries of the one before it")
  expect(back.tried(t0 + 2500), "(its second)")
  back.quit(drew: false)
  expect(!back.tried(t0 + 2500) && serves(back) == "w4", "quit before it drew anything: that launch counts, so a blank build gives way")
  try? fm.removeItem(at: cache)
  Site.tidy(root, back)
  expect(serves(back) == "w4", "stopped between the delete and the rename: the last good build is still served")
  expect((try? Site.swap(root.appendingPathComponent("tmp-gone"), cache: cache, trust: back)) == nil && serves(back) == "w4", "and after a swap that failed")

  // Whether a page draws and stays, by answers that may never come.
  func proves(_ ask: @escaping (@escaping (Bool) -> Void) -> Void) -> Bool? {
    var out: Bool?, done = false
    Task { @MainActor in out = await Site.proves(limit: 30, second: 1_000_000, ask: ask); done = true }
    let end = Date().addingTimeInterval(10)
    spin { done || Date() >= end }
    return out
  }
  var asked = 0
  expect(proves { asked += 1; $0(asked > 3) } == true && asked == 13, "ten answers in a row that something is drawn: it works")
  asked = 0
  expect(proves { _ in asked += 1 } == false && asked == 1, "a page that hangs uses up its time all the same, and isn't asked twice")
  expect(proves { $0(false) } == false, "a blank one too")

  // A time the signer won't write.
  publish("z", at: 0, off: t0 + 400 * 86_400_000, signs: false)

  // How long a launch spends on a real-sized build.
  wipe()
  publish("big", at: 500, big: String(repeating: "x", count: 8_700_000))
  let fresh = trust()
  expect(take(fresh) == nil, "a build of 8.7 MB is taken")
  let start = Date()
  expect(held(fresh) == "big", "and checked at launch")
  print(String(format: "check: 8.7 MB checked in %.0f ms", Date().timeIntervalSince(start) * 1000))
}
