# ADR 0050: Keep the Board engine; do not adopt boardgame.io

- Status: Proposed
- Date: 2026-12-14

## Context

`games/board` has a hand-written engine: rule modules per classic game (`src/mods/*`, 810 lines), a rules compiler for the territory games (`rules.js`, 191), AI (`search.js` 116, `ai.js` 58) and room merge (`room.js`, 107), plus UI, 3D, AR and VR (`main.js` 1,097, `scene*.js`, `xr.js`). [ADR 0009](0009-libraries-over-handwritten-code.md) asks us to prefer a library when it fits. [boardgame.io](https://boardgame.io) (MIT) offers turns, phases, moves, an MCTS bot and multiplayer. Games must stay JSON ([ADR 0028](0028-games-as-json-on-engines.md)), run sealed ([ADR 0026](0026-sealed-web-games.md)) and share state through our session log ([ADR 0043](0043-one-session-model.md), [0045](0045-transport-by-need.md)).

Question: would boardgame.io replace our engine, bots and rooms with less code, with no loss?

## Spike

The spike (kept off master on tag `archive/b1-boardgame-spike`, `games/board/spike/`) wraps a rule module as a boardgame.io `Game` (setup, one `play` move, turn order from the module, `endIf` from the module) driven by the unchanged `.board.json`, with `MCTSBot` as the AI (seeded, so it is deterministic). Four in a row, checkers and tic-tac-toe were tried. `node games/board/spike/match.mjs <game> <iterations> <our level> <games>` plays both seat orders.

| | Ours | boardgame.io |
| --- | --- | --- |
| Four in a row, bot at its 2,000-iteration cap vs our Easy | wins 2 of 2 | loses 2 of 2 (about 3.7 s a game of thinking) |
| Four in a row, 1,000 iterations vs our Normal | wins 6 of 6 | loses 6 of 6 |
| Four in a row, 2,000 iterations vs our Hard | wins 4 of 4 | loses 4 of 4 |
| Checkers, 200 iterations vs our Easy | 1 win, 1 draw | no win; 11 s a game of thinking. At 1,000 iterations four games did not finish in over 4 minutes |
| AI code in the page's worker | `search.js` 116 lines, 3.3 KB minified | `Client` + `MCTSBot` 59 KB minified (core alone 16 KB) |
| Wrapper we would still write | none | 33 lines (`bgio.js`), per module `eval` and `moves` still needed |
| `files/index.html` | 1,242,014 bytes | about +59 KB (+4.8%) before the wrapper; the worker bundle (25 KB) would grow 3x |

Why the bot loses: `MCTSBot` is random playouts to the end of the game. It cannot use our per-game `eval`, so it needs depth to see a four-in-a-row threat that alpha-beta sees in two plies, and it is capped at 2,000 iterations. Checkers jump paths make random playouts very long.

## Decision

- Keep the Board engine. Do not add boardgame.io. Nothing is ported or deleted.
- The spike stays on `lane/b1-boardgame` as a record only; it is not wired into the build.

## Why

- **No deletion.** The big files (rule modules, `main.js`, scenes, XR) are rules and UI that boardgame.io does not provide. It has no chess, checkers or go. What it replaces is turn flow (about 30 lines of `rules.js`) and the bot (116 lines), and the wrapper plus per-module `eval` and `moves` bring back about the same. Net: roughly zero lines, +59 KB.
- **Weaker AI.** Seeded MCTS loses to our Easy at four in a row and is slow on checkers. Matching our strength would mean writing an alpha-beta bot on top of it, which we already have.
- **Rooms cannot use it.** Its multiplayer is a master that holds the authoritative state, with a socket transport and a server. A custom transport over our session log would have to re-create its master, patches and `playerID` view filtering. [ADR 0043](0043-one-session-model.md) says a room is a merged move log and we already have one: `room.js` (107 lines) does fork resolution, `mergeRooms` is commutative and a joiner needs no server. boardgame.io assumes one writer order and has no merge.
- **Determinism and sealing.** Each device computes the same AI move from the log. Our budgets count nodes, not time. boardgame.io's `MCTSBot` is seeded and deterministic only if every device runs the same version and the same iteration count, and its React and socket.io code would sit in a sealed frame for no use.
- **JSON stays JSON.** The `.board.json` schema already names rule modules. Either way a module of code is behind it; boardgame.io adds nothing the schema needs.

## Alternatives considered

- **Port classic games only, keep territory and rooms.** Adds a dependency and 59 KB for a weaker bot. Rejected.
- **Use only boardgame.io's `ai` package.** Same bot, same weakness, no gain.
- **Other libraries.** rot.js is roguelike tooling (maps, FOV, pathfinding) and has no turn or rules model. chess.js would replace `chess.js` (138 lines) but is a per-game library: worth a look under ADR 0009 for chess alone if the rule module grows, not as an engine. No general library beat 116 lines of alpha-beta.
- **A better bot, not a library.** If strength matters, add alpha-beta transposition tables or Stockfish-WASM for chess later, behind the same `chooseMove`.

## Consequences

- Board stays as it is; the next game is a rule module plus a JSON file.
- If chess strength needs to go up, look at chess.js (rules) or a small WASM engine behind `mod.ai`, as its own ADR.
- Revisit if a game needs hidden information per player (cards): boardgame.io's `playerView` and secret state are what we lack. A card-game engine would be a new engine under ADR 0028, and this record is the starting point.
