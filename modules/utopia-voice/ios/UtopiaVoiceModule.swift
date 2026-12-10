import ExpoModulesCore

/// Siri and Shortcuts' way into JS (src/shell/voice.ts): writes the index the intents read (plugins/voice/UtopiaIntents.swift), and hands
/// what they ask to JS and the answer back. They post "UtopiaVoiceAsk" with the request and two callbacks: `claim` (false once the intent
/// gave up waiting, so it never runs twice) and `reply`. Asked before JS listens: held until it does.
public class UtopiaVoiceModule: Module {
  private var waiting: [String: (String?) -> Void] = [:], held: [[AnyHashable: Any]] = [], listening = false
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("UtopiaVoice")
    Events("ask")
    OnCreate {
      observer = NotificationCenter.default.addObserver(forName: .init("UtopiaVoiceAsk"), object: nil, queue: .main) { [weak self] n in self?.take(n.userInfo ?? [:]) }
    }
    OnDestroy { if let observer { NotificationCenter.default.removeObserver(observer) } }
    OnStartObserving { DispatchQueue.main.async { self.listening = true; let h = self.held; self.held = []; h.forEach(self.take) } }
    OnStopObserving { DispatchQueue.main.async { self.listening = false } }

    Function("setIndex") { (json: String, _: String) in
      try json.write(to: Self.file, atomically: true, encoding: .utf8)
      DispatchQueue.main.async { (NSClassFromString("UtopiaVoiceIndexed") as? NSObject.Type)?.perform(NSSelectorFromString("changed")) }
    }
    Function("reply") { (id: String, json: String) in DispatchQueue.main.async { self.waiting.removeValue(forKey: id)?(json) } }
  }

  private func take(_ info: [AnyHashable: Any]) {
    guard let json = info["json"] as? String, let claim = info["claim"] as? () -> Bool, let reply = info["reply"] as? (String?) -> Void else { return }
    guard listening else { return held.append(info) }
    guard claim() else { return }
    let id = UUID().uuidString
    waiting[id] = reply
    sendEvent("ask", ["id": id, "json": json])
  }

  /// The App Group's voice.json when there is one (expo-widgets names it in Info.plist), else the app's own Application Support.
  static var file: URL {
    let group = (Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String).flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
    let dir = group ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("voice.json")
  }
}
