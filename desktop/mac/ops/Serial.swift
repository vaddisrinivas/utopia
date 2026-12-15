// USB / serial ports (termios on /dev/cu.*). serialOpen { baud? } asks which port in a small chooser, then opens it; serialWrite { data (base64) }; serialRead → what arrived
// since the last read (base64); serialClose. One port at a time; the page (packages/native/serial.ts) gives each app its own turn.
import AppKit
import Darwin
import Foundation

final class Port: @unchecked Sendable {
  let fd: Int32, source: DispatchSourceRead, lock = NSLock()
  var buffer = Data()
  init(path: String, baud: Int) throws {
    let fd = open(path, O_RDWR | O_NOCTTY | O_NONBLOCK)
    guard fd >= 0 else { throw Refused(why: "Couldn't open \(path): \(String(cString: strerror(errno)))") }
    var t = termios()
    tcgetattr(fd, &t)
    cfmakeraw(&t)
    cfsetspeed(&t, speed_t(baud))
    t.c_cflag |= tcflag_t(CLOCAL | CREAD)
    tcsetattr(fd, TCSANOW, &t)
    self.fd = fd
    source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .global(qos: .utility))
    source.setEventHandler { [unowned self] in
      var chunk = [UInt8](repeating: 0, count: 4096)
      let n = read(fd, &chunk, chunk.count)
      if n > 0 { lock.lock(); buffer.append(contentsOf: chunk[0..<n]); lock.unlock() }
    }
    source.setCancelHandler { close(fd) }
    source.resume()
  }
  func take() -> Data { lock.lock(); defer { lock.unlock() }; let d = buffer; buffer = Data(); return d }
  func send(_ d: Data) throws {
    var left = d[...]
    while !left.isEmpty {
      let n = left.withUnsafeBytes { write(fd, $0.baseAddress, left.count) }
      if n < 0 && errno == EAGAIN { usleep(2000); continue }
      guard n > 0 else { throw Refused(why: "Couldn't write to the port") }
      left = left.dropFirst(n)
    }
  }
  func shut() { source.cancel() }
}

enum SerialOpen: MacOp {
  static let name = "serialOpen"
  static let native = false
  nonisolated(unsafe) static var port: Port?
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let found = ((try? FileManager.default.contentsOfDirectory(atPath: "/dev")) ?? []).filter { $0.hasPrefix("cu.") && !$0.contains("Bluetooth-Incoming") && !$0.contains("debug-console") }.sorted()
    guard !found.isEmpty else { throw Refused(why: "No serial devices found. Plug one in, then try again") }
    let menu = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 320, height: 26), pullsDown: false), alert = NSAlert()
    menu.addItems(withTitles: found)
    alert.messageText = "Choose a serial port"
    alert.addButton(withTitle: "Open")
    alert.addButton(withTitle: "Cancel")
    alert.accessoryView = menu
    guard alert.runModal() == .alertFirstButtonReturn, let pick = menu.titleOfSelectedItem else { throw Refused(why: "No port was chosen") }
    port?.shut()
    let baud = Int((a["baud"] as? Double) ?? 9600)
    port = try Port(path: "/dev/" + pick, baud: baud)
    return ["baud": baud]
  }
}

private func opened() throws -> Port { guard let p = SerialOpen.port else { throw Refused(why: "No port open: use serialOpen first") }; return p }

enum SerialWrite: MacOp {
  static let name = "serialWrite"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    guard let b64 = a["data"] as? String, let d = Data(base64Encoded: b64) else { throw Refused(why: "serialWrite needs data") }
    try opened().send(d)
    return true
  }
}

enum SerialRead: MacOp {
  static let name = "serialRead"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? { try opened().take().base64EncodedString() }
}

enum SerialClose: MacOp {
  static let name = "serialClose"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    guard let p = SerialOpen.port else { return false }
    p.shut()
    SerialOpen.port = nil
    return true
  }
}
