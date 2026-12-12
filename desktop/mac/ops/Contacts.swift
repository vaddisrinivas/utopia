// pickContact → { name, phone, email } from the system contact popover; nothing if dismissed.
import AppKit
import Contacts
import ContactsUI
import Foundation

final class Picked: NSObject, CNContactPickerDelegate {
  let picker = CNContactPicker()
  var done: ((CNContact?) -> Void)?
  func contactPicker(_ p: CNContactPicker, didSelect c: CNContact) { let d = done; done = nil; d?(c) }
  func contactPickerDidClose(_ p: CNContactPicker) { let d = done; done = nil; d?(nil) }
}

enum PickContact: MacOp {
  static let name = "pickContact"
  nonisolated(unsafe) static var ui: Picked?
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    guard let web = ctx.web else { throw Refused(why: "No window to pick from") }
    let ui = Picked(); Self.ui = ui
    let c: CNContact? = await withCheckedContinuation { (k: CheckedContinuation<CNContact?, Never>) in
      ui.done = { k.resume(returning: $0) }
      ui.picker.delegate = ui
      ui.picker.showRelative(to: NSRect(x: web.bounds.midX, y: web.bounds.midY, width: 1, height: 1), of: web, preferredEdge: .minY)
    }
    guard let c else { return nil }
    return ["name": CNContactFormatter.string(from: c, style: .fullName) ?? "", "phone": c.phoneNumbers.first?.value.stringValue ?? "", "email": c.emailAddresses.first.map { $0.value as String } ?? ""]
  }
}
