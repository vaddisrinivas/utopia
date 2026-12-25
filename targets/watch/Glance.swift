import Charts
import MapKit
import SwiftUI
#if canImport(WatchKit)
import WatchKit
#endif
import WidgetKit

/// The glance (packages/device/glance.ts; docs/decisions/0033-watch-companions.md, 0055): the phone's small view of each app, drawn here from its node kinds
/// (text, stat, ring, list with check rows, chart, map, stepper, input, button), each one an A2UI component, in SwiftUI, Swift Charts and MapKit. The last glance is kept (and shared with the complication) so it shows with the phone away; a button's tap is an ask
/// the phone runs through its action engine, queued by WatchConnectivity when the phone is out of reach.
enum Spec {
  /// The component each node kind draws.
  static let component = ["text": "Text", "stat": "Stat", "ring": "Ring", "list": "List", "check": "CheckBox", "chart": "Chart", "map": "Map", "stepper": "Slider", "input": "TextField", "button": "Button"]
  /// The App Group the watch app and its complication share: the phone app's id, which the watch app's id extends.
  static var group: String? {
    guard let id = Bundle.main.bundleIdentifier, let end = id.range(of: ".watchkitapp") else { return nil }
    return "group.\(id[..<end.lowerBound])"
  }
  static var shared: UserDefaults { group.flatMap { UserDefaults(suiteName: $0) } ?? .standard }
}

typealias Node = [String: Any]

@MainActor
final class GlanceStore: ObservableObject {
  @Published private(set) var glance: [String: Any] = [:]
  @Published var said = ""
  func clear() { glance = [:]; said = "" }
  init() { if let j = Spec.shared.string(forKey: "glance") { glance = Self.parse(j) } }

  var has: Bool { glance["at"] != nil }
  var stat: Node { glance["stat"] as? Node ?? [:] }
  var items: [Node] { glance["items"] as? [Node] ?? [] }
  var apps: [Node] { glance["apps"] as? [Node] ?? [] }

  /// Keeps a newer glance only (the relay's copy has the same time and fewer apps); one kept from a clock over a day ahead gives way. `force`: the simulator's screens.
  func keep(_ json: String, force: Bool = false) {
    let g = Self.parse(json), kept = glance["at"] as? Double ?? 0
    guard let at = g["at"] as? Double, force || at > kept || kept > (Date().timeIntervalSince1970 + 86_400) * 1000 else { return }
    glance = g
    Spec.shared.set(json, forKey: "glance")
    WidgetCenter.shared.reloadAllTimelines()
  }

  static func parse(_ json: String) -> [String: Any] { (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any] ?? [:] }
}

/// The watch's first page: the one number, today's items and one row per app.
struct GlanceHome: View {
  @ObservedObject var link: Link
  @ObservedObject var store: GlanceStore

  var body: some View {
    List {
      if store.has {
        Section {
          StatusRing(stat: store.stat)
          ForEach(Array(store.items.prefix(5).enumerated()), id: \.offset) { _, i in
            Button { link.ask(["do": "check", "app": i["app"] ?? "", "item": i["key"] ?? ""]) } label: { Text("\(i["icon"] as? String ?? "") \(i["text"] as? String ?? "")") }
          }
        }
        ForEach(Array(store.apps.enumerated()), id: \.offset) { _, a in
          NavigationLink("\(a["icon"] as? String ?? "") \(a["name"] as? String ?? "")") { AppGlance(app: a, link: link) }
        }
      } else {
        Text(link.reachable ? "Waiting for your iPhone." : "Open Utopia on your iPhone.").font(.footnote)
      }
      Said(store: store)
      NavigationLink("Tools") { Tools(link: link) }
    }
    .navigationTitle("Today")
  }
}

/// The last line to the person: the iPhone's answer, or what came of a timer or an alarm.
struct Said: View {
  @ObservedObject var store: GlanceStore
  var body: some View { if !store.said.isEmpty { Text(store.said).font(.footnote).foregroundStyle(.secondary) } }
}

/// The one number as a ring (when it has a progress) or as plain text.
struct StatusRing: View {
  let stat: Node
  var body: some View {
    let label = stat["label"] as? String ?? "", value = stat["value"] as? String ?? "–"
    if let pct = stat["pct"] as? Double {
      Gauge(value: pct) { Text(label) } currentValueLabel: { Text(value) }.gaugeStyle(.accessoryCircularCapacity).frame(maxWidth: .infinity)
    } else {
      HStack { Text(label).foregroundStyle(.secondary); Spacer(); Text(value).font(.title3.bold()) }
    }
  }
}

/// One app's view: the nodes the phone built from its data.
struct AppGlance: View {
  let app: Node
  @ObservedObject var link: Link
  var body: some View {
    List { ForEach(Array((app["view"] as? [Node] ?? []).enumerated()), id: \.offset) { _, n in NodeView(node: n.merging(["app": app["id"] as Any]) { mine, _ in mine }, link: link) } }
  }
}

struct NodeView: View {
  let node: Node
  @ObservedObject var link: Link
  private func s(_ k: String) -> String { node[k] as? String ?? "" }
  private func num(_ k: String) -> Double { node[k] as? Double ?? Double(node[k] as? Int ?? 0) }
  var body: some View {
    let kind = node["t"] as? String ?? ""
    Group {
      switch kind {
      case "text": Text(s("text")).font(.headline)
      case "stat": HStack { Text(s("label")).foregroundStyle(.secondary); Spacer(); Text(s("value")).bold() }
      case "ring":
        let pct = min(1, max(0, num("pct")))
        Gauge(value: pct) { Text(s("label")) } currentValueLabel: { Text("\(Int(pct * 100))%") }.gaugeStyle(.accessoryCircularCapacity).frame(maxWidth: .infinity)
      case "list": Checks(items: node["items"] as? [String] ?? [], keys: node["keys"] as? [String] ?? [], app: app, link: link)
      case "chart": Trend(label: s("label"), points: (node["points"] as? [Double]) ?? (node["points"] as? [Int] ?? []).map(Double.init))
      case "map": Place(name: s("name"), lat: num("lat"), lon: num("lon"))
      case "stepper": NavigationLink { Crown(node: node, link: link) } label: { Label(s("label"), systemImage: "digitalcrown.horizontal.arrow.clockwise") }
      case "input": TextFieldLink(prompt: Text(s("label"))) { Label(s("label"), systemImage: "mic") } onSubmit: { link.ask(["do": "run", "app": s("app"), "action": s("action"), "text": $0]) }
      case "button": Button(s("label")) { link.ask(["do": "run", "app": s("app"), "action": s("action")]) }
      default: EmptyView()
      }
    }
    .frame(minHeight: kind == "text" || kind == "stat" ? 0 : 48) // the watch's least target (theme.tokens.json target.watch)
    .accessibilityIdentifier(Spec.component[kind] ?? "")
  }
  /// The app a row's key belongs to (a list node carries only the keys, which are `list/id`; the app is the glance's).
  var app: String { node["app"] as? String ?? "" }
}

/// Open items as check rows: a tap checks the item off on the phone (an ask), and the row strikes through at once.
struct Checks: View {
  let items: [String]
  let keys: [String]
  let app: String
  @ObservedObject var link: Link
  @State private var done = Set<String>() // by key: a new glance moves the rows
  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      ForEach(Array(items.enumerated()), id: \.offset) { i, text in
        if i < keys.count {
          Toggle(isOn: Binding(get: { done.contains(keys[i]) }, set: { on in
            if on { done.insert(keys[i]); link.ask(["do": "check", "app": app, "item": keys[i]]) }
          })) { Text(text).font(.footnote).strikethrough(done.contains(keys[i])) }
            .accessibilityIdentifier("CheckBox")
        } else { Text("• \(text)").font(.footnote) }
      }
    }
    .onChange(of: keys) { done.formIntersection(keys) }
  }
}

/// A number series as a small line chart (Swift Charts): the app's own rows, newest last.
struct Trend: View {
  let label: String
  let points: [Double]
  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(label).font(.caption2).foregroundStyle(.secondary)
      Chart(Array(points.enumerated()), id: \.offset) { i, v in
        LineMark(x: .value("n", i), y: .value(label, v)).interpolationMethod(.monotone)
        PointMark(x: .value("n", i), y: .value(label, v)).symbolSize(12)
      }
      .chartXAxis(.hidden)
      .frame(height: 70)
    }
  }
}

/// A saved place on a map (MapKit): the pin and its name.
struct Place: View {
  let name: String
  let lat: Double
  let lon: Double
  var body: some View {
    let at = CLLocationCoordinate2D(latitude: lat, longitude: lon)
    VStack(alignment: .leading, spacing: 2) {
      Map(initialPosition: .region(MKCoordinateRegion(center: at, latitudinalMeters: 800, longitudinalMeters: 800)), interactionModes: []) { Marker(name, coordinate: at) }
        .frame(height: 90).clipShape(RoundedRectangle(cornerRadius: 12))
      Text(name).font(.caption2).foregroundStyle(.secondary)
    }
  }
}

/// A value on the Digital Crown: turn to set it, tap to send it as the action's one value (the phone runs it like Siri would).
struct Crown: View {
  let node: Node
  @ObservedObject var link: Link
  @State private var turns = 0.0
  @Environment(\.dismiss) private var dismiss
  var body: some View {
    let step = max(node["step"] as? Double ?? 1, 0.001), start = node["value"] as? Double ?? 0
    let value = ((start + turns.rounded() * step) * 1000).rounded() / 1000 // steps from the app's own number; only one that began below zero goes below it
    VStack(spacing: 8) {
      Text(node["label"] as? String ?? "").font(.footnote).foregroundStyle(.secondary)
      Text(value.formatted()).font(.system(size: 44, weight: .bold, design: .rounded)).contentTransition(.numericText())
      Button("Send") { link.ask(["do": "run", "app": node["app"] as? String ?? "", "action": node["action"] as? String ?? "", "text": value.formatted(.number.grouping(.never))]); dismiss() }.buttonStyle(.borderedProminent)
    }
    .focusable()
    .digitalCrownRotation($turns, from: start < 0 ? -100_000 : -(start / step).rounded(.down), through: 100_000, by: 1, sensitivity: .medium, isContinuous: false, isHapticFeedbackEnabled: true)
  }
}

#if targetEnvironment(simulator)
/// Simulator builds only: launched with `-screen today|app|tools|crown|workout|alarm|timer|own|playing` and the glance's JSON in the UTOPIA_GLANCE environment variable (`SIMCTL_CHILD_UTOPIA_GLANCE` with simctl) it shows that screen with that glance, since the simulator has no
/// iPhone to send one and `xcrun simctl` has no taps for a watch. `UTOPIA_ONLY=chart,map` keeps just those node kinds of the app's view. Used for the screenshots in review/watch/ and review/watch2/.
struct Shot: View {
  @ObservedObject var link: Link
  @ObservedObject var store: GlanceStore
  let screen: String
  var body: some View {
    NavigationStack {
      switch screen {
      case "app":
        let only = (ProcessInfo.processInfo.environment["UTOPIA_ONLY"] ?? "").split(separator: ",").map(String.init)
        var a = store.apps.first ?? [:]
        let _ = { if !only.isEmpty { a["view"] = (a["view"] as? [Node] ?? []).filter { only.contains($0["t"] as? String ?? "") } } }()
        AppGlance(app: a, link: link)
      case "tools": Tools(link: link)
      case "crown": Crown(node: (store.apps.first?["view"] as? [Node] ?? []).first { $0["t"] as? String == "stepper" } ?? [:], link: link)
      case "workout": WorkoutView(w: link.workouts)
      case "alarm": AlarmView(link: link)
      case "timer": TimerView(link: link)
      case "own": OnItsOwn(link: link)
      case "playing": NowPlayingView()
      default: GlanceHome(link: link, store: store)
      }
    }
    .onAppear { if let j = ProcessInfo.processInfo.environment["UTOPIA_GLANCE"] { store.keep(j, force: true) } }
  }
}
#endif
