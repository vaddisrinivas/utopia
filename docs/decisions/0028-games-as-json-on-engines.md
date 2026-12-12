# ADR 0028: Games are JSON, played on a few shared engines

- Status: Accepted (owner)
- Date: 2026-12-12
- Supersedes: the game-rules part of [ADR 0023](0023-3d-ar-vr-games.md)

## Context

The games built from data-only rules ([ADR 0023](0023-3d-ar-vr-games.md)) were not good enough and were removed. [ADR 0026](0026-sealed-web-games.md) lets real open-source web games run sealed, but the open-source catalog is thin, especially in AR and VR, and there is little that is shared across devices and accounts. The owner wants that space filled with our own games: building with bricks, falling-block puzzles, VR fitness, board games with friends. The owner also wants those games to be JSON, like apps.

Three prototypes showed this works:
- **Stack:** a falling-block puzzle.
- **Build:** bricks in 3D, with AR and VR.
- **Move:** a rhythm workout in VR.

Each is a small engine, and each game is a single JSON file.

## Decision

- **An engine is code; a game is data.**
  - An engine is a web game that we write, review and ship like a catalog game under [ADR 0026](0026-sealed-web-games.md). It runs sealed and talks only through the bridge.
  - A game is one JSON file that an engine reads: pieces, kits, routines, boards, rules, theme, text. It contains no code, so [ADR 0021](0021-apps-stay-data-only.md) holds for games too.
- **Four engines to start.** Each has a JSON schema registered as a contract (`game.stack`, `game.build`, `game.move`, `game.board`), with versions, goldens and migrations like `app.file`.

  | Engine | Kind | The JSON holds | Shared with others |
  | --- | --- | --- | --- |
  | Stack | 2D falling-block puzzles | board size, piece shapes and colours, speed curve, scoring, hold, preview, theme | scores, async races on the same seed |
  | Build | snap-together bricks in 3D, AR and VR | brick shapes, palette, materials, baseplate, challenge, starting build | co-building in a room, saved builds |
  | Move | rhythm fitness in VR, AR and on screens | tempo, lanes, sections, obstacles, scoring windows, music pattern, effort estimate | scores, streaks, ghost runs |
  | Board | turn-based board and card games | board, pieces, setup, moves, win rules, turn order | async turns across devices and accounts in a room |

- **Cross-device, cross-account play uses the existing bridge.**
  - A room is an encrypted shared space ([ADR 0026](0026-sealed-web-games.md)), so friends on different accounts and devices play together.
  - Board plays turn by turn, and does not need everyone online at once.
  - Build shares one model in a room, and conflicts resolve without loss ([ADR 0022](0022-no-data-loss.md)).
  - Stack and Move share scores and replays.
- **Every engine runs everywhere, at its best per device.**
  - Each engine must play well with keys, mouse and touch.
  - VR and AR are extra modes, shown only where the device supports them:
    - WebXR on Quest and on Android with ARCore.
    - On iPhone and iPad, Build adds Quick Look AR, which exports the current build as USDZ.
    - Live AR on iPhone comes later, through the native app's AR.
  - Each engine states in its manifest what a device can't do, as in [ADR 0025](0025-capability-manifests.md).
- **Anyone can make a game.**
  - A game file is checked against its engine's schema. A file that passes can run, even unreviewed, because it holds no code.
  - The AI can write game JSON from a description, guided by each engine's schema and `skill.md`.
  - The catalog lists only reviewed games.
- **Quality bar.**
  - An engine ships only after a screenshot review at 375 and 1440 px, in light and dark, and a play-test on a phone, a desktop and, for XR, a headset.
  - Our games use our own names and looks. Nothing copies another game's name, characters, art or trade dress.
  - Move's effort figures are labelled as estimates and make no health claims.

## Why

- **Most new games become content:** one reviewed engine can host hundreds of games written as JSON by people or by the AI, with no new code to review.
- **The security story stays simple:** engines are the only code, they run sealed, and game files are data.
- **It fills the gap in open source:** shared, cross-account AR, VR and board play barely exists there.
- **The prototypes ran:** they played well on desktop and phone after a few hundred lines each.

## Alternatives considered

- **A data-only Game block inside apps** ([ADR 0023](0023-3d-ar-vr-games.md)): tried, too weak to be fun. Superseded.
- **Every game as its own code:** more variety, but every game is new code to review and sandbox, and the AI can't safely write it. Kept only for catalog games under ADR 0026.
- **One general engine for everything:** its schema would turn into a programming language. Four focused engines with small schemas are easier to make good.
- **Only open-source games:** too few exist, and almost none are shared or in XR.

## Consequences

- Four engines go onto the `games` branch, each with a schema contract, a `skill.md`, golden games and tests. The schemas are rewritten from the prototype JSONs, which were not designed as contracts.
- Board is built first as the cross-device, cross-account flagship. Stack, Build and Move follow from the prototypes, rebuilt to the quality bar.
- Discover's Games screen lists engine games beside catalog games. "Make a game" opens the one box with the engine's guide.
- Each engine is checked on devices before release: iPhone Quick Look, Android WebXR and Quest VR.
