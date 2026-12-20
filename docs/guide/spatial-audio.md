---
title: Spatial audio
summary: Audio entities in a scene play from their place in the room.
---

# Spatial audio

Audio entities in a scene (`kind: "audio"`, `components.audio`: `volume`, `loop`, `spatial`, `refDistance`, `maxDistance`, `rolloff`) play from their place in the room.

- Web: `spatialAudio(ctx, doc, buffers)` in `packages/scene/audio.ts` drives one WebAudio panner per source.
- Native: `nativeAudioFrame(doc, listener)` returns one frame per update: the listener (position, forward, up) and per voice `gain` (inverse-distance, 0 past `maxDistance`), `pan` (-1 left to 1 right) and `position`. The schema is `NativeAudioFrame` in `packages/capabilities/audio3d`. iOS feeds it to AVAudioEnvironmentNode, Android to the platform spatializer.
- `spatial: false` sources play flat at `volume`, pan 0.
- A source without a pose is skipped on update instead of throwing.
