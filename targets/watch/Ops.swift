import HealthKit
import SwiftUI
import UserNotifications
#if canImport(WatchKit)
import WatchKit
#endif

/// What this watch does itself, with its own sensors and screen (docs/decisions/0033-watch-companions.md, 0055): dictation (TextFieldLink, the system's
/// dictation and Scribble sheet), timers and alarms (local notifications with actions, so the wrist taps when they go off), heart rate (a workout session,
/// asked for once through HealthKit and discarded, never saved), workouts that are saved only on Save (Workout.swift), the iPhone's now-playing remote,
/// and a notification's actions ("Done" on an item) answered back to the phone.
@MainActor
final class Notes: NSObject, UNUserNotificationCenterDelegate {
  private weak var link: Link?
  private static let category = "utopia.timer", alarmCategory = "utopia.alarm", itemCategory = "utopia.item"

  func start(_ link: Link) {
    self.link = link
    let c = UNUserNotificationCenter.current()
    c.delegate = self
    c.setNotificationCategories([UNNotificationCategory(identifier: Self.category, actions: [
      UNNotificationAction(identifier: "again", title: "+1 min"),
      UNNotificationAction(identifier: "done", title: "Done", options: [.destructive]),
    ], intentIdentifiers: []),
    UNNotificationCategory(identifier: Self.alarmCategory, actions: [
      UNNotificationAction(identifier: "snooze", title: "Snooze 9 min"),
      UNNotificationAction(identifier: "stop", title: "Stop", options: [.destructive]),
    ], intentIdentifiers: []),
    // an item's reminder from the phone (its userInfo names the app and the item): Done checks it off there
    UNNotificationCategory(identifier: Self.itemCategory, actions: [
      UNNotificationAction(identifier: "check", title: "Done"),
      UNNotificationAction(identifier: "later", title: "Later"),
    ], intentIdentifiers: [])])
  }

  /// An alarm at a time of day: today if it is still ahead, else tomorrow. Its notification offers Snooze and Stop.
  func alarm(at when: Date) {
    let m = UNMutableNotificationContent()
    m.title = "Alarm"
    m.sound = .defaultCritical
    m.categoryIdentifier = Notes.alarmCategory
    add("utopia.alarm", m, UNCalendarNotificationTrigger(dateMatching: Calendar.current.dateComponents([.hour, .minute], from: when), repeats: false), said: "Alarm set")
  }

  /// Schedules one notification (the first asks for the right to) and says what came of it: `said` only once the system has taken it.
  private func add(_ id: String, _ m: UNMutableNotificationContent, _ at: UNNotificationTrigger, said: String) {
    m.interruptionLevel = .timeSensitive
    Task {
      let c = UNUserNotificationCenter.current()
      let before = await c.pendingNotificationRequests().contains { $0.identifier == id }
      guard (try? await c.requestAuthorization(options: [.alert, .sound])) == true, (try? await c.add(UNNotificationRequest(identifier: id, content: m, trigger: at))) != nil else { link?.store.said = "Turn on notifications for Utopia"; return }
      link?.store.said = before ? said + ", in place of the one before" : said
      buzz()
    }
  }

  /// A timer: the first one asks for notifications. The notification says "time" with the wrist tap and its two actions.
  func timer(minutes: Int, label: String = "Timer") {
    let m = UNMutableNotificationContent()
    m.title = label
    m.body = "\(minutes) min is up"
    m.sound = .default
    m.categoryIdentifier = Notes.category
    add("utopia.timer", m, UNTimeIntervalNotificationTrigger(timeInterval: Double(minutes * 60), repeats: false), said: "\(minutes) min timer set")
  }

  nonisolated func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async {
    let info = r.notification.request.content.userInfo
    switch r.actionIdentifier {
    case "again": await MainActor.run { self.timer(minutes: 1) }
    case "snooze": await MainActor.run { self.alarm(at: Date().addingTimeInterval(9 * 60)) }
    case "check": if let app = info["app"] as? String, let item = info["item"] as? String { await link?.linked(); await MainActor.run { self.link?.ask(["do": "check", "app": app, "item": item]) } }
    default: break
    }
  }
  nonisolated func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions { [.banner, .sound] }
}

/// Dictation, timers, an alarm, a workout, the iPhone's music and heart rate in one list; the phone hears dictation as `say` ("add milk to groceries" adds, anything else asks the assistant).
struct Tools: View {
  @ObservedObject var link: Link
  var body: some View {
    List {
      TextFieldLink(prompt: Text("Add milk to groceries, or ask")) { Label("Speak", systemImage: "mic") } onSubmit: { link.ask(["do": "say", "text": $0]) }
      NavigationLink { WorkoutView(w: link.workouts) } label: { Label("Workout", systemImage: "figure.run") }
      NavigationLink { NowPlayingView() } label: { Label("Now playing", systemImage: "play.circle") }
      NavigationLink { TimerView(link: link) } label: { Label("Timer", systemImage: "timer") }
      NavigationLink { AlarmView(link: link) } label: { Label("Alarm", systemImage: "alarm") }
      Toggle(isOn: Binding(get: { link.wantHR }, set: { link.pulse($0) })) { Label(link.bpm > 0 ? "\(link.bpm) bpm" : "Heart rate", systemImage: "heart") }
      NavigationLink { OnItsOwn(link: link) } label: { Label("Without iPhone", systemImage: "applewatch.radiowaves.left.and.right") }
    }
    .navigationTitle("Tools")
  }
}

/// A timer whose minutes are the Digital Crown's: turn, then Start.
struct TimerView: View {
  @ObservedObject var link: Link
  @State private var minutes = 5.0
  var body: some View {
    VStack(spacing: 8) {
      Text("\(Int(minutes)) min").font(.system(size: 40, weight: .bold, design: .rounded))
      Button("Start") { link.notes.timer(minutes: Int(minutes)) }.buttonStyle(.borderedProminent)
      Said(store: link.store)
    }
    .onAppear { link.store.said = "" }
    .focusable()
    .digitalCrownRotation($minutes, from: 1, through: 180, by: 1, sensitivity: .medium, isContinuous: false, isHapticFeedbackEnabled: true)
    .navigationTitle("Timer")
  }
}

/// An alarm: the picker is the time of day (turn the crown), Set schedules it.
struct AlarmView: View {
  @ObservedObject var link: Link
  @State private var when = Date().addingTimeInterval(3600)
  var body: some View {
    VStack {
      DatePicker("Time", selection: $when, displayedComponents: .hourAndMinute)
      Button("Set alarm") { link.notes.alarm(at: when) }.buttonStyle(.borderedProminent)
      Said(store: link.store)
    }
    .onAppear { link.store.said = "" }
    .navigationTitle("Alarm")
  }
}
