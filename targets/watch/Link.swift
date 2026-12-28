import CoreMotion
import HealthKit
import SwiftUI
import WatchConnectivity
import WidgetKit

/// The watch's whole connection to the iPhone (docs/decisions/0033-watch-companions.md; the phone end is modules/utopia-watch). Messages are
/// the JSON of ADR 0032, carried as text: input goes out as `{"json": ...}` live messages, and the phone's `session` and `layout` come in
/// as application context. Sensors run only inside a session the phone says is live: tilt while its layout asks for it, heart rate only
/// when the session says `hr`. A phone out of reach for 15 seconds ends the session here, so nothing keeps measuring on its own.
@MainActor
final class Link: NSObject, ObservableObject, WCSessionDelegate, HKWorkoutSessionDelegate, HKLiveWorkoutBuilderDelegate {
  static let all = ["buttons", "tap", "crown", "tilt", "hr"]
  @Published var parts: [String] = ["buttons", "tap", "crown"]
  @Published var live = false
  @Published var bpm = 0
  @Published var reachable = false
  /// The glance the phone sent last, kept across launches (GlanceStore), and the phone's last answer to an ask.
  let store = GlanceStore()
  let notes = Notes()
  /// The relay mailbox for when the iPhone is out of reach (Mailbox.swift).
  let mailbox = Mailbox()
  /// Kept here, not by its page: going back leaves a workout running.
  let workouts = Workouts()

  private let motion = CMMotionManager()
  private let health = HKHealthStore()
  private var workout: HKWorkoutSession?
  private var builder: HKLiveWorkoutBuilder?
  private var lastSeen = Date()
  @Published private(set) var wantHR = false
  private var timer: Timer?

  func start() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
    notes.start(self)
    mailbox.start(self)
    workouts.heard = { [weak self] n in if let self, self.wantHR { self.heard(n) } }
    workouts.changed = { [weak self] on in if let self, self.wantHR { if on { self.letGo() } else { self.beginHR() } } }
    timer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in
      Task { @MainActor in
        guard let self else { return }
        self.reachable = WCSession.default.isReachable
        if self.reachable { self.lastSeen = Date() } else if self.live, Date().timeIntervalSince(self.lastSeen) > 15 { self.apply(on: false, hr: false) }
      }
    }
    #if targetEnvironment(simulator)
    simulate()
    #endif
  }

  /// An input for the phone: `k` and its fields, stamped with the watch's clock. Dropped when the phone isn't reachable (stale input is worthless).
  func send(_ k: String, _ fields: [String: Any]) {
    let m = ["v": 1, "t": "in", "k": k, "ms": Int(Date().timeIntervalSince1970 * 1000), "src": "watch"].merging(fields) { a, _ in a } as [String: Any]
    guard let data = try? JSONSerialization.data(withJSONObject: m), let json = String(data: data, encoding: .utf8) else { return }
    #if targetEnvironment(simulator)
    print("watch sends:", k) // the simulator has no sensors and may have no phone; the kind only, never a reading
    #endif
    guard WCSession.default.activationState == .activated, WCSession.default.isReachable else { return }
    WCSession.default.sendMessage(["json": json], replyHandler: nil, errorHandler: nil)
  }

  // MARK: the phone's word

  private func take(_ context: [String: Any]) {
    if context["erase"] != nil { // the system hands the last context over at each launch: one order is one erase, and what was entered here since stays
      let at = context["at"] as? Double ?? 0
      if at != UserDefaults.standard.object(forKey: "erased") as? Double { erase(); UserDefaults.standard.set(at, forKey: "erased") }
      tell(["v": 1, "t": "erased"])
      return
    }
    if let l = context["layout"] as? String, let o = Self.object(l), let p = o["parts"] as? [String] { parts = p.filter { Self.all.contains($0) } }
    if let s = context["session"] as? String, let o = Self.object(s) { apply(on: o["on"] as? Bool ?? false, hr: o["hr"] as? Bool ?? false) }
    if let g = context["glance"] as? String { store.keep(g) }
    if let m = context["mailbox"] as? String { mailbox.keep(m) }
    if let p = context["paired"] as? String { Mailbox.heard(p) }
    for (k, v) in context where k.hasPrefix("sync:") { // the iPhone's copy of an app's data (one entry per app); joining it twice changes nothing
      if let l = v as? String, seenSync[k] != l, let o = Self.object(l), let app = o["app"] as? String, let d = o["data"] as? String { seenSync[k] = l; mailbox.onSync?(app, d) }
    }
    if let d = context["done"] as? String, let o = Self.object(d), d != lastDone { lastDone = d; done(o) }
  }
  /// The iPhone is being erased (ADR 0172): everything kept here goes, then it is told so.
  private func erase() {
    for t in WCSession.default.outstandingUserInfoTransfers { t.cancel() } // the system would still bring them to the iPhone, after its erase
    mailbox.unpair()
    pulse(false); apply(on: false, hr: false) // first: the end of a workout would give the heart sensor back to a readout
    workouts.drop()
    WatchRuntime.shared.reset()
    LocalStore.wipe()
    seenSync = [:]
    for d in [Bundle.main.bundleIdentifier, Spec.group].compactMap({ $0 }) { UserDefaults.standard.removePersistentDomain(forName: d) }
    store.clear()
    WidgetCenter.shared.reloadAllTimelines()
  }
  /// The iPhone's answer to an ask, by the link or the mailbox: the ask is over. The answer to a repeat has no text and leaves the screen as it is.
  func done(_ o: [String: Any]) {
    if let id = o["id"] as? String { mailbox.pending[id] = nil }
    if let text = o["text"] as? String, !text.isEmpty { store.said = text; buzz() }
  }
  /// Kept over a launch, which reads the last context again.
  private var lastDone: String { get { UserDefaults.standard.string(forKey: "lastDone") ?? "" } set { UserDefaults.standard.set(newValue, forKey: "lastDone") } }
  private var seenSync: [String: String] = [:]

  /// An app's data for the iPhone, by the link's queue (it is delivered when the iPhone is back, and survives a restart); an older one for the same app is replaced. False when the link isn't up.
  func sendSync(app: String, letter: String) -> Bool {
    guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return false }
    for t in WCSession.default.outstandingUserInfoTransfers where (t.userInfo["app"] as? String) == app { t.cancel() }
    WCSession.default.transferUserInfo(["json": letter, "app": app])
    return true
  }

  /// An ask for the phone (`run` an action, `check` an item, `say` what was dictated): live when it is in reach, else queued by the system and
  /// delivered when it is back, so an offline watch keeps what you tapped.
  func ask(_ fields: [String: Any]) {
    let m = ["v": 1, "t": "ask", "id": String(Int(Date().timeIntervalSince1970 * 1000))].merging(fields) { a, _ in a } as [String: Any]
    guard WCSession.default.activationState == .activated, let data = try? JSONSerialization.data(withJSONObject: m), let json = String(data: data, encoding: .utf8) else { return }
    buzz()
    if mailbox.paired != nil, !WCSession.default.isReachable, let id = m["id"] as? String { mailbox.send(id: id, json: json) } // no iPhone near: through the relay (the phone ignores a repeat by id)
    if WCSession.default.isReachable { WCSession.default.sendMessage(["json": json], replyHandler: nil) { _ in WCSession.default.transferUserInfo(["json": json]) } }
    else { WCSession.default.transferUserInfo(["json": json]); store.said = "Queued: it runs when your iPhone is back" }
  }

  /// A notification's button can start the app: its ask waits for the link to be up (2 seconds at most).
  func linked() async { for _ in 0..<20 where WCSession.default.activationState != .activated { try? await Task.sleep(nanoseconds: 100_000_000) } }

  /// Asks the iPhone to pair this watch's key for the relay mailbox (Mailbox.swift).
  func pair() { if tell(mailbox.request) { mailbox.status = "Asking your iPhone" } }

  /// One message for the iPhone: live when it is in reach, else queued by the system. False when the link isn't up.
  @discardableResult func tell(_ o: [String: Any]) -> Bool {
    guard WCSession.default.activationState == .activated, let d = try? JSONSerialization.data(withJSONObject: o), let json = String(data: d, encoding: .utf8) else { return false }
    if WCSession.default.isReachable { WCSession.default.sendMessage(["json": json], replyHandler: nil) { _ in WCSession.default.transferUserInfo(["json": json]) } } else { WCSession.default.transferUserInfo(["json": json]) }
    return true
  }

  /// Heart rate on its own, outside a live game: the readout shows it and nothing leaves the watch (the phone drops a reading with no session).
  private var pulsing = false
  func pulse(_ on: Bool) { pulsing = on; if on { beginHR() } else { endHR(); bpm = 0 } }

  private static func object(_ json: String) -> [String: Any]? {
    (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any]
  }

  func apply(on: Bool, hr: Bool) {
    live = on
    if on { lastSeen = Date() }
    if on && parts.contains("tilt") { startTilt() } else { motion.stopDeviceMotionUpdates() }
    if on && hr { beginHR() } else if !pulsing { endHR(); bpm = 0 } // the readout the person turned on isn't the session's to end
  }

  private func startTilt() {
    guard motion.isDeviceMotionAvailable, !motion.isDeviceMotionActive else { return }
    motion.deviceMotionUpdateInterval = 1.0 / 20
    motion.startDeviceMotionUpdates(to: .main) { [weak self] m, _ in
      guard let m else { return }
      let half = Double.pi / 2
      self?.send("tilt", ["x": max(-1, min(1, m.attitude.roll / half)), "y": max(-1, min(1, m.attitude.pitch / half))])
    }
  }

  // MARK: heart rate (a workout session keeps the sensor running with the wrist down; it is discarded, never saved)

  private func beginHR() {
    guard workout == nil, HKHealthStore.isHealthDataAvailable() else { return }
    wantHR = true
    if workouts.busy { return } // the watch runs one session: a second would end the workout, which reads the heart itself
    let heart = HKQuantityType(.heartRate)
    health.requestAuthorization(toShare: [HKObjectType.workoutType()], read: [heart]) { ok, _ in
      guard ok else { return }
      Task { @MainActor in
        guard self.wantHR, self.workout == nil, !self.workouts.busy else { return }
        let c = HKWorkoutConfiguration()
        c.activityType = .other
        c.locationType = .unknown
        guard let s = try? HKWorkoutSession(healthStore: self.health, configuration: c) else { return }
        let b = s.associatedWorkoutBuilder()
        b.dataSource = HKLiveWorkoutDataSource(healthStore: self.health, workoutConfiguration: c)
        s.delegate = self
        b.delegate = self
        self.workout = s
        self.builder = b
        s.startActivity(with: Date())
        try? await b.beginCollection(at: Date())
      }
    }
  }

  private func endHR() {
    wantHR = false
    letGo()
  }
  private func letGo() {
    guard let s = workout, let b = builder else { return }
    workout = nil
    builder = nil
    s.end()
    b.endCollection(withEnd: Date()) { _, _ in b.discardWorkout() }
  }

  nonisolated func workoutBuilder(_ b: HKLiveWorkoutBuilder, didCollectDataOf types: Set<HKSampleType>) {
    let heart = HKQuantityType(.heartRate)
    guard types.contains(heart), let q = b.statistics(for: heart)?.mostRecentQuantity() else { return }
    let n = Int(q.doubleValue(for: HKUnit.count().unitDivided(by: .minute())).rounded())
    Task { @MainActor in self.heard(n) }
  }
  private func heard(_ n: Int) { bpm = n; if n >= 20 { send("hr", ["bpm": n]) } }
  nonisolated func workoutBuilderDidCollectEvent(_ b: HKLiveWorkoutBuilder) {}
  nonisolated func workoutSession(_ s: HKWorkoutSession, didChangeTo to: HKWorkoutSessionState, from: HKWorkoutSessionState, date: Date) {}
  nonisolated func workoutSession(_ s: HKWorkoutSession, didFailWithError error: Error) {}

  // MARK: WatchConnectivity

  nonisolated func session(_ s: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    let c = s.receivedApplicationContext
    Task { @MainActor in self.reachable = s.isReachable; self.take(c) }
  }
  nonisolated func session(_ s: WCSession, didReceiveApplicationContext c: [String: Any]) {
    Task { @MainActor in self.take(c) }
  }
  nonisolated func sessionReachabilityDidChange(_ s: WCSession) {
    Task { @MainActor in self.reachable = s.isReachable }
  }

  #if targetEnvironment(simulator)
  /// The simulator has no heart-rate sensor and `xcrun simctl` has no taps for a watch: launched with `-press a` it sends that button,
  /// with `-hr 72` it sends that reading, and with `-live 1` it behaves as if the phone began a session. Simulator builds only.
  private func simulate() {
    let d = UserDefaults.standard
    if d.string(forKey: "live") == "1" { live = true; if let l = d.string(forKey: "parts") { parts = l.split(separator: ",").map(String.init) } }
    Task {
      try? await Task.sleep(nanoseconds: 3_000_000_000)
      if let id = d.string(forKey: "press") { send("btn", ["id": id, "down": true]); send("btn", ["id": id, "down": false]) }
      if let n = d.object(forKey: "hr") as? Int { bpm = n; send("hr", ["bpm": n]) }
    }
  }
  #endif
}
