// Your devices nearby (packages/sync/nearbyHere.ts): Bonjour _utopia._tcp with the rotating tag in its TXT record, a TCP listener
// carrying JSON lines, and Bluetooth LE advertising the Utopia service UUID plus the tag as a second UUID (iOS can't advertise
// service data). Holds no keys and reads nothing: the tag and every line are opaque here. Shared by the iOS module
// (UtopiaNearbyModule.swift) and the Mac app (desktop/mac/bridge.swift, built in by scripts/mac.sh).
import CoreBluetooth
import Foundation
import Network

public final class Nearby: NSObject, CBCentralManagerDelegate, CBPeripheralManagerDelegate {
  public static let type = "_utopia._tcp"
  static let service = CBUUID(string: "6F1B2C3D-0A5E-4E7B-9C1D-7574F0A1B2C3")
  let q = DispatchQueue(label: "dev.utopia.nearby")
  /// Events out: peer { id, via: lan|ble, tag?, pair? }, lost { id }, conn { conn } (one came in), line { conn, line }, closed { conn }, addr { conn, addr } (the host:port a connection we opened reached), error { message }.
  public var emit: (String, [String: Any]) -> Void = { _, _ in }
  var listener: NWListener?, browser: NWBrowser?, central: CBCentralManager?, peripheral: CBPeripheralManager?
  var conns: [String: NWConnection] = [:], peers: [String: NWEndpoint] = [:]
  // Not compiled, not run (lane PAIR): connections that came in, and those of them not yet answered.
  var incomingIds: Set<String> = [], unanswered: Set<String> = []
  var name = "", tag: String?

  /// Announces this device (a tag, or `pair`: the name a new device shows while it waits to be paired) and looks for others.
  /// A fresh random service name each time, so nothing stays the same for long. `ble` adds Bluetooth LE (tags only).
  public func start(tag: String?, pair: String?, ble: Bool) throws {
    try q.sync {
      stopNow()
      name = "u" + UUID().uuidString.prefix(12).lowercased().replacingOccurrences(of: "-", with: "")
      self.tag = tag
      let l = try NWListener(using: .tcp)
      var txt = NWTXTRecord()
      if let tag { txt["t"] = tag }
      if let pair { txt["p"] = String(pair.prefix(60)) }
      l.service = NWListener.Service(name: name, type: Nearby.type, txtRecord: txt)
      l.newConnectionHandler = { [weak self] c in self?.adopt(c, incoming: true) }
      l.stateUpdateHandler = { [weak self] s in if case .failed(let e) = s { self?.emit("error", ["message": "\(e)"]) } }
      l.start(queue: q)
      listener = l
      let b = NWBrowser(for: .bonjourWithTXTRecord(type: Nearby.type, domain: nil), using: .tcp)
      b.browseResultsChangedHandler = { [weak self] _, changes in
        for c in changes {
          switch c {
          case .added(let r), .changed(_, let r, _): self?.found(r)
          case .removed(let r): if case .service(let n, _, _, _) = r.endpoint { self?.peers[n] = nil; self?.emit("lost", ["id": n]) }
          default: break
          }
        }
      }
      b.stateUpdateHandler = { [weak self] s in if case .failed(let e) = s { self?.emit("error", ["message": "\(e)"]) } }
      b.start(queue: q)
      browser = b
      if ble {
        central = CBCentralManager(delegate: self, queue: q)
        if tag != nil { peripheral = CBPeripheralManager(delegate: self, queue: q) }
      }
    }
  }
  public func stop() { q.sync { stopNow() } }
  func stopNow() {
    listener?.cancel(); browser?.cancel(); listener = nil; browser = nil
    central?.stopScan(); peripheral?.stopAdvertising(); central = nil; peripheral = nil
    conns.values.forEach { $0.cancel() }; conns = [:]; peers = [:]; incomingIds = []; unanswered = []
  }

  func found(_ r: NWBrowser.Result) {
    guard case .service(let n, _, _, _) = r.endpoint, n != name else { return }
    var e: [String: Any] = ["id": n, "via": "lan"]
    if case .bonjour(let txt) = r.metadata {
      if let t = txt["t"] { e["tag"] = t }
      if let p = txt["p"] { e["pair"] = p }
    }
    peers[n] = r.endpoint
    emit("peer", e)
  }

  /// Opens a connection to a peer found on the network; its lines come as events. Nil if that peer is gone.
  public func connect(_ id: String) -> String? { q.sync { peers[id].map { adopt(NWConnection(to: $0, using: .tcp), incoming: false) } } }
  /// Opens a connection to host:port (a paired device's remembered address: the page dials only those, and the same handshake proves who answers).
  public func dial(_ host: String, _ port: Int) -> String? {
    guard let p = UInt16(exactly: port).flatMap(NWEndpoint.Port.init(rawValue:)), port > 0 else { return nil }
    return q.sync { adopt(NWConnection(host: NWEndpoint.Host(host), port: p, using: .tcp), incoming: false) }
  }
  public func send(_ conn: String, _ line: String) { q.async { self.unanswered.remove(conn); self.conns[conn]?.send(content: Data((line + "\n").utf8), completion: .contentProcessed { _ in }) } }
  public func close(_ conn: String) { q.async { self.drop(conn) } }

  @discardableResult func adopt(_ c: NWConnection, incoming: Bool) -> String {
    let id = UUID().uuidString
    if incoming {
      if incomingIds.count >= 8 { c.cancel(); return id }
      incomingIds.insert(id); unanswered.insert(id)
    }
    conns[id] = c
    c.stateUpdateHandler = { [weak self] s in
      switch s {
      case .ready:
        if incoming { self?.emit("conn", ["conn": id]) }
        else if case .hostPort(let h, let p)? = c.currentPath?.remoteEndpoint {
          let host = "\(h)".split(separator: "%").first.map(String.init) ?? "\(h)"
          self?.emit("addr", ["conn": id, "addr": host.contains(":") ? "[\(host)]:\(p.rawValue)" : "\(host):\(p.rawValue)"])
        }
      case .failed, .cancelled: self?.drop(id)
      default: break
      }
    }
    read(c, id, Data())
    c.start(queue: q)
    return id
  }
  func read(_ c: NWConnection, _ id: String, _ held: Data) {
    c.receive(minimumIncompleteLength: 1, maximumLength: 1 << 16) { [weak self] data, _, done, error in
      guard let self else { return }
      var b = held
      var from = b.endIndex // what was held has no newline: only the new bytes are searched
      if let data { b.append(data) }
      while let i = b[from...].firstIndex(of: 10) {
        emit("line", ["conn": id, "line": String(decoding: b[b.startIndex..<i], as: UTF8.self)])
        b = Data(b[b.index(after: i)...])
        from = b.startIndex
      }
      if done || error != nil || b.count > (unanswered.contains(id) ? 1 << 16 : 64 << 20) { drop(id) } else { read(c, id, b) } // a library is a few MB at most
    }
  }
  func drop(_ id: String) {
    guard let c = conns.removeValue(forKey: id) else { return }
    incomingIds.remove(id); unanswered.remove(id)
    c.cancel()
    emit("closed", ["conn": id])
  }

  // Bluetooth LE: the tag only, so your devices know one of theirs is near even off Wi-Fi (the page then syncs through the relay).
  static func uuid(_ hex: String) -> CBUUID? {
    guard hex.count == 32 else { return nil }
    let s = Array(hex)
    return CBUUID(string: [0..<8, 8..<12, 12..<16, 16..<20, 20..<32].map { String(s[$0]) }.joined(separator: "-"))
  }
  /// The tag's first 6 bytes as an 8-letter name. A packet holds one 128-bit UUID: iOS moves the second (the whole tag) to an area only Apple devices read,
  /// so an Android phone finds the tag in the name instead, which fits. In the background iOS advertises neither.
  static func name(_ hex: String) -> String? {
    guard hex.count == 32 else { return nil }
    let s = Array(hex.prefix(12)), b = stride(from: 0, to: 12, by: 2).compactMap { UInt8(String(s[$0...($0 + 1)]), radix: 16) }
    return b.count == 6 ? Data(b).base64EncodedString() : nil
  }
  static func tag(named n: String) -> String? {
    guard n.count == 8, let d = Data(base64Encoded: n), d.count == 6 else { return nil }
    return d.map { String(format: "%02x", $0) }.joined()
  }
  public func centralManagerDidUpdateState(_ c: CBCentralManager) {
    if c.state == .poweredOn { c.scanForPeripherals(withServices: [Nearby.service], options: nil) }
  }
  public func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral, advertisementData a: [String: Any], rssi: NSNumber) {
    let ids = (a[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []) + (a[CBAdvertisementDataOverflowServiceUUIDsKey] as? [CBUUID] ?? [])
    let full = ids.first(where: { $0 != Nearby.service && $0.data.count == 16 })?.uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    guard let t = full ?? (a[CBAdvertisementDataLocalNameKey] as? String).flatMap(Nearby.tag(named:)) else { return }
    emit("peer", ["id": p.identifier.uuidString, "via": "ble", "tag": t])
  }
  public func peripheralManagerDidUpdateState(_ p: CBPeripheralManager) {
    guard p.state == .poweredOn, let hex = tag, let t = Nearby.uuid(hex), let n = Nearby.name(hex) else { return }
    p.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [Nearby.service, t], CBAdvertisementDataLocalNameKey: n])
  }
}
