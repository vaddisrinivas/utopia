# ADR 0031: Tap, the engine for one-touch games

- Status: Accepted (lane `tap-engine`; the owner accepts it with the release)
- Date: 2026-12-12
- Builds on: [ADR 0028](0028-games-as-json-on-engines.md)

## Context

[ADR 0028](0028-games-as-json-on-engines.md) named four engines. The owner also wants the one-touch genre (stack a tower, tap a beat, thread gaps, swing on hooks) done well, and wants each game in 2D, in 3D and in AR from the same file. Written one at a time, these would each be a small game with its own code to review.

## Decision

- **A fifth engine, Tap, `games/tap/`, contract `game.tap` 1.0.0.** An engine is code; a game is one JSON file, as in ADR 0028.
- **One deterministic simulation per mechanic, three pictures of it.**
  - A mode (`stack`, `beat`, `flap`, `helix`, `lanes`, `gate`, `swing`, `drop`) is about 80 lines of fixed-step simulation. It never touches the screen: it lists the world as plain items (box, ball, ring, arc, line).
  - The 2D canvas, the three.js scene and the AR/VR world all draw those same items. A game cannot look different, or play differently, between them.
  - Same file, same seed and same inputs give the same game. That makes tests exact, and a "beat my score" link a real challenge.
- **The schema is small, and not a language.** Per game: the mode and its numbers, the input (tap, hold, or a tap per lane), lives, one speed-up curve, scoring with a combo cap, a sound voice and scale, light and dark colours, how-to text. No expressions, no scripts. A new mechanic is a new mode in the engine, reviewed as code.
- **AR follows what real phones taught.** A hit-test reticle with the game hidden until a tap, placed facing the player, pinch to resize, twist to turn, Tilt, Level, raise and lower, Move, Done; a drag never counts as a tap; Cardboard VR is gaze plus a tap. iPhone has no WebXR, so it offers AR Quick Look (a USDZ of the world as it is), and says that live AR play needs Android Chrome or a headset.
- **Scores use the existing bridge** (`utopia.score`, `scores`, `save`). A challenge link carries the game, the seed and the score to beat.

## Why

- Eight games share one reviewed simulation core, one renderer set and one AR implementation, instead of eight copies.
- Determinism and one world description keep three views honest and the tests small.
- Sound is generated, so a game is a few kilobytes and needs no asset licences.

## Alternatives considered

- **One generic physics engine driven by JSON:** its schema would turn into a programming language (ADR 0028 already rejected this).
- **Separate 2D and 3D games:** doubles the code and the bugs, and the two drift apart.
- **A native AR layer:** later (ADR 0028 consequences); WebXR covers Android and headsets now.

## Consequences

- New mechanics cost a mode (code review); new games in an existing mode cost only a file.
- The engine is one sealed page like Board (`games/tap/index.html`, built by `games/tap/build.mjs`). Putting its games in the catalog beside the Board games is the catalog lane's step, with each game launchable alone as `?game=<id>`.
- Checked by `npx playwright test --project=tap`: every game in 2D, 3D and AR (emulated with IWER), plus VR and Quick Look.
