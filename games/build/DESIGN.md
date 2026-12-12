# Build engine, and its kits

Per ADR 0028 and ADR 0026. **Build** is a sealed web game that plays any `game.build` JSON file. Five kits ship: **Brickyard** (a cottage to finish), **Keepfall** (a castle keep), **Starhopper** (a spaceship), **Spanwright** (a bridge with a load test) and **Open Yard** (free build for a shared room).

## Engine and kit: where the line is

| In the JSON (`games/build/schema.ts`) | In the engine (code) |
| --- | --- |
| baseplate (and holes), brick shapes, palette and materials, zones, challenge checks and load test, the starting build, theme, how-to text | `src/rules.js` (pure model: placement, undo, checks, load test, room merge), `scene.js` (three.js), `plan.js` (top-down canvas), `main.js`, shared `games/shared/` (bridge, XR, audio, UI) |

## One model, three views

| View | How |
| --- | --- |
| 3D | orbit camera, shadows, glossy bricks with studs, a ghost brick at the pointer |
| Plan | the plate from above: taller bricks lighter, zones dashed, holes as water; tap a square to place |
| AR / VR | the 3D `world` on a table (shared/xr.js). AR: a reticle, hidden until a tap, placed facing the player, pinch, twist, Tilt, Level, raise and lower, Move, Done, and a gesture is never a tap. VR: on a table, controller ray or Cardboard gaze. iPhone and iPad: AR Quick Look with a USDZ |

## Load test

A brick's support is the plate or the brick under each square. Along its long axis, the longest run of columns with no support is its overhang; it fails if that is more than `reach - floor(weights / 2)` (never below 1), or if nothing holds it. A pure function of the build, so every device agrees. Failing bricks turn red and sag.

## Shared room

State is one key per player: `{ adds: { n: [brick, x, z, level, colour, rot, t] }, dels: [ids] }` (shape and colour by index in the kit), about 30 bytes a brick. The shared build is every add minus every delete, replayed in time order; a brick whose spot is now taken is stacked on top. Nothing is lost (ADR 0022), writes never clash because each player rewrites only their own key, and the host's kit is the room's kit.

## Saves and scores

`utopia.save` keeps the build for each kit and which challenges are done; `utopia.score` submits 100 per check plus a leanness bonus (and 200 for a bridge that passes its load test).

## Accessibility

Light and dark kits; 44 px touch targets; every action has a button and a key (R turn, X remove, Ctrl+Z undo); the plan view needs no 3D; `prefers-reduced-motion` stills transitions.
