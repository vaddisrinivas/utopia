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

<!-- capability skills: generated from packages/capabilities/*/skill.md by scripts/skills.mts; the full text, with these sections, is .claude/skills/utopia-developer/SKILL.md -->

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
