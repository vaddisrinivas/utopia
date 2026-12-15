# ADR 0023: 3D, AR, VR and games as building blocks

- Status: Accepted (owner: in 2.5; system AR viewers and in-app AR both in the first release). Game rules superseded by [ADR 0028](0028-games-as-json-on-engines.md); in-app AR with ViroReact superseded by [ADR 0049](0049-one-3d-ar-vr-engine.md)
- Date: 2026-12-12

## Context

The owner wants 3D, AR and VR to be fundamental to Utopia rather than features of a few apps, and wants real games and 3D apps. [ADR 0021](0021-apps-stay-data-only.md) still holds: apps are data, never code. So every piece below is a typed component or op in the shell, driven by JSON and gated like any other capability.

Today the kit draws in 2D only: Svg, Skia (a `Scene` with a time input), Rive, Lottie and VegaChart. `expo-sensors` and `expo-camera` are already installed.

## Decision

### Engine

One engine on every platform: **three.js on WebGPU**.

- Phones use `react-native-webgpu`, with Metal on iOS and Vulkan on Android. It needs the New Architecture, which SDK 58 already uses.
- Web and the Mac and Windows shells use the browser's WebGPU. three's `WebGPURenderer` falls back to WebGL2 where WebGPU isn't available.
- It loads lazily the first time a screen uses it, the same way Skia does. Where it can't run, the component says so in one line.

### Components (data only)

- **`Scene3D`.** Every prop is plain JSON bound to the app's values.
  - Nodes: primitives (box, sphere, plane, 3D text, a shape extruded from an SVG path), `model` (glTF or glb from the app's package or a declared host), lights, a camera (orbit, fixed or first-person), an environment preset, and materials taken from the theme.
  - Each node has a transform and an `onTap` that runs the existing actions.
  - Named glTF animation clips and the existing motion tweens animate it.
- **3D everywhere:**
  - Plot gets `3d` bar, scatter and surface modes.
  - Cards get a theme `depth` (tilt and parallax from the gyroscope).
  - A list item with a `model` field shows a live 3D thumbnail.
- **`Game`.** A `Scene3D` or Skia scene plus:
  - entities: a sprite or model with position and velocity
  - input bindings: tap, swipe, tilt, keys and gamepad
  - rules written in the existing function language: every tick, on collision, when a condition holds
  - physics: planck.js in 2D, cannon-es in 3D, both pure JS so they run on Hermes
  - sounds
  - scores stored as app data, so they sync, with turn-based multiplayer through shared apps

### AR and VR on every scene, with no work per app

- **View in AR:**
  - iOS AR Quick Look, given a USDZ that three's USDZExporter makes on the device.
  - Android Scene Viewer, given a glb from GLTFExporter.
  - In-app AR, with anchors, plane detection and image tracking, uses ViroReact (ARKit, ARCore and HorizonOS, on the New Architecture), in the same release.
- **View in VR:**
  - WebXR in the web build, for Quest and Vision Pro browsers.
  - On phones, a stereo split with gyroscope look-around (cardboard style).

### Limits

- Apps get no shaders and no scripts. A custom shader is code, so apps choose from material presets instead.
- glTF carries no scripts.
- Model size has a cap.
- Hosts come from the app's declared list and are shown on the consent screen.
- No emulators or ROMs. Starter games are originals in classic genres, never copies of existing games.

## Lanes (all in 2.5)

1. Engine and `Scene3D`, with the data contract every other lane builds on. Then, in parallel:
2. AR: system viewers, plus in-app AR with ViroReact (anchors, planes, image tracking).
3. VR: WebXR and cardboard.
4. The `Game` kit and physics.
5. 3D in existing components: Plot, card depth, model thumbnails.
6. Content: model gallery, solar system, molecule viewer, room planner (AR), 3D globe, six original games.

react-native-filament was considered as a second, native-only model viewer. It is left out so that one engine serves every platform; it can be revisited if three's glTF quality falls short on phones.

## Alternatives considered

- **react-native-filament.** Fast PBR glTF, but native only, with no web.
- **expo-gl with three.** Uses OpenGL ES, which is deprecated on iOS, and is slower.
- **Sandboxed game code** in a WebView or script. Rejected by ADR 0021.

## Consequences

- One new native module, `react-native-webgpu`, and three.js, about 700 KB minified and lazy loaded.
- Device checks gain a 3D screen on each device. A phone without Vulkan, if any, shows the one-line note.
