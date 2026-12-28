---
title: AR physics
summary: In the native AR view (phone apps) a scene's bodies are simulated and their last pose is kept per scene.
---

# AR physics

In the native AR view (phone apps) a scene's bodies are simulated and their last pose is kept per scene.

- Turn on `environment.physics` in the scene document and give an entity `components.physics` (`body`: static, dynamic or kinematic; `mass`, `restitution`, `friction`).
- The native view gets a `scene` string from `arSceneJson(doc, { gravity, poses })` (ADR 0086): `gravity` in m/s2 (default `[0,-9.81,0]`; the Android view applies the vertical part, iOS all of it from iOS 18 and the Earth's before that), and `poses`, the last kept position of a body by id, which replaces the authored position on the next session.
- With `persist.key` set, the view saves where things are (`arSaveWorld`); the app stores each body's last pose under the same key.
- Older scene strings without `gravity` read as before.

## Seeing the same thing as another person

Not built yet. Two phones with different world frames would agree on one shared anchor and send poses relative to it; see ADR 0105 (`docs/decisions/0105-shared-compute-federation-shared-ar.md`).
