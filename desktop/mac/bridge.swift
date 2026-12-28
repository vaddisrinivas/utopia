// The page ↔ app bridge: window.utopiaMac.call(op, args) (shim.js) posts { op, args } to the "utopia" handler here.
// Only the app's own pages (utopia-app://app, top frame) get an answer; anything else gets an error and nothing runs.
// Tested by check.swift (scripts/mac.sh check).
import Foundation
import UserNotifications
import WebKit

typealias Reply = @MainActor (Any?, String?) -> Void
struct Refused: Error { let why: String }

/// The notification centre as notify uses it; check.swift swaps in a fake (a bare executable has no centre).
protocol Center: AnyObject {
  func allowed(ask: Bool) async -> Bool
  func add(_ request: UNNotificationRequest) async throws
  func pending() async -> [String]
  func remove(_ ids: [String])
}

extension UNUserNotificationCenter: Center {
  /// Asks only while undecided, so the person sees one prompt, at their first reminder.
  func allowed(ask: Bool) async -> Bool {
    let s = await notificationSettings().authorizationStatus
    if s == .notDetermined && ask { return (try? await requestAuthorization(options: [.alert, .sound])) ?? false }
    return s == .authorized || s == .provisional
  }
  func pending() async -> [String] { await pendingNotificationRequests().map(\.identifier) }
  func remove(_ ids: [String]) { removePendingNotificationRequests(withIdentifiers: ids) }
}

@MainActor
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
  /// Ops that work. Each gets the message's args (an object) and replies once: a value, or nil and an error.
  var ops: [String: (_ args: [String: Any], _ reply: @escaping Reply) -> Void] = [:]
  /// Ops named for P26 (signIn); until they land they answer "not yet".
  var later = ["signIn"]
  /// Bumped when the bridge itself changes shape. The page reads it from ping and feature-detects, so an old shell keeps working with a new web build.
  nonisolated static let version = 3 // 3: secretGet fails when the Keychain refuses, instead of answering nil
  let ctx = Ctx()
  lazy var center: Center = UNUserNotificationCenter.current()
  let nearby = Nearby()
  /// The app's web view, for print.
  weak var web: WKWebView? { didSet { ctx.web = web } }

  override init() {
    super.init()
    let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "dev"
    // `native` lists the ops that answer the phones' {"native": …} calls (MacOp.native); the page routes those here.
    ops["ping"] = { [unowned self] _, reply in reply(["version": version, "bridge": Bridge.version, "ops": self.ops.keys.sorted(), "native": macOps.filter { $0.native }.map { $0.name }.sorted()], nil) }
    // Every handler in desktop/mac/ops (Registry.swift lists them): the one place a Mac feature is added.
    for op in macOps {
      ops[op.name] = { [unowned self] args, reply in
        Task { @MainActor in
          do { reply(try await op.run(args, self.ctx), nil) } catch { reply(nil, (error as? Refused)?.why ?? error.localizedDescription) }
        }
      }
    }
    // Reminders (packages/native/reminders.ts) held by the system, so they come with the window closed.
    ops["notify"] = { [unowned self] args, reply in
      Task { @MainActor in
        do { reply(try await self.notify(args), nil) } catch { reply(nil, (error as? Refused)?.why ?? error.localizedDescription) }
      }
    }
    // Your devices nearby (modules/utopia-nearby/ios/Nearby.swift; packages/sync/nearbyHere.ts): { do: start|stop|connect|dial|send|close, … };
    // its events come to the page as a "utopia-nearby" event.
    nearby.emit = { [weak self] kind, body in
      guard let data = try? JSONSerialization.data(withJSONObject: body.merging(["kind": kind]) { a, _ in a }), let json = String(data: data, encoding: .utf8) else { return }
      Task { @MainActor in _ = try? await self?.web?.evaluateJavaScript("dispatchEvent(new CustomEvent('utopia-nearby', { detail: \(json) }))") }
    }
    ops["nearby"] = { [unowned self] a, reply in
      let n = nearby, s = { (k: String) in a[k] as? String }
      switch s("do") {
      case "start": do { try n.start(tag: s("tag"), pair: s("pair"), ble: a["ble"] as? Bool ?? false); reply(true, nil) } catch { reply(nil, error.localizedDescription) }
      case "stop": n.stop(); reply(true, nil)
      case "connect": reply(s("id").flatMap(n.connect), nil)
      case "dial": reply(s("host").flatMap { h in (a["port"] as? Int).flatMap { n.dial(h, $0) } }, nil)
      case "send": n.send(s("conn") ?? "", s("line") ?? ""); reply(true, nil)
      case "close": n.close(s("conn") ?? ""); reply(true, nil)
      default: reply(nil, "nearby: unknown do")
      }
    }
  }

  /// { ask: true } → allowed?; { pending: true } → ids; { cancel: id }; else a reminder (see `reminder`), which asks first if undecided.
  func notify(_ a: [String: Any]) async throws -> Any {
    if a["ask"] as? Bool == true { return await center.allowed(ask: true) }
    if a["pending"] as? Bool == true { return await center.pending() }
    if let c = a["cancel"] {
      guard let id = c as? String, !id.isEmpty else { throw Refused(why: "notify: cancel needs an id") }
      center.remove([id])
      return id
    }
    let r = try Bridge.reminder(a) // checked before the centre sees anything
    guard await center.allowed(ask: true) else { throw Refused(why: "Notifications are turned off") }
    try await center.add(r)
    return r.identifier
  }

  /// { id, title, body?, trigger } → a request; the same id replaces. trigger is expo-notifications' shape, as phones get:
  /// { type: "date", date: ms } once, or daily / weekly / monthly / yearly with hour, minute, weekday 1–7 (Sunday first), day, month 0–11.
  nonisolated static func reminder(_ a: [String: Any]) throws -> UNNotificationRequest {
    guard let id = a["id"] as? String, !id.isEmpty, let title = a["title"] as? String, let t = a["trigger"] as? [String: Any], let type = t["type"] as? String
    else { throw Refused(why: "notify needs an id, a title and a trigger") }
    func int(_ k: String, _ r: ClosedRange<Int>) throws -> Int {
      guard let v = t[k] as? Int, r.contains(v) else { throw Refused(why: "notify: \(type) needs \(k) in \(r.lowerBound)...\(r.upperBound)") }
      return v
    }
    var c = DateComponents()
    switch type {
    case "date":
      guard let ms = t["date"] as? Double, ms.isFinite, abs(ms) < 1e15 else { throw Refused(why: "notify: date needs a time in ms") }
      c = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: Date(timeIntervalSince1970: ms / 1000))
    case "daily", "weekly", "monthly", "yearly":
      c.hour = try int("hour", 0...23)
      c.minute = try int("minute", 0...59)
      if type == "weekly" { c.weekday = try int("weekday", 1...7) }
      if type == "monthly" || type == "yearly" { c.day = try int("day", 1...31) }
      if type == "yearly" { c.month = try int("month", 0...11) + 1 }
    default: throw Refused(why: "notify: unknown trigger \(type)")
    }
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = a["body"] as? String ?? ""
    content.sound = .default
    return UNNotificationRequest(identifier: id, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: c, repeats: type != "date"))
  }

  /// What an incoming utopia://open#… link or file (a double-clicked .utopia.json) carries, as the open screen's hash:
  /// a link's own hash; a file deflated like a shared link ("z" + base64url), so /open asks before anything is installed. Nil otherwise.
  nonisolated static func hash(of url: URL) -> String? {
    if url.isFileURL {
      guard let data = try? Data(contentsOf: url, options: .mappedIfSafe), data.count < 8_000_000, let z = try? (data as NSData).compressed(using: .zlib) as Data else { return nil }
      return "z" + z.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").trimmingCharacters(in: ["="])
    }
    let route = ((url.host ?? "") + url.path).trimmingCharacters(in: ["/"])
    guard url.scheme?.lowercased() == Brand.scheme, route == "open", let h = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedFragment, !h.isEmpty,
          h.unicodeScalars.allSatisfy(CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_+/=%").contains) else { return nil }
    return h
  }

  /// The route an incoming link or file opens: "open#<hash>" for a shared app, "app/<id>[/<screen>]" (with solo=1 if asked) for one
  /// already installed, as the phones' router reads them. Nil for anything else.
  nonisolated static func page(of url: URL) -> String? {
    if let h = hash(of: url) { return "open#" + h }
    guard url.scheme?.lowercased() == Brand.scheme, let c = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
    let parts = ((c.percentEncodedHost ?? "") + c.percentEncodedPath).split(separator: "/").map(String.init)
    let plain = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.")
    guard (2...3).contains(parts.count), parts[0] == "app", parts.allSatisfy({ $0 != "." && $0 != ".." && $0.unicodeScalars.allSatisfy(plain.contains) }) else { return nil }
    return parts.joined(separator: "/") + (c.queryItems?.contains(URLQueryItem(name: "solo", value: "1")) == true ? "?solo=1" : "")
  }

  /// The app's own scheme and host, top frame only: an iframe or another site must not reach native ops, the camera or the microphone.
  nonisolated static func trusted(scheme: String, host: String, mainFrame: Bool) -> Bool {
    mainFrame && scheme == "utopia-app" && host == "app"
  }

  enum Route { case stay, outside, refuse }
  nonisolated static let inside: Set<String> = ["utopia-app", "about", "data", "blob"]

  /// Where a navigation goes. `mainFrame` is the target's (nil: a new window). The app's own page opens other schemes outside, as before;
  /// an embedded page browses the web in its own frame, and reaches the browser or Mail only with a web or mail address (top frame: on a click).
  nonisolated static func route(_ scheme: String?, mainFrame: Bool?, fromMain: Bool, clicked: Bool) -> Route {
    let s = (scheme ?? "").lowercased(), web = s == "http" || s == "https", mail = s == "mailto"
    if inside.contains(s) { return .stay }
    if mainFrame == false { return web ? .stay : mail && clicked ? .outside : .refuse }
    if fromMain { return .outside }
    return (web || mail) && (clicked || mainFrame == nil) ? .outside : .refuse
  }

  func handle(_ body: Any, trusted: Bool, reply: @escaping Reply) {
    guard trusted else { return reply(nil, "Only Utopia's own pages can use the Mac app") }
    guard let m = body as? [String: Any], let op = m["op"] as? String else { return reply(nil, "A Mac call needs an op") }
    guard let args = (m["args"] ?? [String: Any]()) as? [String: Any] else { return reply(nil, "\(op): args must be an object") }
    if let run = ops[op] { return run(args, reply) }
    reply(nil, later.contains(op) ? "\(op) isn't in this Mac app yet" : "Unknown Mac op: \(op)")
  }

  func userContentController(_ uc: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping Reply) {
    let o = message.frameInfo.securityOrigin
    handle(message.body, trusted: Bridge.trusted(scheme: o.protocol, host: o.host, mainFrame: message.frameInfo.isMainFrame), reply: replyHandler)
  }

  /// Before the app quits: the page is told as a phone tells it that the app is left (what is typed and not saved yet is saved then: react-native's AppState), and what it
  /// saves gets to the disk. `done` once, at the latest after `limit` seconds: a page that hangs doesn't keep the app open.
  static func settle(_ web: WKWebView, limit: Double = 2, done: @escaping @MainActor () -> Void) {
    var over = false
    let end: @MainActor () -> Void = { if !over { over = true; done() } }
    web.callAsyncJavaScript("""
      document.activeElement?.blur?.(); document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 200));
      for (const n of ['utopia:commit', 'utopia:storage']) await navigator.locks?.request(n, () => undefined);
      """, arguments: [:], in: nil, in: .page) { _ in end() }
    DispatchQueue.main.asyncAfter(deadline: .now() + limit) { end() }
  }

  /// A page that may hang gives its place in the window to an empty web view with a process of its own: a load in the old one would wait behind the endless loop. A page that
  /// still answers saves first (settle). The old process is ended, or it would go on for good with the locks the next page's storage waits for. WebKit has no public call for
  /// that; without this one the next page still opens.
  static func replace(_ old: WKWebView, limit: Double = 2, done: @escaping @MainActor (WKWebView) -> Void) {
    settle(old, limit: limit) {
      let web = WKWebView(frame: old.frame, configuration: old.configuration)
      (web.uiDelegate, web.navigationDelegate) = (old.uiDelegate, old.navigationDelegate)
      (old.uiDelegate, old.navigationDelegate) = (nil, nil)
      let end = NSSelectorFromString("_killWebContentProcessAndResetState")
      if old.responds(to: end) { old.perform(end) }
      web.allowsBackForwardNavigationGestures = old.allowsBackForwardNavigationGestures
      web.pageZoom = old.pageZoom
      if let window = old.window, window.contentView === old { window.contentView = web; window.makeFirstResponder(web) }
      done(web)
    }
  }

  /// The handler plus window.utopiaMac on every page the config loads.
  func install(_ config: WKWebViewConfiguration, shim: String) {
    config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "utopia")
    config.userContentController.addUserScript(WKUserScript(source: shim, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
  }
}
