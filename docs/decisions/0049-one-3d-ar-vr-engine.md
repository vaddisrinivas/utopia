# ADR 0049: One 3D, AR and VR engine: three.js, WebXR and the system viewers

- Status: Accepted (amended by lane X3: native AR views, below)
- Date: 2026-12-14

## Context

[ADR 0023](0023-3d-ar-vr-games.md) chose three.js for 3D and VR, and ViroReact (`@reactvision/react-viro`) for in-app AR on phones. That left two engines:

- **Ours:** `scene3dEngine.ts` (three.js on WebGPU, WebGL2 on the web) draws `Scene3D`, `Plot3D` and `Thumb3D`, and already starts WebXR `immersive-vr` and `immersive-ar` sessions (hit-test reticle, anchors, controllers, gaze), a phone cardboard split screen, and the "View in your room" links (AR Quick Look with a `usdz`, Scene Viewer with a glb).
- **Viro:** a native scene graph with its own material, light, text and glTF loader, reached through `ARScene` (`ARPlayer.tsx`, `arSupport.ts`, `plugins/ar.js`, a config plugin and a manifest stub). It has nothing on the web, a second node-to-object mapping to keep in step with `Scene3D`, and it is a native module that changes with each Expo SDK.

Games under `games/shared/xr.js` already use WebXR on the same three.js. Phase 4 "Immersive" of the roadmap says: three.js and glTF scenes as JSON, VR and AR through WebXR, iOS AR through Quick Look, no native 3D code.

## Decision

One engine on every platform: **three.js, scenes as JSON, glTF for models**.

- **`ARScene` is a `Scene3D` with `viewInRoom` on.** Same `nodes`, `lights`, `onTap`, metres. The app file format is unchanged, so every existing app stays valid. The permission `ar` and its host and 25 MB gates stay (`arStart`).
- **VR and AR** use WebXR (`immersive-vr`, `immersive-ar`): Quest, Vision Pro, Android Chrome, and the phone and desktop browsers that have it.
- **iPhone and iPad AR** is AR Quick Look through a `rel="ar"` link to the model's `usdz`. A model with its own `usdz` uses that. Any other scene (primitives, text, glb-only models) is built into a USDZ on the device with three's `USDZExporter` (`packages/native/sceneExport.ts`, `sceneFile(root, "usdz"|"glb", key)`, plain bytes, no DOM, cached by scene hash, 25 MB cap, plain-sentence errors), and the web layer hands a blob URL to the `rel="ar"` link. The same function builds a glb with `GLTFExporter` for a native AR module.
- **Android app AR** opens Scene Viewer with the glb of a model. Scene Viewer is another app that fetches the `file=` over https, so it cannot read a blob, data or app-file URL; a scene we build has no https address, so Android keeps WebXR in Chrome for it (and a native AR module can take the glb bytes from `sceneFile`).
- **Deleted:** `@reactvision/react-viro`, its config plugin entry, `plugins/ar.js`, `ARPlayer*`, `arSupport*`, the `ar` build-profile entry.
- Plots, thumbnails and games stay on the same engine; nothing new is added.

## Standard and library considered

- **WebXR Device API** (W3C): the standard for VR and AR in a browser. Used.
- **glTF 2.0 / USDZ** (Khronos / Apple): the model formats. Used.
- **three.js** (already a dependency, 0.187): `WebGPURenderer`, `GLTFLoader`, `USDZExporter`, `XRControllerModelFactory`. Used.
- **`@google/model-viewer`:** a web component over three.js that gives WebXR, Scene Viewer and Quick Look for one model. Good for "show this one model", but it has no scene graph of ours (primitives, text, extrusions, tap actions, plots), so we would run it next to our own engine, which is the problem we are removing. Kept as the fallback if our Quick Look path proves worse than its.
- **ViroReact:** native ARKit, ARCore and Horizon OS with plane detection, image tracking and occlusion. Maintained, but native only, a second scene format and engine, no web, and a config plugin to carry every SDK. Removed.
- **Babylon.js:** full engine with WebXR and a good inspector. A second engine and about three times three's size, and the ecosystem we already depend on (glTF tools, game libraries) is three. Rejected.
- **A-Frame:** declarative HTML over three.js. Its markup is code-shaped DOM, not our JSON, and it needs a DOM that React Native does not have. Rejected.
- **react-three-fiber:** React renderer for three. Adds a reconciler for scenes we already describe as data; no new capability. Rejected.
- **react-native-filament:** native only. Rejected in ADR 0023 and unchanged.

## Why no better way

The only features Viro had that the web path lacks are native: ARKit plane detection and image tracking on iPhone. No standard exposes them to a web page (WebXR image tracking is behind a flag in Chrome and absent in Safari), so any way of keeping them means native 3D code in the shell, which ADR 0036 rules out. The system viewers give iPhone and Android owners the same "put it in my room" result with a better tracker than an app could ship, and no scene or code of ours runs on that side.

## Consequences

By platform, after this change:

| Platform | 3D | VR | AR |
|---|---|---|---|
| Android Chrome (web, PWA) | yes | cardboard | WebXR: tap to place, real size, move, turn, scale |
| Android app | yes (WebGPU) | cardboard | Native view (ARCore + SceneView): tap to place, real size, move, turn, scale, pictures, depth occlusion, node taps; Scene Viewer where ARCore is missing |
| iPhone and iPad (Safari) | yes | cardboard | Quick Look for any scene: the model's `usdz`, else one built on the device; no tap-to-place scene of our own |
| iPhone and iPad (native app) | yes | cardboard | Native view (ARKit + RealityKit): tap to place, real size, move, turn, scale, pictures, people and LiDAR occlusion, node taps |
| Quest, Vision Pro | yes | WebXR | WebXR |
| Mac, Windows, other desktops | yes | WebXR if a headset is attached | none; the scene stays a 3D view |
| TV, watch, car, runner | not shown, as before | | |

What phones lose, honestly:

- **iPhone: native plane detection and live placement of our own scene.** Viro put a primitive-built scene on ARKit planes, with drag, pinch and twist. Now Safari on an iPhone opens the scene, built into a USDZ, in Quick Look (placement and gestures, no `onTap`, animations or text-as-data updates inside it; materials map to USD's preview surface, so glow and wireframe are approximate).
- **Image tracking, gestures and `onTap` in AR** are real in the native views (below); on Quick Look, Scene Viewer and the web, pictures are not tracked and `anchor: "image:<id>"` is placed on a surface like the rest.

Gains:

- One scene format, one materials and lights path, one set of tests; about 230 lines of native glue and a native dependency removed; no Expo-SDK upgrade work for AR; `ARScene` now works on the web and on headsets.
- The app stays a thin shell (ADR 0036): AR is data plus a standard.

`ARScene` targets are now phone, tablet, desktop, web and headset (WebXR on headsets and web; elsewhere it stays a 3D view); the shell still hides AR where unsupported. Open: a headset-class "AR on Vision Pro in Safari" check; Quick Look from the native iOS app for a built scene. Supersedes the in-app AR paragraph of ADR 0023.

## Amendment: native AR views (lane X3)

The owner's rule is that every feature is first class on its platform, so the iPhone, iPad and Android apps get a native AR view. It is a thin renderer, not a second scene format: `modules/utopia-ar` (Expo Modules API) shows a full-screen view over files the one three.js engine writes.

- **Data path.** `engine.arFiles("usdz"|"glb")` (sceneExport.ts) writes one file per anchor ("plane", or "image:<id>"), each node named `n<i>` and an `ids` list to map a tap back; `src/renderer/arNative.tsx` saves them to the cache with the tracked pictures, asks for the camera, and mounts the view. Same `nodes`, `lights`, `onTap` and `images`, so no app changes.
- **iOS and iPadOS:** `ARView` (RealityKit) over ARKit world tracking; plane detection per `planes`, a coaching overlay, tap-to-place with a raycast, `installGestures` (move, turn, scale) when `gestures` is on, `ARReferenceImage` image anchors, people occlusion and (LiDAR) scene-reconstruction occlusion where the device supports them; a tap on a node reports its id.
- **Android:** SceneView `ARSceneView` (`io.github.sceneview:arsceneview` 2.3.4, Apache-2.0, built with Kotlin 2.2 like React Native 0.88; 3.x and later need Kotlin 2.3 and 2.4) over ARCore: plane finding per `planes`, tap-to-place anchors, editable nodes for `gestures`, an `AugmentedImageDatabase` for `images`, depth mode and depth occlusion where supported. `com.google.ar.core` is `optional` in the manifest (`plugins/ar.js`), so the app installs on phones without ARCore; the module's `support()` answers ready, install (ARCore can be installed from the Play Store, the view asks) or no, and "no" keeps the Scene Viewer button.
- **Considered:** ViroReact again (rejected above, a second scene format); `expo-three` AR (camera feed only, no tracking); Google's Compose `ARScene` (needs Compose in a View-based shell, no gain over its View). Verified by compiling both native sides; running AR needs a device (ARKit and ARCore do not run in the simulators).
