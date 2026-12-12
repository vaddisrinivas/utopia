---
name: board-game
description: Write a Board game: one JSON file the Board engine plays, turn by turn, with friends on any device. Use when the person asks for a board game, a territory or area-control game on a hex or square board, a variant of a classic (chess, checkers, go, reversi, tic-tac-toe, four in a row, kalah, dots and boxes, morris), or to change the rules of Beacon Isles or Lantern Grid.
---

# Writing a Board game

A Board game is **one JSON file**. It holds no code and no expressions: the Board engine (`games/board/`) reads it and supplies the 3D island, the touch, mouse, keyboard and VR input, the AI, pass-and-play and online rooms. Your job is to choose a board, a piece, the moves and how scores are counted.

The file is the `game.board` contract: `games/board/schema.ts` is the schema, `contracts/goldens/game.board/1.0.0/` holds two complete examples, `games/board/games/*.board.json`. Check a file with `parseBoardGame` (it names each mistake and the fix) or paste it into the engine ("Use your own game").

## Two kinds of file

- A **classic game** names a rule module the engine already has: `"rules": { "module": "go", "options": { "size": 13, "komi": 6.5 } }`, plus `players`, `look`, `text` and `theme`. Modules: `chess`, `draughts` (size 8 or 10, flying, menBackward), `reversi`, `mnk` (w, h, k, gravity: tic-tac-toe is 3,3,3; four in a row is 7,6,4 with gravity), `ultimate`, `go` (size, komi), `mancala` (pits, seeds), `boxes` (w, h), `morris`. A new variant of one of these is only a JSON file. A game needing different move rules needs a new module (small reviewed engine code in `games/board/src/mods/`, with rules tests), never an expression in the file.
- A **territory game** (below) holds its own pieces, rays and scoring.

Every game is added to the Games hub automatically (`games/README.md`); the AI plays it at three levels in a Web Worker and the board shows in 2D, 3D, AR and VR with no extra work.

```json
{ "v": 1, "id": "go-9", "name": "Go 9x9", "players": { "min": 2, "max": 2, "names": ["Ink", "Ivory"] },
  "rules": { "module": "go", "options": { "size": 9, "komi": 6.5 } },
  "look": { "squares": ["#d9a95a", "#d9a95a"], "frame": "#7a5528", "accent": "#e6a23c" },
  "text": { "rules": ["Take turns placing a stone.", "..."] } }
```

## What the engine can express for territory games (v1)

One kind of piece with levels 1 to `maxLevel`. Two moves at most:

- `plant` (`"on": "empty"`): put a new piece on an empty tile, at `level` (default 1).
- `raise` (`"on": "own"`): add `add` levels (default 1) to a piece you own, up to `maxLevel`.

Pieces may shine **rays** (`influence`) along the board's lines, as far as their level or a fixed number, stopped by any piece or not at all. Scoring counts what you **control**, how many **pieces** you have, or their total **levels**. Nothing else: no captures, no hidden cards, no dice (captures and the like exist only in the classic modules). If the game the person describes needs those, say so and offer the closest classic module or game.

## The shape of a file

```json
{
  "v": 1,
  "id": "my-game",                    // lowercase words and dashes
  "name": "My Game", "tagline": "One line.", "credit": "Who made it",
  "players": { "min": 2, "max": 4, "names": ["Amber","Azure","Orchid","Jade"], "colors": ["#E69F00","#56B4E9","#CC79A7","#2BC48F"] },
  "board": { "shape": "hex", "radius": 3 },        // or { "shape": "square", "width": 6, "height": 6 }
  "piece": { "name": "Beacon", "maxLevel": 3 },
  "setup": [ { "at": [0, 0], "owner": 0, "level": 1 } ],   // optional; [q, r] on hex, [x, y] on square
  "turns": { "each": { "2": 14, "3": 10, "4": 8 } },       // turns per player; or one number
  "moves": [ { "on": "empty", "label": "Plant", "level": 1 }, { "on": "own", "label": "Raise", "add": 1 } ],
  "influence": { "directions": "hex6", "reach": "level", "blockedBy": "any" },
  "scoring": { "by": "control" },                           // control | pieces | levels
  "win": { "tiebreak": ["levels"] },                        // then shared
  "text": { "rules": ["..."], "coach": ["..."] },
  "theme": { "dark": { ... }, "light": { ... } }            // optional
}
```

## Rules of thumb that make a game good

1. **Turns**: every player gets the same number of turns (`turns.each`). Make the total turns a bit less than the tiles, so the board never fills and every move still costs something. A game should last 5 to 15 minutes.
2. **A raise move gives depth**: with only `plant`, play is a race. Raising trades tempo for reach.
3. **`blockedBy: "any"`** makes placement tactical (a piece can shut a rival's light out). `"none"` rewards spreading.
4. **Ties** go to nobody on control scoring; use `win.tiebreak` (`levels`, `pieces`) so games rarely end shared.
5. **Radius 3 hex (37 tiles)** or **6 by 6 square (36)** reads well on a phone. Smaller is better than larger; the engine allows hex radius up to 6 and squares up to 12 by 12.
6. **Setup** is for symmetric starts (one piece per player in a corner). Seats above the player count are ignored.
7. **Text**: `rules` is the how-to-play list, 4 short lines. `coach` (optional, up to 4) are the first-game hints: pick a tile, confirm, the result, the second turn.
8. **Colours**: leave `players.colors` out to get the colour-blind-safe set. If you set your own, keep them apart in hue and brightness. Each seat also has its own piece shape, so colour is never the only cue.
9. **Theme**: give both `dark` and `light`, or neither. `sky` is [zenith, middle, horizon], `sea` is [deep, shallow], `tiles` are 1 to 4 tones for empty tiles, `rock` is the underside. All `#rrggbb`.
10. **Original names and looks only.** Never name or style a game after an existing one.

## Mistakes the checker names

`scoring.by control` without `influence`; `hex6` on a square board; a missing `turns.each` entry for a player count; a `setup` tile off the board; two moves with the same `on`; more turns than tiles with only a `plant` move; a colour that is not `#rrggbb`; any key the schema does not list (the file is strict, so a made-up field or a script is refused).

## Where it plays

Everywhere the engine does: keys, mouse and touch on a screen (light or dark), seated VR, and AR placement where the device has it. Online rooms carry a copy of the game file, so friends can join a game they never installed. The file is data, so an unreviewed game can run; the catalog lists only reviewed ones.
