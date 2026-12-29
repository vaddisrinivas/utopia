import AVFoundation
import ExpoModulesCore

/// The iPhone's own modes for Utopia's modes and workflows (packages/device/osModes.ts; docs/guide/modes.md). A Focus with Utopia's filter
/// (plugins/modes/UtopiaFocus.swift) leaves the mode it picked in the App Group, read here; Bluetooth is what audio plays through
/// (headphones, the car), the only connected devices iOS tells an app about. "change" fires on either while Utopia runs.
public class UtopiaModesModule: Module {
  static let group = (Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String).flatMap(UserDefaults.init(suiteName:)) ?? .standard
  private var observers: [NSObjectProtocol] = []

  public func definition() -> ModuleDefinition {
    Name("UtopiaModes")
    Events("change")
    OnStartObserving {
      let say: (Notification) -> Void = { [weak self] _ in self?.sendEvent("change", [:]) }
      self.observers = [
        NotificationCenter.default.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main, using: say),
        NotificationCenter.default.addObserver(forName: .init("UtopiaFocusChanged"), object: nil, queue: .main, using: say),
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main, using: say),
      ]
    }
    OnStopObserving { self.quiet() }
    OnDestroy { self.quiet() } // a reload stops no listening first

    AsyncFunction("state") { () -> [String: Any] in
      let d = Self.group, mode = d.string(forKey: "utopiaFocusMode") ?? ""
      let bt: [AVAudioSession.Port] = [.bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .carAudio]
      let names = AVAudioSession.sharedInstance().currentRoute.outputs.filter { bt.contains($0.portType) }.map(\.portName)
      return ["focus": mode.isEmpty ? "off" : "on", "mode": mode, "at": d.double(forKey: "utopiaFocusAt"), "bluetooth": names]
    }
    /// Erasing (packages/native/erase.ts): the modes' names and the one a Focus picked go; how many are still there.
    Function("wipe") { () -> Int in
      let keys = ["utopiaModes", "utopiaFocusMode", "utopiaFocusAt"]
      keys.forEach(Self.group.removeObject(forKey:))
      return keys.filter { Self.group.object(forKey: $0) != nil }.count
    }
    /// The modes a Focus filter can pick from (id, name, icon), as JSON.
    Function("setModes") { (json: String) in Self.group.set(json, forKey: "utopiaModes") }
  }

  private func quiet() { observers.forEach(NotificationCenter.default.removeObserver); observers = [] }
}
