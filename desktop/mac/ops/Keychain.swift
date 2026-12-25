// secretGet / secretSet / secretDel { name, value? } → the login Keychain, under this app's service. utopiaMac.call only: secrets.web.ts decides when to use it.
import Foundation
import Security

/// The four Security calls; check.swift puts a fake here, so no check touches a real Keychain.
struct KeychainCalls {
  var copy = SecItemCopyMatching, update = SecItemUpdate, add = SecItemAdd, delete = SecItemDelete
  nonisolated(unsafe) static var live = KeychainCalls()
}

private func query(_ a: [String: Any], _ op: String) throws -> [String: Any] {
  [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: Bundle.main.bundleIdentifier ?? Brand.name, kSecAttrAccount as String: try need(a, "name", op) as String]
}

enum SecretGet: MacOp {
  static let name = "secretGet"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    var out: CFTypeRef?
    let status = KeychainCalls.live.copy(try query(a, name).merging([kSecReturnData as String: true]) { $1 } as CFDictionary, &out)
    if status == errSecItemNotFound { return nil } // only this means "none": a locked or refused Keychain is an error, never an empty key
    guard status == errSecSuccess, let d = out as? Data else { throw Refused(why: "The Keychain didn't open it") }
    return String(data: d, encoding: .utf8)
  }
}

enum SecretSet: MacOp {
  static let name = "secretSet"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let q = try query(a, name), v = Data((try need(a, "value", name) as String).utf8)
    // update in place, never delete first: a stop between the two would leave no key at all
    var status = KeychainCalls.live.update(q as CFDictionary, [kSecValueData as String: v] as CFDictionary)
    if status == errSecItemNotFound { status = KeychainCalls.live.add(q.merging([kSecValueData as String: v]) { $1 } as CFDictionary, nil) }
    guard status == errSecSuccess else { throw Refused(why: "The Keychain didn't keep it") }
    return true
  }
}

enum SecretDel: MacOp {
  static let name = "secretDel"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let status = KeychainCalls.live.delete(try query(a, name) as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { throw Refused(why: "The Keychain didn't remove it") }
    return status == errSecSuccess
  }
}
