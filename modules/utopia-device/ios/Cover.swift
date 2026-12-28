// What iPhone and iPad show of Utopia in the app switcher while a locked app is open: an empty page. JavaScript says when (`recents`, packages/native/useCover.ts), not at
// the moment itself: its own blank comes a moment later, and iOS sometimes took the picture first. Put up in the very call in which a window stops being active, over
// sheets as well, and taken off when it is active again. The Face ID sheet, a call or Control Center do the same: it lies under them, asks nothing and changes no state.
import ExpoModulesCore

@MainActor
enum Cover {
  private static var on = false, watched = false
  private static let covers = NSMapTable<UIScene, UIWindow>.weakToStrongObjects()

  static func watch() {
    guard !watched else { return }
    watched = true
    // no queue: at once, on the thread that says it (the main one)
    NotificationCenter.default.addObserver(forName: UIScene.willDeactivateNotification, object: nil, queue: nil) { note in MainActor.assumeIsolated { put(note.object) } }
    NotificationCenter.default.addObserver(forName: UIScene.didActivateNotification, object: nil, queue: nil) { note in MainActor.assumeIsolated { take(note.object) } }
    NotificationCenter.default.addObserver(forName: UIScene.didDisconnectNotification, object: nil, queue: nil) { note in MainActor.assumeIsolated { take(note.object) } }
  }

  /// Off leaves a cover where it is until its window is active: what lies under it was locked a moment ago.
  static func hide(_ hide: Bool) {
    on = hide
    UIApplication.shared.connectedScenes.filter { $0.activationState != .foregroundActive }.forEach(put) // unlocked and left at once: that moment has passed
  }

  private static func put(_ scene: Any?) {
    guard on, let scene = scene as? UIWindowScene, covers.object(forKey: scene) == nil else { return }
    let page = UIViewController(), cover = UIWindow(windowScene: scene)
    page.view.backgroundColor = scene.windows.first?.rootViewController?.view.backgroundColor ?? .systemBackground
    cover.rootViewController = page
    cover.windowLevel = .alert + 1
    cover.isUserInteractionEnabled = false
    cover.isHidden = false // shown, never the key window: the keyboard and what was typed stay where they are
    covers.setObject(cover, forKey: scene)
  }

  private static func take(_ scene: Any?) {
    guard let scene = scene as? UIScene, let cover = covers.object(forKey: scene) else { return }
    cover.isHidden = true
    covers.removeObject(forKey: scene)
  }
}
