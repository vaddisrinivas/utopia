// The small ones: speak, clipboard, paste, haptic, badge, settings, device, awake, battery, share.
import AppKit
import AVFoundation
import Foundation
import IOKit.ps
import IOKit.pwr_mgt

enum Speak: MacOp {
  static let name = "speak"
  static let voice = AVSpeechSynthesizer()
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    voice.speak(AVSpeechUtterance(string: try need(a, "text", name)))
    return nil
  }
}

enum Clipboard: MacOp {
  static let name = "clipboard"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(try need(a, "text", name), forType: .string)
    return nil
  }
}

enum Paste: MacOp {
  static let name = "paste"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? { NSPasteboard.general.string(forType: .string) ?? "" }
}

enum Haptic: MacOp {
  static let name = "haptic"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    NSHapticFeedbackManager.defaultPerformer.perform(.alignment, performanceTime: .now) // a trackpad only; nothing elsewhere
    return nil
  }
}

enum Badge: MacOp {
  static let name = "badge"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let n = max(0, Int(num(a["count"], 0).rounded()))
    NSApp.dockTile.badgeLabel = n > 0 ? String(n) : nil
    return n
  }
}

enum Settings: MacOp {
  static let name = "settings"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:")!)
    return nil
  }
}

enum Device: MacOp {
  static let name = "device"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    var n = 0
    sysctlbyname("hw.model", nil, &n, nil, 0)
    var buf = [CChar](repeating: 0, count: max(n, 1))
    sysctlbyname("hw.model", &buf, &n, nil, 0)
    return ["model": String(cString: buf), "brand": "Apple", "os": "macos", "version": ProcessInfo.processInfo.operatingSystemVersionString, "kind": "desktop"]
  }
}

/// Keeps the display awake (on: false lets go).
enum Awake: MacOp {
  static let name = "awake"
  nonisolated(unsafe) static var hold: IOPMAssertionID = 0
  static func letGo() { if hold != 0 { IOPMAssertionRelease(hold); hold = 0 } }
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    letGo()
    if a["on"] as? Bool == false { return false }
    return IOPMAssertionCreateWithName(kIOPMAssertionTypeNoDisplaySleep as CFString, IOPMAssertionLevel(kIOPMAssertionLevelOn), "Utopia keeps the screen on" as CFString, &hold) == kIOReturnSuccess
  }
}

/// Battery percent; a desktop Mac with none says so.
enum Battery: MacOp {
  static let name = "battery"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    let info = IOPSCopyPowerSourcesInfo().takeRetainedValue()
    for s in IOPSCopyPowerSourcesList(info).takeRetainedValue() as [CFTypeRef] {
      if let d = IOPSGetPowerSourceDescription(info, s)?.takeUnretainedValue() as? [String: Any], let c = d[kIOPSCurrentCapacityKey] as? Int, let m = d[kIOPSMaxCapacityKey] as? Int, m > 0 {
        return Int((Double(c) / Double(m) * 100).rounded())
      }
    }
    throw Refused(why: "Battery level isn't available here")
  }
}

/// The system share menu, from the middle of the window.
enum Share: MacOp {
  static let name = "share"
  static func run(_ a: [String: Any], _ ctx: Ctx) async throws -> Any? {
    guard let web = ctx.web else { throw Refused(why: "Nothing to share from") }
    let b = web.bounds
    NSSharingServicePicker(items: [try need(a, "text", name) as String]).show(relativeTo: NSRect(x: b.midX, y: b.midY, width: 1, height: 1), of: web, preferredEdge: .minY)
    return nil
  }
}
