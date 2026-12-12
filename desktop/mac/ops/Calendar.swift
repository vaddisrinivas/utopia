// events { days, back, max } → the calendar's events; addEvent { title, at, minutes, place, notes, allDay } → "added" (EventKit, after macOS asks once).
import EventKit
import Foundation

enum Cal {
  static let store = EKEventStore()
  static func allowed() async throws {
    let ok: Bool
    if #available(macOS 14, *) { ok = try await store.requestFullAccessToEvents() } else { ok = try await store.requestAccess(to: .event) }
    if !ok { throw Refused(why: "Calendar is turned off for Utopia in System Settings") }
  }
  static func date(_ v: Any?) -> Date {
    if let ms = v as? Double { return Date(timeIntervalSince1970: ms / 1000) }
    return (v as? String).flatMap { ISO8601DateFormatter().date(from: $0) } ?? Date()
  }
}

enum Events: MacOp {
  static let name = "events"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    try await Cal.allowed()
    let iso = ISO8601DateFormatter()
    let from = Date().addingTimeInterval(-((a["back"] as? Double) ?? 0) * 86400), to = Date().addingTimeInterval(((a["days"] as? Double) ?? 7) * 86400)
    let list = Cal.store.events(matching: Cal.store.predicateForEvents(withStart: from, end: to, calendars: nil)).sorted { $0.startDate < $1.startDate }.prefix(min(500, Int((a["max"] as? Double) ?? 50)))
    return list.map { e in
      ["id": e.eventIdentifier ?? "", "title": e.title ?? "", "start": iso.string(from: e.startDate), "end": iso.string(from: e.endDate), "place": e.location ?? "", "allDay": e.isAllDay,
       "notes": e.notes ?? "", "updated": e.lastModifiedDate.map { iso.string(from: $0) } ?? "", "rule": ""] as [String: Any]
    }
  }
}

enum AddEvent: MacOp {
  static let name = "addEvent"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    try await Cal.allowed()
    let e = EKEvent(eventStore: Cal.store)
    e.title = a["title"] as? String ?? "Event"
    e.startDate = Cal.date(a["at"] ?? a["start"])
    e.endDate = e.startDate.addingTimeInterval(((a["minutes"] as? Double) ?? 60) * 60)
    e.isAllDay = a["allDay"] as? Bool ?? false
    e.location = a["place"] as? String
    e.notes = a["notes"] as? String
    e.calendar = Cal.store.defaultCalendarForNewEvents
    try Cal.store.save(e, span: .thisEvent)
    return "added"
  }
}
