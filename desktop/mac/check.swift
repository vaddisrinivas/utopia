// Checks bridge.swift: the rule on its own, notify / print / links with bad and good input, then in a real (hidden) web view
// with the real shim.js: the app's page gets answers; its iframes and a page from another origin get an error and run nothing.
// Run by scripts/mac.sh before it builds; `scripts/mac.sh check` runs only this. Never touches the real notification centre.
import Cocoa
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

    // The rule on its own.
    expect(Bridge.trusted(scheme: "utopia-app", host: "app", mainFrame: true), "the app's top frame is trusted")
    expect(!Bridge.trusted(scheme: "utopia-app", host: "app", mainFrame: false), "the app's own iframe is not")
    expect(!Bridge.trusted(scheme: "https", host: "app", mainFrame: true), "another scheme is not")
    expect(!Bridge.trusted(scheme: "utopia-app", host: "other", mainFrame: true), "another host is not")
    expect(!Bridge.trusted(scheme: "", host: "", mainFrame: true), "an opaque origin (data:, about:) is not")

    func spin(until done: () -> Bool) {
      let end = Date() + 15
      while !done() && Date() < end { RunLoop.main.run(mode: .default, before: Date() + 0.02) }
    }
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
    expect(ask(["op": "pickFolder", "args": [:]]).1 == "pickFolder isn't in this Mac app yet", "a stub says not yet")
    expect(ask(["op": "nope"]).1 == "Unknown Mac op: nope", "an unknown op is refused")
    expect(ask("ping").1 == "A Mac call needs an op", "a message that isn't { op, args } is refused")
    expect(ask(["op": "count", "args": [1]]).1 == "count: args must be an object" && count == 1, "args that aren't an object are refused")
    let ping = ask(["op": "ping"]).0 as? [String: Any]
    let listed = ping?["ops"] as? [String] ?? []
    expect(ping?["version"] as? String == "dev" && ping?["bridge"] as? Int == Bridge.version && Set(listed).isSuperset(of: ["count", "nearby", "notify", "ocr", "ping", "print"]), "ping gives the version, the bridge version and working ops")
    expect(Set(macOps.map { $0.name }).count == macOps.count && macOps.allSatisfy { !$0.name.isEmpty } && Set(listed).isSuperset(of: macOps.map { $0.name }), "every registered op has its own name and is listed")
    expect(Set(ping?["native"] as? [String] ?? []) == Set(macOps.filter { $0.native }.map { $0.name }) && !(ping?["native"] as? [String] ?? []).contains("ble"), "ping's native list is the ops that take the phones' calls")
    expect(ask(["op": "secretGet", "args": [String: Any]()]).1 == "secretGet needs name" && ask(["op": "clipboard", "args": [String: Any]()]).1 == "clipboard needs text", "a registered op refuses missing args")
    expect(ask(["op": "nearby", "args": ["do": "nope"]]).1 == "nearby: unknown do" && ask(["op": "nearby", "args": ["do": "connect", "id": "gone"]]).0 == nil, "nearby: an unknown step is refused; a peer that isn't there connects to nothing")
    expect(ask(["op": "nearby", "args": ["do": "dial", "host": "127.0.0.1", "port": 0]]).0 == nil, "nearby: dialling port 0 connects to nothing")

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

    let page = "<html><head><link rel=\"icon\" href=\"/favicon.ico\"/><meta name=\"utopia-build\" content=\"b1\"/></head><body><script src=\"/_expo/static/js/web/entry-1.js\" defer></script><a href=\"https://x.test/\">x</a></body></html>"
    let sw = "const FILES = [\"_expo/static/js/web/entry-1.js\",\"assets/a b/[id].png\"];"
    expect(Site.refs(html: page) == ["_expo/static/js/web/entry-1.js", "favicon.ico"], "index.html names its local files")
    expect(Site.listed(sw: sw) == ["_expo/static/js/web/entry-1.js", "assets/a b/[id].png"] && Site.build(html: page) == "b1", "sw.js lists files; the build id is read")
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("utopia-site-\(UUID().uuidString)"), fm = FileManager.default
    defer { try? fm.removeItem(at: root) }
    try? fm.createDirectory(at: root, withIntermediateDirectories: true)
    var served = ["index.html": page, "sw.js": sw, "_expo/static/js/web/entry-1.js": "1;", "favicon.ico": "ico", "assets/a b/[id].png": "png"]
    var asked: [String] = []
    func fetch(_ u: URL) async throws -> Data {
      asked.append(u.path)
      guard let s = served[String(u.path.dropFirst())] else { throw URLError(.fileDoesNotExist) }
      return Data(s.utf8)
    }
    func run(have: String? = nil, app: String = "1.0") -> (URL?, Error?) {
      var out: (URL?, Error?)?
      Task { @MainActor in do { out = (try await Site.download(base: URL(string: "https://host.test/")!, into: root, app: app, have: have, fetch: fetch), nil) } catch { out = (nil, error) } }
      spin { out != nil }
      return out ?? (nil, URLError(.timedOut))
    }
    let cacheDir = root.appendingPathComponent("web")
    expect(Site.complete(cacheDir, app: "1.0") == nil, "no cache folder: not whole")
    served["index.html"] = ""
    expect(run().1 as? Site.Failure == .empty("index.html") && !asked.contains("/sw.js"), "an empty index.html stops the download")
    served["index.html"] = "<p>Not found</p>"
    expect(run().1 as? Site.Failure == .notHTML, "a page that isn't the build is refused")
    served["index.html"] = page; served["favicon.ico"] = nil
    expect(run().1 != nil && ((try? fm.contentsOfDirectory(atPath: root.path)) ?? []).isEmpty, "a file that fails leaves nothing behind (no temp folder, no cache)")
    served["favicon.ico"] = "ico"
    asked = []
    let got = run()
    expect(got.0 != nil && asked.sorted() == ["/_expo/static/js/web/entry-1.js", "/assets/a b/[id].png", "/favicon.ico", "/index.html", "/sw.js"].sorted(), "a good build is fetched: index.html, sw.js, and every file they name (\(asked))")
    expect(got.0.map { Site.complete($0, app: "1.0")?.build == "b1" && !fm.fileExists(atPath: cacheDir.path) } == true, "the download is whole, and the cache folder isn't touched yet")
    expect(got.0.map { Site.complete($0, app: "2.0") == nil } == true, "a build fetched by another app version isn't used")
    var half = false
    if let tmp = got.0 { try? "x".write(to: tmp.appendingPathComponent("favicon.ico"), atomically: true, encoding: .utf8); half = Site.complete(tmp, app: "1.0") == nil; try? "ico".write(to: tmp.appendingPathComponent("favicon.ico"), atomically: true, encoding: .utf8) }
    expect(half, "a file of the wrong size makes a folder not whole")
    if let tmp = got.0 { do { try Site.swap(tmp, cache: cacheDir) } catch { expect(false, "swap: \(error)") } }
    expect(Site.complete(cacheDir, app: "1.0")?.build == "b1" && !fm.fileExists(atPath: root.appendingPathComponent("web.prev").path), "swapped in: the cache is whole")
    expect(run(have: "b1").0 == nil && run(have: "b1").1 == nil, "the same build is not downloaded again")
    served["index.html"] = page.replacingOccurrences(of: "b1", with: "b2"); served["_expo/static/js/web/entry-1.js"] = "2;;"
    let next = run(have: "b1")
    if let tmp = next.0 { do { try Site.swap(tmp, cache: cacheDir) } catch { expect(false, "swap 2: \(error)") } } else { expect(false, "a new build downloads") }
    let old = root.appendingPathComponent("web.prev/_expo/static/js/web/entry-1.js")
    expect(Site.complete(cacheDir, app: "1.0")?.build == "b2" && (try? String(contentsOf: old, encoding: .utf8)) == "1;", "a newer build replaces it; the old one waits in web.prev for a running session")
    try? fm.removeItem(at: cacheDir.appendingPathComponent("assets"))
    expect(Site.complete(cacheDir, app: "1.0") == nil, "a cache missing a file it names is not used")
    try? fm.createDirectory(at: root.appendingPathComponent("tmp-left"), withIntermediateDirectories: true)
    Site.tidy(root)
    expect(!fm.fileExists(atPath: root.appendingPathComponent("tmp-left").path) && !fm.fileExists(atPath: root.appendingPathComponent("web.prev").path), "launch removes a half download and web.prev")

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

    print("bridge check: \(passed) passed, \(failed) failed")
    exit(failed == 0 ? 0 : 1)
  }
}
