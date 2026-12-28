// events { days, back, max } → the calendar's events; addEvent { title, at, minutes, place, notes, allDay, repeat } → true; repeat is { freq: daily|weekly|monthly|yearly, interval, count, until, days: [1 Sun..7 Sat] } and events returns it as rule ("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5") (EventKit, after macOS asks once).
import EventKit
import Foundation

enum Cal {
  static let store = EKEventStore()
  static func allowed() async throws {
    let ok: Bool
    if #available(macOS 14, *) { ok = try await store.requestFullAccessToEvents() } else { ok = try await store.requestAccess(to: .event) }
    if !ok { throw Refused(why: "Calendar is turned off for Utopia in System Settings") }
  }
  /// ms, or an ISO time with its zone; nothing is now. One it can't read is refused: an event at the wrong time is worse than none.
  static func date(_ v: Any?) throws -> Date {
    if v is Double { return Date(timeIntervalSince1970: num(v, 0) / 1000) }
    guard let v, !(v is NSNull) else { return Date() }
    guard let d = (v as? String).flatMap({ ISO8601DateFormatter().date(from: $0) }) else { throw Refused(why: "That isn't a date") }
    return d
  }
}

/// A repeat rule as plain data: parsed from the page's `repeat`, written as an RRULE-style string, and turned into EventKit's rule. No EventKit state, so check.swift tests it with fakes.
struct RepeatRule: Equatable {
  static let freqs = ["daily", "weekly", "monthly", "yearly"], days = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"]
  var freq: String, interval = 1, count: Int? = nil, until: Date? = nil, days: [Int] = []
  /// Read from a calendar only: which week a day is in ("2TU"), days of the month, months, positions.
  var nth: [String] = [], more: [String] = []

  static func parse(_ v: Any?) throws -> RepeatRule? {
    guard let a = v as? [String: Any] else { return nil }
    guard let f = (a["freq"] as? String)?.lowercased(), freqs.contains(f) else { throw Refused(why: "repeat.freq must be daily, weekly, monthly or yearly") }
    let n = Int(num(a["interval"], 1))
    if n < 1 { throw Refused(why: "repeat.interval must be 1 or more") }
    var r = RepeatRule(freq: f, interval: n)
    if a["count"] is Double { r.count = Int(num(a["count"], 0)); if r.count! < 1 { throw Refused(why: "repeat.count must be 1 or more") } }
    if a["until"] != nil { r.until = try Cal.date(a["until"]) }
    if r.count != nil && r.until != nil { throw Refused(why: "repeat takes count or until, not both") }
    r.days = ((a["days"] as? [Double]) ?? []).map { Int(num($0, 0)) }
    if r.days.contains(where: { $0 < 1 || $0 > 7 }) { throw Refused(why: "repeat.days are 1 (Sunday) to 7 (Saturday)") }
    return r
  }

  var text: String {
    var p = ["FREQ=\(freq.uppercased())"]
    if interval > 1 { p.append("INTERVAL=\(interval)") }
    if !nth.isEmpty { p.append("BYDAY=" + nth.joined(separator: ",")) } else if !days.isEmpty { p.append("BYDAY=" + days.sorted().map { RepeatRule.days[$0 - 1] }.joined(separator: ",")) }
    p += more
    if let c = count { p.append("COUNT=\(c)") }
    if let u = until { p.append("UNTIL=\(Int(u.timeIntervalSince1970))") }
    return p.joined(separator: ";")
  }

  var ek: EKRecurrenceRule {
    let f: EKRecurrenceFrequency = freq == "daily" ? .daily : freq == "weekly" ? .weekly : freq == "monthly" ? .monthly : .yearly
    let end = count.map { EKRecurrenceEnd(occurrenceCount: $0) } ?? until.map { EKRecurrenceEnd(end: $0) }
    return EKRecurrenceRule(recurrenceWith: f, interval: interval, daysOfTheWeek: days.isEmpty ? nil : days.compactMap { EKWeekday(rawValue: $0).map { EKRecurrenceDayOfWeek($0) } }, daysOfTheMonth: nil, monthsOfTheYear: nil, weeksOfTheYear: nil, daysOfTheYear: nil, setPositions: nil, end: end)
  }

  init(freq: String, interval: Int = 1) { self.freq = freq; self.interval = interval }
  init(_ e: EKRecurrenceRule) {
    self.init(freq: ["daily", "weekly", "monthly", "yearly"][min(3, e.frequency.rawValue)], interval: e.interval)
    count = e.recurrenceEnd.flatMap { $0.occurrenceCount > 0 ? $0.occurrenceCount : nil }
    until = e.recurrenceEnd?.endDate
    let on = e.daysOfTheWeek ?? []
    days = on.map { $0.dayOfTheWeek.rawValue }
    if on.contains(where: { $0.weekNumber != 0 }) { nth = on.map { ($0.weekNumber == 0 ? "" : String($0.weekNumber)) + RepeatRule.days[$0.dayOfTheWeek.rawValue - 1] } }
    for (k, v) in [("BYMONTHDAY", e.daysOfTheMonth), ("BYMONTH", e.monthsOfTheYear), ("BYSETPOS", e.setPositions)] { if let v, !v.isEmpty { more.append("\(k)=" + v.map(\.stringValue).joined(separator: ",")) } }
  }
}

enum Events: MacOp {
  static let name = "events"
  /// Which of the occurrences to hand over. Asked for the most there is (the calendar import): a repeating event counts once, as on the phones, or the rest is cut off and taken for deleted.
  static func once(_ list: [(id: String, repeats: Bool)], max: Int) -> [Int] {
    var seen: Set<String> = []
    return list.indices.filter { max < 500 || !list[$0].repeats || seen.insert(list[$0].id).inserted }
  }
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    try await Cal.allowed()
    let iso = ISO8601DateFormatter()
    let from = Date().addingTimeInterval(-min(36500, num(a["back"], 0)) * 86400), to = Date().addingTimeInterval(min(36500, num(a["days"], 7)) * 86400)
    let list = Cal.store.events(matching: Cal.store.predicateForEvents(withStart: from, end: to, calendars: nil)).sorted { $0.startDate < $1.startDate }, most = min(500, max(0, Int(num(a["max"], 50))))
    return once(list.map { ($0.eventIdentifier ?? "", $0.hasRecurrenceRules) }, max: most).prefix(most).map { i in
      let e = list[i]
      return ["id": e.eventIdentifier ?? "", "title": e.title ?? "", "start": iso.string(from: e.startDate), "end": iso.string(from: e.endDate), "place": e.location ?? "", "allDay": e.isAllDay,
       "notes": e.notes ?? "", "updated": e.lastModifiedDate.map { iso.string(from: $0) } ?? "", "rule": e.recurrenceRules?.first.map { RepeatRule($0).text } ?? ""] as [String: Any]
    }
  }
}

enum AddEvent: MacOp {
  static let name = "addEvent"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let rule = try RepeatRule.parse(a["repeat"]), start = try Cal.date(a["at"] ?? a["start"])
    try await Cal.allowed()
    let e = EKEvent(eventStore: Cal.store)
    e.title = a["title"] as? String ?? "Event"
    e.startDate = start
    e.endDate = e.startDate.addingTimeInterval(num(a["minutes"], 60) * 60)
    e.isAllDay = a["allDay"] as? Bool ?? false
    e.location = a["place"] as? String
    e.notes = a["notes"] as? String
    if let rule { e.addRecurrenceRule(rule.ek) }
    e.calendar = Cal.store.defaultCalendarForNewEvents
    try Cal.store.save(e, span: .thisEvent)
    return true
  }
}
