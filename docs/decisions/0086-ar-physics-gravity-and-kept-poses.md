# ADR 0086: AR physics: gravity and kept body poses in the native scene string

- Status: Accepted — orchestrator under owner delegation 2026-12-17; necessity: primitive
- Date: 2026-12-17

## Context
ADR 0083 defines `app.ar-physics` (gravity, per-body last pose, persist). The native scene string (`arScene`) carried bodies but no gravity and always the authored pose, so a toy that was knocked over reset on every session.

## Decision
- `arScene(doc, anchorPoses, physics?)` takes `{gravity?, poses?}`: `gravity` goes into the scene string (default `[0,-9.81,0]` when bodies exist); `poses[id]` replaces a body's authored position (the kept last pose).
- `arSceneJson(doc, physics?)` passes it through; the native view reads `gravity` (Android `ArPhysics`).
- Additive: scene strings without `gravity` read as before. Poses are stored by the app per scene key; no new store.

## Consequences
iOS RealityKit keeps OS gravity; the field is read but not applied there yet (not verified without a device).
