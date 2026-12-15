// A Focus filter for Utopia's modes (docs/guide/modes.md): Settings → Focus → a Focus → Add Filter → Utopia, then pick a mode. iOS runs
// it when that Focus starts, with the mode, and when it ends, with none. It leaves that in the App Group and tells Utopia
// (modules/utopia-modes → packages/device/modes.ts fromFocus); if Utopia isn't running, it switches when Utopia next runs.
// plugins/modes.js copies this file into the app target, next to the voice intents.
import AppIntents
import Foundation

enum FocusModes {
  static var store: UserDefaults { (Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String).flatMap(UserDefaults.init(suiteName:)) ?? .standard }
  struct Item: Decodable { let id: String; let name: String; let icon: String }
  static func all() -> [Item] { (store.string(forKey: "utopiaModes")?.data(using: .utf8)).flatMap { try? JSONDecoder().decode([Item].self, from: $0) } ?? [] }
}

struct UtopiaMode: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Utopia mode"
  static let defaultQuery = UtopiaModeQuery()
  let id: String
  let name: String
  let icon: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(icon.isEmpty ? "" : "\(icon) ")\(name)") }
}
struct UtopiaModeQuery: EntityQuery {
  func entities(for ids: [String]) async throws -> [UtopiaMode] { FocusModes.all().filter { ids.contains($0.id) }.map { UtopiaMode(id: $0.id, name: $0.name, icon: $0.icon) } }
  func suggestedEntities() async throws -> [UtopiaMode] { FocusModes.all().map { UtopiaMode(id: $0.id, name: $0.name, icon: $0.icon) } }
}

struct UtopiaFocusFilter: SetFocusFilterIntent {
  static let title: LocalizedStringResource = "Utopia mode"
  static let description: IntentDescription? = IntentDescription("Switches Utopia to one of your modes while this Focus is on.")
  @Parameter(title: "Mode") var mode: UtopiaMode?
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(mode?.name ?? "No mode")") }
  func perform() async throws -> some IntentResult {
    let d = FocusModes.store
    d.set(mode?.id ?? "", forKey: "utopiaFocusMode")
    d.set(Date().timeIntervalSince1970 * 1000, forKey: "utopiaFocusAt")
    await MainActor.run { NotificationCenter.default.post(name: .init("UtopiaFocusChanged"), object: nil) }
    return .result()
  }
}
