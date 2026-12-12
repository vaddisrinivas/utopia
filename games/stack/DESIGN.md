# Stack engine, and its games

Per ADR 0028 (an engine is code, a game is data) and ADR 0026 (sealed, bridge only). **Stack** is a sealed web game that plays any `game.stack` JSON file. Five ship: **Gemfall** (classic), **Pentaflow** (twelve pentominoes), **Prismdrop** (gem matching), **Quickfall** (a 40-row sprint, light theme) and **Rubble Race** (two players in a room).

## Engine and game: where the line is

| In the JSON (`games/stack/schema.ts`) | In the engine (code) |
| --- | --- |
| board, pieces and colours, randomizer, preview, hold, ghost, speed curve, lock delay, scoring, clearing (rows or gem matches), goal, versus table, theme, how-to text | `src/rules.js` (pure, seeded state machine), `view2d.js` (canvas), `view3d.js` (three.js), `main.js` (menu, input, saves, scores, room), the shared `games/shared/` (bridge, XR, audio, UI) |

## One game, three views

The core (`rules.js`) is the only game. Same seed, same inputs, same time steps give the same game (tests pin it). The 2D canvas, the 3D glass well and AR all read the core's state each frame, so they never disagree.

| View | How |
| --- | --- |
| 2D | canvas, rounded lit gems, a clear flash, sparks and a small shake |
| 3D | glossy cubes in a glass case with a slow camera sway; instanced, about 6 draw calls |
| AR | the 3D well stands on a table: a reticle finds a surface, nothing shows until a tap, it is placed facing the player; pinch to resize, twist to turn, Tilt, Level, raise and lower, Move, Done; a gesture is never a tap; on-screen buttons move, turn, drop and hold; tapping the well turns the piece |

## Input

Touch on the well: **tap turns, swipe moves (a cell at a time), swipe down drops (fast: hard; slow: soft), press and hold puts the piece aside**. Keyboard: arrows, X and Z, Space, C, P. Phone buttons repeat sideways moves.

## Versus

Both players take the same seed, so they get the same pieces. Each writes only its own key in the room's state (`sent`, `over`, `rows` for the opponent's mini board, 400 ms apart; a few hundred bytes), reads the other's, and turns the difference in `sent` into rubble. A clear first cancels rubble waiting to land. A friend never loses a write: each rewrites their own key. The first to top out loses.

## Saves and scores

`utopia.save` keeps the profile (best score per game, games played); `utopia.score` submits the final score (a sprint adds a bonus for beating its par time). Outside Utopia the same calls run on localStorage and BroadcastChannel.

## Accessibility

Dark and light games; text at least 12 px with 44 px touch targets; every action also has a keyboard key and a button; the ghost shows where a piece lands; `prefers-reduced-motion` stills the transitions; sound is synthesised and can be muted (`?mute`).
