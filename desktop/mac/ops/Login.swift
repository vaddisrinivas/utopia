// loginItem { on? } → whether Utopia opens when you log in (macOS 13+); with `on`, turns it on or off first. Not a phone op: utopiaMac.call("loginItem") only.
import Foundation
import ServiceManagement

enum LoginItem: MacOp {
  static let name = "loginItem"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    guard #available(macOS 13, *) else { throw Refused(why: "Opening at login needs macOS 13") }
    if let on = a["on"] as? Bool { if on { try SMAppService.mainApp.register() } else { try await SMAppService.mainApp.unregister() } }
    return SMAppService.mainApp.status == .enabled
  }
}
