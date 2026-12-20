---
title: Video bound to state
summary: Tie a video player to your app data (ADR 0085).
---

# Video bound to state

`Video` (and `Media` with a video URL) can tie its player to your app's data (ADR 0085):

```json
{ "id": "v", "component": "Video", "url": "file:///clip.mp4",
  "playing": { "@path": "/playing" }, "position": { "@path": "/pos" },
  "duration": { "@path": "/dur" }, "seek": { "@path": "/seek" }, "onEnd": { "event": { "name": "ended" } } }
```

- `playing`: the player writes it when playback starts or stops; set it to `true`/`false` to play or pause.
- `position`: seconds, written about every half second while playing.
- `duration`: seconds, written when the video loads.
- `seek`: write a number of seconds (finite, 0 or more) and the player jumps there. Other values are ignored.
- `onEnd`: an action that runs when playback ends.

A value is written only when it differs, so state and player cannot loop. A Video with none of these behaves as before. YouTube embeds and audio are not bound. The `video.seek` native op is registered but unsupported; use `seek`.
