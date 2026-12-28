import ExpoModulesCore
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Siri and Shortcuts' way into JS (src/shell/voice.ts): writes the index the intents read (plugins/voice/UtopiaIntents.swift), and hands
/// what they ask to JS and the answer back. They post "UtopiaVoiceAsk" with the request and two callbacks: `claim` (false once the intent
/// gave up waiting, so it never runs twice) and `reply`. Asked before JS listens: held until it does. It is also the assistant's
/// on-device brain: Apple's Foundation Models (iOS, iPadOS, macOS 26+, Apple Intelligence on) through aiStatus / aiReply (packages/ai/ai.ts).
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
      try Self.keep(json, in: Self.file)
      DispatchQueue.main.async { (NSClassFromString("UtopiaVoiceIndexed") as? NSObject.Type)?.perform(NSSelectorFromString("changed")) }
    }
    // The glance (packages/device/glance.ts) for CarPlay's screens (plugins/car/UtopiaCarPlay.swift), beside voice.json
    Function("setGlance") { (json: String, _: String) in
      try Self.keep(json, in: Self.file.deletingLastPathComponent().appendingPathComponent("glance.json"))
      DispatchQueue.main.async { NotificationCenter.default.post(name: .init("UtopiaGlanceChanged"), object: nil) }
    }
    // "Use in cars" for CarPlay, off until switched on. nil (no switch shown) in a build without Apple's CarPlay entitlement (plugins/car.js).
    Function("carsOn") { () -> Bool? in Bundle.main.object(forInfoDictionaryKey: "UtopiaCarPlayEntitled") as? Bool == true ? UserDefaults.standard.bool(forKey: "utopia.cars") : nil }
    Function("setCars") { (on: Bool) in
      UserDefaults.standard.set(on, forKey: "utopia.cars")
      DispatchQueue.main.async { NotificationCenter.default.post(name: .init("UtopiaCarsChanged"), object: nil) }
    }
    // Erasing (packages/native/erase.ts): the index, the car's glance and the car switch go; what is still there is counted
    Function("wipe") { () -> Int in
      let files = [Self.file, Self.file.deletingLastPathComponent().appendingPathComponent("glance.json")]
      files.forEach { try? FileManager.default.removeItem(at: $0) }
      UserDefaults.standard.removeObject(forKey: "utopia.cars")
      DispatchQueue.main.async { NotificationCenter.default.post(name: .init("UtopiaCarsChanged"), object: nil) }
      return files.filter { FileManager.default.fileExists(atPath: $0.path) }.count + (UserDefaults.standard.object(forKey: "utopia.cars") == nil ? 0 : 1)
    }
    Function("reply") { (id: String, json: String) in DispatchQueue.main.async { self.waiting.removeValue(forKey: id)?(json) } }

    // "available", "downloadable" (Apple Intelligence still fetching its model) or "" (an older OS, a device without it, or turned off)
    AsyncFunction("aiStatus") { () -> String in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, macOS 26.0, *) {
        switch SystemLanguageModel.default.availability {
        case .available: return "available"
        case .unavailable(.modelNotReady): return "downloadable"
        default: return ""
        }
      }
      #endif
      return ""
    }
    // One reply: the system words as instructions, the turns so far as one prompt; JSON when JS asks for it (the schema rides in the words)
    AsyncFunction("aiReply") { (system: String, messages: String, schema: String) async throws -> String in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, macOS 26.0, *) {
        let turns = (try? JSONSerialization.jsonObject(with: Data(messages.utf8)) as? [[String: String]]) ?? []
        let rules = system + (schema.isEmpty ? "" : "\nReply with JSON only, matching this JSON Schema: \(schema)")
        let session = LanguageModelSession(instructions: Instructions(rules))
        return try await session.respond(to: turns.map { "\($0["role"] ?? ""): \($0["content"] ?? "")" }.joined(separator: "\n")).content
      }
      #endif
      throw Exception(name: "NoDeviceAI", description: "This device has no Apple Intelligence model")
    }
  }

  private func take(_ info: [AnyHashable: Any]) {
    guard let json = info["json"] as? String, let claim = info["claim"] as? () -> Bool, let reply = info["reply"] as? (String?) -> Void else { return }
    guard listening else { return held.append(info) }
    guard claim() else { return }
    let id = UUID().uuidString
    waiting[id] = reply
    sendEvent("ask", ["id": id, "json": json])
  }

  /// Written out of iCloud and computer backups: the car and Siri read these without JS, so a restored phone would show a workspace's entries
  /// before Utopia had asked whether it was erased. Written again at the next start. An atomic write makes a new file, so mark it each time.
  private static func keep(_ json: String, in url: URL) throws {
    try json.write(to: url, atomically: true, encoding: .utf8)
    var url = url, values = URLResourceValues()
    values.isExcludedFromBackup = true
    try url.setResourceValues(values)
  }

  /// The App Group's voice.json when there is one (expo-widgets names it in Info.plist), else the app's own Application Support.
  static var file: URL {
    let group = (Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String).flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
    let dir = group ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("voice.json")
  }
}
