// CarPlay (ADR 0035; docs/guide/cars.md). Copied into the app target by plugins/car.js. Apple allows set kinds of app and no games: this is the audio
// kind (every audio link any app's lists hold, played through CarPlay's own Now Playing screen) or the communication kind (Utopia's notifications, read
// aloud when tapped), whichever Info.plist's UtopiaCarPlay names (UTOPIA_CARPLAY at prebuild). Each needs its own Apple entitlement. Either kind also gets
// every app from its own glance view (packages/device/glance.ts; UTOPIA.md Phase 4 "Template"): a tab bar of that list, Today (tap to check off) and Apps, a
// grid of them; one app is a list (its numbers and what is open, up to three actions). Lists are cut to what CarPlay allows, and nothing
// here takes text. An action runs as the caller "car" (the shell, src/shell/voice.ts); one that needs a yes waits for the phone and says so. The lists are the
// glance the shell writes beside voice.json; Utopia must have run once for them to have anything.
import AVFoundation
import CarPlay
import MediaPlayer
import UIKit

@objc(CarSceneDelegate)
class CarSceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
  private var ui: CPInterfaceController?
  private var player: AVPlayer?
  private var switched: NSObjectProtocol?, wrote: NSObjectProtocol?
  private var first: CPListTemplate?, today: CPListTemplate?
  private var on: Bool { UserDefaults.standard.bool(forKey: "utopia.cars") } // Settings > Modes > "Use in cars"
  private let speech = AVSpeechSynthesizer()
  private var kind: String { Bundle.main.object(forInfoDictionaryKey: "UtopiaCarPlay") as? String ?? "audio" }
  /// The glance nodes as the component kit names them: text, stat, ring, list and button are drawn here (the first-class matrix reads this).
  static let component = ["text": "Text", "stat": "Stat", "ring": "Ring", "list": "List", "button": "Button"]

  func templateApplicationScene(_ scene: CPTemplateApplicationScene, didConnect controller: CPInterfaceController) {
    ui = controller
    controller.setRootTemplate(root(), animated: false, completion: nil)
    switched = NotificationCenter.default.addObserver(forName: .init("UtopiaCarsChanged"), object: nil, queue: .main) { [weak self] _ in
      guard let self else { return }
      if !self.on { self.player?.pause(); self.player = nil; self.speech.stopSpeaking(at: .immediate) }
      self.ui?.setRootTemplate(self.root(), animated: false, completion: nil)
    }
    // the shell wrote a new glance (an item was checked off, a message came): the lists show it where they are
    wrote = NotificationCenter.default.addObserver(forName: .init("UtopiaGlanceChanged"), object: nil, queue: .main) { [weak self] _ in
      guard let self, self.on else { return }
      let g = self.glance()
      self.first?.updateSections(self.firstList(g).sections)
      self.today?.updateSections(self.todayList(g).sections)
    }
  }

  func templateApplicationScene(_ scene: CPTemplateApplicationScene, didDisconnectInterfaceController controller: CPInterfaceController) {
    player?.pause()
    for o in [switched, wrote] { if let o { NotificationCenter.default.removeObserver(o) } }
    ui = nil
  }

  /// The glance, from the App Group when there is one (expo-widgets names it in Info.plist), else the app's own Application Support: as voice.json is written.
  private func glance() -> [String: Any] {
    let group = (Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String).flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
    let dir = group ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    return (try? Data(contentsOf: dir.appendingPathComponent("glance.json"))).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
  }

  /// A word in the person's language (the shell puts them in the glance), else English.
  private func word(_ g: [String: Any], _ key: String, _ fallback: String) -> String {
    ((g["words"] as? [String: Any])?[key] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? fallback
  }

  /// What CarPlay allows on one list right now (it is lower in some cars); a fixed few where the system does not say.
  private var listMax: Int { max(1, CPListTemplate.maximumItemCount) }

  private func root() -> CPTemplate {
    // Off: the car sees nothing of Utopia, not the glance's words either.
    guard on else { return CPListTemplate(title: "Utopia", sections: []) }
    let g = glance()
    let first = firstList(g)
    first.tabImage = UIImage(systemName: kind == "communication" ? "message" : "music.note") ?? UIImage()
    let today = todayList(g), apps = appsGrid(g)
    self.first = first; self.today = today
    return CPTabBarTemplate(templates: [first, today, apps])
  }

  private func firstList(_ g: [String: Any]) -> CPListTemplate { kind == "communication" ? messages(g) : audio(g) }

  private func empty(_ g: [String: Any], _ text: String) -> [CPListItem] {
    [CPListItem(text: text, detailText: g["at"] == nil ? word(g, "empty", "Open Utopia on your phone once") : nil)]
  }

  private func messages(_ g: [String: Any]) -> CPListTemplate {
    let rows = (g["messages"] as? [[String: Any]] ?? []).prefix(listMax).map { m -> CPListItem in
      let item = CPListItem(text: m["title"] as? String ?? "", detailText: m["text"] as? String ?? "")
      item.handler = { [weak self] _, done in self?.say("\(m["from"] as? String ?? "Utopia"): \(m["text"] as? String ?? "")"); done() }
      return item
    }
    return CPListTemplate(title: "Messages", sections: [CPListSection(items: rows.isEmpty ? empty(g, "No new messages") : Array(rows))])
  }

  private func audio(_ g: [String: Any]) -> CPListTemplate {
    let rows = (g["media"] as? [[String: Any]] ?? []).prefix(listMax).map { m -> CPListItem in
      let item = CPListItem(text: m["title"] as? String ?? "", detailText: m["app"] as? String ?? "")
      item.handler = { [weak self] _, done in self?.play(m["url"] as? String ?? "", m["title"] as? String ?? ""); done() }
      return item
    }
    return CPListTemplate(title: "Audio", sections: [CPListSection(items: rows.isEmpty ? empty(g, "Nothing with audio yet") : Array(rows))])
  }

  /// Today's open items; a tap checks one off, as the caller "car".
  private func todayList(_ g: [String: Any]) -> CPListTemplate {
    let rows = (g["items"] as? [[String: Any]] ?? []).prefix(listMax).map { i -> CPListItem in
      let item = CPListItem(text: "\(i["icon"] as? String ?? "") \(i["text"] as? String ?? "")".trimmingCharacters(in: .whitespaces), detailText: i["late"] as? Bool == true ? "!" : nil)
      item.handler = { [weak self] _, done in self?.ask(["do": "check", "app": i["app"] as? String ?? "", "item": i["key"] as? String ?? ""], g); done() }
      return item
    }
    let list = CPListTemplate(title: word(g, "today", "Today"), sections: [CPListSection(items: rows.isEmpty ? empty(g, word(g, "nothing", "Nothing left for today")) : Array(rows))])
    list.tabImage = UIImage(systemName: "checkmark.circle") ?? UIImage()
    return list
  }

  /// Every app with a glance view, as a grid (CarPlay's own cap on buttons).
  private func appsGrid(_ g: [String: Any]) -> CPTemplate {
    let apps = (g["apps"] as? [[String: Any]] ?? []).prefix(8)
    let buttons = apps.map { a -> CPGridButton in
      CPGridButton(titleVariants: [a["name"] as? String ?? ""], image: badge(a["icon"] as? String ?? "")) { [weak self] _ in self?.open(a, g) }
    }
    if buttons.isEmpty {
      let none = CPListTemplate(title: word(g, "apps", "Your apps"), sections: [CPListSection(items: empty(g, word(g, "apps", "Your apps")))])
      none.tabImage = UIImage(systemName: "square.grid.2x2") ?? UIImage()
      return none
    }
    let grid = CPGridTemplate(title: word(g, "apps", "Your apps"), gridButtons: buttons)
    grid.tabImage = UIImage(systemName: "square.grid.2x2") ?? UIImage()
    return grid
  }

  /// One app's view: numbers (a ring is its percent) and what is open as rows, then up to three actions. A list: CarPlay ends an audio app that shows an information template.
  private func open(_ app: [String: Any], _ g: [String: Any]) {
    var items: [CPListItem] = [], buttons: [[String: Any]] = []
    for n in app["view"] as? [[String: Any]] ?? [] {
      switch n["t"] as? String {
      case "ring": items.append(CPListItem(text: n["label"] as? String ?? "", detailText: "\(Int(((n["pct"] as? Double) ?? 0) * 100))%"))
      case "stat": items.append(CPListItem(text: n["label"] as? String ?? "", detailText: n["value"] as? String ?? ""))
      case "list": (n["items"] as? [String] ?? []).forEach { items.append(CPListItem(text: $0, detailText: nil)) }
      case "button": buttons.append(n)
      default: break
      }
    }
    let phone = word(g, "phone", "On your phone")
    let actions = buttons.prefix(3).map { b -> CPListItem in
      let item = CPListItem(text: b["label"] as? String ?? "", detailText: b["risky"] as? Bool == true ? phone : nil)
      item.handler = { [weak self] _, done in self?.ask(["do": "run", "app": b["app"] as? String ?? "", "action": b["action"] as? String ?? ""], g); done() }
      return item
    }
    let sections = [CPListSection(items: Array(items.prefix(max(1, min(10, listMax - actions.count))))), CPListSection(items: actions, header: word(g, "actions", "Actions"), sectionIndexTitle: nil)].filter { !$0.items.isEmpty }
    ui?.pushTemplate(CPListTemplate(title: app["name"] as? String ?? "", sections: sections), animated: true, completion: nil)
  }

  /// Asks the shell (src/shell/voice.ts) as the caller "car", the way Siri's intents do (the module holds it until JS listens), and shows the answer in a line.
  private func ask(_ req: [String: String], _ g: [String: Any]) {
    var body = req
    body["via"] = "car"
    guard let data = try? JSONSerialization.data(withJSONObject: body), let json = String(data: data, encoding: .utf8) else { return }
    NotificationCenter.default.post(name: .init("UtopiaVoiceAsk"), object: nil, userInfo: [
      "json": json,
      "claim": { true } as () -> Bool,
      "reply": { [weak self] (done: String?) in
        let text = done.flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] }?["text"] as? String ?? "Open Utopia on your phone once"
        DispatchQueue.main.async { self?.banner(text) }
      } as (String?) -> Void,
    ])
  }

  private func banner(_ text: String) {
    ui?.presentTemplate(CPAlertTemplate(titleVariants: [text], actions: [CPAlertAction(title: "OK", style: .default) { [weak self] _ in self?.ui?.dismissTemplate(animated: true, completion: nil) }]), animated: true, completion: nil)
  }

  private func badge(_ s: String) -> UIImage {
    var size = CGSize(width: 40, height: 40) // CarPlay scales a grid image; iOS 26 says its largest
    if #available(iOS 26.0, *) { size = CPGridTemplate.maximumGridButtonImageSize }
    return UIGraphicsImageRenderer(size: size).image { _ in
      let text = (s.isEmpty ? "•" : s) as NSString
      text.draw(in: CGRect(x: 0, y: size.height * 0.1, width: size.width, height: size.height * 0.8), withAttributes: [.font: UIFont.systemFont(ofSize: size.height * 0.6), .paragraphStyle: { let p = NSMutableParagraphStyle(); p.alignment = .center; return p }()])
    }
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
