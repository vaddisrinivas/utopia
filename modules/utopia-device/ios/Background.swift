// A background run on an iPhone after iOS has ended Utopia. Expo 58 starts JavaScript only when a scene connects (expo/expo issue 52878), and a launch in the background has none.
// So React Native starts here without a view; the entry (index.js) defines the task, and expo-task-manager hands it what waits.
// A person who opens Utopia meanwhile gets a view on this same runtime, so there is one writer. React Native then knows no launch link, but Expo does: src/shell/sys/open.ts asks both.
import EXUpdates
import Expo
import ExpoModulesCore

public class UtopiaBackgroundStart: ExpoAppDelegateSubscriber, AppControllerDelegate {
  public func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    #if !DEBUG
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.start() } // UIKit connects a scene right after this returns: a start by a person is left to it, with the link that opened Utopia
    #endif
    return false
  }

  /// No window: the car's screen is a scene too, but it asks for no view, so Expo's handler would have none waiting (it ends the app then).
  private var alone: Bool { !UIApplication.shared.connectedScenes.contains { $0 is UIWindowScene } }
  private var factory: AnyObject? { (UIApplication.shared.delegate as? ExpoReactNativeFactoryProvider)?.reactNativeFactory }

  /// The store (expo-sqlite's localStorage) is there and can be read: not before the first unlock after a restart, when it would look empty, nor before a person has opened Utopia once.
  private var readable: Bool {
    let store = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first?.appendingPathComponent("SQLite/ExpoSQLiteStorage")
    guard let store, let file = try? FileHandle(forReadingFrom: store) else { return false }
    defer { try? file.close() }
    return (try? file.read(upToCount: 1))?.isEmpty == false
  }

  private func start() {
    guard alone, readable, let factory, !UtopiaHasHost(factory) else { return }
    AppController.initializeWithoutStarting()
    let updates = AppController.sharedInstance
    if !updates.isActiveController { return UtopiaStartHost(factory, nil) } // no updates in this build: the code it came with
    guard !updates.isStarted else { return }
    updates.delegate = self
    updates.start() // picks the code to run, then calls below
  }

  public func appController(_ appController: AppControllerInterface, didStartWithSuccess success: Bool) {
    guard let factory, !UtopiaHasHost(factory) else { return }
    if alone { return UtopiaStartHost(factory, appController.launchAssetUrl()) }
    // A scene came while the code was being picked: Expo's own handler has put up its waiting view, and this call is the one it waits for.
    ExpoAppDelegateSubscriberRepository.reactDelegateHandlers.lazy.compactMap { $0 as? ExpoUpdatesReactDelegateHandler }.first?.appController(appController, didStartWithSuccess: success)
  }
}
