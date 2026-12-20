# ADR 0084: Native-op registry entries for the 2.8 ops

- Status: Accepted — orchestrator under owner delegation 2026-12-17; necessity: primitive
- Date: 2026-12-17

## Context

ADR 0083 fixed the argument shapes of webrtc.call, media.render, media.trim, audio.spatial, video.seek, haptic and speak. Nothing registered the new op names, so an app using them failed as an unknown op.

## Decision

`packages/native/registry.ts` registers `webrtc.call`, `media.render`, `media.trim`, `audio.spatial`, `video.seek` (no permission yet) through `registerOps2_8()`, called once after the older ops register, with a default `run` that returns `{ error: "unsupported", op }`. Feature lanes (K11, K12, K13, R81) replace `run` with `defineNative` (a second call adds to the first). `haptic` and `speak` keep their existing runs. `app.config.ts` lists the op names in `extra.nativeOps` so a build can see them.

## Consequences

- Web and old builds answer a typed `unsupported`, never a crash.
- Additive; backward compatibility kept.
