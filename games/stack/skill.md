---
name: stack-game
description: Write a Stack game: one JSON file the Stack engine plays in 2D, 3D and AR. Use when the person asks for a falling-block puzzle, a gem-matching drop, a pentomino or sprint mode, or a two-player race, or to change the rules of Gemfall, Pentaflow, Prismdrop, Quickfall or Rubble Race.
---

# Writing a Stack game

A Stack game is **one JSON file**. It holds no code and no expressions: the Stack engine (`games/stack/`) reads it and supplies the well in 2D, 3D and AR, touch (tap turns, swipe moves, swipe down drops, press and hold holds), keyboard, sound, saves, scores and the two-player room.

The file is the `game.stack` contract: `games/stack/schema.ts` is the schema, `contracts/goldens/game.stack/1.0.0/` holds the five shipped games (`games/stack/games/*.stack.json`). Check a file with `parseStackGame` (it names each mistake and the fix) or paste it into the engine ("Use your own game").

## The shape of a file

```json
{
  "v": 1, "id": "my-game", "name": "My Game", "tagline": "One line.", "credit": "Who made it",
  "board": { "width": 10, "height": 20 },
  "pieces": [ { "id": "bar", "color": "#5ee7ff", "cells": [[0,1],[1,1],[2,1],[3,1]] } ],
  "randomizer": "bag",                 // bag: every piece once, shuffled, then again | random
  "preview": 3, "hold": true, "ghost": true,
  "speed": { "startMs": 800, "factor": 0.82, "minMs": 60, "linesPerLevel": 10 },
  "lockDelayMs": 450,
  "scoring": { "rows": [0, 100, 300, 500, 800], "softDrop": 1, "hardDrop": 2, "levelMultiplier": true, "combo": 50 },
  "clear": { "kind": "rows" },
  "theme": { "mode": "dark", "background": ["#1a1440", "#0b1020"], "grid": "rgba(255,255,255,0.05)", "accent": "#7c9cff" },
  "text": { "rules": ["..."], "coach": ["..."] }
}
```

`cells` are `[x, y]` squares inside a box up to 6 by 6; the piece turns about that box. Colours are `#rrggbb`.

## Variants, all just data

- **Pentominoes** (Pentaflow): twelve pieces of five squares. Give them a wider `speed.startMs`, 2 previews, and a longer `scoring.rows`.
- **Gem matching** (Prismdrop): `"clear": { "kind": "match", "min": 3, "gems": [5 colours] }` and one piece, a column of three cells. Every cell is a random gem; turning cycles the gems. Lines of `min` or more of one colour pop across, down and diagonally; the rest fall; chains pay more. `scoring.gem` is points per gem. `hold: false` suits it.
- **Sprint** (Quickfall): `"goal": { "clears": 40, "parMs": 150000 }`. The game ends at 40 rows; finishing under `parMs` earns a bonus (25 points a second). Or `"goal": { "timeMs": 120000 }` for a timed run.
- **Versus** (Rubble Race): `"versus": { "garbage": [0, 0, 1, 2, 4] }`: clearing n rows sends `garbage[n]` rows of rubble (each with one hole) to the other player in a room; a clear first cancels rubble already on its way. Both boards get the same pieces (the host's seed). First to top out loses. Needs `clear.kind rows` and no `goal`.

## Rules of thumb

1. Pieces and board: the widest piece must fit the board; 10 by 20 for four-square pieces, 7 by 14 for gems on a phone.
2. Speed: `startMs` 500 to 1000, `factor` 0.8 to 0.9. A sprint starts faster.
3. Keep `scoring.rows` increasing; a four-row clear should be worth about three times four singles' worth of effort.
4. Two or three previews are friendly; hold makes it kinder.
5. Theme: a dark or a light `mode`, a two-colour `background` (top, bottom), and one `accent`. Piece colours must stay apart in hue and brightness.
6. `text.rules` is the how-to-play list (4 short lines); `text.coach` are the first-game hints.
7. **Original names and looks only.** Never name or style a game after an existing one.

## Mistakes the checker names

Two pieces with one id; a piece wider than the board; a square listed twice; `scoring.gem` without match clearing; match clearing with pieces of fewer than 3 cells; versus with match clearing or with a goal; a goal with neither `clears` nor `timeMs`; `speed.minMs` above `startMs`; a colour that is not `#rrggbb`; any key the schema does not list (the file is strict, so a made-up field or a script is refused).

## Where it plays

Everywhere the engine does: keyboard, mouse and touch (2D or 3D); AR on a table on a phone with WebXR (a reticle, tap to place, pinch to resize, twist, Tilt, Level, raise and lower, Move, Done; on-screen buttons to play) and nothing else needed. iPhone gets 2D and 3D; its live AR comes with the native app. The file is data, so an unreviewed game can run; the catalog lists only reviewed ones.
