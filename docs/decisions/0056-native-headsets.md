# ADR 0056: Native apps on headsets: the phone builds as windows, immersive scenes through each OS's own scene API

- Status: Accepted
- Date: 2026-12-14

## Context

Headsets have run Utopia only as the web build in their browser (WebXR, [ADR 0049](0049-one-3d-ar-vr-engine.md)). The owner rule is that every feature is first-class on its platform, so each headset should get an installed app. Versions checked on 2026-12-14 (Maven, npm); nothing below is from memory alone, and what could not be checked is said so.

## Decision

One rule: the headset app is the phone app running as a window, plus an immersive view for `Scene3D` and `ARScene` fed by the files the one 3D engine already writes (`engine.arFiles("usdz"|"glb")`, `sceneExport.ts`). No second scene format, no new 3D engine.

| Headset | App | Immersive scene | State |
| --- | --- | --- | --- |
| Apple Vision Pro | The iPad build, "Designed for iPad" (`ios.supportsTablet`, already on) | RealityKit `ImmersiveSpace` and volume from the USDZ: `modules/utopia-ar/visionos/UtopiaImmersive.swift` | Window: works by Apple's compatibility layer, not run here. Immersive: compiles for `xros` and `xrsimulator`; not linked into any build (see below) |
| Samsung Galaxy XR (Android XR) | The Android app in Home Space, a panel | Jetpack XR SceneCore 1.0.0: `GltfModelEntity` in Full Space from the glb: `modules/utopia-ar/androidxr/UtopiaXrScene.kt` | Panel: manifest done (`plugins/headset.js`). Scene: compiles against SceneCore 1.0.0; in the build with `UTOPIA_HEADSET=1`; not run (no XR image or device) |
| Meta Quest (Horizon OS) | The same APK as a 2D panel app | Not native yet: WebXR in Quest Browser (kept) | Manifest done: models, 6DoF not required, panel size |
| Pico | The same APK, if Pico OS runs it | Not native: WebXR in Pico Browser | Not verified; no manifest keys of Pico's own are used because none were found in documentation we could read |

### Vision Pro

- **Window: the iPad build.** visionOS runs iPad apps unchanged; Apple's App Store Connect lets the owner opt the app in or out. Nothing to build. What a compatible app lacks: ARKit world tracking and the main camera (no app access without an enterprise entitlement), so `modules/utopia-ar` answers `support() = "no"` when `ProcessInfo.isiOSAppOnVision` (iOS 26.1 and later, checked in the SDK header) and the scene falls back to WebXR or the Quick Look link. Camera-based ops (scan, pickImage) have no camera there and use the file and photo pickers.
- **A real visionOS target: not now.** The maintained route is `@callstack/react-native-visionos` (MIT), whose npm `latest` is **0.79.6** (peer `react ^19`), `next` 0.77.0-rc.1, modified 2026-11-27. The shell is on `react-native` 0.88.2 and Expo 58: the fork is nine minors behind, and Expo's own packages (`expo-modules-core`, the prebuild) have no visionOS platform. A target now means freezing the shell on RN 0.79 for every platform or keeping a second RN. Rejected until the fork reaches the shell's RN minor; the trigger is `npm view @callstack/react-native-visionos version` matching `react-native`.
- **Least-code immersive path meanwhile.** `UtopiaImmersive.swift` is plain SwiftUI and RealityKit (no RN): `UtopiaImmersive.scenes` adds an `ImmersiveSpace` (mixed or full) and a volumetric `WindowGroup`; `UtopiaImmersiveModel.shared.show(url:ids:)` takes the USDZ and node ids and reports a pinch on node `n<i>` as `ids[i]`, the same contract as the phone view. It goes into either a visionOS target of the shell when the fork catches up, or a small native visionOS companion launched from the iPad build through a `utopia://` link (a SwiftUI app of about 60 lines, same App Group for the file). The second is not built: it needs a visionOS app target in the Xcode project and a signing decision.

### Android XR

- **Panel.** Existing Android apps run in Home Space unmodified, as one panel; the manifest declares `android.software.xr.api.spatial` and `android.hardware.vr.headtracking` as not required so Play keeps it installable, and a default window size.
- **Scene.** SceneCore (`androidx.xr.scenecore:scenecore:1.0.0` and `androidx.xr.runtime:runtime:1.0.0`, Apache-2.0, both stable; Compose for XR is at 1.0.0-rc01) loads a glb with `GltfModel.create(session, uri)`, places it with `GltfModelEntity.create`, and `Scene.requestFullSpaceMode()`. Needs API 34, so it is built only with `UTOPIA_HEADSET=1`, which also sets `minSdkVersion` 34 (`app.config.ts`); phone builds keep minSdk 26 and none of these libraries. Compose for XR (`SpatialPanel`, orbiters) is not used: the shell's one window needs no spatial layout, and it would add Compose to a View-based shell (the same reason ADR 0049 declined Compose `ARScene`).
- **Not done:** taps on nodes (SceneCore `InteractableComponent`), hooking `UtopiaXrScene.show` to the module's JS surface, and the `PROPERTY_XR_ACTIVITY_START_MODE` property (the default is already Home Space). They need a device to check.

### Quest and Pico

- **Quest.** Horizon OS runs Android APKs: a panel app needs `com.oculus.supportedDevices` (`quest2|questpro|quest3|quest3s`, per Meta's manifest page), and `android.hardware.vr.headtracking` not required (Meta: a panel app runs in both 3DoF and 6DoF). Meta's own example for a panel is 1024 by 640 dp. All three are in `plugins/headset.js`. **Alternatives:** Meta Spatial SDK (`com.meta.spatial:meta-spatial-sdk` 0.15.0, a Kotlin ECS with glTF and panels) would give a native scene; it is a second scene runtime beside SceneCore for the same glb, so it waits until a person with a Quest asks for scenes outside the browser. OpenXR directly: rejected (an engine of our own). The PWA through the Horizon Store: possible, but it is the web build we already have, in the browser.
- **Pico.** Pico OS is Android-based and OpenXR; the same APK is likely to install, but we found no Pico manifest requirements to read, so nothing Pico-specific is declared and no claim is made. The Pico Store review is the check.
- Orientation: `app.json` locks the app to portrait. Meta and Android XR size the panel as a window; if either ignores the lock, the layout is the tablet layout. Not verified here.

## Standard and library considered

Android XR SceneCore (used); Meta Spatial SDK (waits); `react-native-visionos` (waits); OpenXR via `android-openxr` or Unity (rejected, an engine); WebXR (kept, the fallback everywhere); `@google/model-viewer` (no native).

## Alternatives considered

A visionOS target by forking the shell onto `react-native-visionos` 0.79.6 (breaks every other platform's RN); Capacitor or Unity headsets (a second shell); doing nothing (the browser stays the only app, no store presence on Vision Pro or Galaxy XR).

## Consequences

- Headset column of the first-class matrix: `ARScene` and `block:ar` go from web to native (35 native cells, from 33), counted only because the code for both OSes is in the repo; the visionOS half is not linked into a build, so read that cell as "the code exists and compiles", not "ships". Every other headset cell stays "the headset's own browser".
- Android phone builds are unchanged except the not-required features, one meta-data and a window size.
- Proof run here: `expo prebuild` with `UTOPIA_HEADSET=1` (manifest and minSdk 34 checked); `swiftc -emit-object` for `xros` and `xrsimulator` (Xcode 27.2 SDKs); a standalone Gradle library compiling `UtopiaXrScene.kt` against SceneCore 1.0.0 (`review/headset/proof.md`). No visionOS simulator runtime or Android XR system image is installed on this Mac, so nothing ran; no physical device was touched.
- Release: a headset APK is `UTOPIA_HEADSET=1` plus the usual Android build; it is not attached to the release workflow.
