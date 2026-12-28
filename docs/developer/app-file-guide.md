# The app file, end to end

Back to the [developer guide](index.md). Moved from the README; the generated [app file reference](../reference/app-file.md) is the field-by-field source.

## An app, end to end

```json
{
  "spec": "2",
  "name": "Water",
  "description": "Glasses of water today.",
  "utopia": {
    "id": "water",
    "icon": "💧",
    "color": "#4fc3f7",
    "actions": {
      "drink": [
        {"op": "increment", "path": "/glasses", "by": 1},
        {"op": "native", "name": "haptic"}
      ]
    }
  },
  "messages": [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "home",
        "catalogId": "https://utopia.dev/catalog/v1",
        "dataModel": {"glasses": 0},
        "components": [
          {"id": "root", "component": "Column", "children": ["title", "ring", "add"]},
          {"id": "title", "component": "Text", "text": "# 💧 Water"},
          {
            "id": "ring",
            "component": "Ring",
            "value": {"@path": "/glasses"},
            "max": 8,
            "label": "of 8 glasses"
          },
          {
            "id": "add",
            "component": "Button",
            "child": "add_t",
            "action": {"event": {"name": "drink"}}
          },
          {"id": "add_t", "component": "Text", "text": "Drink one"}
        ]
      }
    }
  ]
}
```

Start the file with `"$schema": "https://<your site>/contracts/app.file/v2.schema.json"` (every app in `apps/` does; a fork's `fork-init` script keeps it on your site) and any editor that follows JSON Schema, VS Code included, completes keys, shows each key's description and flags a wrong value as you type. Utopia ignores the line when the app runs.

Save it as `water.utopia.json` and open it in Utopia. That's the whole app. Data lives in the app's data model and stays on the device. Actions are a small fixed set of operations: `set`, `add`, `remove`, `patch`, `toggle`, `inc`, `reset`, `go`, `back`, `if`, `each`, `toast`, `ask` and `native`. Expressions call a fixed list of pure functions, such as `count`, `sum`, `filter`, `daily`, `formatDate` and `formatCurrency`. Dates are local time: `nextDate(date, every, from?)` steps a date by `day`, `week`, `month`, `year`, `"2 weeks"` or a weekday list (31 Jan + 1 month is the end of Feb), `startOf(date, "week"|"month"|"year")` (weeks start Monday), `weekday(date)`, and `formatDate(value, "short"|"long"|"time")` as well as patterns.

Utopia refuses a file over 512 KB, with over 200 KB of starting data, over 200 actions or ops nested over 8 deep (`KEYS` and `LIMITS` in `packages/runtime/package.ts`), or with a data path whose first key is in neither the starting data nor `computed` (a list op must meet a list or nothing yet), or with computed values that read each other in a loop. It warns about likely mistakes, such as an action no button triggers, a key or category it doesn't know (with the nearest one) or a starting item that doesn't fit its list's shape (`lint()`): a newer app file still opens on an older Utopia.

An optional `lists` block names each top-level list's fields and their types (`text`, `longtext`, `number`, `choice`, `bool`, `date`, `image`, `url`), for example `"lists": { "expenses": { "name": "text", "amount": "number", "date": "date" } }`; a list without one is read from its first starting item (`shapeOf()`).

An optional `accepts` block says which field of a list takes a thing shared from another app or sent by a workflow, by role (`text`, `url`, `file`, `date`), for example `"accepts": { "links": { "text": "title", "url": "url" } }`. The share screen offers those lists first; a list without one gets fields guessed from their names. `lint()` warns about a list or field that isn't there, with the nearest name.

An optional `types` block names a shared data type for a list (`task`, `event`, `contact`, `note`, `place`), for example `"types": { "items": "task" }`. The type is DATA — a registry of common field maps in `packages/types/*.json`, loaded by `packages/blocks/types.ts` — so a Task-producing app and a Task-consuming app interoperate without a private agreement: `shapeOf()` fills the list's shape from the type (with any `lists` fields over it) and `acceptsOf()` inherits its share-sheet roles (a typed list needs its own `accepts` only to override them). A shared list of a type is discoverable by type (`sharedOfType()`); an unknown type is a `lint()` warning, so a newer app still opens.

`lint()` also warns about a button that shows only an icon with no `@accessibility` label, and an `Image` with no `description` (an empty one marks it decorative). An optional whole number `needs` names the least format level an app wants (`LEVEL` in `package.ts`, 1 today, raised only when the format gains something older Utopias can't run); an older Utopia refuses a higher one with "This app needs a newer Utopia". A bad `needs` is only a warning.

An update that reshapes saved data raises an optional whole number `dataVersion` and adds `migrations`, version → data ops (`set`, `add`, `remove`, `patch`, `toggle`, `inc`, `move`, `reset`, `if`, `each`) that turn the version before's data into it, for example `"dataVersion": 2, "migrations": { "2": [{ "each": { "@path": "/items" }, "do": [{ "set": "/items/${/$event/index}/name", "to": { "@path": "/$event/item/title" } }, { "remove": "/items/${/$event/index}/title" }] }] }`. Saved data keeps its version under `$version` (none is 0), so it travels with sync and backups: on open, each migration above it up to `dataVersion` runs once, in order, before new defaults fill in, and History keeps the data as it was first. It's all or nothing: a failure leaves the data as it was, logs why and opens the app on it. A fresh install starts at `dataVersion` and runs none. An app older than its data (`$version` above its `dataVersion`), or one whose newer copy a sync brought and this Utopia refused, opens to be read only and says so: no action, workflow, widget or assistant writes into it until the app here knows that form. Undo and History put an app and its data back together. `lint()` warns about a version that isn't a whole number or is above `dataVersion`, and ops that don't parse.

An optional `schedule` runs actions on their own: `"schedule": [{ "run": "resetDay", "every": "day", "at": "00:00" }]`, with `every` one of `hour` (at the minute of `at`), `day` (the default), `week` (Mondays unless `days` says) or `month` (the 1st), `at` a local time (default `00:00`) and `days` weekdays like `["mon","thu"]`. Install, the app page in Discover and Your data list each entry in words ("Runs Reset day every day at 00:00"). While Utopia is open it checks at start, on each return to the foreground and every minute, and runs each entry due since it last ran once, never a backlog after days away; an entry it sees for the first time only starts counting. While Utopia is closed nothing runs, the same on every platform. A run goes through the headless runner (`packages/runner/headless.ts`): the app's own saved data, the gates its screen has, all or nothing (a failure saves nothing). Runs are listed with workflow runs in Your data, and failures go to the inbox. `check()` refuses a `run` that isn't one of the app's actions or whose ops use a native that needs the person at the screen (pickers, `scan`, `dictate`, `record`, `unlock`, `share`, `clipboard` and the others in `SCREEN`); `lint()` warns about an `every`, `at` or `days` it can't read, which never runs.

An optional `settings` declares the app's own options, so you never draw a settings screen. Each field has a `label`, a `type` (`switch`, `choice`, `number`, `text` or `time`), the data `path` it writes and a `default`: `"settings": [{ "label": "Focus minutes", "type": "number", "path": "/cfg/mins", "default": 25, "min": 5, "max": 90, "step": 5 }, { "label": "Remind me", "type": "switch", "path": "/cfg/remind", "default": true, "run": "setReminder" }]`. Utopia draws them on the app's settings page (menu → **Settings**), next to People, Permissions, Data and Remove, in the same style as every other app. A value is saved in the app's data, so it syncs and backs up with it and your screens read it at `/cfg/mins` as usual. `default` is what the app starts with where nothing is saved. A `choice` takes `options` (plain strings or `{label, value}`); a `number` takes `min`, `max`, `step` and `unit`; any field takes a `hint`. `run` names an action that runs without the screen after a change (to set a reminder again), so it can't use a picker or prompt. An older Utopia ignores `settings`; keep the starting value of each path in your data so the app works there too. Don't put anything about Utopia itself here (theme, language, sync): those are Settings, and one setting has one home.


An optional `category` files the app in Discover: `Home`, `Food`, `Money`, `Health`, `Fitness`, `Work`, `Study`, `Travel`, `Family`, `Hobbies`, `Social`, `Fun`, `Games`, `3D & AR` or `Tools`. One this Utopia doesn't know yet reads as Other (`categoryOf()`).

A pack gets several apps at once: `packs/<id>.pack.json` is `{ "name", "icon", "description", "apps": [app ids], "folder": "Meetings", "rules": [Workflows rules] }` (`rules` optional, each a Workflows rule: `{ "id", "name", "when", "on": "app/list", "then": "app/list" | "notify" | "speak", "item", "text", "set", "run" }` and the trigger keys above). Get pack installs each app as one Get would, files them in that folder (yours of that name if you have one) and adds the rules to Workflows switched off; each app still asks for what it needs when first opened. `parsePack()` (`packages/native/pack.ts`) names every problem in plain words and warns about keys it doesn't know; `publish.mts` writes the checked packs to `packs.json` beside `index.json`, skipping apps the catalog lacks.

## Write your own generator

Any program can write Utopia apps: it only has to emit the JSON above. Two things keep it honest:

- `packages/spec/utopia-v1.schema.json` is a JSON Schema (draft 2020-12) for the file and its `utopia` block: every key, op, native, permission, category and connector shape, as strict as the catalog gate. Feed it to your language's validator, or to a model's structured output.
- `npm run check-app -- <file.utopia.json|dir>…` runs Utopia's own `check()` (errors: install refuses the file) and `lint()` (warnings: it installs, the catalog refuses it) and exits 1 on any error. The schema can't see everything `check()` does: component references, data paths that aren't in the starting data, computed loops, size limits and nesting depth, so run both.

`test/schema.test.ts` runs the schema and `check()` over every app in `apps/` and compares the schema's lists with the code's, so the two move together. A newer Utopia may add keys; a file that needs one says so with `needs`.

## Build your own app

A small dev kit (`scripts/`, nothing to install beyond this repo's deps) gives you the loop a generator or a person editing by hand both want:

- `npm run dev <file.utopia.json>` watches the file and, on every save, runs `check()` + `lint()` and then the file's own examples and tests against the real headless runtime (`packages/runtime/runtime.ts`), printing errors, warnings and each case's result. Leave it running beside your editor.
- `npm run test:app <file.utopia.json>…` does the same once and exits non-zero on any check error or failing case, for CI. It loads the file exactly as the device does (`parsePackage` → `check()` → `lint()`).
- `npm run format:app [file]` prints the format stamp: `utopia-v1`, the format `level` this Utopia speaks (an app installs when its `needs` ≤ that level), and the file's own `needs` and `dataVersion`. `npm run format:app -- --migrate` explains how to move saved data across a format change (migrations live in the app file and run on the device; see `dataVersion`/`migrations` above).

A file may declare two optional top-level keys (siblings of `utopia`, not inside it, so they are never a lint warning, and install ignores them):

```json
{
  "examples": [
    { "name": "empty" },
    { "name": "part-way", "data": { "glasses": 5 } }
  ],
  "tests": [
    { "name": "drink adds one", "run": ["drink"], "expect": { "/glasses": 1 } },
    { "name": "from a step event", "run": [{ "action": "setGoal", "event": { "n": 10 } }], "expect": { "/goal": 10 } }
  ]
}
```

An `examples` entry opens the app on its `data` (or empty) and passes if nothing fails. A `tests` entry opens on its `data`, runs each `run` step — an action name, or `{ "action", "event" }` where `event` is the `/$event` the action reads — then checks every `expect`: a JSON pointer that must deep-equal the given value. Tests use the data and navigation ops (`set`, `inc`, `go`…); an op that needs the device or AI (`ask`, `native`) has no host here and is reported as a failure.

## Augmented reality

`ARScene` is a Scene3D with "View in your room" on, drawn by the same three.js engine (ADR 0049). the iPhone, iPad and Android apps open a native AR view (ARKit and RealityKit, ARCore) that places the nodes on a surface the person taps, at real size, with move, twist and pinch (`gestures`), tracks `images` (a node with `anchor: "image:<id>"` sits on that picture) and runs a node's `onTap`; Android Chrome and Quest start a WebXR AR session; Safari on an iPhone opens AR Quick Look; anywhere else it stays a 3D view. The app declares the permission `ar`, which the consent screen shows as camera use. A node's `onTap` runs one of the app's actions with the node's `id` in `/$event/id`. Props can be bound to app values.

```json
{
  "spec": "2",
  "name": "Room Cube",
  "description": "Put a cube on the table, and tap it to count.",
  "utopia": {
    "id": "room-cube",
    "icon": "🧊",
    "category": "Tools",
    "permissions": {"grants": ["ar"]},
    "actions": {"tapped": [{"op": "increment", "path": "/taps", "by": 1}]}
  },
  "messages": [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "home",
        "catalogId": "https://utopia.dev/catalog/v1",
        "dataModel": {"taps": 0, "side": 0.2},
        "components": [
          {"id": "root", "component": "Column", "children": ["title", "n", "ar"]},
          {"id": "title", "component": "Text", "text": "# Room Cube"},
          {"id": "n", "component": "Stat", "label": "Taps", "value": {"@path": "/taps"}},
          {
            "id": "ar",
            "component": "ARScene",
            "height": 360,
            "planes": "horizontal",
            "nodes": [
              {
                "id": "cube",
                "kind": "box",
                "size": {"@path": "/side"},
                "position": [0, 0.1, 0],
                "material": {"preset": "gold"},
                "onTap": {"event": {"name": "tapped"}}
              }
            ]
          }
        ]
      }
    }
  ]
}
```

- `nodes`: `{id, kind: box|sphere|plane|cylinder|text|model, size, text, src, position, rotation, scale, material, animation, anchor, onTap}`. Sizes and positions are metres, rotation is degrees. A cylinder is drawn as a box on phones for now.
- `anchor`: `"plane"` (the default) or `"image:<id>"`. `images` lists the pictures to track: `[{id, src, width}]`, `width` being the printed width in metres.
- A `model` is a `.glb` or `.gltf` file, at most 25 MB, held by the app or on a host in `hosts` (with permission `web`). Apps never carry scripts or shaders; `material` takes a preset or a colour.
- Where there is no WebXR and no system viewer (Mac and Windows browsers, iPhone without a `usdz`), the block stays a 3D view with no AR button.
- A phone can't run AR on a simulator. Check it on a real phone.

## Empty lists

A `List` with `empty: "text"` shows that one muted line when it has no rows (never a large block). Add `emptyIcon: "<icon name>"` for a small section-specific icon; with none, the line has no icon. Hide a whole section (heading plus action) at zero with `visible` on its components, for example `visible: { "@call": "gt", "args": { "a": { "@path": "/view/n" }, "b": 0 } }`.
