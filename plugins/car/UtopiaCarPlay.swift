// CarPlay (ADR 0035; docs/guide/cars.md). Copied into the app target by plugins/car.js. Apple allows set kinds of app and no games: this is the audio
// kind (every audio link any app's lists hold, played through CarPlay's own Now Playing screen) or the communication kind (Utopia's notifications, read
// aloud when tapped), whichever Info.plist's UtopiaCarPlay names (UTOPIA_CARPLAY at prebuild). Each needs its own Apple entitlement. The lists are the
// glance (src/utopia/glance.ts) the shell writes beside voice.json; Utopia must have run once for them to have anything.
import AVFoundation
import CarPlay
import MediaPlayer
import UIKit

@objc(CarSceneDelegate)
class CarSceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
  private var ui: CPInterfaceController?
  private var player: AVPlayer?
  private let speech = AVSpeechSynthesizer()
  private var kind: String { Bundle.main.object(forInfoDictionaryKey: "UtopiaCarPlay") as? String ?? "audio" }

  func templateApplicationScene(_ scene: CPTemplateApplicationScene, didConnect controller: CPInterfaceController) {
    ui = controller
    controller.setRootTemplate(root(), animated: false, completion: nil)
  }

  func templateApplicationScene(_ scene: CPTemplateApplicationScene, didDisconnectInterfaceController controller: CPInterfaceController) {
    player?.pause()
    ui = nil
  }

  /// The glance, from the App Group when there is one (expo-widgets names it in Info.plist), else the app's own Application Support: as voice.json is written.
  private func glance() -> [String: Any] {
    let group = (Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String).flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
    let dir = group ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    return (try? Data(contentsOf: dir.appendingPathComponent("glance.json"))).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
  }

  private func root() -> CPTemplate {
    let g = glance()
    let rows: [CPListItem]
    if kind == "communication" {
      rows = (g["messages"] as? [[String: Any]] ?? []).map { m in
        let item = CPListItem(text: m["title"] as? String ?? "", detailText: m["text"] as? String ?? "")
        item.handler = { [weak self] _, done in self?.say("\(m["from"] as? String ?? "Utopia"): \(m["text"] as? String ?? "")"); done() }
        return item
      }
    } else {
      rows = (g["media"] as? [[String: Any]] ?? []).map { m in
        let item = CPListItem(text: m["title"] as? String ?? "", detailText: m["app"] as? String ?? "")
        item.handler = { [weak self] _, done in self?.play(m["url"] as? String ?? "", m["title"] as? String ?? ""); done() }
        return item
      }
    }
    let empty = [CPListItem(text: kind == "communication" ? "No new messages" : "Nothing with audio yet", detailText: "Open Utopia on your phone once")]
    return CPListTemplate(title: kind == "communication" ? "Messages" : "Audio", sections: [CPListSection(items: rows.isEmpty ? empty : rows)])
  }

  private func say(_ text: String) {
    try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
    speech.speak(AVSpeechUtterance(string: text))
  }

  private func play(_ url: String, _ title: String) {
    guard let u = URL(string: url) else { return }
    try? AVAudioSession.sharedInstance().setCategory(.playback)
    try? AVAudioSession.sharedInstance().setActive(true)
    player = AVPlayer(url: u)
    player?.play()
    MPNowPlayingInfoCenter.default().nowPlayingInfo = [MPMediaItemPropertyTitle: title]
    let c = MPRemoteCommandCenter.shared()
    c.playCommand.addTarget { [weak self] _ in self?.player?.play(); return .success }
    c.pauseCommand.addTarget { [weak self] _ in self?.player?.pause(); return .success }
    ui?.pushTemplate(CPNowPlayingTemplate.shared, animated: true, completion: nil)
  }
}
