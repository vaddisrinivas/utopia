---
name: build-kit
description: Write a Build kit: one JSON file the Build engine plays as snap-together bricks in 3D, AR, VR and from above. Use when the person asks for a brick-building kit or challenge (a castle, a spaceship, a bridge with a load test, a free build to share), or to change Brickyard, Keepfall, Starhopper, Spanwright or Open Yard.
---

# Writing a Build kit

A kit is **one JSON file**. It holds no code: the Build engine (`games/build/`) reads it and supplies the 3D view, AR and VR, the plan view, touch, mouse and keys, saves, scores, and a shared room where friends build on the same plate. The file is the `game.build` contract: `games/build/schema.ts`, with goldens in `contracts/goldens/game.build/1.0.0/` (the five shipped kits in `games/build/games/*.build.json`). Check a file with `parseBuildKit`.

## The shape of a file

```json
{
  "v": 1, "id": "my-kit", "name": "My Kit", "tagline": "One line.", "credit": "Who made it",
  "baseplate": { "size": 24, "color": "#3fa66a", "voids": [[-12, -2, 24, 5]] },
  "bricks": { "2x4": { "size": [4, 2], "height": 3 }, "plate2x2": { "size": [2, 2], "height": 1 }, "tile2x2": { "size": [2, 2], "height": 1, "studs": false } },
  "palette": { "brick": "#c8553d", "glass": "#9ad1ff", "glow": "#4cc9f0" },
  "materials": { "glass": { "opacity": 0.55, "rough": 0.05 }, "glow": { "glow": true } },
  "zones": [ { "id": "north", "label": "North bank", "at": [-4, -6], "size": [8, 4] } ],
  "challenge": { "title": "...", "goal": "...", "checks": [ { "kind": "count", "color": "glow", "min": 4 } ], "test": { "reach": 4, "weights": 4 } },
  "build": [ { "brick": "2x4", "x": -2, "z": -5, "level": 0, "color": "brick", "rot": 90 } ],
  "theme": { "mode": "light", "sky": ["#cfe9ff", "#eaf3e6"], "accent": "#3d5a80" },
  "text": { "rules": ["..."], "coach": ["..."] }
}
```

- The plate is centred: `size` 24 runs from -12 to 12. `(x, z)` of a brick is its corner with the smallest numbers; `size` is `[across x, deep z]` and `rot` 90 or 270 swaps them. `level` counts plates (a brick is 3). Names are letters, digits and dashes.
- `voids` are holes (a river): nothing can rest on them, but a brick may reach out over one from a bank.
- A **colour** can be glass (`opacity`) or glow (`glow: true`).

## Checks

- `count`: at least `min` bricks, optionally of one `brick` shape or one `color`.
- `height`: the build reaches `min` plates.
- `link`: bricks join zone `from` to zone `to` through touching bricks (side by side, or stacked). Zones are named in `zones`.
- `challenge.test` (needs a `link` check): a **load test** the player runs with a button. A brick may hang at most `reach` studs past what holds it up, one stud less for every two `weights`; the bricks that fail turn red. Design the gap so it takes corbelling: with reach 4 and 4 weights a brick may hang 2 studs, so a 5-stud river needs three courses, each reaching further.
- Score: 100 a check, and a bonus for using fewer bricks once all are done. Leave `checks` empty for a free build.

## Rules of thumb

1. A start build gives the player something to finish; it must not overlap itself and must stay on the plate (the checker names each).
2. Fewer, more useful shapes beat a huge tray; keep to 6 to 10 shapes and 8 to 14 colours.
3. Start builds stay under about 150 bricks; the file stays small and a room's 64 KB is for the players.
4. A kit is shared as is: friends in a room play the host's kit. Their adds and deletes are merged by time, and two bricks on one spot are stacked; nothing is lost.
5. **Original names and looks only.** Never name or style a kit after an existing one.

## Where it plays

3D with orbit (mouse, touch, keys); **Plan** from above; **AR** on a phone with WebXR (a reticle finds a surface, nothing shows until a tap, placed facing you; pinch to resize, twist, Tilt, Level, raise and lower, Move, Done; a gesture never places a brick); **VR** on a headset (the build on a table; controller or Cardboard gaze); on iPhone and iPad, **AR Quick Look** with a USDZ of the build. The file is data, so an unreviewed kit can run.
