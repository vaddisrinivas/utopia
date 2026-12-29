// Utopia for Mac: a native window around the web build, served from inside the app.
// Pages load from utopia-app://app/ (a private scheme), so it works offline and keeps its
// data (localStorage) between launches. Native ops for the page: bridge.swift. Build: scripts/mac.sh → dist-mac/Utopia.dmg
import Cocoa
import CoreSpotlight
import UniformTypeIdentifiers
import UserNotifications
import WebKit

/// Serves the app's pages from one of two folders, never a mix: Resources/web (the copy inside the app) or the hosted build in the cache (site.swift).
/// Unknown paths are app routes, so they get index.html; from the cache a missing file with an extension is an error, not a page, so a build never runs
/// half from one release and half from another. Signed data (Site.signed) comes from the app's copy when the cache has no such file.
@MainActor final class Files: NSObject, WKURLSchemeHandler {
  let bundled = Bundle.main.resourceURL!.appendingPathComponent("web")
  lazy var root = bundled
  /// The cache folder's build in use; nil when the app's own copy serves.
  var held: Site.Held?
  var stamp: Site.Stamp? { held?.stamp }

  func find(_ path: String, in dir: URL, routes: Bool) -> URL? {
    (routes ? [path, path + ".html", "/index.html"] : [path]).map { dir.appendingPathComponent($0) }.first { FileManager.default.fileExists(atPath: $0.path) && !$0.hasDirectoryPath }
  }

  /// Take a whole cache folder if there is one (a reload picks up a build fetched since launch), else the app's own copy.
  func choose(cache: URL, app: String, trust: Site.Trust) {
    let found = Site.pick(cache, app: app, trust: trust)
    (held, root) = (found?.held, found?.dir ?? bundled)
  }

  /// A downloaded build replaces the cache folder. This run keeps serving what it had: the old folder, now web.prev, if that was the cache.
  func adopt(_ tmp: URL, cache: URL, trust: Site.Trust) throws {
    let using = root == cache
    try Site.swap(tmp, cache: cache, trust: trust)
    if using { root = cache.deletingLastPathComponent().appendingPathComponent("web.prev") }
  }

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url else { return }
    let path = url.path.isEmpty || url.path.hasSuffix("/") ? url.path + "index.html" : url.path
    let cached = root != bundled, route = !cached || (path as NSString).pathExtension.isEmpty
    // From the cache, only what the signed list names, with the listed bytes (checked at each request).
    var file = find(path, in: root, routes: route), data = file.flatMap { f in cached ? held.flatMap { Site.read(f, in: root, $0.list) } : try? Data(contentsOf: f) }
    if data == nil, cached, Site.signed(path) { file = find(path, in: bundled, routes: false); data = file.flatMap { try? Data(contentsOf: $0) } }
    guard let file, let data else { return task.didFailWithError(URLError(.fileDoesNotExist)) }
    let mime = file.pathExtension == "wasm" ? "application/wasm" : UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream" // WebKit compiles WebAssembly only under its own type
    task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": mime, "Content-Length": "\(data.count)"])!)
    task.didReceive(data)
    task.didFinish()
  }

  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// The first start after an install (Site.gated): this instead of any page. The words are the phones' (src/shell/held.ts).
final class Gate: NSView {
  private let text = NSTextField(wrappingLabelWithString: ""), busy = NSProgressIndicator(), again = NSButton(title: "Try again", target: nil, action: nil)

  init(target: AnyObject, action: Selector) {
    super.init(frame: .zero)
    let title = NSTextField(labelWithString: "Getting \(Brand.name) ready")
    title.font = .boldSystemFont(ofSize: 20)
    text.alignment = .center
    let icon = NSImageView(image: NSApp.applicationIconImage)
    (busy.style, busy.controlSize) = (.spinning, .regular)
    busy.isDisplayedWhenStopped = false
    (again.target, again.action, again.keyEquivalent) = (target, action, "\r")
    let stack = NSStackView(views: [icon, title, text, busy, again])
    stack.orientation = .vertical
    stack.spacing = 12
    stack.translatesAutoresizingMaskIntoConstraints = false
    addSubview(stack)
    NSLayoutConstraint.activate([stack.centerXAnchor.constraint(equalTo: centerXAnchor), stack.centerYAnchor.constraint(equalTo: centerYAnchor), text.widthAnchor.constraint(equalToConstant: 380), icon.widthAnchor.constraint(equalToConstant: 96), icon.heightAnchor.constraint(equalToConstant: 96)])
    show()
  }
  required init?(coder: NSCoder) { nil }

  /// Fetching (no error), or why it stopped: said only for the causes the person can cure.
  func show(failed error: Error? = nil) {
    var why = ""
    if let e = error as? URLError, [.notConnectedToInternet, .dataNotAllowed].contains(e.code) { why = " There is no internet connection." }
    if (error as? CocoaError)?.code == .fileWriteOutOfSpace { why = " There isn't enough free space." }
    text.stringValue = error == nil ? "Getting the newest version. Your data stays on this device." : "Couldn't get the newest version. Your data is safe on this device." + why
    again.isHidden = error == nil
    busy.isHidden = error != nil
    error == nil ? busy.startAnimation(nil) : busy.stopAnimation(nil)
  }
}

final class App: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate, UNUserNotificationCenterDelegate {
  var window: NSWindow!
  var web: WKWebView?
  var look: NSKeyValueObservation?
  let files = Files(), bridge = Bridge()
  /// A page asked for before the window was up (a link or file that launched the app, a clicked reminder); `opened` makes each a fresh load.
  var first = "", opened = 0
  /// scripts/devices/mac.mts drives a debug build through this, only when launched with UTOPIA_AUTOMATION set (with --screen, below):
  /// a throwaway profile, UTOPIA_INJECT run before each page, and one command per stdin line: open <path>, size <w> <h>, js <code>, shot <file.png>, again (the gate's button), look <light|dark>.
  let env = ProcessInfo.processInfo.environment
  lazy var automated = env["UTOPIA_AUTOMATION"] != nil
  var pending = "", activity: NSObjectProtocol?
  /// The hosted build (site.swift): fetched in the background into <Application Support>/<bundle id>/web, used from the next launch or ⌘R. Not in automated runs
  /// (the parity and screenshot runs must see their own build) unless they pass `--hosted <url>`.
  let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "dev"
  let built = Bundle.main.infoDictionary?["UtopiaWebBuild"] as? String
  lazy var hostedURL = Site.hostedURL(args: CommandLine.arguments, automated: automated)
  lazy var useHosted = !automated || CommandLine.arguments.contains("--hosted")
  lazy var updates = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(Bundle.main.bundleIdentifier ?? Brand.name)
  var cache: URL { updates.appendingPathComponent("web") }
  /// Up while the first start waits for the signed build: until it is gone no page is loaded.
  var gate: Gate?
  var fetching = false
  /// The two keys and the app's build time are written into Info.plist when the app is built; without them no hosted build is taken.
  lazy var trust = Site.Trust(keys: Bundle.main.infoDictionary?["UtopiaSiteFloor"] is Int ? Bundle.main.infoDictionary?["UtopiaSiteKeys"] as? [String] ?? [] : [], built: Bundle.main.infoDictionary?["UtopiaSiteFloor"] as? Int ?? 0,
                              memory: UserDefaults.standard.data(forKey: "siteTrust").flatMap { try? JSONDecoder().decode(Site.Trust.Memory.self, from: $0) } ?? .init(),
                              save: { UserDefaults.standard.set(try? JSONEncoder().encode($0), forKey: "siteTrust") })
  var newerNeeded = false
  var versionItem = NSMenuItem(title: "", action: nil, keyEquivalent: "")

  func applicationWillFinishLaunching(_ note: Notification) { UNUserNotificationCenter.current().delegate = self }

  func applicationDidFinishLaunching(_ note: Notification) {
    if useHosted { Site.tidy(updates, trust); files.choose(cache: cache, app: version, trust: trust) }
    if !automated { Play.tidy() }
    let config = WKWebViewConfiguration()
    config.setURLSchemeHandler(files, forURLScheme: "utopia-app")
    config.applicationNameForUserAgent = "Utopia/1.0" // added to the engine's own: map servers ask an app to say who it is
    config.websiteDataStore = automated ? .nonPersistent() : .default()
    bridge.install(config, shim: Bundle.main.url(forResource: "shim", withExtension: "js").flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? "")
    if automated, let js = env["UTOPIA_INJECT"] { config.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
    let web = WKWebView(frame: .zero, configuration: config)
    web.uiDelegate = self
    web.navigationDelegate = self
    web.allowsBackForwardNavigationGestures = true

    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1180, height: 800), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false // `window` holds it: closed by the person it is still used until what was typed is saved (applicationShouldTerminate)
    window.title = Brand.name
    // The system's light or dark until the page names its colour (theme-color, from the palette Utopia picked); then the title bar matches it.
    window.backgroundColor = NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(red: 0.04, green: 0.06, blue: 0.09, alpha: 1) : NSColor(red: 0.96, green: 0.96, blue: 0.98, alpha: 1) }
    use(web)
    if useHosted && Site.gated(trust, fetched: UserDefaults.standard.integer(forKey: "siteFetched"), held: files.held) { gate = Gate(target: self, action: #selector(tryAgain)) }
    window.contentView = gate ?? web
    // `--screen <display id>` (checks, scripts/vdisplay.swift): open on that screen, behind whatever the person is using, no saved frame.
    let args = CommandLine.arguments, at = args.firstIndex(of: "--screen").flatMap { args.indices.contains($0 + 1) ? UInt32(args[$0 + 1]) : nil }
    let screen = at.flatMap { id in NSScreen.screens.first { ($0.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value == id } }
    if let screen {
      window.setFrame(NSRect(origin: screen.visibleFrame.origin, size: NSSize(width: min(1180, screen.visibleFrame.width), height: min(800, screen.visibleFrame.height))), display: false)
      window.orderBack(nil)
    } else {
      window.setFrameAutosaveName("UtopiaWide") // a desktop-shaped window: sidebar of apps, the app beside it
      window.center()
      window.makeKeyAndOrderFront(nil)
    }
    if gate == nil { load() }
    NSApp.mainMenu = menu()
    say(gate != nil ? "waiting for the signed version" : "serving \(files.stamp.map { "hosted build " + $0.build } ?? "the built-in copy")")
    if useHosted { Task { await self.refresh() } }
    if automated { activity = ProcessInfo.processInfo.beginActivity(options: .userInitiated, reason: "automation"); listen() } // no App Nap: timers keep pace
    if screen == nil && !automated { NSApp.activate(ignoringOtherApps: true) }
  }

  func use(_ web: WKWebView) {
    self.web = web
    bridge.web = web
    look = web.observe(\.themeColor) { [weak self] web, _ in
      guard let color = web.themeColor?.usingColorSpace(.sRGB) else { return }
      self?.window.backgroundColor = color
      self?.window.appearance = NSAppearance(named: color.brightnessComponent < 0.5 ? .darkAqua : .aqua)
    }
  }
  func load() { prove(); web?.load(URLRequest(url: URL(string: "utopia-app://app/" + first)!)) }

  /// A hosted build that hasn't run here before has to draw a screen and stay up 10 seconds (Site.Trust.worked). One that draws nothing within a minute, whose
  /// page dies twice, or that took the app down at two launches gives way to the last good one. The data stays; code too old for it says so itself (ADR 0174).
  private var proving: Task<Void, Never>?, deaths = 0, drew = false, counted: Int? // one try a launch, however often a page is loaded
  func prove() {
    proving?.cancel()
    guard useHosted, let at = files.held?.list.at, at != trust.memory.good else { return }
    (deaths, drew) = (0, false)
    if counted != at, !trust.tried(at) { files.choose(cache: cache, app: version, trust: trust); return prove() }
    counted = at
    proving = Task { @MainActor in
      let works = await Site.proves { said in
        self.drew = false // a page that drew once and hangs now doesn't answer: quitting it then is no good end
        self.web?.evaluateJavaScript("document.getElementById('root')?.childElementCount ?? 0") { n, _ in
          let shows = (n as? Int ?? 0) > 0
          if shows { self.drew = true }
          said(shows)
        }
      }
      if works == true { trust.worked(at); say("hosted build: works") } else if works == false { goBack(at) }
    }
  }
  /// The build on screen has proved itself or given way. Until then nothing may take its folder's place: the page still reads its files from there.
  private func proved() async {
    while let p = proving, !p.isCancelled { await p.value; if p == proving { return } }
  }
  func goBack(_ at: Int) {
    say("hosted build: failed, not used again")
    trust.failed(at)
    files.choose(cache: cache, app: version, trust: trust)
    versionItem.title = Site.label(files.stamp, version: version, built: built, newerNeeded: newerNeeded)
    guard let web else { return }
    Bridge.replace(web) { self.use($0); self.load() } // the failed page may hang, and then takes no load
  }
  /// Closing the window quits too, so neither may take the last words typed with it.
  func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply {
    guard gate == nil, let web, web.url != nil else { return .terminateNow }
    Bridge.settle(web) { app.reply(toApplicationShouldTerminate: true) }
    return .terminateLater
  }
  func applicationWillTerminate(_ note: Notification) { trust.quit(drew: drew) }

  @objc func tryAgain() { Task { await self.refresh() } }

  /// Fetches the hosted build if its signed list is not the one held, then swaps it in. Offline or any failure: nothing changes, and a gate stays up.
  func refresh() async {
    if fetching { return }
    fetching = true
    defer { fetching = false }
    gate?.show()
    await proved()
    do {
      let updated = try await Site.update(base: hostedURL, cache: cache, app: version, trust: trust, inside: built) { try self.files.adopt($0, cache: $1, trust: self.trust) }
      say("hosted build: \(updated ? "updated" : "none")")
      newerNeeded = false
      UserDefaults.standard.set(Site.shell, forKey: "siteFetched")
      if gate != nil {
        gate = nil
        files.choose(cache: cache, app: version, trust: trust)
        window.contentView = web
        load()
      }
    } catch {
      say("hosted build: none (\(error))")
      newerNeeded = error as? Site.Failure == .needsShell
      gate?.show(failed: error)
    }
    // A key retired during this refresh: what its build put on screen goes now, not at the next launch.
    if let k = files.held?.key, trust.memory.retired.contains(k) { files.choose(cache: cache, app: version, trust: trust); web?.reload() }
    versionItem.title = Site.label(Site.pick(cache, app: version, trust: trust)?.held.stamp, version: version, built: built, newerNeeded: newerNeeded)
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

  func say(_ s: String) { print(s); fflush(stdout) }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { if automated { say("loaded \(webView.url?.path ?? "")") } }
  func listen() {
    FileHandle.standardInput.readabilityHandler = { h in
      let data = h.availableData
      DispatchQueue.main.async {
        if data.isEmpty { return NSApp.terminate(nil) } // stdin closed: the script is done
        self.pending += String(decoding: data, as: UTF8.self)
        while let nl = self.pending.firstIndex(of: "\n") {
          let line = String(self.pending[..<nl]); self.pending.removeSubrange(...nl)
          let arg = line.drop(while: { $0 != " " }).dropFirst(), wh = arg.split(separator: " ").compactMap { Double($0) }
          switch line.prefix(while: { $0 != " " }) {
          case "open" where self.gate == nil: self.web?.load(URLRequest(url: URL(string: "utopia-app://app\(arg)")!))
          case "size" where wh.count == 2: // the top left stays at its screen's top left, so the window stays on that screen
            self.window.setContentSize(NSSize(width: wh[0], height: wh[1]))
            if let s = self.window.screen { self.window.setFrameTopLeftPoint(NSPoint(x: s.visibleFrame.minX, y: s.visibleFrame.maxY)) }
            self.say("size")
          case "js": self.web?.evaluateJavaScript(String(arg)) { v, e in self.say("js \(e.map { "error \($0.localizedDescription)" } ?? String(describing: v ?? "null"))") }
          case "again": self.tryAgain()
          case "look": NSApp.appearance = NSAppearance(named: arg == "dark" ? .darkAqua : .aqua); self.say("look")
          case "shot" where self.gate != nil: // no page yet: the window draws itself, with its background
            let v = self.window.contentView!.superview!, png = v.bitmapImageRepForCachingDisplay(in: v.bounds).flatMap { r in v.cacheDisplay(in: v.bounds, to: r); return r.representation(using: .png, properties: [:]) }
            self.say((try? png?.write(to: URL(fileURLWithPath: String(arg)))) != nil ? "shot" : "shot failed")
          case "shot": // what is drawn now: waiting for the next screen update can wait forever on a page with nothing moving
            let now = WKSnapshotConfiguration(); now.afterScreenUpdates = false
            self.web?.takeSnapshot(with: now) { image, _ in
              let png = image?.tiffRepresentation.flatMap { NSBitmapImageRep(data: $0) }?.representation(using: .png, properties: [:])
              self.say((try? png?.write(to: URL(fileURLWithPath: String(arg)))) != nil ? "shot" : "shot failed")
            }
          default: self.say("unknown \(line)")
          }
        }
      }
    }
  }

  /// utopia://open#… links and double-clicked .utopia.json files → the open screen, which asks before anything is installed;
  /// utopia://app/<id>[/<screen>] → that screen (the page itself keeps a lock or one-app mode first).
  func application(_ app: NSApplication, open urls: [URL]) {
    guard let page = urls.compactMap(Bridge.page).last else { return }
    // n= makes each shared link its own page, so the same one opened twice is asked about twice
    show(page.hasPrefix("open#") ? "open?n=\(opened)" + page.dropFirst(4) : page)
  }

  /// A Spotlight result (Spotlight.swift): its identifier is the app's link, opened like any other link.
  func application(_ app: NSApplication, continue activity: NSUserActivity, restorationHandler: @escaping ([any NSUserActivityRestoring]) -> Void) -> Bool {
    guard activity.activityType == CSSearchableItemActionType, let found = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String, let url = URL(string: found) else { return false }
    self.application(app, open: [url])
    return true
  }

  /// To another screen without leaving the page, so what is typed there stays (src/shell/keys.web.ts answers). A shared link, a build from before this and a page in
  /// one-app mode take the page anew, once what was typed is saved.
  func go(_ page: String) {
    guard let web, web.url != nil else { return load() }
    let anew = { @MainActor [weak self] in Bridge.settle(web) { if web === self?.web { self?.load() } } } // not once goBack put another in its place: that one has loaded `first`
    if page.hasPrefix("open") { return anew() }
    web.callAsyncJavaScript("return !dispatchEvent(new CustomEvent('utopia-go', { cancelable: true, detail: '/' + page }))", arguments: ["page": page], in: nil, in: .page) { r in
      if (try? r.get()) as? Bool != true { anew() }
    }
  }

  func show(_ page: String) {
    opened += 1
    guard web != nil, gate == nil else { return first = page } // loaded once the window, and any gate, are through
    first = page
    go(page)
    if !CommandLine.arguments.contains("--screen") { window.makeKeyAndOrderFront(nil) }
  }

  /// A reminder shows as a banner even while Utopia is in front, as on phones; the page puts it in the inbox.
  nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
    completionHandler([.banner, .list, .sound])
  }

  /// Clicking one opens the inbox, where it landed.
  nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
    Task { @MainActor in self.show("inbox") }
    completionHandler()
  }

  /// Camera and microphone: the app's own pages may ask (then macOS asks the person once); iframes and other sites may not.
  func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
    decisionHandler(Bridge.trusted(scheme: origin.protocol, host: origin.host, mainFrame: frame.isMainFrame) ? .prompt : .deny)
  }

  /// Links to other sites open in the default browser; the app itself stays here.
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if action.shouldPerformDownload { return decisionHandler(.download) }
    if let url = action.request.url, !Bridge.inside.contains(url.scheme ?? "") {
      switch Bridge.route(url.scheme, mainFrame: action.targetFrame?.isMainFrame, fromMain: action.sourceFrame.isMainFrame, clicked: action.navigationType == .linkActivated) {
      case .stay: break
      case .outside: NSWorkspace.shared.open(url); return decisionHandler(.cancel)
      case .refuse: return decisionHandler(.cancel)
      }
    }
    decisionHandler(.allow)
  }

  /// Another page takes this one's place (not a move inside the page).
  func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { pageGone() }

  /// The page's process was ended (memory pressure, a crash): load it again rather than leave a blank window. Once in 10 s, so a page that keeps dying doesn't spin.
  private var revived = Date.distantPast
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    deaths += 1
    if deaths > 1, let at = files.held?.list.at, at != trust.memory.good { proving?.cancel(); return goBack(at) }
    guard Date().timeIntervalSince(revived) > 10 else { return }
    revived = Date()
    webView.reload()
  }

  func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    decisionHandler(response.canShowMIMEType ? .allow : .download)
  }

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

  /// Saved files (tool results, exports) go to Downloads, then show in Finder.
  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
    let dir = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
    var dest = dir.appendingPathComponent(suggestedFilename), n = 1
    while FileManager.default.fileExists(atPath: dest.path) {
      let ext = (suggestedFilename as NSString).pathExtension, stem = (suggestedFilename as NSString).deletingPathExtension
      dest = dir.appendingPathComponent(ext.isEmpty ? "\(stem) \(n)" : "\(stem) \(n).\(ext)")
      n += 1
    }
    completionHandler(dest)
  }

  func downloadDidFinish(_ download: WKDownload) {
    if let url = download.progress.fileURL { NSWorkspace.shared.activateFileViewerSelecting([url]) }
  }

  /// <input type="file"> → the standard Open panel.
  func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.canChooseDirectories = parameters.allowsDirectories
    panel.begin { completionHandler($0 == .OK ? panel.urls : nil) }
  }

  /// window.open (e.g. target=_blank) → default browser.
  func webView(_ webView: WKWebView, createWebViewWith config: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    // an embedded page's new window goes to the browser only for a web or mail address
    if let url = action.request.url, Bridge.route(url.scheme, mainFrame: nil, fromMain: action.sourceFrame.isMainFrame, clicked: true) == .outside { NSWorkspace.shared.open(url) }
    return nil
  }

  func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
    let alert = NSAlert()
    alert.messageText = message
    alert.runModal()
    completionHandler()
  }

  func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    let alert = NSAlert()
    alert.messageText = message
    alert.addButton(withTitle: "OK")
    alert.addButton(withTitle: "Cancel")
    completionHandler(alert.runModal() == .alertFirstButtonReturn)
  }

  /// ⌘R. A build fetched since launch is taken up here.
  @objc func reload() {
    if gate != nil { return tryAgain() }
    if useHosted { files.choose(cache: cache, app: version, trust: trust); prove() }
    versionItem.title = Site.label(files.stamp, version: version, built: built, newerNeeded: newerNeeded)
    web?.reload()
  }
  @objc func zoom(_ item: NSMenuItem) { web.map { $0.pageZoom = item.tag == 0 ? 1 : min(3, max(0.5, $0.pageZoom + Double(item.tag) / 10)) } }
  @objc func settings() { if web?.url?.path != "/settings" { show("settings") } }
  /// Not in one-app mode (the page's own shortcuts are off there too, keys.web.ts); Settings stays open since leaving the lock asks for the exit code.
  @objc func create() {
    web?.evaluateJavaScript("localStorage.getItem('utopia:lock')") { locked, _ in if locked == nil || locked is NSNull { self.show("create") } }
  }
  /// The Dock icon's menu (right-click): the same places as the web app's shortcuts (public/manifest.webmanifest) and the phones' quick actions; not in one-app mode.
  func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
    let m = NSMenu()
    for (title, page) in [("Create an app", "create"), ("Find", "find"), ("Inbox", "inbox"), ("Scan a code", "scan")] {
      let i = NSMenuItem(title: title, action: #selector(dock(_:)), keyEquivalent: "")
      i.target = self
      i.representedObject = page
      m.addItem(i)
    }
    return m
  }
  @objc func dock(_ item: NSMenuItem) {
    guard let page = item.representedObject as? String else { return }
    web?.evaluateJavaScript("localStorage.getItem('utopia:lock')") { locked, _ in if locked == nil || locked is NSNull { self.show(page) } }
  }
  @objc func help() { NSWorkspace.shared.open(URL(string: Brand.repo + "#readme")!) }

  /// App, File, Edit, View, Window and Help menus: ⌘Q, ⌘C/⌘V/⌘A, ⌘Z, ⌘W, ⌘R, zoom, ⌘, and ⌘N work.
  /// Shortcuts: WebKit offers a key to the page first and to the menu only if the page leaves it. keys.web.ts claims ⌘K, ⌘, and ⌘1-9 (not while typing),
  /// so ⌘, is the page's own soft navigation when it can act and this menu's item when it can't (a field has focus); never both.
  /// ⌘K and ⌘1-9 have no menu item. ⌘N, ⌘R, ⌘0 and ⌘+/⌘- are the menu's alone.
  func menu() -> NSMenu {
    let bar = NSMenu()
    func add(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
      let top = NSMenuItem(title: title, action: nil, keyEquivalent: "")
      let sub = NSMenu(title: title)
      items.forEach(sub.addItem)
      top.submenu = sub
      bar.addItem(top)
      return sub
    }
    let item = { (t: String, a: Selector, k: String) -> NSMenuItem in
      let i = NSMenuItem(title: t, action: a, keyEquivalent: k)
      i.target = self.responds(to: a) ? self : nil // the rest go down the responder chain
      return i
    }
    let sized = { (t: String, k: String, tag: Int) -> NSMenuItem in let i = item(t, #selector(self.zoom(_:)), k); i.tag = tag; return i }
    let alt = sized("Zoom In", "=", 1); alt.isHidden = true // ⌘= too: ⌘+ needs Shift on most keyboards
    versionItem.title = Site.label(files.stamp, version: version, built: built, newerNeeded: newerNeeded)
    _ = add(Brand.name, [versionItem, .separator(), item("Settings…", #selector(settings), ","), .separator(), item("Hide \(Brand.name)", #selector(NSApplication.hide(_:)), "h"), .separator(), item("Quit Utopia", #selector(NSApplication.terminate(_:)), "q")])
    _ = add("File", [item("Create an App", #selector(create), "n"), .separator(), item("Close", #selector(NSWindow.performClose(_:)), "w")])
    _ = add("Edit", [
      item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "Z"), .separator(),
      item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
      item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a"),
    ])
    _ = add("View", [item("Reload", #selector(reload), "r"), .separator(), sized("Actual Size", "0", 0), sized("Zoom In", "+", 1), alt, sized("Zoom Out", "-", -1)])
    let window = add("Window", [item("Minimize", #selector(NSWindow.miniaturize(_:)), "m"), item("Zoom", #selector(NSWindow.zoom(_:)), ""), .separator(), item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:)), "")])
    let help = add("Help", [item("\(Brand.name) on the Web", #selector(help), "")])
    NSApp.windowsMenu = window
    NSApp.helpMenu = help
    return bar
  }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(ProcessInfo.processInfo.environment["UTOPIA_AUTOMATION"] == nil ? .regular : .accessory) // automated: no Dock icon, never in front
app.run()
