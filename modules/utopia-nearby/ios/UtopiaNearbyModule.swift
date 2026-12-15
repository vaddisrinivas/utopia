import ExpoModulesCore

/// Nearby.swift to JS (packages/sync/nearbyHere.ts): every event comes as "nearby" with its kind.
public class UtopiaNearbyModule: Module {
  let core = Nearby()
  public func definition() -> ModuleDefinition {
    Name("UtopiaNearby")
    Events("nearby")
    OnCreate { self.core.emit = { [weak self] kind, body in self?.sendEvent("nearby", body.merging(["kind": kind]) { a, _ in a }) } }
    OnDestroy { self.core.stop() }
    Function("start") { (tag: String?, pair: String?, ble: Bool) in try self.core.start(tag: tag, pair: pair, ble: ble) }
    Function("stop") { self.core.stop() }
    Function("connect") { (id: String) -> String? in self.core.connect(id) }
    Function("dial") { (host: String, port: Int) -> String? in self.core.dial(host, port) }
    Function("send") { (conn: String, line: String) in self.core.send(conn, line) }
    Function("close") { (conn: String) in self.core.close(conn) }
  }
}
