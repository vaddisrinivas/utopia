// Spotlight for the apps whose switch is on (ADR 0169; packages/native/phoneSearch.ts says what): `replace` swaps the whole set, so an
// empty one takes everything out. Only our own domain is touched: the App Intents entities (plugins/voice) stay. An item's identifier is
// the app's link; a tap keeps it until JS asks, so a tap that starts Utopia isn't lost.
import CoreSpotlight
import ExpoModulesCore
import UniformTypeIdentifiers

enum Search {
  static let domain = "utopia.rows"
  static var tapped: (() -> Void)?
  private static var pending: String?

  static func replace(_ json: String) async throws {
    let rows = (try JSONSerialization.jsonObject(with: Data(json.utf8))) as? [[String: Any]] ?? []
    let index = CSSearchableIndex.default()
    try await index.deleteSearchableItems(withDomainIdentifiers: [domain])
    let items = rows.compactMap { row -> CSSearchableItem? in
      guard let url = row["url"] as? String else { return nil }
      let about = CSSearchableItemAttributeSet(contentType: .content)
      about.title = row["title"] as? String
      about.contentDescription = row["subtitle"] as? String
      about.keywords = row["keywords"] as? [String]
      return CSSearchableItem(uniqueIdentifier: url, domainIdentifier: domain, attributeSet: about)
    }
    if !items.isEmpty { try await index.indexSearchableItems(items) }
  }

  static func open(_ url: String) {
    pending = url
    tapped?()
  }

  static func take() -> String? {
    defer { pending = nil }
    return pending
  }
}

public class UtopiaSearchTap: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
    guard userActivity.activityType == CSSearchableItemActionType, let url = userActivity.userInfo?[CSSearchableItemActivityIdentifier] as? String else { return false }
    Search.open(url)
    return true
  }
}
