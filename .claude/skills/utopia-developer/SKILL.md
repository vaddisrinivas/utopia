---
name: utopia-developer
description: "Use when the person asks you to make, change or fix a Utopia app (a .utopia.json file): new app, add a field or screen, fix a button that does nothing, wire a connector or permission, make `utopia-check` pass."
layer: developer
index: make or fix a Utopia app file (A2UI + utopia block, components, actions, data paths, permissions, utopia-check)
---

# Utopia, writing apps (layer 2 of 4)

An app is ONE JSON file, `<id>.utopia.json`: an A2UI v1.0 screen file plus a `utopia` block. It is data only: nothing in it is evaluated as code except the sandboxed `script` op. Prefer config over code; reuse a kit component before inventing a layout.

## Workflow

1. Read the app first (`read_app`, or the file) and keep its ids stable (data, links and sync are keyed by `utopia.id`).
2. Edit the JSON. Smallest change that works.
3. Check it: `npx utopia-check <file|dir>` (in the repo: `npm run check-app -- apps/<id>.utopia.json`). Errors mean install refuses the file; warnings mean it installs but Discover will not list it. Exit 1 on any error. Fix to zero errors and zero warnings.
4. In the repo also run `APPS=<id> npx vitest run test/apps.[0-9].test.tsx` (renders it and presses every button).
5. Give the file its own `examples` and `tests`, and keep `npm run dev -- <file>` running: it re-checks and runs them on every save (`npm run test:app -- <file>` once). `npm run new -- <id>` starts a new file.
6. Look at it: open the link the dev command prints at phone and desktop width. The checker cannot see a screen that is ugly or cut off.
7. Hand it over: in Utopia, **Discover → Open file**, or **Paste link** with the file's text, then Install. Changing an installed app inside Utopia keeps its previous version first, so the person can Undo.

## File shape

Top level: `spec: "2"`, `name`, `description`, `messages` (A2UI: one `createSurface` per screen with `surfaceId`, `catalogId: "https://utopia.dev/catalog/v1"`, `dataModel`, `components`), `utopia`. A file without `"spec": "2"` is refused as an old format.

`utopia` block (unknown keys are flagged; `id` required): `id` (lowercase letters, digits, `-`), `icon`, `color` (#rrggbb), `category` (Home, Food, Money, Health, Fitness, Work, Study, Travel, Family, Hobbies, Social, Fun, Games, 3D & AR, Tools), `permissions` (`grants`, `hosts` for `fetch`, Embed, Lottie, Media, `connectors`, `reads`, `writes`), `data` (`schema`: lists as JSON Schema; `computed`, `model`, `types`, `shares` (top-level lists others may read), `sample`, `uses` (others' shared lists, read-only at `/$apps/<app>/<list>`), `settings`, `version` + `migrations`), `actions`, `functions`, `triggers`, `targets` (optional `{devices, input, orientation, bestOn}` from phone/tablet/desktop/web/headset, touch/keyboard/gamepad/tilt, any/portrait/landscape; leave it out and Utopia works it out from the blocks the app uses), `widget`, `contributes`, `strings`, `needs` / `wants`, `blocks`.

Limits: file 512 KB, 200 actions, ops nested 8 deep, scripts 2 s and 64 KB, 50 functions.

## Screens and components

A screen has a component with id `root`. Children are referenced by id, and every id referenced must exist. Basic: Text (`# ` headings, `variant: caption`), Image, Icon, Row, Column, List, Card, Tabs, Modal, Divider, Button (`variant` primary / borderless / danger; `child` is a Text), TextField (variants shortText, longText, number, obscured, email, phone, url, code), CheckBox, ChoicePicker, Slider, DateTimeInput. Utopia: Stat, Chart, Progress, Board. Kit: Plot, Calendar, TimeGrid, Heatmap, Map, Markdown, RichText, Sketch, Svg, Skia, Rive, Scene3D (3D), VegaChart, Glyph, Badge, Ring, Avatar, Carousel, Countdown, QR, Media, Embed and more. Full list with examples: `docs/reference/components.md` (in-app Help, Reference). Icon-only buttons and images need a label or description (accessibility lint).

`depth: true` on a `Card` (or on a `List`, for its rows) tilts it a few degrees under the pointer on the web and desktop, and with the phone's tilt on a phone. A theme pack with `"depth": true` turns it on for every Card, and `depth: false` on one Card turns it off. Off under reduced motion and e-ink, and off unless asked for.

## Data paths

- `{"@path": "/count"}` reads app data; absolute paths start with `/`. Inside a `List` template, `{"@path": "title"}` is relative to the item. `${/path}` interpolates inside text (`formatString`).
- A `TextField` or `CheckBox` `value` bound to a path writes it as the person types.
- `List`: `"children": {"componentId": "row", "path": "/tasks"}`. Each item gets `id` and `at` when added.
- Read-only: `/$apps/...` (other apps), `/$sys/...` (Utopia's own apps only). In actions: `/$event/<name>` (the button's `context` fields), `/$event/item` in `each`. In functions: `/$arg/<param>`.
- Every path an op or a component reads must exist in `dataModel` or `computed`; the checker names the near miss ("did you mean").
- A button's event: `"action": {"event": {"name": "drop", "context": {"id": {"@path": "id"}}}}`. The name must be a key of `utopia.actions` (or built-in `go` / `back`); every action must be triggered by a button, a schedule or a `call`.

## Actions (ops, run in order)

Each step is `{"op": name, …}`: `append` (`path`, `item`, `top`), `remove-item` (`path`, `id` or `all: true`; without either the checker errors), `merge` (`path`, `id` + `with`), `add` (`path`, `value`: sets it), `toggle` (`path`), `increment` (`path`, `by`), `reorder`, `reset`, `go` (`screen`), `back`, `if` (`when`, `then` / `else`), `each` (`in`, `do`), `toast` (`message`), `ask` (`prompt`; AI, permission `ai`), `native` (`name`, `args`, `into`), `call` (`action`; args at `/$event/<name>`), `script` (`body`: a JS function body, sees only `args`, returns JSON, `into` a path). Migrations may use only data ops.

An action is callable from outside (links, workflows, MCP, Shortcuts) when none of its ops needs the screen (`pickImage`, `scan`, `share`, `openUrl` and others do not qualify).

## Native ops and permissions

`{"op": "native", "name": "<op>", "args": {...}, "into": "/path"}`. Permissions: ai, share, camera, location, notify, web, motion, microphone, contacts, calendar, biometrics, files, nfc, flows, sms, health, bluetooth, serial, background. Grant them in `utopia.permissions.grants` (in the file `notify` is `notifications`, `location` is `geolocation`, `motion` is `accelerometer`, `background` is `background-sync`). Declare only what an op needs (an unused one is an error). No-permission ops: haptic, clipboard, speak, battery, play, device, network, locale, tool. `fetch` needs `web` and an https host in `hosts`. See `docs/reference/native.md`.

## Functions and computed

`{"@call": "name", "args": {...}}` anywhere a value goes: add, sub, mul, div, count, length, sum, max, filter, sort, find, eq, gt, lt, and, not, if, concat, join, formatString, formatDate, formatNumber, formatCurrency, today, addDays, daysBetween, groupCount, groupSum and more (`docs/reference/components.md`, Functions). `utopia.data.computed` maps a data path to a value derived from others, recomputed after every change; two computed values reading each other is an error. Own functions: `utopia.functions.<name> = {args, body}` (`args` is a JSON Schema object) (not a built-in name; calls nest 8 deep).

## Data types (money, dates, phones, units, text)

Store amounts as strings, never floats; use these instead of `add`/`mul` for money. `moneyAdd/Sub/Mul(a, b)`, `moneySum(list, field)`, `moneyRound(value, digits, mode)` (half-even by default), `moneyFormat(value, currency)`. Dates keep their kind (`dateKind`: date, datetime, instant, duration, month "2027-03", year, approx "~1990"): `dateAdd/dateSub(value, by: "P1M", zone?)`, `dateDiff(from, to, unit?)`, `dateAt(value, zone, resolve: "earlier"|"later")` (required in a daylight-saving gap or overlap), `dateIn(instant, zone)`. Phones: `phoneParse/phoneValid/phoneFormat(value, country?)` (keeps leading zeros and extensions; store the text, show the format). Units: `unitConvert(value, from, to)`, `unitFormat` (kg to m is an error). Text: `textLen`, `textCut(value, max)` (never splits a Telugu letter or emoji), `textSort(list, by, locale)`. Full table: `docs/reference/components.md`, Functions.

## Data model (relations, delete rules, drafts, states, missing values)

Declare it in `utopia.data.model` (full guide: `docs/guide/data-model.md`); the runtime enforces it and `utopia-check` checks it.

- Codes, zips, account numbers, SKUs and references to another row are type `"id"` in `utopia.data.schema` (`"x-utopia-id": true`), never `"number"` (`"007"` stays `"007"`; an id is never summed).
- `model.<list>.relations.<field>`: `{"to": "<list>", "kind": "one-to-one|one-to-many|many-to-many", "onDelete": "block|detach|archive|cascade"}`. The field holds the target row's `id` (an array of ids for many-to-many). Default `block`. `archive` needs a bool field `archived`. Many-to-many: block or detach only. `remove` with an id follows the rule; ask `deleteImpact({of, id})` for the counts to word a confirmation.
- `model.<list>.unique`: `[{"fields": [...], "normalize": ["trim","case","nfc","space"]}]` (default trim, case, nfc).
- `model.<list>.required` and `checks` (`{"fields": [...], "rule": <expression over /$row/<field>>, "message"}`) run only when the op has `"submit": true`; a plain `add`/`patch` saves a draft. Show errors with `fieldError` in a component `@checks`.
- `model.<list>.states`: `{"field", "start", "moves": {"<state>": {"<next>": ["<field required to go there>"]}}}`. Every state must be reachable from `start`.
- Missing values: unset, `{"missing":"unknown"}` and `{"missing":"n/a"}` are not answers; 0, false and "" are. `sum/avg/min/max` skip what was not answered; `answered`, `isSet`, `missing` tell them apart.
- `model.<list>.kind`: `ordered` (default), `set` (adding an identical row does nothing) or `bag`. Don't `move` a set or bag.
- Input checks for `@checks`: `phoneCheck`, `moneyCheck`, `dateRangeCheck`, `urlCheck`, `idCheck(value, kind)` (luhn, ean13, isbn10, isbn13, iban, uuid), instead of a regex.
- Phrase to structure: "belongs to X" / "each X has many Y" = `relations.<field>` to X (field type `id`); "can't be deleted until/while" = `onDelete: block`; "only one at a time" / "one open at once" = `unique` or a `states` field; "submitted, then approved, then done" = `states.moves`; "approved by" = a move that needs a field. A rule written only in a Text is not a rule.
- A game is one `Game` component (see Games); its rules go in the `game` prop, use `shuffle`, `pick`, `random` for boards and a best score in `/best`, never plain Buttons as the whole game. A memory, pairs, sequence or Simon game is `game: {"preset": "pairs"|"echo", "symbols": [...]}` (the Games section has both); tic-tac-toe, noughts-and-crosses and connect-N boards are `game: {"preset": "board", "rows": 3, "cols": 3, "win": 3, "players": "bot"|"two"}`: no lists, no script op, no hand-written board rules.
- Example: `apps/client-jobs.utopia.json`.

## Tools and your own keys

`utopia-check --strict`, `--format [--write]` (canonical order), `--rename action:a=b | component:a=b | field:list.a=b [--write]`, `--graph`, `--why /path`; `scripts/sheet-app.mts file.csv "Name"` proposes an app from a spreadsheet. Name keys of your own `x-<you>-name` or reverse-DNS; anything else unknown is flagged. Screen ids are keys (`home`, `client`), never titles or positions. Don't do arithmetic on text fields; `sum` needs a number field (ids are never summed). Guide: `docs/guide/app-tools.md`.

## Connectors

List them in `utopia.permissions.connectors`: one of the person's MCP servers by key (`mcp-<name>`) or an own connector as JSON. Call with `{"op": "native", "name": "connector", "args": {"use": "<id>.<op>", ...}}`. The person connects accounts once in Settings, Connections; the app never sees tokens. Reference: `docs/reference/connectors.md`.

Text-to-3D: for "make a 3D model of …" run the `make_model` command (provider `meshy` or `tripo`). It lists that service's connector in the app (and permission `web`), the person pastes their own key in Settings, Connections (never in the file), then it makes the model, downloads the glb from the provider's own file host (glTF only, 25 MB at most), keeps it as the app's file and adds a `model` node with `src: "media:f-<app>-<hash>.glb"` to the app's Scene3D or ARScene. Without a key, say so and use shapes composed from primitives instead.

Authoring 3D, AR and games: the section for each block (below) is the exact contract; `utopia-check` names every wrong prop with its fix, so repair from its messages. Leave `utopia.targets` out unless it differs from what the blocks imply (landscape for a side-scroller, desktop and web for a keyboard game).

## What utopia-check enforces

Errors: bad JSON; missing `root`; wrong `catalogId`; a child, `go` target or `call` that does not exist; an event with no action; unknown op, op key, permission, host shape or category; a data path not in the starting data or computed; a list op on a non-list; `remove` with no `id`; ops nested too deep; a permission nothing needs; a computed cycle; `/$sys` use; list items that disagree with `lists`; `strings` keys missing from `en`. Warnings: accessibility labels, actions nothing triggers, schema shape. Never ship an error; treat warnings as errors.

## Minimal example (passes `npx utopia-check`)

```json
{
  "spec": "2",
  "name": "Counter",
  "description": "Tap to count.",
  "utopia": {
    "id": "counter",
    "icon": "🔢",
    "category": "Tools",
    "actions": {
      "up": [{"op": "increment", "path": "/count", "by": 1}, {"op": "native", "name": "haptic"}],
      "reset": [{"op": "add", "path": "/count", "value": 0}]
    }
  },
  "messages": [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "home",
        "catalogId": "https://utopia.dev/catalog/v1",
        "dataModel": {"count": 0},
        "components": [
          {"id": "root", "component": "Column", "children": ["title", "n", "plus", "zero"]},
          {"id": "title", "component": "Text", "text": "# Counter"},
          {"id": "n", "component": "Stat", "label": "Count", "value": {"@path": "/count"}},
          {
            "id": "plus",
            "component": "Button",
            "variant": "primary",
            "child": "plus_t",
            "action": {"event": {"name": "up"}}
          },
          {"id": "plus_t", "component": "Text", "text": "Add one"},
          {
            "id": "zero",
            "component": "Button",
            "child": "zero_t",
            "action": {"event": {"name": "reset"}}
          },
          {"id": "zero_t", "component": "Text", "text": "Start over"}
        ]
      }
    }
  ]
}
```

## Fuller example: a list with add, remove, computed, an own function and a permission

```json
{
  "spec": "2",
  "name": "Tasks",
  "description": "Add tasks, tick them off, see what is left.",
  "utopia": {
    "id": "tasks-demo",
    "icon": "✅",
    "color": "#2e9e6b",
    "category": "Work",
    "permissions": {"grants":["notifications"]},
    "data": {
      "shares": ["tasks"],
      "sample": ["tasks"],
      "schema": {
        "type": "object",
        "properties": {
          "tasks": {
            "type": "array",
            "items": {"type":"object","properties":{"title":{"type":"string"},"done":{"type":"boolean"},"due":{"type":"string","format":"date"}}}
          }
        }
      },
      "computed": {"/left":{"@call":"count","args":{"list":{"@path":"/tasks"},"where":{"done":false}}},"/summary":{"@call":"left","args":{"n":{"@path":"/left"}}}}
    },
    "functions": {"left":{"args":{"type":"object","properties":{"n":{}}},"body":{"@call":"formatString","args":{"value":"${/$arg/n} left"}}}},
    "actions": {
      "add": [
        {
          "op": "if",
          "when": {"@call":"not","args":{"value":{"@call":"eq","args":{"a":{"@path":"/draft"},"b":""}}}},
          "then": [
            {"op":"append","path":"/tasks","item":{"title":{"@path":"/draft"},"done":false}},
            {"op":"add","path":"/draft","value":""},
            {"op":"toast","message":"Added"}
          ]
        }
      ],
      "drop": [{"op":"remove-item","path":"/tasks","id":{"@path":"/$event/id"}}],
      "clear": [{"op":"remove-item","path":"/tasks","all":true}],
      "remind": [
        {
          "op": "native",
          "name": "notify",
          "args": {"title":"Tasks","body":"Check what is left","at":{"@call":"addDays","args":{"date":{"@call":"today","args":{}},"days":1}}}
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
        "dataModel": {"draft":"","tasks":[{"id":"t1","at":"2026-12-01T09:00:00.000Z","title":"Try Utopia","done":false,"due":"2026-12-24"}]},
        "components": [
          {"id":"root","component":"Column","children":["title","left","field","add","list","remind","clear"]},
          {"id":"title","component":"Text","text":"# Tasks"},
          {"id":"left","component":"Stat","label":"Tasks","value":{"@path":"/summary"}},
          {"id":"field","component":"TextField","label":"New task","value":{"@path":"/draft"}},
          {"id":"add","component":"Button","variant":"primary","child":"add_t","action":{"event":{"name":"add"}}},
          {"id":"add_t","component":"Text","text":"Add"},
          {"id":"list","component":"List","children":{"componentId":"row","path":"/tasks"}},
          {"id":"row","component":"Row","align":"center","children":["row_done","row_t","row_x"]},
          {"id":"row_done","component":"CheckBox","label":"Done","value":{"@path":"done"}},
          {"id":"row_t","component":"Text","text":{"@path":"title"},"weight":1},
          {"id":"row_x","component":"Button","variant":"danger","child":"row_x_t","action":{"event":{"name":"drop","context":{"id":{"@path":"id"}}}}},
          {"id":"row_x_t","component":"Text","text":"Remove"},
          {"id":"remind","component":"Button","child":"remind_t","action":{"event":{"name":"remind"}}},
          {"id":"remind_t","component":"Text","text":"Remind me tomorrow"},
          {"id":"clear","component":"Button","variant":"danger","child":"clear_t","action":{"event":{"name":"clear"}}},
          {"id":"clear_t","component":"Text","text":"Clear all"}
        ]
      }
    }
  ]
}
```

Pattern notes: a `bool` field with a `CheckBox` bound to relative `done` toggles in place; `Remove` passes the item `id` through `context`; `remove` with `all: true` is intentional emptying and should be a `danger` button; `shares` exposes the list to other apps only after the person allows it.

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

## AR (ARScene: camera AR on phones)

`ARScene` puts nodes in the real room. It needs `"ar"` in `utopia.permissions` (the consent screen says it uses the camera). It is a Scene3D with "View in your room" on (same nodes, lights, `onTap`): the iPhone, iPad and Android apps open a native AR view (ARKit and RealityKit, ARCore: it finds surfaces, places the scene at real size where the person taps, tracks `images`, and hides things behind people and the room where the device can), Android Chrome and Quest start WebXR AR, Safari on an iPhone or iPad opens AR Quick Look (no pictures, no `onTap`); anywhere else it stays a 3D view. A phone that can't do AR falls back to Scene Viewer for a model, else the 3D view.

Props: `nodes`, `images`, `lights`, `planes` (`horizontal`, `vertical`, `both`; default both), `gestures` (default true: drag moves, pinch scales, twist rotates, in the native apps), `height`. Any of them may be `{"@path": ...}`.

- Node: `{id, kind: box|sphere|plane|cylinder|text|model, size, text, src, position, rotation, scale, material, animation, anchor, onTap}`. Sizes and positions are metres (real size: a 0.9 m wide sofa is `"size": [0.9, 0.8, 0.9]`), rotation is degrees. `size` as one number is a cube. `material`: `{preset: plastic|metal|wood|rubber|gold|glass}` or `{color, metal, rough, opacity}`. `onTap` is an action; it gets `/$event/id`.
- `model` needs `src`: a `.glb` or `.gltf` file the app holds, or https on a host in `utopia.hosts` (then permission `web` too). 25 MB at most. No scripts, no shaders. `animation` names a clip in the file.
- `anchor`: `"plane"` (default; shown where the person taps a detected plane) or `"image:<id>"` (shown on that picture, in the native apps; elsewhere it is placed on a surface like the rest). `position` is relative to the anchor.
- `images`: `[{id, src, width}]` pictures to track (native apps); `width` is the real printed width in metres, and the picture should be a sharp, detailed photo or print. `src` is a file the app holds or a declared host.

Tap-to-place furniture at real size:

```jsonc
{ "id": "ar", "component": "ARScene", "height": 420, "planes": "horizontal",
  "nodes": [{ "id": "sofa", "kind": "model", "src": "https://models.example.com/sofa.glb", "size": [2, 0.9, 0.95], "onTap": { "event": { "name": "picked" } } }] }
```
with `"permissions": ["ar", "web"], "hosts": ["models.example.com"]`.

A note and a model on a picture:

```jsonc
{ "id": "ar", "component": "ARScene", "height": 420,
  "images": [{ "id": "poster", "src": "https://example.com/poster.png", "width": 0.3 }],
  "nodes": [
    { "id": "note", "kind": "text", "text": "Opening night", "size": [0.3, 0.08], "position": [0, 0.05, 0], "anchor": "image:poster" },
    { "id": "mascot", "kind": "model", "src": "https://models.example.com/fox.glb", "size": 0.15, "position": [0.1, 0.08, 0], "animation": "Walk", "anchor": "image:poster" }
  ] }
```
with `"permissions": ["ar", "web"], "hosts": ["example.com", "models.example.com"]`.

`utopia-check` says what to fix: a missing `"ar"` permission, a `src` host missing from `hosts`, a model that isn't `.glb` or `.gltf`, an `anchor` of `image:x` with no image `x` in `images`, an image with no `width`, an unknown node `kind`.

## 3D (Scene3D)

`Scene3D` draws 3D as data. Props (all optional, any may be a `{"@path"}` binding): `width`, `height`, `background` (hex or theme name), `camera` `{kind: orbit|fixed|first, position, target, fov}`, `environment` (studio, day, sunset, night, none), `lights` `[{kind: ambient|directional|point|spot|hemisphere, color, intensity, position}]`, `autoRotate` (true or degrees a second), `nodes`.
Each node: `id`, `kind`, `position` `[x,y,z]`, `rotation` degrees, `scale` (number or `[x,y,z]`), `material` `{preset: matte|plastic|metal|wood|rubber|gold|glass|emissive|wire, color, metal, rough, opacity}`, `onTap` (an action; `/$event/id` is the node's id).
Metres for position and size, degrees for rotation; a `size` or `scale` of one number is a cube. Kinds and what each needs: `box` size `[w,h,d]`; `sphere` size the diameter; `plane` size `[w,h]`; `cylinder` size `[diameter,h]`; `text` `text` (size `[_,height,depth]`); `extrude` `path` (SVG d with M L H V C Q Z; size `[width of 100 path units,_,depth]`); `model` `src` (size the largest side, `animation` a clip name; no size: as the file is); `group` `children` (nodes in the group's space, up to 6 deep). Light `intensity`: 1000 is an ordinary light, ambient 400; a `directional` light takes `direction`.
Colours are `#rrggbb` or theme names (accent, danger, good, warn, text, muted, bg, surface, raised, border, series0..7), so scenes follow the theme.
- To make an object with no model file, build it from primitives in a `group` (a chair: a box seat, a box back, four cylinder legs). Reuse `group` for parts that move together.
- A model's `src` is a file the app holds or an https URL on a declared host: put the host in `utopia.hosts` and `"web"` in `permissions`. Never invent a URL; if you have no real model, use primitives. glb only, 25 MB at most.
- No shaders, no scripts: change a look with `material.preset`, not code. `size` is required for box, sphere, plane and cylinder; `text` for text; `path` for extrude; `src` for model; `children` for group. The check says which node is wrong and how to fix it.
- Tappable page: a few `text` or `box` nodes, each with `onTap: {"event": {"name": "<action>"}}`, and a `fixed` camera.
- View in your room: `viewInRoom: true` adds a button that opens the scene's first `model` in the phone's own AR viewer (iPhone: AR Quick Look, Android: Scene Viewer). Both fetch the file from the web, so the model's `src` (glb, for Android) and its `usdz` (iPhone, a `.usdz` file you supply; Utopia never converts a glb) must be https links on hosts in `utopia.hosts`, 25 MB at most. A file inside the app can't be handed to them. No usdz means iPhone says so plainly. On the web it works too: iPhone Safari opens the usdz in AR Quick Look, and Android Chrome starts a WebXR AR session (point at a table or the floor, tap to place; pinch, twist, drag, Tilt and Level adjust it; Chrome without Google Play Services for AR says to install it). Mac and Windows show a note that it needs a phone. No permission needed.
- VR: `vr: true` adds "Enter VR" (a WebXR session; only shown where the browser has it, like Quest or Vision Pro) and "Cardboard" (a full-screen split view for a phone in a headset, looking around with the phone's motion). Auto-rotate is off in VR and a comfort note is shown; reduced motion pauses animations. An app that sets `vr: true` also lists `headset` among its devices.
```json
{"id": "view", "component": "Scene3D", "width": 320, "height": 240, "autoRotate": true,
 "camera": {"kind": "orbit", "position": [2.4, 1.8, 2.6], "target": [0, 0.5, 0]},
 "nodes": [{"id": "table", "kind": "group", "children": [
   {"id": "top", "kind": "cylinder", "size": [1.8, 0.08], "position": [0, 0.7, 0], "material": {"preset": "matte", "color": "warn"}},
   {"id": "leg", "kind": "cylinder", "size": [0.16, 0.7], "position": [0, 0.35, 0], "material": {"preset": "metal", "color": "muted"}},
   {"id": "vase", "kind": "sphere", "size": 0.4, "position": [0, 0.95, 0], "material": {"preset": "glass", "color": "accent"}}]}]}
```

Model viewer (host declared in `utopia.hosts`):

```json
{"id": "robot", "component": "Scene3D", "height": 300, "environment": "day", "camera": {"kind": "orbit", "position": [0, 1, 3]},
 "nodes": [{"id": "r", "kind": "model", "src": "https://models.example.com/robot.glb", "size": 2, "animation": "Walk"}]}
```

Tappable 3D menu (actions `play` and `quit` exist in `utopia.actions`):

```json
{"id": "menu", "component": "Scene3D", "height": 220, "camera": {"kind": "fixed", "position": [0, 0, 4]},
 "nodes": [
  {"id": "play", "kind": "text", "text": "Play", "size": [1, 0.6, 0.1], "position": [0, 0.5, 0], "material": {"color": "good"}, "onTap": {"event": {"name": "play"}}},
  {"id": "quit", "kind": "text", "text": "Quit", "size": [1, 0.6, 0.1], "position": [0, -0.5, 0], "material": {"color": "danger"}, "onTap": {"event": {"name": "quit"}}}]}
```

Model with the system AR viewer and VR (host declared in `utopia.hosts`):

```json
{"id": "shoe", "component": "Scene3D", "height": 300, "environment": "studio", "vr": true, "viewInRoom": true, "camera": {"kind": "orbit", "position": [0, 1, 3]},
 "nodes": [{"id": "s", "kind": "model", "src": "https://models.example.com/shoe.glb", "usdz": "https://models.example.com/shoe.usdz", "size": 1}]}
```

## 3D charts (Plot3D)

`Plot3D` draws a list as a 3D chart on the Scene3D engine. `data` is bound like Plot's (`{"@path": "/rows"}`); each row has an x, a y and a value z (the height): `xKey`, `yKey`, `zKey` name the fields (defaults `x`, `y`, `z`).
- `kind: "scatter"`: one point per row; x and y may be numbers or words. `"bars"`: an x by y grid of bars, `zKey` summed per cell. `"surface"`: a sheet over the same grid (a missing cell is 0).
- `seriesKey` colours points and bars by that field, from the theme's series colours. `xLabel`, `yLabel`, `zLabel` name the axes; axes and tick labels are drawn for you. `width`, `height`, `autoRotate`. Drag to orbit.
- `onTap` runs when a point, bar or surface cell is tapped: `/$event/row` is the tapped row (`/$event/row/name`) and `/$event/index` its place in `data`.
- At most 5000 points (bars and surface: 70 x 70); the plot says how many it shows. Use a 2D `Plot` when the question is only a trend over time.
- Where WebGL2 and WebGPU are both missing the same data shows as a flat 2D `Plot`: you write nothing for that.

```json
{"id": "sales", "component": "Plot3D", "kind": "bars", "xLabel": "Region", "yLabel": "Quarter", "zLabel": "Sales", "height": 280, "autoRotate": true,
 "data": [{"region": "North", "quarter": "Q1", "sales": 12}, {"region": "North", "quarter": "Q2", "sales": 18}, {"region": "South", "quarter": "Q1", "sales": 9}, {"region": "South", "quarter": "Q2", "sales": 15}],
 "xKey": "region", "yKey": "quarter", "zKey": "sales"}
```

## Model thumbnails (Thumb3D)

`Thumb3D` shows a 3D item as a picture, so a list row can have one without a live canvas. Give `src` (a `.glb` or `.gltf` from the app, or an https URL on a host in `utopia.hosts`, with permission `web`) or `nodes` (as Scene3D takes them); `width` and `height` default to 96. Optional `environment`, `background`, `camera` (`{position, target}`) and `label` (for screen readers). Bind `src` to the row's field in a List template. Phones show a placeholder cube for now; the web draws the real first frame once and keeps it.

```json
{"id": "thumb", "component": "Thumb3D", "width": 96, "label": "Chair", "nodes": [{"id": "seat", "kind": "box", "size": [1, 0.1, 1], "material": {"preset": "plastic", "color": "accent"}}, {"id": "back", "kind": "box", "size": [1, 1, 0.1], "position": [0, 0.5, -0.45], "material": {"preset": "plastic", "color": "accent"}}]}
```

## App families (pick the family first, then a template)

Match the idea to one family below, start from its named template (never write a near copy: a variant is `apps/presets/<id>.preset.json` = `{"extends": "<base id>", "swap": [["Old","New"]], "patch": [RFC 6902 replace/add/remove]}`, or a Forge spec `variants` entry), and add only the blocks it lists. Each family: **Use when**, **Needs** (blocks), **Example** (shape, not a whole file), **Mistakes**, **Start from**. Families marked (no template yet) have no ready app: build them from the listed blocks and the nearest app named under **Start from**.

### Trackers (list, log, checklist, counter)
- **Use when:** one list of things, a dated log, a to-do or a tap counter. Most requests.
- **Needs:** one `lists` entry (2 to 5 fields, first is text), `add`/`patch`/`remove` actions, a `Stat` or `Chart` from `computed`. Nothing else.
- **Example:** `"lists": {"runs": {"title": "text", "km": "number", "day": "date"}}`, `"computed": {"/total": {"@call": "sum", "args": {"list": {"@path": "/runs"}, "field": "km"}}}`, `add` with `item` from `/draft/*`.
- **Mistakes:** a list not declared in `lists`; seed rows with fields the list lacks; `remove` without `id`; floats for money.
- **Start from:** Forge spec (`kind: list|log|checklist|counter`) or `apps/chore-wheel`; a flavour of an existing app is a preset.

### CRM (people, deals, follow-ups)
- **Use when:** contacts, clients, deals or referrals with a stage and a next date.
- **Needs:** `lists` (people, deals), `model.<deals>.relations.client` to the people list, `model.<deals>.states` for stages, `permissions: ["notify","contacts"]` only if used, `schedule` or a `notify` op for follow-ups.
- **Example:** `"model": {"deals": {"relations": {"client": {"to": "clients", "kind": "one-to-many", "onDelete": "block"}}, "states": {"field": "stage", "start": "lead", "moves": {"lead": {"quoted": []}, "quoted": {"won": ["amount"], "lost": []}}}}}`.
- **Mistakes:** a client's id typed `number` (use `id`); a state not reachable from `start`; deleting a client that has deals (use `block` or `detach`).
- **Start from:** `apps/client-jobs` (clients, jobs, states, invoices), `apps/crm-deal-stages`.

### Inventory (stock, collections, where things are)
- **Use when:** things with a count, a place, a value or a low-stock level.
- **Needs:** `lists` with `id`-typed SKU, `number` quantity, `choice` location; `computed` low-stock filter; `camera` + `scan` only for barcodes.
- **Example:** `"computed": {"/low": {"@call": "filter", "args": {"list": {"@path": "/items"}, "below": {"qty": 3}}}}`.
- **Mistakes:** SKUs as numbers (`007` becomes 7); a `scan` op without the `camera` permission; no `unique` on the SKU.
- **Start from:** `apps/home-inventory`.

### Money (budgets, bills, invoices, splits)
- **Use when:** amounts, budgets, bills, invoices, shared costs.
- **Needs:** amounts stored as strings and summed with `moneySum`/`moneyAdd`; `model.checks` so a bill can't be negative; a `choice` for category; `Plot`/`Chart` for share.
- **Example:** `"/spent": {"@call": "moneySum", "args": {"list": {"@path": "/bills"}, "field": "amount"}}`, shown with `moneyFormat`.
- **Mistakes:** `add`/`sum` on money (rounding drift); a currency symbol inside the amount; no `states` for paid/unpaid.
- **Start from:** `apps/budget-buckets`, `apps/envelope-budget`, `apps/client-jobs` for invoices.

### Planning (calendars, trips, itineraries, schedules)
- **Use when:** things on dates: events, trips, meal plans, school terms.
- **Needs:** `lists` with a `date` and a `time`; `Calendar` or `TimeGrid`; `permissions: ["calendar"]` for device events, `notify` for reminders; `addDays`/`daysBetween` for countdowns.
- **Example:** `{"component": "Calendar", "data": {"@path": "/events"}, "dateKey": "date", "value": {"@path": "/day"}}`.
- **Mistakes:** a date typed `text`; `notify` with a past `at`; asking `calendar` and not using it.
- **Start from:** `apps/planner-trip-itinerary`, `apps/planner-week-meals`, `apps/class-schedule`.

### Workflows (when this happens, do that; processes with steps)
- **Use when:** a thing moves through steps (quote, booked, done, paid), or one app should react to another.
- **Needs:** `model.<list>.states` (steps, with the fields each move needs) inside the app; the Workflows app for cross-app rules (`permissions: ["flows"]`, Home Assistant format); an `advance` action that sets the state with `"submit": true`.
- **Example:** `"advance": [{"op": "merge", "path": "/jobs", "id": {"@path": "/$event/id"}, "with": {"status": {"@path": "/$event/to"}}, "submit": true}]`.
- **Mistakes:** setting a state the `moves` table forbids (the op fails); a state with no way in; a workflow that needs the screen (`pickImage`) in a `schedule`.
- **Start from:** `apps/client-jobs` (states), `apps/workflows` (cross-app rules), `docs/guide/workflows.md`.

### Branching stories
- **Use when:** read-along stories, mysteries, training scenarios where choices change later scenes.
- **Needs:** `utopia.session` (`phases: [{"id": "choose", "turns": "each"}]`), lists `sessions`, `moves`, `scenes`, `choices` (with `gives` / `needs` flags), `sessionState`, `sessionMove`, `sessionGate`; no permissions.
- **Example:** `"session": {"rounds": 1000, "players": {"min": 1, "max": 8}, "phases": [{"id": "choose", "turns": "each"}]}`; choices `{"label": "Open the door", "to": "hall", "gives": "key", "needs": ""}`.
- **Mistakes:** an action that removes or resets `moves` (refused: a mistake is a new move); a scene nobody can reach; a choice needing a flag no choice gives.
- **Start from:** `apps/story-branching`, `story-mystery`, `story-training` (their spec is `specs/apps/story-branching.spec.json`; a new story is that spec under its own id, with its own scenes); `docs/guide/sessions.md`.

### Quests (cooperative hunts, QR clues, shared progress)
- **Use when:** a group finds clues by QR, code or photo; progress and points are shared.
- **Needs:** `utopia.session` with `{"id": "hunt", "turns": "one"}`, lists `clues` (`code`, `needs`, `points`), `moves`; `permissions.grants: ["camera","share"]`; `groupCount` on accepted moves for who found what; `shares` for the group.
- **Example:** clue `{"title": "Lion", "hint": "Where it roars", "code": "LION7", "needs": "", "points": 2}`; `sessionGate` on `needs` hides locked clues.
- **Mistakes:** `scan` without `camera`; clue codes that are guessable and shown in the hint; no typed-code fallback.
- **Start from:** `apps/quest-museum`, `quest-neighbourhood` (Forge `play: "quest"`).

### Party games
- **Use when:** a group plays rounds on their own phones: caption battles, quizzes, voting.
- **Needs:** `utopia.session` with phases (`write` all, `vote` all, `reveal` one), `sessionRoll`/`sessionShuffle` for fair draws, a `prompts` list.
- **Example:** `"phases": [{"id": "write", "turns": "all"}, {"id": "vote", "turns": "all"}, {"id": "reveal", "turns": "one"}], "rounds": 5`.
- **Mistakes:** `random` instead of `sessionRoll` (replays differ); secrets on a pass-and-play screen; more than `players.max`.
- **Start from:** `apps/party-caption-battle` (Forge `play: "party"`).

### Constraint planning (rosters, fair shares, schedules that must satisfy rules) (no template yet)
- **Use when:** assign people to slots or chores so rules hold (fair share, no clashes, availability).
- **Needs:** `lists` for people, slots, assignments; `model.<assignments>.checks` for the rules (no double booking); `computed` totals per person (`groupCount`, `groupSum`) and a "fairness gap" `Stat`; a `script` or `shuffle`+`sort` op to propose a plan.
- **Example:** `"checks": [{"fields": ["person","slot"], "rule": {"@call": "eq", "args": {"a": {"@call": "count", "args": {"list": {"@path": "/$row/clash"}}}, "b": 0}}, "message": "Already on that slot"}]`, `unique: [{"fields": ["person","slot"]}]`.
- **Mistakes:** rules only in the UI (put them in `checks` so every path obeys them); a script that returns non-JSON; no way to override the proposal.
- **Start from:** `apps/chore-wheel`, `apps/shift-roster`; the plan is a preset of them.

### AAC boards (talk with pictures, for people who can't speak) (no template yet)
- **Use when:** big tappable tiles that speak a word or sentence.
- **Needs:** a `tiles` list (`label`, `say`, `icon`, `group`), a `List`/`Board` of large `Button`s, native `speak` (no permission), `Glyph` icons with `@accessibility` labels, a "recent" list.
- **Example:** button `{"action": {"event": {"name": "say", "context": {"text": {"@path": "say"}}}}}`, `say: [{"op": "native", "name": "speak", "args": {"@path": "/$event/text"}}]`.
- **Mistakes:** icon-only buttons without `@accessibility.label`; small targets; tiles that need the network or AI to speak.
- **Start from:** a Trackers list of tiles; add `speak`. Keep it offline.

### Simulations (a thing that changes over time or by chance) (no template yet)
- **Use when:** a model you step: savings growth, a tiny ecosystem, dice odds, a what-if.
- **Needs:** state under one path (`/sim`), a `step` action, `schedule` for automatic steps, `random`/`sessionRoll` for chance, `Plot`/`Heatmap` of history, `reset`; use `script` for non-trivial math (2 s limit).
- **Example:** `step: [{"op": "add", "path": "/sim/n", "value": {"@call": "add", "args": {"a": {"@path": "/sim/n"}, "b": 1}}}, {"op": "append", "path": "/history", "item": {"t": {"@path": "/sim/n"}, "v": {"@path": "/sim/value"}}}]`.
- **Mistakes:** unbounded history (cap with `take`); randomness without a seed when it must replay; a `schedule` action that needs the screen.
- **Start from:** `apps/habits`-style log plus a `step`; seeds in `sessions` when you want replays.

### Spatial (places, maps, grids, floor plans) (no template yet)
- **Use when:** things have a place: pins on a map, cells on a grid, rooms in a plan.
- **Needs:** `lat`/`lng` number fields or `x`/`y`; `Map` (data list) or `Skia`/`Svg` (`onTap` gives x, y); `location` permission only for "here"; `hosts` for map tiles if the kit needs them.
- **Example:** `{"component": "Map", "data": {"@path": "/spots"}, "latKey": "lat", "lngKey": "lng", "titleKey": "name", "action": {"event": {"name": "open"}}}`.
- **Mistakes:** `location` asked but not used; coordinates as text; a `Skia` draw list longer than the screen needs.
- **Start from:** `apps/spot-saver`, `apps/aisle-map`, `apps/bucket-places`.

### Music (notes, loops, practice, playlists) (no template yet)
- **Use when:** practice logs, sequencers, metronome/loops, set lists.
- **Needs:** `lists` for pieces/steps, native `play` (no permission) for sounds, `Countdown` or `schedule` for tempo, `microphone` + `files` only to record or import; hosts for streamed audio.
- **Example:** `step: [{"op": "native", "name": "play", "args": {"@path": "/$event/url"}}]`, `permissions.hosts: ["example.com"]`.
- **Mistakes:** audio from a host not in `hosts`; `microphone` without a use; tempo from timers that stop in the background.
- **Start from:** `apps/audio-loop`, `apps/sheet-music`, `apps/music-theory`.

## Do not

- Do not embed keys, tokens, personal data or client ids; seed data uses example values and `example.com`.
- Do not ask for permissions or hosts the app does not use: each shows on the consent screen, and an update asking for more does not apply by itself.
- Do not write native or shell code for an app: if the kit lacks a component, say so rather than faking it.

## Ops and components (generated from packages/spec/language.yaml)

Ops, each written `{"op": name, …}`: `add` (`path`, `value` for to): Set a value. `append` (`path`): Add an item to a list (gets `id` and `at`); `top` puts it first. `remove-item` (`path`): Remove an item by `id`, a plain value, or `all` of a list. `merge` (`path`): Merge fields into an item (`id`) or an object (`with`). `toggle` (`path`): Flip a yes/no value. `increment` (`path`): Add `by` (default 1) to a number. `reorder` (`path`): Move an item up (negative `by`) or down in its list. `reset` (`path`): Put a value back to its starting data. `go` (`screen`): Open another screen of the app. `back` (`value`): Go back a screen. `if` (`when`): Run `then` or `else` ops on a condition. `each` (`in`): Run `do` ops once per item of a list (`/$event/item`, `/$event/index`). `toast` (`message`): Show a short message. `ask` (`prompt`): Ask the AI; the answer goes `into` a path (`json` to parse it). Needs permission ai. `native` (`name`): Use the device or an outside service. See [Native ops and permissions](native.md). `call` (`action`): Run another of the app's actions; `args` arrive there as `/$event/<name>`. `script` (`body`): Run JavaScript (a function body that returns a JSON value) in the sandbox: no network, no device, it sees only `args`; the answer goes `into` a path. Limited to 2 s and 64 KB.

Components beyond the basic set: `Stat` A big number tile with label and caption. `currency` (an ISO code such as USD, or auto for the device's own) shows a numeric value as money, symbol included; Text takes it too. `Chart` Bar chart of a list. `Progress` A progress bar: value of max. `Board` Columns of cards from one list (`data`, column in `field`): drag cards between columns and places, add/rename/reorder columns with WIP limits (`columns` bound to data), several boards (`board`), labels, due dates, checklist progress (`checks`), and workflow `rules` on a move. `Page` The screen as a page: `children` in one column no wider than the theme's page width (1200), centred, with the theme's padding. Make it the root of an app that should read well on a desktop. `Section` A titled part of a page: `title`, `children`; with an `action`, a "See all" button on the title line runs it, so give it a `context` with the section's `id`. Put a card List inside and "See all" can open the whole collection. `Disclosure` A `title` line that opens and closes its `child` (ADR 0106); closed at first. `open` bound to a boolean path keeps the state in the app's data, else the screen keeps it. Reads as a button with aria-expanded. `GridLayout` Cells on a 4, 8 or 12 column grid by window width (ADR 0079): `items` (a bound list of `{id, label, cols, rows}`; `full: true` takes the whole width), `template` (the component each item draws, in its own scope). With `edit` a tap selects a cell (written to the bound `selected`) and a drag moves it: `onMove` runs with `$event.id` and `$event.to`. Resizing, removing and Undo are the app's own actions on the selected cell. `AppPreview` A live app inside a screen, never saving: `app` is the bound app file as JSON text (an object in the data would have its own paths read as the screen's), shown at its own starting data; it starts again when the file changes. For a screen that shows a draft before it is installed. `Glyph` Any icon of the one icon set (Material Design Icons), by its name, e.g. `calendar-month-outline`; `color` is a tone (accent, good, warn, bad, muted, text, series0 to series7). `Plot` Line, area, bar, stacked, pie, donut, radar or pyramid chart. `Calendar` Month view with dots on dated items; pick a day. `month` fixes the month shown (a year view is twelve of them). `TimeGrid` Day, 3-day or week grid of timed items; tap an hour to add, drag a block to move it or its edge to resize. With `layout: timeline` it is days across and a bar per dated item (`dateKey` its first day, `endKey` its last, `days` shown, `date` the first day shown), in lanes where bars share days: drag a bar to move it, drag an edge to change its first or last day, Alt+arrows from the keyboard; `moved` gets {id, key, date, end, days}, then `onMove` runs. `Heatmap` Contribution grid of dated items. `QR` A QR code of a value. `kind` draws another code instead: code128, code39, ean13, ean8, upca, upce, itf, datamatrix, pdf417 or aztec (`text: true` prints the value under a 1D code). `Markdown` Rich text from Markdown. With `linkAction`, a tapped link that is not a web, mail or phone one (a relative page link) is written to the path in `link` and runs the action. `Lottie` An animation from a URL (host in `hosts`, permission web). Blank on the web build for now. `Embed` A web widget in a frame (host in `hosts`, permission web), or with `html` a page the app carries itself that runs offline and talks to the app through `utopia.get`, `set`, `run` and `native`; `asset: "blocks"` shows a page Utopia carries (the visual workflow editor). With `app` (the id of an installed app) it shows that app, or with `view` one of its views, or with `widget` and `size` (s, m, l, xl) its widget (ADR 0060; read-only, a tap on its actions runs them in that app; Home may show any widget, any other app only a `shareable` one), or with `draft` (JSON text) a custom widget not saved yet, in its own runtime: it sees none of the host data and gains no permission (ADR 0073). `Media` Shows any URL as what it is: YouTube, video, audio, image, else a link card. `Video` A video from a URL. `Map` A map with one pin, or one pin per list item. `Gradient` A gradient card around a child. `Glass` A frosted card around a child. `Confetti` Bursts each time `when` turns true. `Countdown` Live days/hours/minutes/seconds to a time; runs an action at zero. `Carousel` Swipeable cards from a list. `Avatar` Initials or a picture; with `glyph` (an icon name) and `color` (a tone), an app icon on its coloured tile. `Badge` A small pill with a tone and icon. `Ring` A progress ring. `RichText` A Markdown text field with a formatting toolbar (bold, italic, headings, checklist, lists, quote, code, link, [[note link]]); `mode: view` reads it with tickable boxes and tappable [[links]] (link, linkAction, changeAction, imageAction). `Waveform` Bars from `peaks` (a bound list of 0..1 numbers) with a selected range: `start` and `end` (bound numbers, 0..`max`, default 1) move by dragging or tapping (the nearer end follows). `onChange` runs after a write. `Pad` A square pad: drag the dot to set `x` and `y` (bound numbers, `min`..`max`, default -1..1; `yMin` and `yMax` if y has its own range; y grows up). `size` sets the side (default 220). `onChange` runs after a write. `Sketch` Draw with a finger, pen or mouse; kept as text in `value`, with colours, undo and clear (`readOnly` shows it). `Svg` SVG markup with `{{name}}` filled from `values` (bound); scripts, event handlers and links outside the app's `hosts` are removed. Size with `width`, `height`. `Skia` Drawing as data with Skia: `draw` is a list of commands (`rect`, `circle`, `oval`, `line`, `path`, `text`, `image`, `group` with a `transform`, `shader` with SkSL `src` and `uniforms`), fills may be gradients; `onTap` and `onDrag` actions get `x` and `y`. Focusable, so TV arrow keys reach it. The web loads Skia's wasm on first use. `Game` A whole game as data: `game` holds `world` (size, background, gravity, camera follow), `entities` (sprite shape, glyph, path, svg or image; position, velocity, size, `tags`, a physics `body`, `values`), `templates`, `levels`, `input` bindings (tap, swipe, drag, tilt, keys, gamepad) and `rules` (`every` tick or seconds, `on` collide or input, `when` a condition) whose effects set values, spawn, remove, play a sound, add score, win, lose or go to a level. Rules are the app's own expressions, no code. `score` and `level` are bound to app data, `onEnd` gets `score`, `outcome`, `level` and `time` (keep scores in a list). Paused when hidden; pause and restart buttons; `label` is the accessible name. Physics is planck.js, loaded on first use. `Rive` A Rive animation (`url`: a .riv file from `hosts` or one the app holds); `machine` and `inputs` (bound to app values) drive its state machine, `events` maps an event name to an action. `ARScene` Augmented reality: a Scene3D with View in your room on (permission `ar`): a full-screen native AR view in the iPhone, iPad and Android apps (ARKit and RealityKit, ARCore: surfaces found, placed at real size, pictures tracked, depth occlusion where the device has it), WebXR on Android Chrome and Quest, AR Quick Look in Safari on iPhone and iPad; elsewhere it stays a 3D view. `nodes` are {id, kind: box|sphere|plane|cylinder|text|model, size (metres), text, src (.glb or .gltf from the app or `hosts`, 25 MB at most), position, rotation, scale, material {preset|color|metal|rough|opacity}, animation, anchor: "plane" or "image:<id>", onTap}; `planes` is horizontal, vertical or both (default both); `lights`; `images` [{id, src, width in metres}] are tracked and `anchor: "image:<id>"` puts a node on one (native apps only; the web and Quick Look place everything on a surface); `gestures` (default true) lets the person drag, twist and pinch what they placed (native apps); the person taps a surface to place the scene, and `onTap` on a node runs in the native apps and in WebXR. `Scene3D` 3D as data (three.js on WebGPU, WebGL2 on the web), the node format ARScene shares: metres, degrees, a number is a cube. `nodes` are `box`, `sphere`, `plane`, `cylinder` (each with `size`), `text` (`text`), `extrude` (`path`, an SVG path d), `model` (`src`: a glb or gltf from the app or a declared host, 25 MB at most) and `group` (`children`, nested); each has `position`, `rotation`, `scale`, a `material` ({preset: matte, plastic, metal, wood, rubber, gold, glass, emissive or wire, color (hex or theme name), metal, rough, opacity}), a glTF `animation` clip and an `onTap` action that gets `id`. `usdz` (on a model): the same model as an https USDZ file, for iPhone's system AR viewer. `viewInRoom: true` adds a View in your room button that opens the first model in iOS Quick Look (its `usdz`) or Android Scene Viewer (its glb), both from a declared host; `vr: true` adds an Enter VR button (WebXR, only where the browser has it) and a phone Cardboard split screen with head look, and turns auto-rotate off in VR. Also `width`, `height`, `background`, a `camera` ({kind: orbit, fixed or first, position, target, fov}), an `environment` (studio, day, sunset, night, none), `lights` (intensity 1000 is ordinary) and `autoRotate` (still under reduced motion). No shaders, no scripts. `Plot3D` A list as a 3D chart on the Scene3D engine: `kind` scatter (points at `xKey`, `yKey`, `zKey`), bars (an x by y grid of bars, heights from `zKey`, summed per cell) or surface (a sheet over that grid). `data` is the list, bound like Plot's; `seriesKey` colours points and bars by series from the theme's colours; `xLabel`, `yLabel`, `zLabel` name the axes; drag to orbit; `onTap` gets `row` (the tapped row) and `index`. Up to 5000 points (70 x 70 for bars and surface); past that the plot says how many it shows. Where 3D can't run it is the 2D Plot of the same data. `Thumb3D` A 3D item as a picture, like an Image: the model's first frame is drawn once, off screen, and cached, so a list row can show one with no live canvas. `src` is a glb or gltf from the app or a declared host (25 MB at most), or `nodes` the way Scene3D takes them; `width` and `height` (default 96); `environment`, `background`, `camera` ({position, target}); `label` for screen readers. On phones it shows a placeholder cube until a thumbnail can be drawn there. `VegaChart` A Vega-Lite chart: `spec` is the Vega-Lite JSON, `data` the app's rows (replaces the spec's own data). Drawn on the device, no network; its own `url` data must be on `hosts`.
