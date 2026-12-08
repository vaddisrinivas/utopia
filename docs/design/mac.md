# Mac app: the iPad build or the web wrapper (P25)

Checked 2026-12-07 from Apple and Expo docs and Apple Developer Forums. Nothing was built or run on a Mac, so every "works" below is from documentation, not a device. Items marked **verify** need a test first.

## Answer

**Keep the web wrapper (`desktop/mac`), finish it with P24, then P26.** Do not ship the iPad build as the Mac app.

- The iPad build is the better *feature* fit (real camera, location, Keychain, notifications, same code), but only on a **paid** developer account. On a free Apple ID it is reported blocked on Macs, and even where it runs it expires every 7 days.
- The wrapper needs no account, never expires, already has the desktop layout, and P24 and P26 close its gaps. Its cost is a small Swift bridge to keep.
- The iPad build stays useful as a **personal fallback** if the owner has a paid account (see "If the choice changes").

## (a) The iPad build on an Apple Silicon Mac

### Does a local (non-App Store) build run?

Yes, by design. Apple: iOS apps on Mac "runs your unmodified iPhone and iPad apps on Apple silicon", and Xcode 12+ can "build your app and run it directly in macOS" as an iOS app on Mac, not in a Simulator. Apple also says to distribute test builds by TestFlight or by "an archive ... exported using the ad-hoc or development distribution method". Needs Apple Silicon; no Intel Macs.
Sources: [Running your iOS apps in macOS](https://developer.apple.com/documentation/apple-silicon/running-your-ios-apps-in-macos), [Adapting iOS code to run in the macOS environment](https://developer.apple.com/documentation/apple-silicon/adapting-ios-code-to-run-in-the-macos-environment).

In Xcode the destination is "My Mac (Designed for iPad)" (that exact label is from [Unreal's guide](https://dev.epicgames.com/documentation/unreal-engine/test-on-mac-with-designed-for-ipad-in-unreal-engine); Apple's page says "My Mac"). It is offered when the target supports iPad. `app.json` has `supportsTablet: true`, so it would be.

Loose `.ipa` sideloading from outside Xcode was blocked by macOS 11.3 ([MacRumors](https://www.macrumors.com/2021/01/15/m1-macs-sideloading-ios-apps-no-longer-possible)). Third-party tools (Sideloadly, PlayCover) exist but need decrypted IPAs and are unsupported; not an option for us.

### Signing

| | Free Apple ID (Personal Team) | Paid Developer Program (99 USD/yr) |
|---|---|---|
| Phone/iPad builds from Xcode | Yes. Profiles last 7 days; 3 apps per device; 3 devices ([Apple, compare memberships](https://developer.apple.com/support/compare-memberships/); [Expo explainer](https://expo.dev/blog/apple-developer-program-explained-free-vs-paid)) | Yes. Profiles about a year |
| "My Mac (Designed for iPad)" | **Reported blocked.** Xcode 12.2 error: free profiles "are not allowed to be installed from this source"; a paid team ID fixed it; no Apple reply and no later confirmation found ([forum thread](https://developer.apple.com/forums/thread/667393)). Unreal's guide still lists a Personal Team path with weekly re-signing. **Verify on current Xcode** | Works. Mac must be registered as a development device on the team (Xcode does this with automatic signing; [Unreal](https://dev.epicgames.com/documentation/unreal-engine/test-on-mac-with-designed-for-ipad-in-unreal-engine)) |
| How long it lasts | 7 days, then it will not open until rebuilt and reinstalled | About 1 year, then rebuild |
| Ad-hoc/development export for another Mac | No | Yes, up to registered devices |
| Mac App Store / TestFlight | No | Yes (and an opt-in switch in App Store Connect) |

So: **free Apple ID = at best a weekly rebuild, and probably not at all; paid = yearly.** Also, bundle id `dev.utopia.app` must be owned by the team signing it; a free team needs its own unique id.

### Native features under "Designed for iPad"

Apple's rule: "macOS provides versions of all iOS frameworks", but frameworks tied to iPhone hardware "return errors" (Core Motion, ARKit; HomeKit unsupported). Per feature, against Utopia's modules:

| Feature (module) | On the Mac | Note |
|---|---|---|
| Camera (`expo-camera`, `expo-image-picker`) | Expected to work with the Mac's camera | Apple: don't assume front/rear; use discovery session. Expo code picks "back"/"front": **verify** the scan screen and photo capture. Needs the camera usage string, already in `app.json` |
| Location (`expo-location`) | Works, less precise (Wi-Fi, no GPS) | Apple says Core Location does not need GPS. Background/geofencing (P9) is not a Mac use |
| Notifications, local (`expo-notifications`) | Local notifications expected to work; fire with the window closed once allowed | **Verify.** Remote push needs APNs on a paid team. Apple notes PushKit launches foreground only |
| Files, folders (`expo-document-picker`, `expo-file-system`) | Standard Open/Save panels replace the iOS pickers | Apple: pickers look different. The folder picker model (security-scoped) maps to Mac panels; real folder sync on a Mac is plausible **verify**. Sandboxed to the app container for everything else |
| Keychain (`expo-secure-store`) | Works | Standard Keychain APIs. Per-app, not synced beyond normal rules |
| Share sheet (`expo-sharing`, Share) | Maps to the Mac share menu | **Verify** |
| Biometrics (`expo-local-authentication`) | Touch ID on Macs that have it; password otherwise | Face ID string is harmless. `LocalAuth` should report what is enrolled; **verify** |
| Share into Utopia (`expo-share-intent` extension), widgets (P17) | App extensions in iOS apps on Mac are not documented as supported | **Verify**; assume off |
| NFC (`react-native-nfc-manager`) | No (no CoreNFC hardware) | Already `require`d lazily in `device.ts`, so a missing NFC should only fail the op |
| Health / steps (`expo-sensors` Pedometer, future HealthKit, P29) | No | `isHealthDataAvailable` false; accelerometer, barometer, magnetometer unavailable |
| Haptics, brightness | No-op or error | Already handled as optional |
| Speech recognition | Likely works (system framework) | **Verify** |
| SQLite, network, audio, video, clipboard, print | Work | Plain frameworks |

### Window, keyboard, mouse

- An iPad-capable app "runs in a fixed-size window" unless it supports iPad multitasking; iPhone-only apps are always fixed. Resizable means: support all orientations, no `UIRequiresFullScreen`, size-class-aware layout (Apple, Adapting iOS code).
- Utopia's `app.json` has `"orientation": "portrait"`. Expo's iPad orientation handling is inconsistent (forum reports that portrait lock leaks or is overwritten; `requireFullScreen` changes it), so a **portrait-locked config would give a portrait fixed window on the Mac**. Fix: allow all orientations on iPad (config plugin or `infoPlist` `UISupportedInterfaceOrientations~ipad`) and lock portrait on phones at runtime. Needs a prebuild check, which this task did not run. The app already switches to a sidebar at 900 px wide (`WIDE` in `src/app/_layout.tsx`), so a resized window would show the desktop layout.
- The system maps mouse and trackpad to touch; one touch point only; pinch/scroll via trackpad; a "Touch Alternatives" tab appears automatically. Hover, right-click and multi-touch are not available as in the browser.
- Keyboard: physical keys reach the app; React Native's `onKeyPress` works in TextInput. Menu-bar shortcuts need `UIKeyCommand` (native code); there is no custom menu bar, only the default iPad-on-Mac one.
- Idiom reads as iPad, so `Device`/`Platform.isPad` return "tablet". A Mac-only check is `ProcessInfo.isiOSAppOnMac` (Apple calls it the last resort). Expo's `expo-device` has no documented flag for it (an old [forum thread](https://forums.expo.dev/t/is-there-a-way-to-check-whether-the-user-is-running-my-ipad-app-in-a-m1-chip-mac/58183) asks, unanswered in the results); a small local module would be needed if we must branch.

### Updates

- No App Store (we don't publish there; it needs a paid team) means **no automatic update**. Each update = rebuild in Xcode, reinstall; on a free profile also every 7 days.
- `expo-updates` (JS-only OTA from EAS Update) is not in `package.json` and would need a hosted service and a native rebuild first; it adds an account and a server to a project that is otherwise offline and self-hosted.
- Native changes (new modules) always need a rebuild.

### What breaks in React Native / Expo

No source found documenting a general RN or Expo failure on "Designed for iPad" (only Apple's generic notes). Risks, in order:

1. **Free-profile install refusal** (above).
2. Native modules that assume hardware: camera device selection, sensors, NFC, HealthKit; Expo modules mostly report "unavailable" rather than crash, but this app has many (see `package.json`); each needs one run. **verify**
3. Portrait lock and fixed window (above).
4. Extensions (share intent, widgets) and background tasks (`expo-background-task`, P6): not supported or not meaningful.
5. A prebuilt `ios/` folder does not exist in this repo (CNG); `expo prebuild` plus a pod install and Xcode build must succeed first, and the rebuild toolchain (Xcode, CocoaPods, Node) becomes a standing chore.
6. Expo's `react-native-macos` route is a different, experimental target ([Expo: additional platform support](https://docs.expo.dev/modules/additional-platform-support/)); not part of this option.

## (b) The wrapper (`desktop/mac/main.swift`, `scripts/mac.sh`)

Today: WKWebView on the web export, served from `utopia-app://app/`, 1180x800 resizable window, theme-color title bar, Open panel, downloads to ~/Downloads, ad-hoc `codesign -s -`, built to `dist-mac/Utopia.dmg` with `swiftc` only (no Xcode project, no account).

| Need | Plan | Status |
|---|---|---|
| Window, resize, trackpad, mouse, keyboard, ⌘ shortcuts | Real Mac window and menus, web hover and right-click | Done |
| Desktop layout | Sidebar at 900 px | Done |
| Camera, microphone, location | Info.plist usage strings, WKUIDelegate media-capture permission for the app's own scheme only | P24 |
| Links `utopia://`, `.utopia.json` | Register URL scheme and document type, pass to the page | P24 |
| Reminders with the window closed, print | `UNUserNotificationCenter` through a script bridge; `window.print()` via the web view's print operation | P24 (needs P2) |
| Drive sign-in, real folder | `ASWebAuthenticationSession` with PKCE; open panel plus security-scoped bookmark, served to `store.web.ts` as a `Store` | P26 (needs O1, a Google client id) |
| Touch ID / secrets | Web path stays localStorage; P21 passkeys will not work in this web view; native bridge to LocalAuthentication and Keychain is possible if wanted | Not planned (add only if needed) |
| Updates | Rebuild the dmg and replace the app; the web build is bundled. Optionally load the web bundle from the hosted site first and fall back to the bundled copy, so content updates without a new dmg | New task |
| Signing | Ad-hoc: first open is right-click Open; no expiry. Gatekeeper-clean distribution to others needs Developer ID + notarization (paid) | Same as today |

Gaps that stay: no camera-less BarcodeDetector in WKWebView (P20's polyfill covers it), no NFC/health/steps/contacts/calendar (nor in the iPad build on Mac).

## Comparison

| | (a) iPad build | (b) Wrapper + P24 + P26 |
|---|---|---|
| Account | Paid, realistically (free: blocked or 7 days) | None |
| Expiry | 1 year (paid) / 7 days (free) | None |
| Code shared with phones | All native modules | Web build only |
| Camera, location, Keychain, biometrics | Native, mostly "verify" | Camera/location via P24; Keychain and biometrics not |
| Notifications | Native local | Bridge (P24) |
| Folder | iPad pickers (Mac panels), no code | P26 bridge `Store` (L) |
| Drive | P15 (iPad) applies | P26 |
| Window, desktop layout | Needs orientation config change, fixed window until fixed | Done |
| `utopia://` | Already in `app.json` | P24 |
| Hover, right-click, menu bar | No | Yes (browser behaviour) |
| Updates | Rebuild + reinstall; no App Store | Rebuild dmg; optional hosted-bundle load |
| Build toolchain | Xcode, prebuild, pods, signing, Mac registered | `swiftc`, `expo export` |
| Extra effort | S for the first run, M if orientation/extension issues, plus recurring rebuilds | P24 (M) + P26 (L) + 1 small task |
| Risk | Unknown module failures; free-account block | Bridge code to maintain; WKWebView limits |

Effort is a wash up front (P26 is the one large item; (a) trades it for signing and verification). The difference is recurring: (a) needs a paid account or a weekly rebuild; (b) needs nothing.

## Recommendation

(b). Reasons:

1. No Apple account, no expiry, no Xcode project to keep alive; matches the project's offline, self-built stance.
2. The layout and window already work; (a) would need a config change just to be resizable.
3. Every gap in (b) has a named task; (a)'s unknowns need device checks we cannot do from here and some (free signing) look fatal.
4. The iPad build gives Keychain and biometrics, but the wrapper's data model is localStorage plus the folder/Drive stores, which is what the Mac user needs.

### If the choice changes

If the owner buys a paid account, (a) becomes a quick personal option: "My Mac (Designed for iPad)" from `expo run:ios`'s Xcode project, after the orientation fix. Cheap to try; not a replacement for (b) because there is no update channel.

## Tasks for (b)

Existing: **P24** (permissions, links, files, notifications, print; after P2), **P26** (Drive and folder; needs O1). Proposed additions:

1. **Mac bridge shell** (before P24/P26 use it): `WKScriptMessageHandlerWithReply` named `utopia`, a typed message list, only for pages from `utopia-app://`; JS shim `window.utopiaMac` injected at document start; `src/utopia` detects it. Test with a fake bridge.
2. **Mac update path**: load the hosted web build (`apps.thetechcruise.com`) when online and cache it, falling back to the bundled copy; version shown in the menu; `scripts/mac.sh` stamps it. Check offline first launch and a stale cache.
3. **Mac menu bar**: View (reload, zoom), Window, Help; ⌘, opens Settings; ⌘N for new app. Small, in `main.swift`.
4. **Mac manual check list** in `docs/design/` or the script header: camera prompt, location, microphone, link, double-click file, reminder after quit, print, Drive sign-in, folder pick and relaunch, offline launch.
5. **Developer ID and notarization** (only if the app is given to others): `codesign` with a Developer ID, `notarytool`, stapled dmg. Needs a paid account; skip while the app is personal.
6. **Optional, later:** Keychain and Touch ID over the bridge so Mac secrets leave localStorage (P31 narrows the web case).

## Sources

- Apple, [Running your iOS apps in macOS](https://developer.apple.com/documentation/apple-silicon/running-your-ios-apps-in-macos)
- Apple, [Adapting iOS code to run in the macOS environment](https://developer.apple.com/documentation/apple-silicon/adapting-ios-code-to-run-in-the-macos-environment)
- Apple, [Choosing a membership](https://developer.apple.com/support/compare-memberships/) (free Apple Account: personal on-device testing)
- Apple Developer Forums, [Can Free Developer accounts be used to run iOS apps on M1 Mac?](https://developer.apple.com/forums/thread/667393) (2020-21, Xcode 12.2; not re-tested)
- Epic Games, [Test on Mac with Designed for iPad](https://dev.epicgames.com/documentation/unreal-engine/test-on-mac-with-designed-for-ipad-in-unreal-engine) (register the Mac; Personal Team 7-day re-sign)
- Expo, [Apple Developer Program explained: free vs paid](https://expo.dev/blog/apple-developer-program-explained-free-vs-paid)
- Expo, [Additional platform support](https://docs.expo.dev/modules/additional-platform-support/); [Screen orientation (SDK 58)](https://docs.expo.dev/versions/v58.0.0/sdk/screen-orientation)
- MacRumors, [Sideloading iOS apps no longer possible on M1 Macs](https://www.macrumors.com/2021/01/15/m1-macs-sideloading-ios-apps-no-longer-possible)
- Expo forums, [Portrait-only on iPhone, all orientations on iPad](https://forums.expo.dev/t/portrait-only-on-iphone-all-orientations-on-ipad/51136); [iPad on M1 Mac check](https://forums.expo.dev/t/is-there-a-way-to-check-whether-the-user-is-running-my-ipad-app-in-a-m1-chip-mac/58183)
