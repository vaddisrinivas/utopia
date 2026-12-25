import CoreLocation
import HealthKit
import SwiftUI

/// A workout of the watch's own (docs/decisions/0055-the-watch-on-its-own.md): an `HKWorkoutSession` with a live builder (heart rate, distance, energy) and a
/// route builder fed by Core Location. Nothing leaves the wrist, and nothing is written to Health until the person taps Save: Discard throws the session away.
@MainActor
final class Workouts: NSObject, ObservableObject, HKWorkoutSessionDelegate, HKLiveWorkoutBuilderDelegate, CLLocationManagerDelegate {
  enum Phase { case idle, running, paused, ended, saved }
  @Published var phase = Phase.idle
  @Published var bpm = 0
  @Published var meters = 0.0
  @Published var kcal = 0.0
  @Published var started = Date()
  @Published var elapsed = 0.0
  @Published var note = ""

  static let kinds: [(String, HKWorkoutActivityType, String)] = [("Run", .running, "figure.run"), ("Walk", .walking, "figure.walk"), ("Cycle", .cycling, "figure.outdoor.cycle"), ("Other", .other, "figure.mixed.cardio")]
  private let health = HKHealthStore()
  private let places = CLLocationManager()
  private var session: HKWorkoutSession?
  private var builder: HKLiveWorkoutBuilder?
  private var route: HKWorkoutRouteBuilder?
  private var clock: Timer?

  func start(_ type: HKWorkoutActivityType) {
    guard HKHealthStore.isHealthDataAvailable(), phase == .idle || phase == .saved else { return }
    let share: Set<HKSampleType> = [HKObjectType.workoutType(), HKSeriesType.workoutRoute()]
    let read: Set<HKObjectType> = [HKQuantityType(.heartRate), HKQuantityType(.distanceWalkingRunning), HKQuantityType(.distanceCycling), HKQuantityType(.activeEnergyBurned)]
    health.requestAuthorization(toShare: share, read: read) { ok, _ in
      guard ok else { return }
      Task { @MainActor in self.begin(type) }
    }
  }

  private func begin(_ type: HKWorkoutActivityType) {
    let c = HKWorkoutConfiguration()
    c.activityType = type
    c.locationType = type == .other ? .unknown : .outdoor
    guard let s = try? HKWorkoutSession(healthStore: health, configuration: c) else { note = "Can't start a workout now"; return }
    let b = s.associatedWorkoutBuilder()
    b.dataSource = HKLiveWorkoutDataSource(healthStore: health, workoutConfiguration: c)
    s.delegate = self
    b.delegate = self
    session = s; builder = b
    route = HKWorkoutRouteBuilder(healthStore: health, device: nil)
    bpm = 0; meters = 0; kcal = 0; elapsed = 0; note = ""
    started = Date()
    s.startActivity(with: started)
    Task { try? await b.beginCollection(at: started) }
    places.delegate = self
    places.desiredAccuracy = kCLLocationAccuracyBest
    places.activityType = type == .cycling ? .otherNavigation : .fitness
    places.requestWhenInUseAuthorization()
    places.startUpdatingLocation()
    clock = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in Task { @MainActor in if let b = self?.builder { self?.elapsed = b.elapsedTime } } }
    phase = .running
    buzz()
  }

  func pause() { if phase == .running { session?.pause(); phase = .paused } else if phase == .paused { session?.resume(); phase = .running } }

  /// Ends it and offers Save or Discard: the person tapped End, or the session failed (`why`).
  func stop(_ why: String = "") {
    guard phase == .running || phase == .paused, let s = session, let b = builder else { return }
    note = why
    places.stopUpdatingLocation()
    clock?.invalidate()
    s.end()
    b.endCollection(withEnd: Date()) { _, _ in }
    phase = .ended
  }

  /// Saves the workout and its route to Health (the person tapped Save), or throws both away.
  func finish(save: Bool) {
    guard let b = builder, let r = route else { return reset() }
    if !save { b.discardWorkout(); return reset() }
    b.finishWorkout { workout, _ in
      Task { @MainActor in
        guard let workout else { self.note = "Couldn't save"; return }
        r.finishRoute(with: workout, metadata: nil) { _, _ in }
        self.session = nil; self.builder = nil; self.route = nil
        self.phase = .saved; self.note = "Saved to Health"
      }
    }
  }

  private func reset() { session = nil; builder = nil; route = nil; phase = .idle; note = "" }

  nonisolated func locationManager(_ m: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    Task { @MainActor in self.route?.insertRouteData(locations.filter { $0.horizontalAccuracy >= 0 && $0.horizontalAccuracy < 50 }) { _, _ in } }
  }
  nonisolated func locationManager(_ m: CLLocationManager, didFailWithError error: Error) {}
  nonisolated func workoutBuilder(_ b: HKLiveWorkoutBuilder, didCollectDataOf types: Set<HKSampleType>) {
    let hr = b.statistics(for: HKQuantityType(.heartRate))?.mostRecentQuantity()?.doubleValue(for: HKUnit.count().unitDivided(by: .minute())) ?? 0
    let m = [HKQuantityType(.distanceWalkingRunning), HKQuantityType(.distanceCycling)].compactMap { b.statistics(for: $0)?.sumQuantity()?.doubleValue(for: .meter()) }.reduce(0, +)
    let e = b.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie()) ?? 0
    Task { @MainActor in self.bpm = Int(hr.rounded()); self.meters = m; self.kcal = e }
  }
  nonisolated func workoutBuilderDidCollectEvent(_ b: HKLiveWorkoutBuilder) {}
  nonisolated func workoutSession(_ s: HKWorkoutSession, didChangeTo to: HKWorkoutSessionState, from: HKWorkoutSessionState, date: Date) {}
  nonisolated func workoutSession(_ s: HKWorkoutSession, didFailWithError error: Error) { Task { @MainActor in self.stop("The workout stopped") } }
}

/// Pick an activity, watch the numbers, end it and choose: Save or Discard.
struct WorkoutView: View {
  @ObservedObject var w: Workouts
  var body: some View {
    switch w.phase {
    case .idle, .saved:
      List {
        ForEach(Workouts.kinds, id: \.0) { k in Button { w.start(k.1) } label: { Label(k.0, systemImage: k.2) } }
        if !w.note.isEmpty { Text(w.note).font(.footnote).foregroundStyle(.secondary) }
      }.navigationTitle("Workout")
    case .running, .paused:
      TabView {
        VStack(alignment: .leading, spacing: 2) {
          Text(Duration.seconds(w.elapsed).formatted(.time(pattern: .minuteSecond))).font(.system(size: 36, weight: .bold, design: .rounded)).monospacedDigit()
          Label(w.bpm > 0 ? "\(w.bpm) bpm" : "-- bpm", systemImage: "heart.fill").foregroundStyle(.red)
          Text(String(format: "%.2f km", w.meters / 1000))
          Text("\(Int(w.kcal)) kcal").foregroundStyle(.secondary)
        }
        VStack(spacing: 8) {
          Button(w.phase == .paused ? "Resume" : "Pause") { w.pause() }
          Button("End", role: .destructive) { w.stop() }
        }
      }.tabViewStyle(.page)
    case .ended:
      List {
        Text("\(String(format: "%.2f km", w.meters / 1000)) · \(Duration.seconds(w.elapsed).formatted(.time(pattern: .minuteSecond)))")
        if !w.note.isEmpty { Text(w.note).font(.footnote).foregroundStyle(.secondary) }
        Button("Save to Health") { w.finish(save: true) }
        Button("Discard", role: .destructive) { w.finish(save: false) }
      }.navigationTitle("Done")
    }
  }
}
