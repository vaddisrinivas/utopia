---
name: move-routine
description: Write a Move routine: one JSON file the Move engine plays as a rhythm workout in 2D, 3D, VR and AR. Use when the person asks for a workout, warm-up, boxing, dance or stretch routine, or to change Pulse Run, Ember Start, Jabline, Neon Steps or Slow Tide.
---

# Writing a Move routine

A routine is **one JSON file**. It holds no code: the Move engine (`games/move/`) reads it and supplies the lanes view on the phone screen, the 3D stage, VR (the controllers are your fists), AR (the stage placed in your room, targets arriving toward you), keys, music, saves and scores. The file is the `game.move` contract: `games/move/schema.ts`, goldens in `contracts/goldens/game.move/1.0.0/` (the five shipped routines in `games/move/games/*.move.json`). Check a file with `parseMoveRoutine`.

## The shape of a file

```json
{
  "v": 1, "id": "my-routine", "name": "My Routine", "tagline": "One line.", "kind": "cardio", "bpm": 118,
  "lanes": [ { "id": "LH", "hand": "left", "x": -0.35, "y": 1.45, "key": "d", "label": "L high" } ],
  "colors": { "left": "#33e1ff", "right": "#ff4fd8", "bar": "#ffd34d", "floor": "#1b1446", "fog": "#0a0820" },
  "target": { "shape": "orb", "size": 0.15 }, "travelBeats": 4,
  "sections": [ { "name": "Build", "beats": 64, "every": 1, "pattern": ["LH", "RH", "LL", "RL"], "bars": 16, "doubles": 6 } ],
  "scoring": { "perfect": 100, "good": 60, "comboStep": 10, "comboMax": 8, "windowMs": { "perfect": 90, "good": 200 } },
  "levels": { "easy": { "tempo": 0.85, "window": 1.4, "thin": 2, "bars": false }, "normal": {}, "hard": { "tempo": 1.12, "window": 0.85 } },
  "effort": { "met": 7.5, "note": "Estimate from session length and intensity, not a measurement." },
  "music": { "kick": [1, 0, 0, 0], "hat": [0, 0, 1, 0], "bass": ["A1", "A1", "C2", "G1"] },
  "text": { "rules": ["..."], "coach": ["..."] }
}
```

- `kind`: `cardio`, `warmup`, `boxing`, `dance` or `stretch`.
- **Lanes** are where targets arrive: `x` metres left (-) or right (+) of the middle, `y` metres above the floor (a standing adult's chest is about 1.3, head 1.7), the hand that should hit it, and a keyboard key (never space, which ducks). Need at least one left and one right.
- **Sections** lay targets down on the beat: a target every `every` beats, taking lane ids from `pattern` in turn; `bars` puts a duck bar every n beats (0 or none for no bars); `doubles` makes every n-th target a pair, one for each hand.
- **Levels** (all three required): `tempo` multiplies bpm, `window` multiplies the hit windows (above 1 is kinder), `thin` keeps one target in n, `bars: false` drops the duck bars. Easy should be a real step down.
- `effort.met` is the metabolic equivalent for the session (a stretch is about 2.3, a brisk dance 5 to 6, boxing 9). The engine turns it into a kilocalorie **estimate** for a 70 kg person; always say so in `note`. Never claim it as a measurement.
- `music` is synthesised: four steps of kick and hat, and bass note names (`A1`, `F#2`).

## Rules of thumb

1. Start gently, build, peak, cool down. Add a section that rests at the end.
2. Keep lanes within comfortable reach: nothing above 2.1 m or below 0.2 m, and give `stretch` routines wide windows.
3. 4 to 6 lanes is plenty; keys on the home row.
4. Rules text says what hand and what key, in plain words; say "stop any time" for slower routines.
5. **Original names and looks only.** Never name or style a routine after an existing one.

## Where it plays

2D lanes (tap a column or press its key; hold Duck or Space); 3D stage; **VR** (punch the targets with the controllers; crouch to duck); **AR** on a phone with WebXR (a reticle finds the floor, nothing shows until a tap, placed facing you; pinch to resize, twist, Tilt, Level, raise and lower, Move, Done; tap targets as they arrive, Duck button; a gesture never counts as a tap).
