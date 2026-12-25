// location → { lat, lng } (CoreLocation, one fix); address → the street address of a point, as the phones give it.
import CoreLocation
import Foundation

@MainActor
final class Fixer: NSObject, CLLocationManagerDelegate {
  static let shared = Fixer()
  var manager = CLLocationManager(), limit: UInt64 = 15_000_000_000, late: Task<Void, Never>?
  var waiting: [CheckedContinuation<CLLocation, Error>] = []
  override init() { super.init(); manager.delegate = self }

  func fix() async throws -> CLLocation {
    try await withCheckedThrowingContinuation { c in
      waiting.append(c)
      go()
    }
  }
  func go() {
    switch manager.authorizationStatus {
    case .notDetermined: manager.requestWhenInUseAuthorization()
    case .denied, .restricted: finish(.failure(Refused(why: "Location is turned off for Utopia in System Settings")))
    default: // the time to answer counts from here: the person may take longer over macOS's question
      late?.cancel()
      late = Task { try? await Task.sleep(nanoseconds: limit); if !Task.isCancelled { self.finish(.failure(Refused(why: "No GPS fix"))) } }
      manager.requestLocation()
    }
  }
  func finish(_ r: Result<CLLocation, Error>) {
    late?.cancel()
    let w = waiting
    waiting = []
    for c in w { c.resume(with: r) }
  }
  nonisolated func locationManagerDidChangeAuthorization(_ m: CLLocationManager) { MainActor.assumeIsolated { if !waiting.isEmpty { go() } } }
  nonisolated func locationManager(_ m: CLLocationManager, didUpdateLocations l: [CLLocation]) { MainActor.assumeIsolated { if let x = l.last { finish(.success(x)) } } }
  nonisolated func locationManager(_ m: CLLocationManager, didFailWithError e: Error) { MainActor.assumeIsolated { finish(.failure(e)) } }
}

enum Location: MacOp {
  static let name = "location"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let p = try await Fixer.shared.fix().coordinate
    return ["lat": (p.latitude * 1e5).rounded() / 1e5, "lng": (p.longitude * 1e5).rounded() / 1e5]
  }
}

enum Address: MacOp {
  static let name = "address"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let at: CLLocation
    if let la = a["lat"] as? Double, let ln = a["lng"] as? Double { at = CLLocation(latitude: la, longitude: ln) } else { at = try await Fixer.shared.fix() }
    guard let p = try await CLGeocoder().reverseGeocodeLocation(at).first else { return nil }
    let s = { (x: String?) in x ?? "" }
    return ["name": s(p.name), "street": [p.subThoroughfare, p.thoroughfare].compactMap { $0 }.joined(separator: " "), "city": s(p.locality), "region": s(p.administrativeArea),
            "country": s(p.country), "postal": s(p.postalCode), "text": [p.name, p.locality, p.country].compactMap { $0 }.joined(separator: ", ")]
  }
}
