// One handler per Mac feature. To add one: a new file in this folder with `enum Foo: MacOp { … }`; scripts/mac.sh lists every such enum
// (Registry.swift, generated), so main.swift and bridge.swift never change. The page calls it as utopiaMac.call(name, args).
import Foundation
import WebKit

/// What a handler may reach: the app's web view (for sheets and popovers) and a way to tell the page something later (an event).
@MainActor
final class Ctx {
  weak var web: WKWebView?
  /// Dispatches `utopia-mac` on the page with detail { op, …body }.
  func emit(_ op: String, _ body: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: body.merging(["op": op]) { a, _ in a }), let json = String(data: data, encoding: .utf8) else { return }
    web?.evaluateJavaScript("dispatchEvent(new CustomEvent('utopia-mac', { detail: \(json) }))", completionHandler: nil)
  }
}

protocol MacOp {
  /// The op's name on the bridge.
  static var name: String { get }
  /// True: the page's `{"native": name}` call goes here on the Mac (packages/native/device.ts) and the reply has the phone's shape.
  /// False: only utopiaMac.call(name) reaches it.
  static var native: Bool { get }
  /// Gets the message's args; returns a value for the page, or throws (Refused's text, or the error's) to reject it.
  @MainActor static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any?
}
extension MacOp { static var native: Bool { true } }

/// A number from the page within what Int and Date take: Int() ends the app on infinity or 1e300.
func num(_ v: Any?, _ none: Double) -> Double {
  guard let x = v as? Double, !x.isNaN else { return none }
  return min(1e15, max(-1e15, x))
}

/// A required argument, or a Refused naming it.
func need<T>(_ a: [String: Any], _ k: String, _ op: String) throws -> T {
  guard let v = a[k] as? T else { throw Refused(why: "\(op) needs \(k)") }
  return v
}
