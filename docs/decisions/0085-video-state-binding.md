# ADR 0085: Video bound to app state

- Status: Accepted — orchestrator under owner delegation 2026-12-17; necessity: primitive
- Date: 2026-12-17

## Context

ADR 0083 fixed `app.video-bind`: `playing`, `position`, `duration`, `seek` on `Video`. The renderer ignored them, so an app could not show a scrubber, pause from a button or jump to a chapter.

## Decision

`Player` in `src/renderer/kit.tsx` binds to expo-video: the player writes `playing`, `position` (every 0.5 s) and `duration`; a `playing` change from state plays or pauses; a changed `seek` (finite number, clamped to >= 0) sets `currentTime`. Writes happen only when the value differs, so state and player cannot loop. `onEnd` runs when playback ends. No new dependency; the `video.seek` native op stays unsupported (state binding covers it). Backward compatible: a Video with no binding is unchanged.

## Consequences

Apps get scrubbers and chapter jumps from data alone. YouTube embeds and images are not bound.
