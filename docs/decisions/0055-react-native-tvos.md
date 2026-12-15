# ADR 0055: Apple TV and Android TV from react-native-tvos, in a TV build only

- Status: Proposed
- Date: 2026-12-14

## Context

[ADR 0034](0034-tv.md) kept Apple TV as a screen (AirPlay of `?tv=1`) and named three conditions for a native tvOS target: a build profile that does not touch phone builds, a tvOS build on the build machines, and our native modules built against tvOS. This ADR checks them. The owner's rule is that every platform is first-class ([first-class matrix](../reference/first-class.md)); its `tv` column shows the worse of Android TV and tvOS, so Apple TV at "fallback" holds the whole column back.

Checked on 2026-12-14, Expo SDK 58 and React Native 0.88.2:

- **The fork.** `react-native-tvos` (MIT) has a 0.88 line: `0.88.1-0` (the `0.88-stable` tag; there is no 0.88.2). `@react-native-tvos/config-tv` 0.1.7 (MIT) accepts Expo 52 and later. Expo documents both for TV.
- **The machine.** The tvOS 27.2 SDK and simulator SDK are installed. The tvOS simulator *runtime* is not (`xcrun simctl list runtimes` shows none), so a tvOS build compiles and links but cannot be launched here. An Android TV emulator image (`android-34/android-tv`, AVD `utopia-tv`) is installed.

## Decision

- **Apple TV and Android TV are one TV build from react-native-tvos.** `npm run build:tv -- ios|android [--build]` (`scripts/tv.mts`) copies the repo to `.tv-build/`, clones `node_modules`, sets `react-native` to `npm:react-native-tvos@0.88.1-0` *in the copy* and runs `EXPO_TV=1 expo prebuild`. Phone, Mac, web and watch builds keep stock `react-native` 0.88.2: the working tree's `package.json` never names the fork. Revisit the pin each time `react-native` moves a patch: the fork is `0.88.1-0` against our `0.88.2`.
- **`@react-native-tvos/config-tv` is in `app.json` for every build and does nothing without `EXPO_TV=1`.** With it on, it makes the Xcode project a tvOS target (`SDKROOT = appletvos`, tvOS pods) and builds the layered Apple TV app icon and the Top Shelf images from `assets/tv/` (the icon on the app's background colour, made once with ImageMagick from `assets/android-icon-foreground.png`; the Top Shelf shows that banner, not live content), and on Android adds the Leanback launcher category and drops the portrait lock. The banner stays ours (`plugins/surfaces.js`).
- **Modules with no tvOS build are left out of the tvOS build, not allowed to break it.** Expo autolinking skips an Expo module whose podspec has no tvOS slice and says so (`was not linked: supports iOS but target is tvOS`); React Native autolinking does the same for the community libraries. JavaScript still imports them, so `metro.config.js`, when `EXPO_TV=1`, resolves each name in `scripts/tvos-off.json` to `scripts/tv-off.cjs` on iOS: a call returns `null`, a component draws nothing. Plugins that add targets, entitlements or native code a TV lacks (`scripts/tv.mts` `DROP`: the Apple Watch and widget targets, share extension, CarPlay, HealthKit, NFC, BLE, speech, quick actions, and `plugins/voice.js` and `plugins/modes.js`, whose Siri, App Intents, Spotlight and Focus Swift files do not compile for tvOS) are dropped through `UTOPIA_DROP`, which `app.config.ts` already reads. The device descriptor already tells apps a TV has no camera, haptics, sensors or health (`packages/runtime/descriptor.ts`, `scripts/first-class.mts` `TV`).
- **Focus.** react-native-tvos moves focus natively on both: tvOS's focus engine and Android's focus search. Every `Pressable` is focusable on tvOS. `TVRoot` (`src/shell/tvKeys.ts`) wraps the app in a `TVFocusGuideView` with `autoFocus`, so focus lands on the first control and crosses the gaps between rows. Menu (tvOS) and Back (Android TV) reach expo-router through React Native's back handler, so nothing is installed for them (`installTV` stays empty). `isTVOS()` (`packages/device/tv.ts`) is the one way to tell Apple TV from Android TV.
- **Not in this change** (renderer lane, `src/renderer`): `hasTVPreferredFocus` on the first card of each row, a focused-card lift and scale on tvOS (`onFocus`/`onBlur` styling), and live Top Shelf content (a Top Shelf extension). Play/pause on a video is handled by `expo-video`'s native controls.
- **Android TV.** The same copy with `android`: the manifest gets the Leanback launcher category, `android:banner` (`plugins/surfaces.js`), touchscreen not required, and no portrait lock. Built with `gradlew :app:assembleDebug` (arm64), installed on the `utopia-tv` emulator (Android 14 TV image), started from the Leanback launcher intent, and drawn on the TV home by Metro (`review/tv/androidtv-home.png`). The copy needs `npm install --legacy-peer-deps`: a peer range like `>=0.59` does not match the fork's prerelease version `0.88.1-0`, and npm otherwise adds a second, real `react-native` that breaks startup ("property is not writable").
- **Checks.** `scripts/first-class.mts` reads the fork's name in `config-tv` and `scripts/tv.mts` for the tvOS cells; `test/tv.test.ts` checks the drop list and stub list name real plugins and dependencies and that the working tree stays on stock `react-native`.

## Module status on tvOS

Linked (built for tvOS): `expo`, `expo-audio`, `expo-background-task`, `expo-blur`, `expo-constants`, `expo-crypto`, `expo-device`, `expo-file-system`, `expo-font`, `expo-image`, `expo-keep-awake`, `expo-linear-gradient`, `expo-linking`, `expo-localization`, `expo-media-library`, `expo-network`, `expo-secure-store`, `expo-sqlite`, `expo-status-bar`, `expo-system-ui`, `expo-task-manager`, `expo-text-extractor`, `expo-video`, `@react-native-community/netinfo`, `@shopify/react-native-skia`, `lottie-react-native`, `react-native-reanimated`, `react-native-worklets`, `react-native-svg`, `react-native-screens`, `react-native-gesture-handler`, `react-native-safe-area-context`, `react-native-nitro-modules`, `react-native-webgpu`.

Left out, stubbed in the bundle: `expo-battery`, `expo-brightness`, `expo-calendar`, `expo-camera`, `expo-clipboard`, `expo-contacts`, `expo-document-picker`, `expo-haptics`, `expo-image-picker`, `expo-local-authentication`, `expo-location`, `expo-notifications`, `expo-print`, `expo-quick-actions` (its podspec lists tvOS but its code uses UIKit shortcut APIs tvOS does not have: `xcodebuild` fails on it, so the TV copy lists it in `expo.autolinking.exclude`), `expo-sensors`, `expo-share-intent`, `expo-sharing`, `expo-speech`, `expo-speech-recognition`, `expo-web-browser`, `expo-widgets`, `react-native-webview` (so sealed web games and embeds), `@react-native-community/slider`, `@react-native-community/datetimepicker`, `react-native-nfc-manager`, `react-native-ble-plx`, `@kingstinct/react-native-healthkit`, `react-native-health-connect`, `rive-react-native`, and `@bacons/apple-targets` (watch, widget and share targets).

Ours: `modules/utopia-voice`, `utopia-ar`, `utopia-modes`, `utopia-nearby` and `utopia-watch` read their native side with `requireOptionalNativeModule`, so on tvOS they are absent and answer "not here"; `utopia-pin` and `utopia-sms` are Android only.

## Why

- It is the route Expo documents, and the only one that gives a real tvOS target; the fork is MIT.
- Keeping the swap in a copy meets ADR 0034's first condition: the phone build cannot regress.
- Autolinking already separates what builds for tvOS from what does not; the only code we add is the list of names the JavaScript bundle must not resolve.

## Alternatives considered

- **The fork for every build.** Rejected again: phones would run a patch behind for no gain.
- **Keep Apple TV as a mirrored screen.** Works, but holds the matrix's `tv` column at "fallback" and has no installed app or remote.
- **A tvOS target with no fork** (UIKit/SwiftUI shell). A second shell to keep, against ADR 0036.

## Consequences

- A tvOS build is a separate artefact built on a Mac with the tvOS SDK. Release gating is in [release.md](../maintainer/release.md): an Apple TV build is not part of the phone release until a person has run it on a tvOS simulator or Apple TV, because no runtime was available here. What is proven (2026-12-14): `EXPO_TV=1 expo prebuild` makes a tvOS project, `pod install` resolves, `xcodebuild -sdk appletvsimulator` ends with BUILD SUCCEEDED, and `expo export -p ios` bundles the JavaScript with the stand-ins. Not proven: launching on a tvOS simulator or Apple TV. Found on the way, on stock builds too and not part of this change: `bwip-js`'s React Native build imports `react-zlib-js`, which is not a dependency, so `expo export -p ios` fails, and a device bundle fails at import under Hermes. The TV checks stubbed `bwip-js` in the scratch copy. It needs its own fix (a `react-zlib-js` dependency that works under Hermes, or a stub on native).
- Features that depend on a stubbed module do nothing on Apple TV until a tvOS-capable replacement exists; sealed web games need `react-native-webview`, which has no tvOS support.
- Accepting this moves the `tv` column of the matrix; reversing it needs a new ADR.
