---
title: Games
summary: Describe a whole game in JSON (entities, physics, input, rules, sounds, levels) and Utopia runs it, with scores kept as normal app data.
---

# Games

A game is data, like every app (ADR 0002 and ADR 0023). The `Game` block takes one `game` object: the world, the things in it, how the player controls them, and the rules. Utopia runs it with a fixed-step loop and 2D physics ([planck.js](https://piqnt.com/planck.js/)). Apps built on this block that you can open and read: **Comet Dash** (`apps/comet-dash.utopia.json`), **Memory Match** (`apps/memory-match.utopia.json`) and **Hollowtone** (`apps/echo-game.utopia.json`). The **Games** hub on home is a different thing: board games and Odd Pack, each a sealed web game.

A rule is an expression in the app language (`{"@call": ..., "args": ...}` and `{"@path": ...}`), run by the same evaluator as the rest of the app. A game can call a short list of pure functions and nothing else: no `script`, no `eval`, no code of any kind. `utopia-check` names each mistake.

## The Game block

| Key | What it does |
| --- | --- |
| `game` | The whole game (below). It is read as written: its rules run inside the game, not as the app's own expressions. |
| `width` | Points across. Height follows the world's shape. |
| `label` | The accessible name, said before the live status ("Playing, score 12, lives 2"). |
| `score`, `level` | `{"@path": ...}` bindings the game writes as it goes. `level` is also where it starts, so a saved level resumes. |
| `onEnd` | An action run when the game is won or lost. Its `/$event` has `score`, `outcome` (`won` or `lost`), `level` and `time`. |
| `autoplay` | `false` waits for Play. It is off by default under reduced motion. |

## What is inside `game`

```json
{ "seed": 7, "world": { "w": 320, "h": 480, "background": "#1b2a41", "gravity": [0, 900] }, "values": { "lives": 3 } }
```

- `world`: `w` and `h` (the view, in world points), `size` (a larger area the camera moves in), `background`, `gravity` (points per second squared), `walls` (a box around the area), `camera` (`follow` an entity id, `lerp` 0 to 1).
- `values`: the game's own numbers and words. Read `/v/lives`, change with `set` and `inc`.
- `seed`: the random seed. The same seed and input give the same game, so a replay or a second device agrees.
- `entities`: what exists at the start. `templates`: named entities to `spawn`. `levels`: each can add `entities`, `values`.
- `input`: bindings from a source to a name. `rules`: what happens. `sounds`: named tones or files; an entry can also carry `"haptic"` (`light`, `medium`, `heavy`, `success`, `warning`, `error`, `select`, or a pattern like `[20, 40, 20]` in ms) and `"speak"` (text, or `{"text", "lang", "rate", "pitch"}`): `{"hz": 440, "ms": 120, "haptic": "heavy", "speak": "Level up"}` buzzes and speaks when a rule plays it. A device that can't just skips the cue. `functions`: your own, like `utopia.functions`.

### Entities

```json
{ "id": "ball", "tags": ["ball"], "x": 160, "y": 40, "w": 24, "sprite": { "shape": "circle", "fill": "#fde68a" }, "body": { "type": "dynamic", "bounce": 0.4 }, "values": { "hits": 0 } }
```

- Position `x`, `y` is the centre. `vx`, `vy` is velocity, `w`, `h` the size, `angle` in radians, `z` the drawing order.
- `sprite.shape` is `rect`, `circle`, `glyph` (`glyph`: an emoji or letter), `path` (`d`: SVG path text around the centre), `svg` (`svg`: markup, cleaned like the Svg block) or `image` (`url`: a file the app holds, or https from its `hosts`). Colours are `fill`, `stroke`, `width`.
- `body` makes it physical: `type` `static`, `dynamic` or `kinematic` (moved by `vx`, `vy`), `sensor` (reports touches without bouncing), `bounce`, `friction`, `density`, `fixedRotation`, `gravityScale`, `bullet`. Without a `body` an entity just moves by its velocity and takes part in no collisions.
- `tags` are how rules find things. `values` are its own numbers, read as `/self/v/hits`.

### Input

```json
[
  { "from": "tilt:x", "to": "steer", "scale": 2.5, "dead": 0.06 },
  { "from": "key:ArrowLeft", "to": "steer", "scale": -1 },
  { "from": "key:ArrowRight", "to": "steer" },
  { "from": "pad:axis:0", "to": "steer" },
  { "from": "tap", "to": "jump" },
  { "from": "swipe:up", "to": "jump" },
  { "from": "drag", "to": "finger" }
]
```

Sources: `tap`, `drag`, `swipe:left|right|up|down`, `tilt:x`, `tilt:y` (the device's motion sensor), `key:<Key>` (keyboard, web), `pad:button:<n>` and `pad:axis:<n>` (the browser's Gamepad API, web). Several sources can feed one name. `/input/<name>` is its value from -1 to 1 (held keys and buttons are 1, a tilt or stick is its reading times `scale`). A tap or drag also sets `/input/<name>X` and `/input/<name>Y` in world points. An `on: input` rule runs once at each press. Tilt signs differ between phones: flip `scale` if a device steers the wrong way.

### Rules

A rule has exactly one trigger and a `then` list of effects:

| Trigger | Runs |
| --- | --- |
| `{"every": "tick"}` | every tick (60 a second). Add `"for": "<tag>"` to run it once per entity with that tag, as `/self`. |
| `{"every": 0.5}` | every half second. |
| `{"on": "collide", "tags": ["a", "b"]}` | when an entity tagged `a` touches one tagged `b`. They are `/a` and `/b`. |
| `{"on": "input", "name": "jump"}` | when the input `jump` is pressed. |
| `{"when": <expression>}` | when the expression turns true (not on every tick it stays true). |

Any rule may add `"if": <expression>`. Effects:

| Effect | Does |
| --- | --- |
| `{"set": "/v/lives", "to": 3}` | Sets a value. Writable: `/v/<name>`, `/self/<field>`, `/a/<field>`, `/b/<field>`, `/e/<id>/<field>`, `/score`, `/level`. Entity fields are `x y vx vy angle w h z` and `v/<name>`. |
| `{"inc": "/v/lives", "by": -1}` | Adds to a number (default 1). |
| `{"spawn": "rock", "with": {"x": 10}, "count": 2}` | Makes entities from a template (or an inline entity) with fields overridden. |
| `{"remove": "self"}` | Removes `self`, `a`, `b`, an entity id or `{"tag": "rock"}`. |
| `{"sound": "ding"}` | Plays one of the game's `sounds`. |
| `{"score": 10}` | Adds to the score. |
| `{"win": true}`, `{"lose": true}` | Ends the game and runs `onEnd`. |
| `{"level": "next"}` | Loads level `n` (or the next): its entities replace the old ones, values and score carry over. |
| `{"if": <expr>, "then": [...], "else": [...]}` | Branches. |

What an expression can read: `/v/<name>`, `/score`, `/level`, `/time` (seconds), `/tick`, `/dt`, `/input/<name>`, `/self/...` in a `for` rule, `/a/...` and `/b/...` on a collision, `/e/<id>/...` any entity by id, `/tag/<tag>` the list of entities with a tag (feed it to `count`, `filter`, `max`...), `/n/<tag>` their count, `/world/w`, `/world/h`. What it can call: `and or not eq neq gt lt gte lte add sub mul div mod abs floor ceil round sqrt pow sin cos atan2 clamp mix dist sign lo hi rand randInt if length count sum avg min max filter exclude take first find pluck isEmpty join concat sort percent` plus the game's own `functions`. `rand` and `randInt` use the seed, so they replay.

### Recipes

- **Move with input:** `{"every": "tick", "for": "player", "then": [{"set": "/self/vx", "to": {"@call": "mul", "args": {"a": {"@path": "/input/steer"}, "b": 240}}}]}`
- **Spawn on a timer:** `{"every": 0.8, "then": [{"spawn": "rock"}]}` with `x` set in the template to `add(16, mul(rand, 288))`.
- **Collide, then score:** `{"on": "collide", "tags": ["player", "coin"], "then": [{"remove": "b"}, {"score": 5}, {"sound": "chime"}]}`
- **Lose a life:** `inc /v/lives by -1`, then `{"if": lte(/v/lives, 0), "then": [{"lose": true}]}`.
- **Clean up off screen:** `{"every": "tick", "for": "rock", "if": gt(/self/y, 520), "then": [{"remove": "self"}]}`.
- **Win:** `{"when": gte(/score, 100), "then": [{"win": true}]}`.
- **Levels:** list `levels`, and on the last hit `{"level": "next"}`; test `/level` to win on the last one.

## Card and turn presets

`game: {"preset": "pairs", "symbols": [...6 emoji], "cols": 4}` is a memory game (shuffled each game, two taps flip, match stays, miss flips back, the score is the moves). `{"preset": "echo", "symbols": ["A","B","C","D"], "rounds": 8}` is a repeat-the-sequence game (score = rounds done). `{"preset": "board", "rows": 3, "cols": 3, "win": 3, "players": "bot"|"two", "marks": ["X","O"]}` is tic-tac-toe and kin (rows/cols 2 to 4, at most 16 squares and 64 rules; win lines in rows, columns and diagonals; the bot plays random free squares, or with `"bot": "greedy"` takes a win, else blocks, else random; score 3 win, 1 draw, 0 loss). They expand to ordinary entities and rules (`packages/blocks/gamePresets.ts`), so nothing else is needed; complete apps: `test/fixtures/presets/`.

## Physics

Planck.js (a pure JavaScript port of Box2D) steps in fixed 1/60 s ticks. Positions and sizes are points; the engine converts. A `dynamic` body falls and collides, a `static` one never moves, a `kinematic` one moves by the velocity you set, and a `sensor` overlaps without pushing (best for pickups and hazards). Setting `x`, `y`, `vx`, `vy` or `angle` on a body moves the body. Collisions fire `on: collide` rules once, when they begin.

## The loop, battery and motion

The game runs in fixed ticks, so it plays the same on a slow or fast screen; after a stall it catches up at most 8 ticks. It draws at most 30 times a second (15 with reduced motion) and only while playing. It pauses when the app goes to the background or the tab is hidden, and waits for Resume. Under reduced motion it does not start by itself and the camera does not glide. Play, Pause and Restart are buttons with labels, and the live line under the picture is read by screen readers.

## Sounds

`"sounds": {"ding": {"hz": 740, "ms": 110, "wave": "triangle"}, "boom": {"uri": "boom.wav"}}`. A tone is made on the device; a `uri` follows the same rule as images (a file the app holds, or https from `hosts`). A sound that can't play is silent.

## Scores and saved state

Everything a game keeps is ordinary app data, so it syncs and is backed up like the rest. `score` and `level` write into the app's data as the game goes. `onEnd` is where the best scores go: add a row to a list, and keep the top few with `computed`. Nothing is deleted when a game restarts: the score list only grows.

## Turn-based multiplayer

There is no new transport. Share the app's data ([Sharing](sharing.md)) and use a [session](sessions.md): declare `utopia.session` and let `onEnd` (or any action the game calls) add a `sessionMove` to the `moves` list. Devices that hold the same moves see the same state, replays are the same from the `sessionRoll` seed, and a game's `seed` can be that seed so both sides see the same random world. It is turn-based, not real time: steps arrive when devices sync.

## A whole small game

An app file with one game: catch the apples, three misses and it is over, ten catches wins. It keeps its best scores in a list.

```json
{
  "spec": "2",
  "name": "Apple Catcher",
  "description": "Slide the basket under the falling apples.",
  "utopia": {
    "id": "apple-catcher",
    "icon": "🍎",
    "category": "Games",
    "data": {
      "schema": {
        "type": "object",
        "properties": {
          "scores": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {"score": {"type": "number"}, "outcome": {"type": "string"}}
            }
          }
        }
      },
      "computed": {
        "/top": {
          "@call": "take",
          "args": {
            "list": {
              "@call": "sort",
              "args": {"list": {"@path": "/scores"}, "by": "score", "desc": true}
            },
            "n": 5
          }
        }
      }
    },
    "actions": {
      "end": [
        {
          "op": "append",
          "path": "/scores",
          "item": {"score": {"@path": "/$event/score"}, "outcome": {"@path": "/$event/outcome"}},
          "top": true
        },
        {
          "op": "if",
          "when": {
            "@call": "gt",
            "args": {"a": {"@path": "/$event/score"}, "b": {"@path": "/best"}}
          },
          "then": [{"op": "add", "path": "/best", "value": {"@path": "/$event/score"}}]
        }
      ]
    }
  },
  "messages": [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "home",
        "catalogId": "https://utopia.dev/catalog/v1",
        "dataModel": {"score": 0, "best": 0, "scores": [], "top": []},
        "components": [
          {"id": "root", "component": "Column", "children": ["title", "play", "best", "list"]},
          {"id": "title", "component": "Text", "text": "# 🍎 Apple Catcher"},
          {
            "id": "play",
            "component": "Game",
            "label": "Apple Catcher: move the basket with the arrow keys or by tilting",
            "width": 240,
            "score": {"@path": "/score"},
            "onEnd": {"event": {"name": "end"}},
            "game": {
              "seed": 5,
              "world": {"w": 240, "h": 320, "background": "#0f172a"},
              "values": {"missed": 0},
              "entities": [
                {
                  "id": "basket",
                  "tags": ["basket"],
                  "x": 120,
                  "y": 290,
                  "w": 50,
                  "h": 18,
                  "sprite": {"shape": "rect", "fill": "#38bdf8"},
                  "body": {"type": "kinematic", "sensor": true}
                }
              ],
              "templates": {
                "apple": {
                  "tags": ["apple"],
                  "x": {"@call": "randInt", "args": {"min": 20, "max": 220}},
                  "y": -10,
                  "vy": 140,
                  "w": 16,
                  "sprite": {"shape": "glyph", "glyph": "🍎"},
                  "body": {"type": "dynamic", "sensor": true}
                }
              },
              "sounds": {"pop": {"hz": 600, "ms": 60}},
              "input": [
                {"from": "key:ArrowLeft", "to": "move", "scale": -1},
                {"from": "key:ArrowRight", "to": "move"},
                {"from": "tilt:x", "to": "move", "scale": 3}
              ],
              "rules": [
                {
                  "every": "tick",
                  "for": "basket",
                  "then": [
                    {
                      "set": "/self/vx",
                      "to": {"@call": "mul", "args": {"a": {"@path": "/input/move"}, "b": 220}}
                    }
                  ]
                },
                {"every": 0.7, "then": [{"spawn": "apple"}]},
                {
                  "on": "collide",
                  "tags": ["basket", "apple"],
                  "then": [{"remove": "b"}, {"score": 1}, {"sound": "pop"}]
                },
                {
                  "every": "tick",
                  "for": "apple",
                  "if": {"@call": "gt", "args": {"a": {"@path": "/self/y"}, "b": 340}},
                  "then": [{"remove": "self"}, {"inc": "/v/missed"}]
                },
                {
                  "when": {"@call": "gte", "args": {"a": {"@path": "/v/missed"}, "b": 3}},
                  "then": [{"lose": true}]
                },
                {
                  "when": {"@call": "gte", "args": {"a": {"@path": "/score"}, "b": 10}},
                  "then": [{"win": true}]
                }
              ]
            }
          },
          {"id": "best", "component": "Stat", "label": "Best", "value": {"@path": "/best"}},
          {"id": "list", "component": "List", "children": {"componentId": "row", "path": "/top"}},
          {
            "id": "row",
            "component": "Text",
            "text": {"@call": "formatString", "args": {"value": "${score} (${outcome})"}}
          }
        ]
      }
    }
  ],
  "examples": [{"name": "Fresh start"}],
  "tests": [
    {
      "name": "A finished game is kept and sets the best",
      "run": [{"action": "end", "event": {"score": 7, "outcome": "lost"}}],
      "expect": {"/best": 7, "/scores/0/outcome": "lost"}
    },
    {
      "name": "A lower score keeps the best",
      "data": {"score": 0, "best": 9, "scores": [], "top": []},
      "run": [{"action": "end", "event": {"score": 2, "outcome": "lost"}}],
      "expect": {"/best": 9}
    }
  ]
}
```

## Limits

Up to 300 entities at once, 64 rules, 32 effects in a list, 32 levels. A game has no shaders and no scripts. No emulators or ROMs: starter games are originals. A 3D renderer will plug into the same `game` block later: the engine hands any renderer a plain frame (entities, positions, sprites, camera).

## For contributors

`packages/blocks/gameDef.ts` is the contract and the fix-it checks (`gameProblems`), `packages/blocks/game.ts` the engine (rules through the shell's evaluator, planck, the fixed step), `src/renderer/GameView.tsx` the Skia drawing, input and loop (the seam: swap it for another renderer that reads `Game.frame()`), and `test/game.test.ts` the deterministic tests. The block's JSON Schema is the `app.game` contract.
