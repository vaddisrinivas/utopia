// secretGet / secretSet / secretDel { name, value? } → the login Keychain, under this app's service. utopiaMac.call only: secrets.web.ts decides when to use it.
import Foundation
import Security

private func query(_ a: [String: Any], _ op: String) throws -> [String: Any] {
  [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: Bundle.main.bundleIdentifier ?? Brand.name, kSecAttrAccount as String: try need(a, "name", op) as String]
}

enum SecretGet: MacOp {
  static let name = "secretGet"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    var out: CFTypeRef?
    guard SecItemCopyMatching(try query(a, name).merging([kSecReturnData as String: true]) { $1 } as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
    return String(data: d, encoding: .utf8)
  }
}

enum SecretSet: MacOp {
  static let name = "secretSet"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let q = try query(a, name), v = Data((try need(a, "value", name) as String).utf8)
    SecItemDelete(q as CFDictionary)
    guard SecItemAdd(q.merging([kSecValueData as String: v]) { $1 } as CFDictionary, nil) == errSecSuccess else { throw Refused(why: "The Keychain didn't keep it") }
    return true
  }
}

enum SecretDel: MacOp {
  static let name = "secretDel"
  static let native = false
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? { SecItemDelete(try query(a, name) as CFDictionary) == errSecSuccess }
}
