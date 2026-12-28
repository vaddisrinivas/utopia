import ExpoModulesCore

/// Alarms.swift, Asked.swift, Cover.swift, Preview.swift, Labels.swift and Search.swift to JS (packages/native/deviceModule.ts).
public class UtopiaDeviceModule: Module {
  public func definition() -> ModuleDefinition {
    Name("UtopiaDevice")

    Function("alarms") { () -> String in Alarms.supported ? "alarm" : "none" }
    AsyncFunction("alarmSet") { (id: String, at: Double, title: String, weekdays: [Int]) async throws in
      try await Alarms.set(id: id, at: Date(timeIntervalSince1970: at / 1000), title: title, weekdays: weekdays)
    }
    AsyncFunction("alarmCancel") { (id: String) in Alarms.cancel(id: id) }
    AsyncFunction("alarmName") { (id: String, title: String) async throws in try await Alarms.name(id: id, title: title) }
    AsyncFunction("alarmNamed") { (id: String) throws in try Alarms.named(id: id) }
    AsyncFunction("alarmIds") { () -> [String] in Alarms.ids }
    AsyncFunction("preview") { (uri: String, _: String?) async throws in
      let url = try fileOf(uri)
      try await MainActor.run { try Preview.show(url) }
    }
    // Asked.swift
    Function("asked") { (ws: String) -> Bool in Asked.has(ws) }
    Function("setAsked") { (ws: String) throws in try Asked.add(ws) }
    Function("wipe") { () -> Int in Asked.wipe() }
    // Cover.swift
    Function("recents") { (hide: Bool) in DispatchQueue.main.async { Cover.hide(hide) } }
    OnDestroy { DispatchQueue.main.async { Cover.hide(false) } } // a reload: the new code says it again
    // Spotlight (Search.swift, ADR 0169)
    Events("searchTap")
    OnCreate {
      Search.tapped = { [weak self] in self?.sendEvent("searchTap", [:]) }
      DispatchQueue.main.async { Cover.watch() }
    }
    AsyncFunction("searchSet") { (json: String) async throws in try await Search.replace(json) }
    Function("searchTap") { () -> String? in Search.take() }
    AsyncFunction("labels") { (uri: String) throws -> [[String: Any]] in try Labels.of(fileOf(uri)) }
  }
}

private func fileOf(_ uri: String) throws -> URL {
  guard let url = URL(string: uri), url.isFileURL else { throw NSError(domain: "Utopia", code: 5, userInfo: [NSLocalizedDescriptionKey: "That file isn't on this device"]) }
  return url
}
