// ble { do: state|scan|stop|connect|read|write|watch|close, … }: Bluetooth LE for packages/native/ble.ts (CoreBluetooth). Ids are the peripheral's UUID;
// service and characteristic ids are full lowercase 128-bit UUIDs; data is base64. Scan results and notifications reach the page as `utopia-mac` events
// { op: "ble", do: "found" | "value" | "lost", … }. Only devices this app connected to can be read or written.
import CoreBluetooth
import Foundation

private let base = "-0000-1000-8000-00805f9b34fb"
/// CoreBluetooth's id → the full lowercase form the page uses; and back.
private func full(_ u: CBUUID) -> String {
  let s = u.uuidString.lowercased()
  return s.count == 4 ? "0000\(s)\(base)" : s.count == 8 ? "\(s)\(base)" : s
}
/// CBUUID(string:) ends the app on anything else ("heart_rate").
func isUUID(_ s: String) -> Bool { s.range(of: "^([0-9a-fA-F]{4}|[0-9a-fA-F]{8})$", options: .regularExpression) != nil || UUID(uuidString: s) != nil }
private func cb(_ s: String) -> CBUUID { s.hasPrefix("0000") && s.hasSuffix(base) ? CBUUID(string: String(s.dropFirst(4).prefix(4))) : CBUUID(string: s) }

@MainActor
final class Radio: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
  static let shared = Radio()
  lazy var central = CBCentralManager(delegate: self, queue: .main)
  var emit: ((String, [String: Any]) -> Void)?, scanning = false
  var seen: [UUID: CBPeripheral] = [:], linked: [UUID: CBPeripheral] = [:]
  var connecting: [UUID: CheckedContinuation<Void, Error>] = [:], pendingServices: [UUID: Int] = [:]
  // waiting calls, in order, per characteristic (keys start with the peripheral's id)
  var reads: [String: [CheckedContinuation<Data, Error>]] = [:], writes: [String: [CheckedContinuation<Void, Error>]] = [:]

  /** Everything waiting on this peripheral fails, and the page hears it is gone. */
  func gone(_ id: UUID, _ why: Error) {
    linked[id] = nil
    pendingServices[id] = nil
    connecting.removeValue(forKey: id)?.resume(throwing: why)
    for key in reads.keys.filter({ $0.hasPrefix("\(id)") }) { reads.removeValue(forKey: key)?.forEach { $0.resume(throwing: why) } }
    for key in writes.keys.filter({ $0.hasPrefix("\(id)") }) { writes.removeValue(forKey: key)?.forEach { $0.resume(throwing: why) } }
    emit?("ble", ["do": "lost", "id": id.uuidString])
  }
  /// Ends the scan and every link. Touches `central` only when something runs: making one asks for Bluetooth.
  func letGo() {
    emit = nil
    if scanning { central.stopScan(); scanning = false }
    for id in Set(linked.keys).union(connecting.keys) {
      if let p = linked[id] ?? seen[id] { central.cancelPeripheralConnection(p) }
      gone(id, Refused(why: "The page that asked is gone"))
    }
  }
  private func next<T>(_ waiting: inout [String: [T]], _ key: String) -> T? {
    guard var list = waiting[key], !list.isEmpty else { return nil }
    let first = list.removeFirst()
    waiting[key] = list.isEmpty ? nil : list
    return first
  }

  func state() async -> String {
    for _ in 0..<30 where central.state == .unknown { try? await Task.sleep(nanoseconds: 100_000_000) }
    switch central.state {
    case .poweredOn: return "PoweredOn"
    case .unauthorized: return "Unauthorized"
    case .poweredOff: return "PoweredOff"
    default: return "Unsupported"
    }
  }
  func peripheral(_ a: [String: Any]) throws -> CBPeripheral {
    guard let id = (a["id"] as? String).flatMap(UUID.init), let p = linked[id] else { throw Refused(why: "Not connected: use bleConnect first") }
    return p
  }
  func characteristic(_ a: [String: Any]) throws -> (CBPeripheral, CBCharacteristic, String) {
    let p = try peripheral(a), s = a["s"] as? String ?? "", c = a["c"] as? String ?? ""
    guard let ch = p.services?.first(where: { full($0.uuid) == s })?.characteristics?.first(where: { full($0.uuid) == c }) else { throw Refused(why: "That service or characteristic isn't on this device") }
    return (p, ch, "\(p.identifier)\(s)\(c)")
  }

  // CBCentralManagerDelegate
  nonisolated func centralManagerDidUpdateState(_ c: CBCentralManager) {
    MainActor.assumeIsolated {
      if c.state != .poweredOff { return }
      for id in Set(linked.keys).union(connecting.keys) { gone(id, Refused(why: "Turn Bluetooth on, then try again")) }
    }
  }
  nonisolated func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral, advertisementData: [String: Any], rssi: NSNumber) {
    MainActor.assumeIsolated {
      seen[p.identifier] = p
      emit?("ble", ["do": "found", "id": p.identifier.uuidString, "name": p.name ?? NSNull(), "rssi": rssi.intValue])
    }
  }
  nonisolated func centralManager(_ c: CBCentralManager, didConnect p: CBPeripheral) {
    MainActor.assumeIsolated { p.delegate = self; p.discoverServices(nil) }
  }
  nonisolated func centralManager(_ c: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) {
    MainActor.assumeIsolated { connecting.removeValue(forKey: p.identifier)?.resume(throwing: error ?? Refused(why: "Couldn't connect")) }
  }
  nonisolated func centralManager(_ c: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) {
    MainActor.assumeIsolated { gone(p.identifier, error ?? Refused(why: "Not connected: use bleConnect first")) }
  }
  // CBPeripheralDelegate
  nonisolated func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
    MainActor.assumeIsolated {
      let list = p.services ?? []
      if error != nil || list.isEmpty { return ready(p, error) }
      pendingServices[p.identifier] = list.count
      for s in list { p.discoverCharacteristics(nil, for: s) }
    }
  }
  nonisolated func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor s: CBService, error: Error?) {
    MainActor.assumeIsolated {
      let left = (pendingServices[p.identifier] ?? 1) - 1
      pendingServices[p.identifier] = left
      if left <= 0 { ready(p, error) }
    }
  }
  func ready(_ p: CBPeripheral, _ e: Error?) {
    pendingServices[p.identifier] = nil
    if e == nil { linked[p.identifier] = p }
    guard let k = connecting.removeValue(forKey: p.identifier) else { return }
    if let e { k.resume(throwing: e) } else { k.resume() }
  }
  nonisolated func peripheral(_ p: CBPeripheral, didUpdateValueFor c: CBCharacteristic, error: Error?) {
    MainActor.assumeIsolated {
      let key = "\(p.identifier)\(full(c.service?.uuid ?? c.uuid))\(full(c.uuid))", data = c.value ?? Data()
      if let k = next(&reads, key) { if let error { k.resume(throwing: error) } else { k.resume(returning: data) }; return }
      emit?("ble", ["do": "value", "id": p.identifier.uuidString, "s": full(c.service?.uuid ?? c.uuid), "c": full(c.uuid), "data": data.base64EncodedString()])
    }
  }
  nonisolated func peripheral(_ p: CBPeripheral, didWriteValueFor c: CBCharacteristic, error: Error?) {
    MainActor.assumeIsolated {
      guard let k = next(&writes, "\(p.identifier)\(full(c.service?.uuid ?? c.uuid))\(full(c.uuid))") else { return }
      if let error { k.resume(throwing: error) } else { k.resume() }
    }
  }
}

enum Ble: MacOp {
  static let name = "ble"
  static let native = false // ble.ts drives it, in the shape of its phone library
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let r = Radio.shared
    r.emit = { ctx.emit($0, $1) }
    switch a["do"] as? String {
    case "state": return await r.state()
    case "scan":
      let services = a["services"] as? [String]
      if let odd = services?.first(where: { !isUUID($0) }) { throw Refused(why: "\(odd) isn't a Bluetooth service id: use 4 hex digits, like 180d, or the full id") }
      guard await r.state() == "PoweredOn" else { throw Refused(why: "Turn Bluetooth on, then try again") }
      r.scanning = true
      r.central.scanForPeripherals(withServices: services?.map(cb), options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
      return nil
    case "stop": r.scanning = false; r.central.stopScan(); return nil
    case "connect":
      guard let id = (a["id"] as? String).flatMap(UUID.init), let p = r.seen[id] ?? r.central.retrievePeripherals(withIdentifiers: [id]).first else { throw Refused(why: "Scan first: bleScan finds the device") }
      let late = Task { @MainActor in
        try await Task.sleep(nanoseconds: 15_000_000_000)
        r.central.cancelPeripheralConnection(p)
        r.gone(id, Refused(why: "The device didn't answer"))
      }
      defer { late.cancel() }
      try await withCheckedThrowingContinuation { (k: CheckedContinuation<Void, Error>) in
        r.connecting.removeValue(forKey: id)?.resume(throwing: Refused(why: "Connecting again"))
        r.connecting[id] = k
        r.seen[id] = p
        r.central.connect(p)
      }
      return ["id": id.uuidString, "name": p.name ?? ""]
    case "read":
      let (p, c, key) = try r.characteristic(a)
      return try await withCheckedThrowingContinuation { (k: CheckedContinuation<Data, Error>) in r.reads[key, default: []].append(k); p.readValue(for: c) }.base64EncodedString()
    case "write":
      let (p, c, key) = try r.characteristic(a)
      guard let d = (a["data"] as? String).flatMap({ Data(base64Encoded: $0) }) else { throw Refused(why: "ble write needs data") }
      if a["reply"] as? Bool == false { p.writeValue(d, for: c, type: .withoutResponse); return true }
      try await withCheckedThrowingContinuation { (k: CheckedContinuation<Void, Error>) in r.writes[key, default: []].append(k); p.writeValue(d, for: c, type: .withResponse) }
      return true
    case "watch":
      let (p, c, _) = try r.characteristic(a)
      p.setNotifyValue(a["on"] as? Bool ?? true, for: c)
      return true
    case "close":
      if let id = (a["id"] as? String).flatMap(UUID.init), let p = r.linked[id] ?? r.seen[id] {
        r.central.cancelPeripheralConnection(p)
        if r.connecting[id] != nil { r.gone(id, Refused(why: "Not connected: the connection was given up")) }
      }
      return true
    default: throw Refused(why: "ble: unknown do")
    }
  }
}
