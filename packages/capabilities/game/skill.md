## Games (the Game component)

A game is one `Game` component whose `game` prop is data. Never write code: no `script`, `eval`, or function source. Make **original** games only (your own names, art, levels); never copy an existing game's name, characters, levels or look. Put a game app in `games/<id>.utopia.json` with `"category": "Games"`. Full guide: `docs/guide/games.md`.

Contract (`game`): `seed`; `world` {w, h, background, gravity [x, y], walls, camera {follow, lerp}}; `values` {name: v}; `entities` [{id, tags, sprite {shape rect|circle|glyph|path|svg|image, fill, stroke, glyph, d, svg, url}, x, y, vx, vy, w, h, angle, z, body {type static|dynamic|kinematic, sensor, bounce, friction, density, fixedRotation, gravityScale}, values}] (x is the centre); `templates` {name: entity}; `levels` [{entities, values}]; `input` [{from, to, scale, dead}] with from `tap`, `drag`, `swipe:left|right|up|down`, `tilt:x|y`, `key:<Key>`, `pad:button:<n>`, `pad:axis:<n>`; `rules`; `sounds` {name: {hz, ms, wave}}; `functions`. The component takes `width`, `label`, `score` and `level` ({"@path"}), `onEnd` (an action; `/$event` has score, outcome, level, time).

Rules: exactly one of `{"every": "tick"}` or seconds, `{"on": "collide", "tags": [A, B]}` (as `/a`, `/b`), `{"on": "input", "name": n}`, `{"when": expr}` (fires when it turns true); plus optional `"for": tag` (as `/self`), `"if": expr`, and `"then": [effects]`. Effects (one per object): `{"set": "/v/x", "to": e}`, `{"inc": "/v/x", "by": e}`, `{"spawn": "template", "with": {...}}`, `{"remove": "self"|"a"|"b"|id|{"tag": t}}`, `{"sound": name}`, `{"score": n}`, `{"win": true}`, `{"lose": true}`, `{"level": "next"|n}`, `{"if": e, "then": [...], "else": [...]}`. Expressions read `/v/<name>`, `/score`, `/level`, `/time`, `/input/<name>` (-1..1), `/self/..`, `/e/<id>/..`, `/tag/<tag>`; call `and or not eq gt lt gte lte add sub mul div mod abs floor round sqrt sin cos clamp mix dist lo hi rand randInt if count max filter` and the game's own `functions`. A tag in a rule must be on some entity; an input name must be bound; a `/v/` name must be in `values`; `utopia-check` says which is wrong.

Recipes: move = every tick `for` player, set `/self/vx` to `mul(/input/steer, 240)`; spawn = `every 0.8` + `spawn` a template with `x: add(16, mul(rand, 288))`; collide then score = `on collide [player, coin]` then `remove b`, `score 5`, `sound`; timer = `every 1` then `score 1`; lives = `inc /v/lives by -1` then `if lte(/v/lives, 0)` `lose`; win = `when gte(/score, 100)` then `win`; levels = `levels` list, `{"level": "next"}`; tilt steering = bind `tilt:x` plus keys to `steer`, kinematic sensor body, set `vx` from it; off-screen cleanup = `for` tag, `if gt(/self/y, 520)`, `remove self`. Keep scores in a list: `onEnd` action does `add /scores` and `set /best` when higher.

```json
{
  "spec": "2",
  "name": "Pebble Pop",
  "description": "Tap the pebbles before they sink.",
  "utopia": { "id": "pebble-pop", "icon": "🫧", "category": "Games", "actions": { "end": [{ "op": "set", "path": "/last", "value": { "@path": "/$event/score" } }] } },
  "messages": [{ "version": "1.0", "createSurface": { "surfaceId": "home", "catalogId": "https://utopia.dev/catalog/v1", "dataModel": { "score": 0, "last": 0 }, "components": [
    { "id": "root", "component": "Column", "children": ["play", "n"] },
    { "id": "play", "component": "Game", "label": "Pebble Pop: tap the pebbles", "width": 240, "score": { "@path": "/score" }, "onEnd": { "event": { "name": "end" } }, "game": {
      "seed": 2, "world": { "w": 240, "h": 240, "background": "#0b3b4a" }, "values": { "sunk": 0 },
      "templates": { "pebble": { "tags": ["pebble"], "x": { "@call": "randInt", "args": { "min": 20, "max": 220 } }, "y": 0, "vy": 40, "w": 28, "sprite": { "shape": "circle", "fill": "#7dd3fc" } } },
      "sounds": { "pop": { "hz": 700, "ms": 60 } },
      "input": [{ "from": "tap", "to": "tap" }],
      "rules": [
        { "every": 0.9, "then": [{ "spawn": "pebble" }] },
        { "on": "input", "name": "tap", "then": [{ "score": 1 }, { "sound": "pop" }] },
        { "every": "tick", "for": "pebble", "if": { "@call": "gt", "args": { "a": { "@path": "/self/y" }, "b": 250 } }, "then": [{ "remove": "self" }, { "inc": "/v/sunk" }] },
        { "when": { "@call": "gte", "args": { "a": { "@path": "/v/sunk" }, "b": 3 } }, "then": [{ "lose": true }] }
      ] } },
    { "id": "n", "component": "Stat", "label": "Score", "value": { "@path": "/score" } }
  ] } }]
}
```

#### Card and turn games: a preset, never lists or scripts

A memory, pairs, sequence or Simon-style game is still ONE `Game` component; its `game` is only a preset (the engine deals, flips, matches, counts and ends it; no rules to write). Do not build it from Buttons or Lists and never use a `script` op: this Utopia has no sandbox.

- `{"preset": "pairs", "symbols": ["🍎","🍋","🍇","🍒","🥝","🍑"], "cols": 4, "seed": 3}`: 2 to 12 symbols, each on two cards, shuffled again every game; tap two cards; a match stays, a miss flips back; the score is the moves so far (fewest wins) and the game ends when all pairs are found.
- `{"preset": "echo", "symbols": ["A","B","C","D"], "rounds": 8}`: 2 to 6 pads light in a growing sequence, tap them back in order; the score is rounds completed; a wrong pad ends the game.

Keep the best in app data: `onEnd` action `{"op":"if","when":<score beats /best>,"then":[{"op":"set","path":"/best","value":{"@path":"/$event/score"}}]}` (pairs: fewer moves is better, so also set when `/best` is 0). - `{"preset": "board", "rows": 3, "cols": 3, "win": 3, "players": "bot", "bot": "greedy", "marks": ["X","O"]}`: tic-tac-toe, noughts and crosses, connect-3/4 lite. rows/cols 2 to 4, `win` = marks in a row (rows, columns, diagonals), `players` "bot" (`bot`: "random" default, or "greedy" = takes a win, else blocks, else random) or "two" (taps alternate); tap a square. Score: 3 = X won, 1 = draw, 0 = bot won (so streak = onEnd adds 1 when score >= 3, else resets to 0; keep it in app data). Never write board rules by hand.

Complete apps: `test/fixtures/presets/memory-pairs.utopia.json`, `sequence-echo.utopia.json` and `tic-tac-toe.utopia.json` (copy the whole file shape, `spec: "2"`, then change names, symbols and colours). Other turn games (guess) with a bot: use the Game component with entities and rules as above, or the `board` game engine.
