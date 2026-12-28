// USB / serial ports (termios on /dev/cu.*). serialOpen { baud? } asks which port in a small chooser, then opens it; serialWrite { data (base64) }; serialRead → what arrived
// since the last read (base64); serialClose. One port at a time; the page (packages/native/serial.ts) gives each app its own turn.
import AppKit
import Darwin
import Foundation

final class Port: @unchecked Sendable {
  let fd: Int32, source: DispatchSourceRead, lock = NSLock(), writing = NSLock()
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
    source.setEventHandler { [unowned self, unowned source] in
      var chunk = [UInt8](repeating: 0, count: 4096)
      let n = read(fd, &chunk, chunk.count)
      if n > 0 { lock.lock(); buffer.append(contentsOf: chunk[0..<n]); lock.unlock() }
      else if n == 0 || (errno != EAGAIN && errno != EINTR) { source.cancel() } // unplugged: it stays readable for ever, so stop listening
    }
    source.setCancelHandler { [self] in writing.lock(); defer { writing.unlock() }; close(fd) } // not under a write: the number may be another file's next
    source.resume()
  }
  func take() -> Data { lock.lock(); defer { lock.unlock() }; let d = buffer; buffer = Data(); return d }
  /// Gives up after 5 s in which the device takes nothing.
  func send(_ d: Data) throws {
    writing.lock(); defer { writing.unlock() }
    var left = d[...], deadline = Date().addingTimeInterval(5)
    while !left.isEmpty {
      if source.isCancelled { throw Refused(why: "Couldn't write to the port") }
      let n = left.withUnsafeBytes { write(fd, $0.baseAddress, left.count) }
      if n < 0 && errno == EAGAIN && !source.isCancelled && Date() < deadline { usleep(2000); continue }
      guard n > 0 else { throw Refused(why: "Couldn't write to the port") }
      left = left.dropFirst(n)
      deadline = Date().addingTimeInterval(5)
    }
  }
  func shut() { source.cancel() }
}

enum SerialOpen: MacOp {
  static let name = "serialOpen"
  static let native = false
  nonisolated(unsafe) static var port: Port?
  static func letGo() { port?.shut(); port = nil }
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
    let baud = max(0, Int(num(a["baud"], 9600)))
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
    let p = try opened()
    try await Task.detached { try p.send(d) }.value // a slow device must not freeze the window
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
    defer { SerialOpen.letGo() }
    return SerialOpen.port != nil
  }
}
