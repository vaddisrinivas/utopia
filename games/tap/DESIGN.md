# Tap: the engine for one-touch games

Contract `game.tap` 1.0.0 (`schema.ts`). One sealed page, `index.html`, built by `build.mjs`. See [ADR 0031](../../docs/decisions/0031-tap-engine.md).

## Shape

- `games/*.tap.json`: the games. Data only, no code.
- `src/sim.js` + `src/modes/*.js`: one fixed-step (1/120 s) deterministic simulation per mode. State carries its own seed. `view(S)` lists the world as items: box, ball, ring, arc, line.
- `src/view2d.js` (oblique canvas), `src/view3d.js` (three.js), `src/xr.js` (AR on Android Chrome, VR on headsets, AR Quick Look on iPhone) all draw those items.
- `src/main.js`: hub, HUD, input (pointer, keys, lanes), loop, bests and challenge links through `src/bridge.js`.
- `src/audio.js`: generated WebAudio sounds from the game's voice and scale.

## Modes

stack (tap to drop, overhang trimmed), beat (tap the lane as a tile reaches the line), flap (tap to rise, gravity), helix (tap reverses the spin, fall through gaps), lanes (tap a lane), gate (tap cycles the colour), swing (hold to grab a hook, release to fly), drop (hold to dive through hoops).

## Rules

- Speed: `start + (max - start) * (1 - exp(-score / ramp))`. Score: `hit`, `perfect`, a combo multiplier up to `scoring.combo`. Lives with 1.3 s grace.
- Same game, seed and inputs: same result. Tests rely on it.
- AR: reticle, game hidden until a tap, placed facing the player, pinch to resize, twist to turn, Tilt, Level, raise and lower, Move, Done. A drag is never a tap. VR: controller trigger, or gaze plus tap.
- Test hooks: `?game=`, `?view=3d`, `?seed=`, `?theme=light`, `?clock=manual`, `window.__tap`.

## Checks

`npx vitest run games/tap` (schema, goldens, determinism, mode rules, bots win and lose) and `npm run e2e:tap` (real browser, every game in 2D, 3D, AR, plus VR and Quick Look; pictures in `review/tap-engine/`).

## Not here

Catalog entries and the Games hub belong to the catalog lane. Live AR on iPhone is impossible without WebXR; it gets Quick Look instead.
