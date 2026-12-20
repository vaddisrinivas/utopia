# ADR 0083: Contracts for the 2.8 natives, per-record roles and relay-run automations

- Status: Accepted — orchestrator under owner delegation 2026-12-17; necessity: primitive
- Date: 2026-12-17

## Context

2.8 item #7 adds primitives no app can express today: video play/seek binding, spatial audio, media render/trim, AR physics, game haptics/speak, WebRTC calls, per-record roles, relay-run automations. Lanes R81-R84, K11-K15 build against one shared shape; `lane.sh` lets only CA* lanes edit `contracts/schemas.ts` and `spec/v3/`.

## Decision

Five new contracts, all additive (no existing contract changes, so no migration):
- `action.native-args` 1.0.0: `{native, args}` for webrtc.call, media.render, media.trim, audio.spatial, video.seek, haptic, speak.
- `app.video-bind` 1.0.0: `Video` props bound to state (playing, position, seek).
- `app.ar-physics` 1.0.0: bodies and gravity of an AR scene, persisted per scene.
- `data.record-roles` 1.0.0: owner/editor/viewer per row, enforced on merge.
- `action.relay-run` 1.0.0: an automation the relay runs with no phone awake (schedule or webhook).

Native op names reach the `native` enum when R83 registers them; this ADR defines argument shapes only. No code, no renderer or sync change.

## Consequences

- Later lanes validate against these schemas; a missed op needs a new CA lane.
- Old Utopia builds ignore the new ops (`needs` names what they lack).
- Backward compatibility kept.
- Lane DEL: removed unused export adapterSource (compute/rows.ts); no replacement needed.
