import AppIntents
import SwiftUI
import WidgetKit

/// The complication: the glance's one number (packages/device/glance.ts `stat`) as a ring, a corner gauge, a rectangle or a line of text, from the copy
/// the watch app keeps in the shared App Group. Nothing is fetched here: the app reloads the timeline when the phone sends a new glance.
struct Entry: TimelineEntry {
  let date: Date
  let label: String
  let value: String
  let pct: Double?
}

struct Provider: TimelineProvider {
  /// The phone app's App Group: this extension's id is the watch app's, which is the phone app's plus `.watchkitapp`.
  private var shared: UserDefaults {
    guard let id = Bundle.main.bundleIdentifier, let end = id.range(of: ".watchkitapp") else { return .standard }
    return UserDefaults(suiteName: "group.\(id[..<end.lowerBound])") ?? .standard
  }
  private func current() -> Entry {
    let g = (shared.string(forKey: "glance")).flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] }
    let s = g?["stat"] as? [String: Any]
    return Entry(date: Date(), label: s?["label"] as? String ?? "Utopia", value: s?["value"] as? String ?? "–", pct: s?["pct"] as? Double)
  }
  func placeholder(in c: Context) -> Entry { Entry(date: Date(), label: "today", value: "3", pct: 0.5) }
  func getSnapshot(in c: Context, completion: @escaping (Entry) -> Void) { completion(current()) }
  func getTimeline(in c: Context, completion: @escaping (Timeline<Entry>) -> Void) { completion(Timeline(entries: [current()], policy: .after(Date().addingTimeInterval(30 * 60)))) }
}

@available(iOS 17.0, watchOS 10.0, *)
struct GlanceView: View {
  @Environment(\.widgetFamily) var family
  let entry: Entry
  var body: some View {
    switch family {
    case .accessoryCircular, .accessoryCorner:
      if let pct = entry.pct { Gauge(value: pct) { Text(entry.label) } currentValueLabel: { Text(entry.value) }.gaugeStyle(.accessoryCircularCapacity) }
      else { ZStack { AccessoryWidgetBackground(); VStack(spacing: 0) { Text(entry.value).font(.title3.bold()); Text(entry.label).font(.system(size: 10)) } } }
    case .accessoryRectangular:
      VStack(alignment: .leading) { Text("Utopia").font(.caption).foregroundStyle(.secondary); Text(entry.value).font(.title2.bold()); Text(entry.label).font(.caption) }
    default:
      Text("\(entry.value) \(entry.label)")
    }
  }
}

@available(iOS 17.0, watchOS 10.0, *)
struct GlanceComplication: Widget {
  // accessoryCorner exists on watchOS only; the target is also compiled for the iOS SDK
  private var families: [WidgetFamily] {
    #if os(watchOS)
    [.accessoryCircular, .accessoryCorner, .accessoryRectangular, .accessoryInline]
    #else
    [.accessoryCircular, .accessoryRectangular, .accessoryInline]
    #endif
  }
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "UtopiaGlance", provider: Provider()) { entry in
      GlanceView(entry: entry).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Utopia")
    .description("The number your pinned app shows, or what is left today.")
    .supportedFamilies(families)
  }
}

// MARK: the Smart Stack: one widget for any app

/// The apps the phone's glance holds (the shared copy), as a choice for the widget: pick one in the Smart Stack's editor, or let the stack suggest the ones with something open.
@available(iOS 17.0, watchOS 10.0, *)
struct AppChoice: AppEntity {
  static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "App")
  static let defaultQuery = AppQuery()
  let id: String
  let name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

@available(iOS 17.0, watchOS 10.0, *)
private func glanceApps() -> [[String: Any]] { glanceList("apps") }
@available(iOS 17.0, watchOS 10.0, *)
private func glanceItems() -> [[String: Any]] { glanceList("items") }
@available(iOS 17.0, watchOS 10.0, *)
private func glanceList(_ key: String) -> [[String: Any]] {
  guard let id = Bundle.main.bundleIdentifier, let end = id.range(of: ".watchkitapp"), let j = UserDefaults(suiteName: "group.\(id[..<end.lowerBound])")?.string(forKey: "glance"),
        let g = (try? JSONSerialization.jsonObject(with: Data(j.utf8))) as? [String: Any] else { return [] }
  return g[key] as? [[String: Any]] ?? []
}
@available(iOS 17.0, watchOS 10.0, *)
private func choices() -> [AppChoice] { glanceApps().compactMap { a in (a["id"] as? String).map { AppChoice(id: $0, name: a["name"] as? String ?? $0) } } }

@available(iOS 17.0, watchOS 10.0, *)
struct AppQuery: EntityQuery {
  func entities(for ids: [String]) async throws -> [AppChoice] { choices().filter { ids.contains($0.id) } }
  func suggestedEntities() async throws -> [AppChoice] { choices() }
  func defaultResult() async -> AppChoice? { choices().first }
}

@available(iOS 17.0, watchOS 10.0, *)
struct PickApp: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "App"
  @Parameter(title: "App") var app: AppChoice?
}

@available(iOS 17.0, watchOS 10.0, *)
struct AppEntry: TimelineEntry {
  let date: Date
  let name: String
  let icon: String
  let number: String
  let label: String
  let open: [String]
  let relevance: TimelineEntryRelevance?
}

/// One app's number and what is open in it, from the app's glance view. Its relevance is high when something is open (more for something late), so the Smart Stack raises it.
@available(iOS 17.0, watchOS 10.0, *)
struct AppProvider: AppIntentTimelineProvider {
  private func entry(_ id: String?) -> AppEntry {
    let apps = glanceApps(), a = apps.first { $0["id"] as? String == id } ?? apps.first
    let view = a?["view"] as? [[String: Any]] ?? []
    let stat = view.first { $0["t"] as? String == "stat" }, items = view.first { $0["t"] as? String == "list" }?["items"] as? [String] ?? []
    let score: Float = items.isEmpty ? 5 : 60, open = max(items.count, glanceItems().filter { $0["app"] as? String == a?["id"] as? String }.count) // the list holds only the first three
    return AppEntry(date: Date(), name: a?["name"] as? String ?? "Utopia", icon: a?["icon"] as? String ?? "", number: stat?["value"] as? String ?? (items.isEmpty ? "–" : "\(open)"),
                    label: stat?["label"] as? String ?? (items.isEmpty ? "nothing open" : "open"), open: items, relevance: TimelineEntryRelevance(score: score, duration: 3600))
  }
  func placeholder(in c: Context) -> AppEntry { AppEntry(date: Date(), name: "Utopia", icon: "", number: "3", label: "today", open: ["Buy milk"], relevance: nil) }
  func snapshot(for i: PickApp, in c: Context) async -> AppEntry { entry(i.app?.id) }
  func timeline(for i: PickApp, in c: Context) async -> Timeline<AppEntry> { Timeline(entries: [entry(i.app?.id)], policy: .after(Date().addingTimeInterval(30 * 60))) }
  /// Every app is offered in the widget gallery and the Smart Stack's editor as its own widget.
  func recommendations() -> [AppIntentRecommendation<PickApp>] {
    choices().map { c in var p = PickApp(); p.app = c; return AppIntentRecommendation(intent: p, description: c.name) }
  }
}

@available(iOS 17.0, watchOS 10.0, *)
struct AppView: View {
  let entry: AppEntry
  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      Text("\(entry.icon) \(entry.name)").font(.caption).foregroundStyle(.secondary).lineLimit(1)
      HStack(alignment: .firstTextBaseline) { Text(entry.number).font(.title2.bold()); Text(entry.label).font(.caption).lineLimit(1) }
      if let first = entry.open.first { Text(first).font(.caption2).lineLimit(2) }
    }
  }
}

@available(iOS 17.0, watchOS 10.0, *)
struct AppSmartStack: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "UtopiaApp", intent: PickApp.self, provider: AppProvider()) { entry in
      AppView(entry: entry).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Utopia app")
    .description("One of your apps: its number and what is open in it. The Smart Stack raises it when something is.")
    .supportedFamilies([.accessoryRectangular])
  }
}

@main
struct GlanceBundle: WidgetBundle {
  // The Smart Stack widget needs AppIntents-in-extensions APIs (iOS 17 / watchOS 10); the target is built for the iOS SDK too, so it is gated.
  @WidgetBundleBuilder var body: some Widget {
    if #available(iOS 17.0, watchOS 10.0, *) { GlanceComplication() }
    if #available(iOS 17.0, watchOS 10.0, *) { AppSmartStack() }
  }
}
