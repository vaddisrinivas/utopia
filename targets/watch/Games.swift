import SwiftUI
#if canImport(WatchKit)
import WatchKit
#endif

/// A tap on the wrist where the watch can give one (WatchKit is missing where this file is only type-checked).
extension View {
  /// The Digital Crown steers (watchOS only; elsewhere this file is just type-checked).
  func crown(_ value: Binding<Double>) -> some View {
    #if os(watchOS)
    digitalCrownRotation(value, from: 0, through: 1, sensitivity: .high, isContinuous: false, isHapticFeedbackEnabled: true)
    #else
    self
    #endif
  }
}

func buzz(_ fail: Bool = false) {
  #if canImport(WatchKit)
  WKInterfaceDevice.current().play(fail ? .failure : .click)
  #endif
}

/// Three small games that run on the watch alone (docs/guide/devices.md "Games on the watch"): Sweetspot (one-tap timing), Drift (crown
/// dodge) and Glow (tap the tile that lights). No iPhone, no network; only each game's best score is kept, in UserDefaults.
struct GamesList: View {
  @AppStorage("sweetspot") private var sweetspot = 0
  @AppStorage("drift") private var drift = 0
  @AppStorage("glow") private var glow = 0

  var body: some View {
    List {
      NavigationLink { Replayable { Sweetspot(again: $0) } } label: { row("Sweetspot", sweetspot, .blue) }
      NavigationLink { Replayable { Drift(again: $0) } } label: { row("Drift", drift, .green) }
      NavigationLink { Replayable { Glow(again: $0) } } label: { row("Glow", glow, .orange) }
    }
    .navigationTitle("Games")
  }

  private func row(_ name: String, _ best: Int, _ tint: Color) -> some View {
    VStack(alignment: .leading) { Text(name).font(.headline); Text("best \(best)").font(.caption).foregroundStyle(.secondary) }
      .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
      .listRowBackground(tint.opacity(0.35).clipShape(RoundedRectangle(cornerRadius: 12)))
  }
}

/// A fresh game each time `again` is called.
struct Replayable<C: View>: View {
  @State private var run = 0
  let make: (@escaping () -> Void) -> C
  var body: some View { make { run += 1 }.id(run) }
}

/// Saves a best and buzzes; returns the best from before.
private func finish(_ key: String, _ score: Int) -> Int {
  let d = UserDefaults.standard, before = d.integer(forKey: key)
  if score > before { d.set(score, forKey: key) }
  buzz(true)
  return before
}

private struct Over: View {
  let score: Int, prev: Int, again: () -> Void
  var body: some View {
    VStack(spacing: 4) {
      Text("\(score)").font(.system(size: 44, weight: .bold, design: .rounded))
      Text(score > prev ? "New best!" : "Best \(prev)").font(.footnote)
      Text("Tap to play again").font(.caption2).foregroundStyle(.secondary)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(.black.opacity(0.8))
    .onTapGesture(perform: again)
  }
}

/// A bar that sweeps back and forth.
private final class Sweep {
  var phase = 0.0, last: Date?, cur = 0.0
  func step(_ now: Date, _ speed: Double) -> Double {
    if let l = last { phase += speed * now.timeIntervalSince(l) }
    last = now
    cur = abs(phase.truncatingRemainder(dividingBy: 2) - 1)
    return cur
  }
}

/// One tap: stop the bar inside the zone. Each hit speeds it up and narrows and moves the zone.
struct Sweetspot: View {
  let again: () -> Void
  @State private var score = 0
  @State private var zone = 0.5
  @State private var prev: Int?
  @State private var sweep = Sweep() // kept when the list behind redraws for a new best

  var body: some View {
    let half = max(0.04, 0.16 - Double(score) * 0.008)
    ZStack {
      TimelineView(.animation(paused: prev != nil)) { t in
        let p = sweep.step(t.date, 0.6 + Double(score) * 0.12)
        Canvas { c, s in
          let y = s.height / 2 - 12, w = s.width - 28
          c.fill(Path(roundedRect: CGRect(x: 14, y: y, width: w, height: 24), cornerRadius: 12), with: .color(.gray.opacity(0.3)))
          c.fill(Path(roundedRect: CGRect(x: 14 + (zone - half) * w, y: y, width: 2 * half * w, height: 24), cornerRadius: 12), with: .color(.green))
          c.fill(Path(roundedRect: CGRect(x: 14 + p * w - 3, y: y - 8, width: 6, height: 40), cornerRadius: 3), with: .color(.white))
        }
      }
      Text("\(score)").font(.title.bold()).frame(maxHeight: .infinity, alignment: .top).padding(.top, 8)
      if let prev { Over(score: score, prev: prev, again: again) }
    }
    .contentShape(Rectangle())
    .onTapGesture(perform: tap)
    .ignoresSafeArea(edges: .bottom)
  }

  private func tap() {
    guard prev == nil else { return }
    if abs(sweep.cur - zone) <= max(0.04, 0.16 - Double(score) * 0.008) {
      score += 1
      zone = 0.25 + Double.random(in: 0...0.5)
      buzz()
    } else { prev = finish("sweetspot", score) }
  }
}

/// Falling blocks and the player's dot.
private final class World {
  var blocks: [(x: Double, y: Double)] = []
  var spawn = 0.0, last: Date?, score = 0, dead = false, reported = false
  func step(_ now: Date, _ px: Double) {
    let dt = last.map { min(0.1, now.timeIntervalSince($0)) } ?? 0 // a lowered wrist is a pause, not one long step
    last = now
    guard !dead else { return }
    spawn -= dt
    if spawn <= 0 { blocks.append((.random(in: 0.2...0.8), -0.1)); spawn = max(0.35, 0.9 - Double(score) * 0.03) }
    let v = 0.45 + Double(score) * 0.02
    blocks = blocks.compactMap { b in
      let y = b.y + v * dt
      if abs(b.x - px) < 0.15 && abs(y - 0.84) < 0.08 { dead = true }
      if y > 1 { score += 1; return nil }
      return (b.x, y)
    }
  }
}

/// Turn the crown to steer along the bottom; blocks fall faster and faster. Score is blocks dodged.
struct Drift: View {
  let again: () -> Void
  @State private var crown = 0.5
  @State private var prev: Int?
  @State private var world = World() // kept when the list behind redraws for a new best

  var body: some View {
    let px = 0.2 + crown * 0.6
    ZStack {
      TimelineView(.animation(paused: prev != nil)) { t in
        let _ = world.step(t.date, px)
        let _ = report()
        Canvas { c, s in
          for b in world.blocks {
            c.fill(Path(roundedRect: CGRect(x: (b.x - 0.1) * s.width, y: b.y * s.height - 8, width: 0.2 * s.width, height: 16), cornerRadius: 6), with: .color(.red))
          }
          c.fill(Path(ellipseIn: CGRect(x: px * s.width - 0.05 * s.width, y: 0.84 * s.height - 0.05 * s.width, width: 0.1 * s.width, height: 0.1 * s.width)), with: .color(.cyan))
        }
      }
      Text("\(world.score)").font(.title3.bold()).frame(maxHeight: .infinity, alignment: .top)
      if let prev { Over(score: world.score, prev: prev, again: again) }
    }
    .focusable()
    .crown($crown)
    .ignoresSafeArea(edges: .bottom)
  }

  /// State can't change while drawing, so the end is reported on the next turn.
  private func report() {
    guard world.dead, !world.reported else { return }
    world.reported = true
    DispatchQueue.main.async { prev = finish("drift", world.score) }
  }
}

/// Tap the tile that lights, before it goes out. The time allowed shrinks with each hit. A wrong tile or a miss ends it.
struct Glow: View {
  let again: () -> Void
  @State private var score = 0
  @State private var lit = Int.random(in: 0..<4)
  @State private var prev: Int?
  private let tint: [Color] = [.blue, .yellow, .green, .red]

  var body: some View {
    ZStack {
      VStack(spacing: 6) {
        ForEach(0..<2) { r in
          HStack(spacing: 6) {
            ForEach(0..<2) { c in
              let i = r * 2 + c
              RoundedRectangle(cornerRadius: 16).fill(tint[i].opacity(i == lit ? 1 : 0.18))
                .contentShape(Rectangle())
                .onTapGesture { hit(i) }
            }
          }
        }
      }
      .padding(.horizontal, 4)
      if let prev { Over(score: score, prev: prev, again: again) } else { Text("\(score)").font(.title3.bold()).shadow(radius: 4) }
    }
    .task(id: score) {
      try? await Task.sleep(nanoseconds: UInt64(max(500, 1500 - score * 50)) * 1_000_000)
      if !Task.isCancelled, prev == nil { prev = finish("glow", score) }
    }
  }

  private func hit(_ i: Int) {
    guard prev == nil else { return }
    if i == lit {
      score += 1
      lit = (lit + 1 + Int.random(in: 0..<3)) % 4
      buzz()
    } else { prev = finish("glow", score) }
  }
}
