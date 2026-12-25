import ExpoModulesCore
import WatchConnectivity

/// The iPhone end of the Apple Watch companion (src/shell/watch.ts; docs/decisions/0033-watch-companions.md). It carries text and parses
/// none of it: what the watch sends (`{"json": ...}`, live messages only, since stale input is worthless) goes to JS as a "message" event,
/// and what JS sends goes to the watch as application context, so the watch always has the latest session, layout and glance. An iPad, or an
/// iPhone with no paired watch, never activates the link and nothing happens.
public class UtopiaWatchModule: Module {
  private let link = Link()

  public func definition() -> ModuleDefinition {
    Name("UtopiaWatch")
    Events("message")
    OnCreate { self.link.start { json in self.sendEvent("message", ["json": json]) } }
    OnStartObserving { self.link.listening = true }
    OnStopObserving { self.link.listening = false }
    Function("held") { self.link.held }
    Function("forget") { (n: Int) in self.link.forget(n) }
    Function("send") { (json: String) in self.link.send(json) }
    Function("wipe") { () -> Int in self.link.wipe() }
  }
}

final class Link: NSObject, WCSessionDelegate {
  private var onMessage: ((String) -> Void)?
  private var context: [String: Any] = [:]
  var listening = false

  /// What arrived with no JS listening: kept across launches until JS says it has taken it.
  var held: [String] { UserDefaults.standard.stringArray(forKey: "utopia.watch.inbox") ?? [] }
  func forget(_ n: Int) { DispatchQueue.main.async { UserDefaults.standard.set(Array(self.held.dropFirst(n)), forKey: "utopia.watch.inbox") } }
  /// Erasing (packages/native/erase.ts): the letters kept here go, and a watch with Utopia on it is told to erase itself. 0 only once it has said it did.
  func wipe() -> Int {
    UserDefaults.standard.removeObject(forKey: "utopia.watch.inbox")
    guard WCSession.isSupported() else { return 0 }
    guard WCSession.default.activationState == .activated else { return 1 } // whether there is a watch isn't known yet
    guard WCSession.default.isWatchAppInstalled, !UserDefaults.standard.bool(forKey: "utopia.watch.erased") else { return 0 }
    _ = send("{\"v\":1,\"t\":\"erase\"}")
    return 1
  }
  /// Runs on the main queue. Live input is stale by the next start and is not kept.
  private func take(_ json: String) {
    let type = (try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any])?["t"] as? String
    if type == "erased" { return UserDefaults.standard.set(true, forKey: "utopia.watch.erased") }
    if listening { onMessage?(json) }
    else if type != "in" { UserDefaults.standard.set(held + [json], forKey: "utopia.watch.inbox") }
  }

  func start(_ f: @escaping (String) -> Void) {
    guard WCSession.isSupported() else { return }
    onMessage = f
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  /// One entry per message type (`session`, `layout`, `glance`, `done`; `sync:<app>` for an app's data, ADR 0074), so the last of each is what a watch that wakes up later reads.
  /// False: not taken (the link isn't up yet, or the letters together are too big), so JS sends it again. No watch app to send to is not a refusal.
  func send(_ json: String) -> Bool {
    guard WCSession.isSupported(), let o = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any], let t = o["t"] as? String else { return true }
    guard WCSession.default.activationState == .activated else { return false }
    guard WCSession.default.isWatchAppInstalled else { return true }
    var next = t == "erase" ? [:] : context // an erase takes the old letters' place
    if t != "erase" { UserDefaults.standard.removeObject(forKey: "utopia.watch.erased") } // it is being given something new
    next[t == "sync" ? "sync:\(o["app"] as? String ?? "")" : t] = json
    next["at"] = Date().timeIntervalSince1970
    do { try WCSession.default.updateApplicationContext(next) } catch { return false }
    context = next
    return true
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    if let json = message["json"] as? String { DispatchQueue.main.async { self.take(json) } }
  }
  /// What the watch asked while the phone was away (`transferUserInfo` queues it until now: an offline watch's button taps and dictation).
  func session(_ session: WCSession, didReceiveUserInfo info: [String: Any] = [:]) {
    if let json = info["json"] as? String { DispatchQueue.main.async { self.take(json) } }
  }
  func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {}
  func sessionDidBecomeInactive(_ session: WCSession) {}
  func sessionDidDeactivate(_ session: WCSession) { session.activate() }
}
