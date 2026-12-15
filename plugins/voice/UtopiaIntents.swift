// Siri, Shortcuts and Spotlight for every app inside Utopia (docs/guide/voice.md). Four generic intents take the app and the action as
// parameters, read from the index the JS side writes (packages/device/voice.ts → modules/utopia-voice), so no app has native code of its own.
// plugins/voice.js copies this file into the app target (App Intents are found only there). A request goes to JS through the module
// (a notification with two callbacks, so neither imports the other) and runs in the background; when Utopia's JS isn't up in time,
// or the answer is a screen, Utopia opens at `<scheme>://<path>`.
import AppIntents
import CoreSpotlight
import UIKit

enum Voice {
  static let scheme = Bundle.main.object(forInfoDictionaryKey: "UtopiaScheme") as? String ?? "utopia"
  /// The index file: in the App Group when there is one (modules/utopia-voice writes the same path).
  static var file: URL {
    let group = (Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String).flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
    return (group ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]).appendingPathComponent("voice.json")
  }
  struct App: Decodable { let id: String; let name: String; let icon: String?; let list: String?; let actions: [Action] }
  struct Action: Decodable { let id: String; let name: String; let args: [String] }
  private struct Index: Decodable { let apps: [App] }
  static func apps() -> [App] { (try? JSONDecoder().decode(Index.self, from: Data(contentsOf: file)))?.apps ?? [] }

  /// Asks Utopia's JS. Unclaimed after `wait` seconds (JS not running): nil, and it never runs. Once JS has it, the answer is awaited.
  static func ask(_ req: [String: String], wait: Double = 10) async -> (ok: Bool, text: String, open: String?)? {
    guard let json = try? String(data: JSONSerialization.data(withJSONObject: req), encoding: .utf8) else { return nil }
    let state = NSLock()
    var claimed = false, dead = false, done = false
    let said: String? = await withCheckedContinuation { c in
      let finish: (String?) -> Void = { s in state.lock(); defer { state.unlock() }; if !done { done = true; c.resume(returning: s) } }
      let claim: () -> Bool = { state.lock(); defer { state.unlock() }; if !dead { claimed = true }; return !dead }
      DispatchQueue.main.async { NotificationCenter.default.post(name: .init("UtopiaVoiceAsk"), object: nil, userInfo: ["json": json, "claim": claim, "reply": finish]) }
      DispatchQueue.main.asyncAfter(deadline: .now() + wait) { state.lock(); let mine = !claimed; if mine { dead = true }; state.unlock(); if mine { finish(nil) } }
      DispatchQueue.main.asyncAfter(deadline: .now() + wait + 50) { finish(#"{"ok":true,"text":"Utopia is still working on it."}"#) }
    }
    guard let said, let o = (try? JSONSerialization.jsonObject(with: Data(said.utf8))) as? [String: Any] else { return nil }
    return (o["ok"] as? Bool ?? false, o["text"] as? String ?? "", o["open"] as? String)
  }

  /// Runs a request and says the answer; opens Utopia when JS isn't up (with the same request as a link) or the answer is a screen.
  /// Moving to the foreground needs the intent's `supportedModes` to include `.foreground(.dynamic)` (iOS 26), or it is refused.
  static func perform<I: AppIntent>(_ intent: I, _ req: [String: String]) async throws -> String {
    let got = await ask(req)
    let path = got.map { $0.open } ?? "voice/\(req["do"] ?? "open")?" + req.map { "\($0.key)=\($0.value.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")" }.sorted().joined(separator: "&")
    guard let path, let url = URL(string: "\(scheme)://\(path)") else { return got?.text ?? "" }
    if #available(iOS 26.0, *) { try await intent.continueInForeground(IntentDialog(stringLiteral: got?.text ?? "Open Utopia to finish."), alwaysConfirm: false) }
    else { return "Open Utopia to finish." }
    _ = await UIApplication.shared.open(url)
    return got?.text ?? ""
  }
}

/// The index changed: Siri's phrases and Spotlight catch up. modules/utopia-voice calls this by name after each write.
@objc(UtopiaVoiceIndexed) final class UtopiaVoiceIndexed: NSObject {
  @objc static func changed() {
    UtopiaShortcuts.updateAppShortcutParameters()
    if #available(iOS 18.0, *) {
      Task {
        try? await CSSearchableIndex.default().deleteAppEntities(ofType: UtopiaApp.self)
        try? await CSSearchableIndex.default().indexAppEntities(Voice.apps().map(UtopiaApp.init))
      }
    }
  }
}

struct UtopiaApp: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Utopia app"
  static let defaultQuery = UtopiaAppQuery()
  let id: String
  let name: String
  let icon: String
  init(_ a: Voice.App) { (id, name, icon) = (a.id, a.name, a.icon ?? "") }
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(icon.isEmpty ? "" : "\(icon) ")\(name)") }
}
@available(iOS 18.0, *)
extension UtopiaApp: IndexedEntity {}

struct UtopiaAppQuery: EntityStringQuery {
  func entities(for ids: [String]) async throws -> [UtopiaApp] { Voice.apps().filter { ids.contains($0.id) }.map(UtopiaApp.init) }
  func entities(matching s: String) async throws -> [UtopiaApp] { Voice.apps().filter { $0.name.localizedCaseInsensitiveContains(s) }.map(UtopiaApp.init) }
  func suggestedEntities() async throws -> [UtopiaApp] { Voice.apps().map(UtopiaApp.init) }
}
// iOS 27: Spotlight asks the app to index again when it needs to (Apple Intelligence's Siri reads the same index).
// Only an iOS 27 SDK has the type (Swift 6.4+); an older Xcode builds without it.
#if compiler(>=6.4)
@available(iOS 27.0, *)
extension UtopiaAppQuery: IndexedEntityQuery {
  func reindexEntities(for ids: [String], indexDescription: CSSearchableIndexDescription) async throws { UtopiaVoiceIndexed.changed() }
  func reindexAllEntities(indexDescription: CSSearchableIndexDescription) async throws { UtopiaVoiceIndexed.changed() }
}
#endif

/// One action of one app, id `<app>/<action>`; its title names both, so Siri can tell "Add" in two apps apart.
struct UtopiaAction: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Utopia action"
  static let defaultQuery = UtopiaActionQuery()
  let id: String
  let name: String
  let appName: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)", subtitle: "\(appName)") }
  static func all() -> [UtopiaAction] { Voice.apps().flatMap { a in a.actions.map { UtopiaAction(id: "\(a.id)/\($0.id)", name: $0.name, appName: a.name) } } }
}
struct UtopiaActionQuery: EntityStringQuery {
  func entities(for ids: [String]) async throws -> [UtopiaAction] { UtopiaAction.all().filter { ids.contains($0.id) } }
  func entities(matching s: String) async throws -> [UtopiaAction] { UtopiaAction.all().filter { "\($0.name) \($0.appName)".localizedCaseInsensitiveContains(s) } }
  func suggestedEntities() async throws -> [UtopiaAction] { UtopiaAction.all() }
}

struct OpenUtopiaApp: OpenIntent {
  static let title: LocalizedStringResource = "Open an app"
  static let description = IntentDescription("Opens one of your apps in Utopia.")
  @Parameter(title: "App") var target: UtopiaApp
  @MainActor func perform() async throws -> some IntentResult {
    if let url = URL(string: "\(Voice.scheme)://app/\(target.id)") { _ = await UIApplication.shared.open(url) }
    return .result()
  }
}

struct RunUtopiaAction: AppIntent {
  static let title: LocalizedStringResource = "Run an action"
  static let description = IntentDescription("Runs one action of one of your apps, without opening it.")
  @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
  @Parameter(title: "Action") var action: UtopiaAction
  @Parameter(title: "With", description: "What the action needs, like a name or an amount.") var text: String?
  static var parameterSummary: some ParameterSummary { Summary("Run \(\.$action) with \(\.$text)") }
  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
    let parts = action.id.split(separator: "/", maxSplits: 1).map(String.init)
    let said = try await Voice.perform(self, ["do": "run", "app": parts[0], "action": parts.count > 1 ? parts[1] : "", "text": text ?? ""])
    return .result(value: said, dialog: IntentDialog(stringLiteral: said))
  }
}

struct AddToUtopiaList: AppIntent {
  static let title: LocalizedStringResource = "Add to a list"
  static let description = IntentDescription("Adds what you say to an app's list, like milk to Groceries.")
  @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
  @Parameter(title: "App") var app: UtopiaApp
  @Parameter(title: "Item", requestValueDialog: "What should I add?") var text: String
  static var parameterSummary: some ParameterSummary { Summary("Add \(\.$text) to \(\.$app)") }
  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
    let said = try await Voice.perform(self, ["do": "add", "app": app.id, "text": text])
    return .result(value: said, dialog: IntentDialog(stringLiteral: said))
  }
}

struct AskUtopia: AppIntent {
  static let title: LocalizedStringResource = "Ask Utopia"
  static let description = IntentDescription("Asks Utopia's assistant about your apps and their data; it can change them too.")
  @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
  @Parameter(title: "Question", requestValueDialog: "What do you want to ask?") var question: String
  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
    let said = try await Voice.perform(self, ["do": "ask", "text": question])
    return .result(value: said, dialog: IntentDialog(stringLiteral: said))
  }
}

/// Apple Intelligence's Siri (iOS 18 schemas): "search Utopia for …" opens Find with the words.
@available(iOS 18.0, *)
@AppIntent(schema: .system.search)
struct SearchUtopia: ShowInAppSearchResultsIntent {
  static let searchScopes: [StringSearchScope] = [.general]
  var criteria: StringSearchCriteria
  @MainActor func perform() async throws -> some IntentResult {
    var c = URLComponents(string: "\(Voice.scheme)://find")!
    c.queryItems = [URLQueryItem(name: "q", value: criteria.term)]
    if let url = c.url { _ = await UIApplication.shared.open(url) }
    return .result()
  }
}

/// Siri phrases. A phrase may hold an app or an action (entities), not free text: Siri asks for the item or question next.
struct UtopiaShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: OpenUtopiaApp(), phrases: ["Open \(\.$target) in \(.applicationName)", "Show \(\.$target) in \(.applicationName)"], shortTitle: "Open an app", systemImageName: "square.grid.2x2")
    AppShortcut(intent: AddToUtopiaList(), phrases: ["Add to \(\.$app) in \(.applicationName)", "Add something to \(\.$app) in \(.applicationName)"], shortTitle: "Add to a list", systemImageName: "plus.circle")
    AppShortcut(intent: RunUtopiaAction(), phrases: ["Run \(\.$action) in \(.applicationName)", "\(\.$action) in \(.applicationName)"], shortTitle: "Run an action", systemImageName: "bolt")
    AppShortcut(intent: AskUtopia(), phrases: ["Ask \(.applicationName)", "Ask \(.applicationName) a question"], shortTitle: "Ask Utopia", systemImageName: "sparkles")
  }
}
