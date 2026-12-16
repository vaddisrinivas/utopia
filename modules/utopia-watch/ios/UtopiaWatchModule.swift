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
    Function("send") { (json: String) in self.link.send(json) }
  }
}

final class Link: NSObject, WCSessionDelegate {
  private var onMessage: ((String) -> Void)?
  private var context: [String: Any] = [:]

  func start(_ f: @escaping (String) -> Void) {
    guard WCSession.isSupported() else { return }
    onMessage = f
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  /// One entry per message type (`session`, `layout`, `glance`, `done`; `sync:<app>` for an app's data, ADR 0074), so the last of each is what a watch that wakes up later reads.
  func send(_ json: String) {
    guard WCSession.isSupported(), WCSession.default.activationState == .activated, WCSession.default.isWatchAppInstalled,
          let o = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any], let t = o["t"] as? String else { return }
    context[t == "sync" ? "sync:\(o["app"] as? String ?? "")" : t] = json
    context["at"] = Date().timeIntervalSince1970
    try? WCSession.default.updateApplicationContext(context)
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    if let json = message["json"] as? String { DispatchQueue.main.async { self.onMessage?(json) } }
  }
  /// What the watch asked while the phone was away (`transferUserInfo` queues it until now: an offline watch's button taps and dictation).
  func session(_ session: WCSession, didReceiveUserInfo info: [String: Any] = [:]) {
    if let json = info["json"] as? String { DispatchQueue.main.async { self.onMessage?(json) } }
  }
  func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {}
  func sessionDidBecomeInactive(_ session: WCSession) {}
  func sessionDidDeactivate(_ session: WCSession) { session.activate() }
}
