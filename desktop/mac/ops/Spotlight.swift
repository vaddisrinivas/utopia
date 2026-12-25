// spotlight { items: [{ id, app, appName, title, subtitle, url, keywords }] } → how many Spotlight now holds (replaces the last set; none clears it).
// packages/sync/desktop.ts registers it; packages/native/phoneSearch.ts decides what it holds (ADR 0169).
import CoreSpotlight
import Foundation
import UniformTypeIdentifiers

enum Spotlight: MacOp {
  static let name = "spotlight"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let index = CSSearchableIndex.default()
    try await index.deleteAllSearchableItems()
    let items = (a["items"] as? [[String: Any]] ?? []).prefix(5000).map { i -> CSSearchableItem in
      let at = CSSearchableItemAttributeSet(contentType: .content)
      at.title = i["title"] as? String
      at.contentDescription = i["subtitle"] as? String
      at.keywords = i["keywords"] as? [String]
      at.relatedUniqueIdentifier = i["url"] as? String
      return CSSearchableItem(uniqueIdentifier: i["url"] as? String ?? UUID().uuidString, domainIdentifier: i["app"] as? String, attributeSet: at) // the id is what a tap hands back (main.swift)
    }
    if !items.isEmpty { try await index.indexSearchableItems(Array(items)) }
    return items.count
  }
}
