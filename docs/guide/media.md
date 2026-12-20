---
title: Media, trim and render
summary: Native trim and render ops (ADR 0084).
---

# Media: trim and render

Native ops `media.trim` and `media.render` (ADR 0084; args in contract `action.native-args`).

- `media.trim {src, from, to, into?}`: `to` must be after `from`, seconds.
- `media.render {src, to: mp4|m4a|wav|webm, width?, height?, kbps?, into?}`.
- Results: `{uri}`, `{error:"unsupported", op}` (no engine on this device, e.g. web) or `{error:"invalid", message}`.
- `packages/capabilities/media/ops.ts` holds the checks and a pure PCM-WAV trim (`trimWav`, clamps to the clip). Codecs for mp4/m4a/webm come from a platform engine handed to `mediaTrim`/`mediaRender`; no codec library is bundled (none in package.json).
- Wiring into `defineNative` happens in device.ts (not part of this lane).

## Studio family

Record, trim, mix and place clips with `clip-trimmer`, `multitrack-mixer` and `spatial-mix`. They come from `catalog/families/studio.template.json` and the specs in `catalog/variants/studio/` (`npm run gen:family catalog/variants/studio/<id>.json`). The feature matrix against GarageBand, Audacity and others is `catalog/families/studio.features.json`.
