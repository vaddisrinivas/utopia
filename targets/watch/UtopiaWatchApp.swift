import SwiftUI
import WatchKit

/// The system starts the app again after it died during a workout, and says so only here.
final class Recovery: NSObject, WKApplicationDelegate {
  @MainActor static weak var workouts: Workouts?
  @MainActor func handleActiveWorkoutRecovery() { Self.workouts?.recover() }
}

/// The Apple Watch companion (docs/decisions/0033-watch-companions.md): a controller for a live game, one page per part the game asks for.
@main
struct UtopiaWatchApp: App {
  @StateObject private var link: Link
  @WKApplicationDelegateAdaptor(Recovery.self) private var recovery

  /// Linked at launch, not when a page shows: a notification's button starts the app with no page.
  init() {
    let l = Link()
    _link = StateObject(wrappedValue: l)
    l.start()
    Recovery.workouts = l.workouts
    WatchRuntime.shared.changed = { l.mailbox.flush() } // own sync: to the iPhone's link and the relay, queued until one takes it (ADR 0074)
    l.mailbox.onSync = { id, data in WatchRuntime.shared.mergeIn(id, data) }
  }

  var body: some Scene {
    WindowGroup {
      #if targetEnvironment(simulator)
      if let id = UserDefaults.standard.string(forKey: "open") { NavigationStack { AppScreen(id: id).onAppear { Simulated.run(id) } } } // simulator: open an app, tap by label
      else if let screen = UserDefaults.standard.string(forKey: "screen") { Shot(link: link, store: link.store, screen: screen) } else { root }
      #else
      root
      #endif
    }
  }

  private var root: some View {
    Group {
      NavigationStack {
        List {
          NavigationLink("Today") { GlanceHome(link: link, store: link.store) }
          NavigationLink("Apps") { WatchApps() } // run here, on this watch's own data (ADR 0074)
          NavigationLink("Games") { GamesList() } // offline, no iPhone needed
          NavigationLink("Controller") { Controller(link: link) }
        }
        .navigationTitle("Utopia")
      }
      .onAppear { link.mailbox.flush() } // what was changed before the last stop and not yet sent
    }
  }
}

struct Controller: View {
  @ObservedObject var link: Link
  @State private var crown = 0.0

  var body: some View {
    TabView {
      if link.parts.contains("buttons") { Pad(link: link).tag("buttons") }
      if link.parts.contains("tap") { TapZone(link: link).tag("tap") }
      if link.parts.contains("hr") { Pulse(link: link).tag("hr") }
      if !link.live { Waiting(link: link).tag("wait") }
    }
    .tabViewStyle(.page)
    .focusable(link.parts.contains("crown"))
    .digitalCrownRotation($crown, from: -1, through: 1, sensitivity: .medium, isContinuous: true, isHapticFeedbackEnabled: true)
    .onChange(of: crown) { old, new in
      var d = new - old
      if abs(d) > 1 { d -= 2 * (d > 0 ? 1 : -1) } // wrapped round
      link.send("axis", ["id": "crown", "x": max(-1, min(1, d * 4))])
    }
  }
}

/// A, B, X and Y: down on touch, up on release.
struct Pad: View {
  @ObservedObject var link: Link
  var body: some View {
    let tint: [String: Color] = ["a": .green, "b": .red, "x": .blue, "y": .yellow]
    VStack(spacing: 6) {
      HStack(spacing: 6) { key("x", tint); key("y", tint) }
      HStack(spacing: 6) { key("a", tint); key("b", tint) }
    }
    .padding(.horizontal, 4)
  }
  private func key(_ id: String, _ tint: [String: Color]) -> some View { Key(id: id, tint: tint[id] ?? .gray, link: link) }
}

struct Key: View {
  let id: String
  let tint: Color
  @ObservedObject var link: Link
  @State private var down = false
  var body: some View {
    Text(id.uppercased())
      .font(.title2.bold())
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(tint.opacity(down ? 1 : 0.55), in: RoundedRectangle(cornerRadius: 16))
      .gesture(DragGesture(minimumDistance: 0)
        .onChanged { _ in if !down { down = true; link.send("btn", ["id": id, "down": true]) } }
        .onEnded { _ in down = false; link.send("btn", ["id": id, "down": false]) })
  }
}

/// A tap anywhere: where, from -1 to 1 across and down.
struct TapZone: View {
  @ObservedObject var link: Link
  var body: some View {
    GeometryReader { g in
      RoundedRectangle(cornerRadius: 20).fill(.indigo.opacity(0.5))
        .overlay(Text("Tap").font(.headline))
        .gesture(DragGesture(minimumDistance: 0).onEnded { v in
          link.send("tap", ["x": v.location.x / g.size.width * 2 - 1, "y": v.location.y / g.size.height * 2 - 1])
        })
    }
  }
}

struct Pulse: View {
  @ObservedObject var link: Link
  var body: some View {
    VStack {
      Image(systemName: "heart.fill").font(.title).foregroundStyle(.red)
      Text(link.bpm > 0 ? "\(link.bpm)" : "--").font(.system(size: 44, weight: .bold, design: .rounded))
      Text("bpm").font(.caption).foregroundStyle(.secondary)
    }
  }
}

struct Waiting: View {
  @ObservedObject var link: Link
  var body: some View {
    VStack(spacing: 6) {
      Image(systemName: link.reachable ? "gamecontroller" : "iphone.slash").font(.title2)
      Text(link.reachable ? "Join a live game on your iPhone." : "Open Utopia on your iPhone.").font(.footnote).multilineTextAlignment(.center)
    }
  }
}
