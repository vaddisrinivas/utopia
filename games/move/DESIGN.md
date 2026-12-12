# Move engine, and its routines

Per ADR 0028 and ADR 0026. **Move** is a sealed web game that plays any `game.move` JSON file as a rhythm workout. Five routines ship: **Pulse Run** (cardio), **Ember Start** (warm-up), **Jabline** (boxing), **Neon Steps** (dance) and **Slow Tide** (stretch cooldown), each at Easy, Normal and Hard.

## Engine and routine: where the line is

| In the JSON (`games/move/schema.ts`) | In the engine (code) |
| --- | --- |
| tempo, lanes (position, hand, key), colours, target shape, sections, scoring, levels, effort, music, text | `src/chart.js` (pure: chart and judging), `view2d.js` (canvas), `scene.js` (three.js), `main.js`, shared `games/shared/` |

## One run, four views

| View | How |
| --- | --- |
| 2D | a column for each lane, targets fall to a ring; tap a column or press its key; Duck is Space or a held button |
| 3D | a stage with targets flying at you; tap a target or its ring |
| VR | the same stage at life size; the controllers are fists, a hit is a fist inside a target; crouching ducks |
| AR | the stage on your floor (shared/xr.js: reticle, hidden until a tap, placed facing you, pinch, twist, Tilt, Level, raise and lower, Move, Done, a gesture never counts as a tap); targets arrive over 4 m toward where you stand; tap a target; a Duck button |

## Judging

The clock is one `performance.now` timeline (paused by the menu), so every view agrees. A strike takes the nearest un-hit target in its lane inside the good window; closer than the perfect window is Perfect. A target that passes unhit is a miss and ends the streak. A duck bar passed while ducking scores; otherwise it ends the streak. The multiplier grows each `comboStep` streak, to `comboMax`.

## Effort estimate

`met * 3.5 * 70 / 200 * minutes`: an estimate from the routine's own intensity and the length for a 70 kg person, never a measurement and never personal data. Every results screen and every routine says so.

## Saves and scores

`utopia.save` keeps the best score for each routine and difficulty and the last difficulty; `utopia.score` submits the session's score.

## Safety and accessibility

Slow routines are generous; every routine says stop when anything hurts; every action has a button, a tap and a key; light mode is not needed because the stage is dark; VR crouch has a Space/Duck fallback.
