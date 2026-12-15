// unlock { reason } → true when Touch ID (or the login password) passed. The app lock and the unlock op use it (packages/device/applock.ts).
import Foundation
import LocalAuthentication

enum Unlock: MacOp {
  static let name = "unlock"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let c = LAContext()
    var e: NSError?
    guard c.canEvaluatePolicy(.deviceOwnerAuthentication, error: &e) else { throw Refused(why: "Touch ID or a login password isn't set up on this Mac") }
    return (try? await c.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: a["reason"] as? String ?? "Unlock")) ?? false
  }
}
