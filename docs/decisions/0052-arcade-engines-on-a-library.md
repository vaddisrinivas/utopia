# ADR 0052: Keep the arcade runtimes; do not adopt Phaser or Kaplay

- Status: Proposed
- Date: 2026-12-14

## Context

Tap, Stack, Move and Build are hand-written engines ([ADR 0028](0028-games-as-json-on-engines.md)): a deterministic rules core per family (`tap/src/sim.js` 59 lines and 8 modes 609, `stack/src/rules.js` 217, `build/src/rules.js` 144, `move/src/chart.js` 85), a 2D canvas view, a three.js 3D view, and WebXR (`tap/src/xr.js` 252, `shared/xr.js` 184). [ADR 0009](0009-libraries-over-handwritten-code.md) asks us to try a library first; [ADR 0050](0050-boardgame-io-for-board.md) set the bar: fewer lines, no loss, JSON games, sealed frame ([ADR 0026](0026-sealed-web-games.md)), room play from the move log.

Question: do Phaser, Kaplay or another (LittleJS, PixiJS plus matter-js) replace the arcade runtimes with less code?

## Spike

Kept off master on tag `archive/k1-arcade-spike` (`games/tap/spike/`, `games/stack/spike/`), not wired into any build; `files/` is untouched. The page's 2D view is swapped through an esbuild alias and the rest (sim, 3D, XR, input, audio, bridge) is the real engine. `node games/<family>/spike/build.mjs` then `node games/<family>/spike/measure.mjs <html> <game> <png> [query]` (headless Chromium, 240 frames).

| | Ours | Library |
| --- | --- | --- |
| Tap, 2D view on Kaplay 3001 (lane-lynx). `view2d.js` | 157 lines | 92 lines (56 new + 36 geometry kept); minus 65 |
| Tap `files/index.html` | 668,620 B | 859,248 B (+190,628 B, +28.5%) |
| Tap frame rate, headless (3 runs) | 60, 59, 60 fps | 49, 45, 48 fps; worst frame 33 to 83 ms |
| Stack, well on Phaser 4.3 (quickfall). `createView2D` | 52 lines | 58 lines; plus 6 |
| Stack `files/index.html` | 1,068,189 B | 2,645,411 B (+1,577,222 B, +148%) |
| Stack frame rate, headless | 60 fps | 60 fps (canvas renderer) |
| Bare library, esbuild minified | three.js is already in each page | Phaser 4.3 1,582,048 B, PixiJS 8.23 993,562, LittleJS 1.31 682,232, Kaplay 188,304, matter-js 86,344 |

What the swap does and does not touch:

- **Only the 2D painter is replaceable.** The sim and rules are pure, fixed-step and seeded (challenge links, bots, goldens and room merge depend on that); a library loop or physics step would break them. 3D stays three.js and XR stays WebXR: none of the candidates has either. Input is 30 lines of pointer and swipe code that no candidate shortens (no swipe, no multi-pointer lane pick, no AR drag-versus-tap rule). Audio is generated WebAudio from the game's voice (85 lines), not asset playback.
- **Lost in the Kaplay view.** Radial and linear gradients (balls, gems), additive glow (Kaplay 3001 has no per-draw blend mode), and the `?clock=manual` frame-exactness: Kaplay owns its own `requestAnimationFrame` and draws in `onDraw`, so a draw lags the sim by up to a frame. It also sizes its canvas itself, which fought our resize at first.
- **Lost in the Phaser view.** Gradients on rounded rects (flat fill plus a highlight band instead), and the scale manager mis-sized the canvas (the well drew smaller) until fought with `Scale.RESIZE`. A new well per game needs one shared `Phaser.Game` or a teardown; `load()` makes a view per game. The hold, next and opponent mini canvases still use `src/view2d.js`, so `gem()` stays and the Phaser version re-implements it.
- **Gamepad.** None of our engines reads a gamepad today (no `Gamepad` use in `games/`). Kaplay and Phaser both have gamepad events, but input is not where we would use them; adding it is a feature, not a deletion.
- **Move and Build were not swapped.** Their views are three.js scenes (`scene.js` 135 and 198 lines) plus a 2D lane or grid canvas (84 lines in Move); there is nothing in Phaser or Kaplay to replace the scene, and the 2D part is the same size as Tap's or Stack's.
- **PixiJS plus matter-js, LittleJS.** Same split: a renderer or an engine that owns a loop and 0.7 to 1 MB, and physics we cannot use because the sim must stay deterministic and JSON-defined. Not spiked: a Pixi view would be the Phaser result again at 1 MB.

## Decision

- Keep the hand-written runtimes. Do not add Phaser, Kaplay, PixiJS, LittleJS or matter-js. No code on master changes.
- The spikes stay on `lane/k1-arcade` as a record, outside every build.

## Why

- **No clear net deletion.** Best case is Tap's 2D view: minus 65 lines, a third of one file, with the sim, XR, input, 3D and audio unchanged (about 3,500 lines across the four engines stay). Stack is plus 6.
- **Bigger pages for it.** Kaplay is the smallest candidate and still adds 190 KB to a 669 KB page (+28.5%); Phaser adds 1.58 MB and more than doubles Stack. Every page already ships three.js.
- **Worse, not equal.** Kaplay lost 20% frame rate in headless Chromium for Tap's simple scene (WebGL under software rendering; real GPUs would differ, but our canvas path is not slow where it counts) and dropped gradients and glow. Phaser matched frame rate but mis-sized its canvas.
- **Fights the model.** Both libraries want to own the loop, canvas and input. Our games are a seeded sim stepped by whoever draws (the page, a bot, a room replay, an AR frame). That is the property rooms and challenge links need.
- **Same bar as boardgame.io** ([ADR 0050](0050-boardgame-io-for-board.md)): what the library provides (scene graph, sprites, physics, tweens, asset loading) is not what our games use; what we write by hand (rules, 3D, XR, rooms) it does not provide.

## Alternatives considered

- **Phaser 4 or Kaplay for the 2D view only.** The spikes above. Rejected: no net deletion, more bytes.
- **PixiJS with matter-js, LittleJS.** Larger than Kaplay, same limits. Not adopted.
- **Rewrite the four engines as one on a library.** Needs a new sim, 3D and XR layers anyway; the cost lands on 18 shipped games and their goldens.
- **Use three.js's 2D path for everything.** Possible later: drop `view2d.js` and show the 3D view with an orthographic camera. Not a library change and not measured here.

## Consequences

- Tap, Stack, Move and Build stay as they are; a new game is a JSON file.
- If a family appears that needs sprites, tilemaps and physics (a platformer), that is a new engine under [ADR 0028](0028-games-as-json-on-engines.md), and Kaplay (MIT, 188 KB) is the first candidate to measure for it. A hand-written sim cannot give that for free.
- Revisit if the 2D views grow past what a canvas painter can carry, or if a library ships a modular build under about 100 KB with deterministic stepping.
