## Games (the Game component)

A game is one `Game` component whose `game` prop is data. Never write code: no `script`, `eval`, or function source. Make **original** games only (your own names, art, levels); never copy an existing game's name, characters, levels or look. Put a game app in `games/<id>.utopia.json` with `"category": "Games"`. Full guide: `docs/guide/games.md`.

Contract (`game`): `seed`; `world` {w, h, background, gravity [x, y], walls, camera {follow, lerp}}; `values` {name: v}; `entities` [{id, tags, sprite {shape rect|circle|glyph|path|svg|image, fill, stroke, glyph, d, svg, url}, x, y, vx, vy, w, h, angle, z, body {type static|dynamic|kinematic, sensor, bounce, friction, density, fixedRotation, gravityScale}, values}] (x is the centre); `templates` {name: entity}; `levels` [{entities, values}]; `input` [{from, to, scale, dead}] with from `tap`, `drag`, `swipe:left|right|up|down`, `tilt:x|y`, `key:<Key>`, `pad:button:<n>`, `pad:axis:<n>`; `rules`; `sounds` {name: {hz, ms, wave}}; `functions`. The component takes `width`, `label`, `score` and `level` ({"@path"}), `onEnd` (an action; `/$event` has score, outcome, level, time).

Rules: exactly one of `{"every": "tick"}` or seconds, `{"on": "collide", "tags": [A, B]}` (as `/a`, `/b`), `{"on": "input", "name": n}`, `{"when": expr}` (fires when it turns true); plus optional `"for": tag` (as `/self`), `"if": expr`, and `"then": [effects]`. Effects (one per object): `{"set": "/v/x", "to": e}`, `{"inc": "/v/x", "by": e}`, `{"spawn": "template", "with": {...}}`, `{"remove": "self"|"a"|"b"|id|{"tag": t}}`, `{"sound": name}`, `{"score": n}`, `{"win": true}`, `{"lose": true}`, `{"level": "next"|n}`, `{"if": e, "then": [...], "else": [...]}`. Expressions read `/v/<name>`, `/score`, `/level`, `/time`, `/input/<name>` (-1..1), `/self/..`, `/e/<id>/..`, `/tag/<tag>`; call `and or not eq gt lt gte lte add sub mul div mod abs floor round sqrt sin cos clamp mix dist lo hi rand randInt if count max filter` and the game's own `functions`. A tag in a rule must be on some entity; an input name must be bound; a `/v/` name must be in `values`; `utopia-check` says which is wrong.

Recipes: move = every tick `for` player, set `/self/vx` to `mul(/input/steer, 240)`; spawn = `every 0.8` + `spawn` a template with `x: add(16, mul(rand, 288))`; collide then score = `on collide [player, coin]` then `remove b`, `score 5`, `sound`; timer = `every 1` then `score 1`; lives = `inc /v/lives by -1` then `if lte(/v/lives, 0)` `lose`; win = `when gte(/score, 100)` then `win`; levels = `levels` list, `{"level": "next"}`; tilt steering = bind `tilt:x` plus keys to `steer`, kinematic sensor body, set `vx` from it; off-screen cleanup = `for` tag, `if gt(/self/y, 520)`, `remove self`. Keep scores in a list: `onEnd` action does `add /scores` and `set /best` when higher.

```json
{
  "name": "Pebble Pop",
  "description": "Tap the pebbles before they sink.",
  "utopia": { "v": 1, "id": "pebble-pop", "icon": "🫧", "category": "Games", "actions": { "end": [{ "set": "/last", "to": { "@path": "/$event/score" } }] } },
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
