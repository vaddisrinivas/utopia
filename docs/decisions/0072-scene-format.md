# ADR 0072: One scene format for AR, VR, 2D and 3D

- Status: Accepted (owner, 2026-12-15: approved the 2.7 plan, "go alllanes")
- Date: 2026-12-15

## Context

Immersive apps are first class (owner directive): native ARKit and ARCore, WebXR headsets, WebGPU 3D, Skia 2D. Today `ar.tsx`, `arNative.tsx`, `plot3d.tsx`, `Scene3D` and `thumb3d.tsx` each take their own props, so an experience written for one viewer does not run on another. The 2.7 plan lanes L61 (format and viewers) and L62 (shared anchors, multi-person, persistent scenes, glasses) need one description every viewer reads.

## Decision

1. **A scene is JSON** validated by `spec/v3/scene.schema.json` (JSON Schema 2020-12). Top level: `version`, `mode` (`2d`, `3d`, `ar`, `vr`), `assets`, `anchors`, `entities`, `interactions`, optional `environment` and `persist`.
2. **Assets** are glTF 2.0 (`.glb`/`.gltf`) for 3D, images, audio, video, by URI or content hash. No custom model format.
3. **Anchors** say where the scene attaches: `world` origin, `plane` (horizontal, vertical), `image` marker, `face`, `hand`, `geo`, or `shared` (a shared anchor id, L62). A viewer that lacks an anchor kind falls back to the nearest it has and says so.
4. **Entities** form a tree: id, `parent`, transform (position, rotation quaternion, scale), `asset`, `kind` (model, text, shape, light, camera, audio, group, ui), `material`, `components` (open map for viewer extensions, ignored if unknown).
5. **Interactions** are data: a `trigger` (tap, gaze, grab, proximity, voice, timer) on an entity runs an `action` (the app's action in A2UI form, or a built-in: animate, set, play, spawn, remove). No code in a scene.
6. **Thin viewers**, one per platform, each only draws and reports input: ARKit with RealityKit (iOS, visionOS); ARCore with Filament or Sceneform successor (Android); WebXR with three.js (headset and browser); a 2D fallback on Skia for phones without AR and for tests. A viewer reads the scene, draws it, and sends interaction events to the app; the app owns state.
7. **Later, L62**: shared anchors (cloud or peer anchors), multi-person scenes over the sync session, persistent scenes (`persist`: the scene and its anchors come back where left), and glasses viewers. The schema reserves `shared` anchors and `persist` now so L62 adds no breaking change.
8. **Package** `packages/scene` (new, L61) holds the types, validator, scene-to-viewer adapters and the 2D fallback; viewers live in `modules/` as native code behind `packages/native/registry.ts` ops.

## Why

glTF is the open, widely tooled 3D standard; JSON scenes need no new runtime and are diffable, signable (ADR 0068) and easy for the AI to write. Thin viewers keep native code small and let one test suite run on the 2D fallback.

## Alternatives considered

- USDZ as the base: Apple-first, weak on Android and web.
- Per-platform scene code: three formats to keep in step.
- Embed a scene graph library's own format (three.js JSON): ties the data to one viewer.
- Scripts inside scenes: breaks signing and the sandbox rules (ADR 0071).

## Consequences

- L61 builds the package, validator and first viewers; L62 adds sharing and persistence on the same schema (minor version).
- `ar.tsx`, `plot3d.tsx` and `thumb3d.tsx` move to the format after R1 decouples them (ADR 0070).
- Scene `version` follows the version policy of ADR 0069; viewers ignore unknown `components`.
- Governs lanes: L61, L62; touches L59 (watch, TV, car viewers) and L43 (widget previews).

## Note (R7, 2026-12-15)

`plugins/appleLlmSpotlight.js` is a temporary prebuild patch: @react-native-ai/apple 0.13.0 compiles `SpotlightSearchTool`, which the Xcode 27.2 SDK does not define, so the full iOS scheme failed. Remove the plugin (and its `app.json` entry) when upstream builds on the current SDK.

Removed in 2.8.8: nothing imported @react-native-ai/apple (on-device AI goes through modules/utopia-voice), so the package and the patch plugin are gone.
