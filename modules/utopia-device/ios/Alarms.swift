import CryptoKit
import Foundation
#if canImport(AlarmKit)
import AlarmKit
import SwiftUI
#endif

private func said(_ text: String) -> NSError { NSError(domain: "Utopia", code: 1, userInfo: [NSLocalizedDescriptionKey: text]) }

/// Alarms that ring through the silent switch and Focus, with AlarmKit (iOS 26 and newer). Older systems have none, so a reminder is set instead (packages/native/alarm.ts).
enum Alarms {
  private static let key = "utopia-alarms"
  /// The names of the alarms set: AlarmKit only knows them by UUID.
  static var ids: [String] { UserDefaults.standard.stringArray(forKey: key) ?? [] }

  static var supported: Bool {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) { return true }
    #endif
    return false
  }

  /// `weekdays`: 1 = Sunday to 7 = Saturday; none for once at `at`. Setting a name again replaces it.
  static func set(id: String, at: Date, title: String, weekdays: [Int]) async throws {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) {
      try await AlarmKitAlarms.allowed() // before the old one goes: a refusal leaves it as it was
      cancel(id: id)
      try await AlarmKitAlarms.set(uuid(id), at: at, title: title, weekdays: weekdays)
      UserDefaults.standard.set(ids + [id], forKey: key)
      return
    }
    #endif
    throw said("Alarms that ring on silent need iOS 26")
  }

  /// Another title for one already set, in two steps (packages/native/namesOnly.ts): the same alarm is set again beside it, then the first goes. Ended in between, both are there and the second step is done at the next start.
  static func name(id: String, title: String) async throws {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) { try await AlarmKitAlarms.twin(uuid(id), named(id), title: title) }
    #endif
  }

  static func named(id: String) throws {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) { try AlarmKitAlarms.dropFirst(uuid(id), named(id)) }
    #endif
  }

  /// Where an alarm lives once it was given another title.
  private static func named(_ id: String) -> UUID { uuid("\(id)\nnamed") }

  static func cancel(id: String) {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) { for one in [uuid(id), named(id)] { try? AlarmManager.shared.cancel(id: one) } } // fails only when it has rung or was never set
    #endif
    UserDefaults.standard.set(ids.filter { $0 != id }, forKey: key)
  }

  /// The same name always gives the same UUID.
  static func uuid(_ id: String) -> UUID {
    let h = Array(SHA256.hash(data: Data(id.utf8)))
    return UUID(uuid: (h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8], h[9], h[10], h[11], h[12], h[13], h[14], h[15]))
  }
}

#if canImport(AlarmKit)
@available(iOS 26.0, *)
struct UtopiaAlarmData: AlarmMetadata {}

@available(iOS 26.0, *)
enum AlarmKitAlarms {
  static let days: [Locale.Weekday] = [.sunday, .monday, .tuesday, .wednesday, .thursday, .friday, .saturday]

  static func allowed() async throws {
    if AlarmManager.shared.authorizationState == .notDetermined { _ = try await AlarmManager.shared.requestAuthorization() }
    guard AlarmManager.shared.authorizationState == .authorized else { throw said("Alarms are turned off for Utopia in Settings") }
  }

  static func set(_ id: UUID, at: Date, title: String, weekdays: [Int]) async throws {
    let clock = Calendar.current.dateComponents([.hour, .minute], from: at)
    let schedule: Alarm.Schedule = weekdays.isEmpty ? .fixed(at)
      : .relative(.init(time: .init(hour: clock.hour ?? 0, minute: clock.minute ?? 0), repeats: .weekly(weekdays.filter { (1...7).contains($0) }.map { days[$0 - 1] })))
    try await put(id, schedule, title: title)
  }

  private static func has(_ id: UUID) throws -> Bool { try AlarmManager.shared.alarms.contains { $0.id == id } }

  /// AlarmKit can't change a title, so the same time is set a second time as `twin`, under the new one. Returns only once the system lists it; the first is untouched.
  static func twin(_ id: UUID, _ twin: UUID, title: String) async throws {
    guard let old = try AlarmManager.shared.alarms.first(where: { $0.id == id }), let schedule = old.schedule, try !has(twin) else { return }
    guard old.state == .scheduled else { throw said("The alarm is ringing") }
    try await allowed()
    try await put(twin, schedule, title: title)
    guard try has(twin) else { throw said("The alarm wasn't set") }
  }

  /// The first one goes, but only while its twin is there to ring.
  static func dropFirst(_ id: UUID, _ twin: UUID) throws {
    guard try has(id) else { return }
    guard try has(twin) else { throw said("The alarm has no twin") }
    try AlarmManager.shared.cancel(id: id)
  }

  private static func put(_ id: UUID, _ schedule: Alarm.Schedule, title: String) async throws {
    let alert = AlarmPresentation.Alert(title: LocalizedStringResource(stringLiteral: title), stopButton: AlarmButton(text: "Stop", textColor: .white, systemImageName: "stop.circle"))
    let attributes = AlarmAttributes<UtopiaAlarmData>(presentation: AlarmPresentation(alert: alert), tintColor: .orange)
    _ = try await AlarmManager.shared.schedule(id: id, configuration: .alarm(schedule: schedule, attributes: attributes))
  }
}
#endif
