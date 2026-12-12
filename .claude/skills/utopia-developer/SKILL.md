---
name: utopia-developer
description: Use when the person asks you to make, change or fix a Utopia app (a .utopia.json file): new app, add a field or screen, fix a button that does nothing, wire a connector or permission, make `utopia-check` pass.
layer: developer
index: make or fix a Utopia app file (A2UI + utopia block, components, actions, data paths, permissions, utopia-check)
---

# Utopia, writing apps (layer 2 of 4)

An app is ONE JSON file, `<id>.utopia.json`: an A2UI v1.0 screen file plus a `utopia` block. It is data only: nothing in it is evaluated as code except the sandboxed `script` op. Prefer config over code; reuse a kit component before inventing a layout.

## Workflow

1. Read the app first (`read_app`, or the file) and keep its ids stable (data, links and sync are keyed by `utopia.id`).
2. Edit the JSON. Smallest change that works.
3. Check it: `npx utopia-check <file|dir>` (in the repo: `npm run check-app -- apps/<id>.utopia.json`). Errors mean install refuses the file; warnings mean it installs but Discover will not list it. Exit 1 on any error. Fix to zero errors and zero warnings.
4. In the repo also run `APPS=<id> npx vitest run test/apps.test.tsx` (renders it and presses every button).
5. Changing an installed app inside Utopia keeps its previous version first, so the person can Undo.

## File shape

Top level: `name`, `description`, `messages` (A2UI: one `createSurface` per screen with `surfaceId`, `catalogId: "https://utopia.dev/catalog/v1"`, `dataModel`, `components`), `utopia`.

`utopia` block (unknown keys are flagged; `v` and `id` required): `v: 1`, `id` (lowercase letters, digits, `-`), `icon`, `color` (#rrggbb), `category` (Home, Food, Money, Health, Fitness, Work, Study, Travel, Family, Hobbies, Social, Fun, Tools), `permissions`, `hosts` (https hostnames for `fetch`, Embed, Lottie, Media), `connectors`, `actions`, `computed`, `functions`, `lists` (field types: text, longtext, number, choice, bool, date, image, url), `shares` (top-level lists others may read), `reads` / `uses` (others' shared lists, read-only at `/$apps/<app>/<list>`), `writes` (others' actions), `subscribes`, `schedule`, `widget`, `contributes`, `strings`, `dataVersion` + `migrations` (data-only ops), `needs` / `wants`, `blocks`, `types`, `accepts`.

Limits: file 512 KB, starting data 200 KB, 200 actions, ops nested 8 deep, scripts 2 s and 64 KB, 50 functions.

## Screens and components

A screen has a component with id `root`. Children are referenced by id, and every id referenced must exist. Basic: Text (`# ` headings, `variant: caption`), Image, Icon, Row, Column, List, Card, Tabs, Modal, Divider, Button (`variant` primary / borderless / danger; `child` is a Text), TextField (variants shortText, longText, number, obscured, email, phone, url, code), CheckBox, ChoicePicker, Slider, DateTimeInput. Utopia: Stat, Chart, Progress, Board. Kit: Plot, Calendar, TimeGrid, Heatmap, Map, Markdown, RichText, Sketch, Svg, Skia, Rive, VegaChart, Glyph, Badge, Ring, Avatar, Carousel, Countdown, QR, Media, Embed and more. Full list with examples: `docs/reference/components.md` (in-app Help, Reference). Icon-only buttons and images need a label or description (accessibility lint).

## Data paths

- `{"@path": "/count"}` reads app data; absolute paths start with `/`. Inside a `List` template, `{"@path": "title"}` is relative to the item. `${/path}` interpolates inside text (`formatString`).
- A `TextField` or `CheckBox` `value` bound to a path writes it as the person types.
- `List`: `"children": {"componentId": "row", "path": "/tasks"}`. Each item gets `id` and `at` when added.
- Read-only: `/$apps/...` (other apps), `/$sys/...` (Utopia's own apps only). In actions: `/$event/<name>` (the button's `context` fields), `/$event/item` in `each`. In functions: `/$arg/<param>`.
- Every path an op or a component reads must exist in `dataModel` or `computed`; the checker names the near miss ("did you mean").
- A button's event: `"action": {"event": {"name": "drop", "context": {"id": {"@path": "id"}}}}`. The name must be a key of `utopia.actions` (or built-in `go` / `back`); every action must be triggered by a button, a schedule or a `call`.

## Actions (ops, run in order)

`set`, `add` (`item`, `top`), `remove` (`id` or `all: true`; without either the checker errors), `patch` (`id` + `with`), `toggle`, `inc` (`by`), `move`, `reset`, `go`, `back`, `if` (`then` / `else`), `each` (`do`), `toast`, `ask` (AI; permission `ai`), `native`, `call` (another action; args at `/$event/<name>`), `script` (JS function body, sees only `args`, returns JSON, `into` a path). Migrations may use only data ops.

An action is callable from outside (links, workflows, MCP, Shortcuts) when none of its ops needs the screen (`pickImage`, `scan`, `share`, `openUrl` and others do not qualify).

## Native ops and permissions

`{"native": "<op>", "args": {...}, "into": "/path"}`. Permissions: ai, share, camera, location, notify, web, motion, microphone, contacts, calendar, biometrics, files, nfc, flows, sms, health, bluetooth, serial, background. Declare only what an op needs (an unused one is an error). No-permission ops: haptic, clipboard, speak, battery, play, device, network, locale, tool. `fetch` needs `web` and an https host in `hosts`. See `docs/reference/native.md`.

## Functions and computed

`{"@call": "name", "args": {...}}` anywhere a value goes: add, sub, mul, div, count, length, sum, max, filter, sort, find, eq, gt, lt, and, not, if, concat, join, formatString, formatDate, formatNumber, formatCurrency, today, addDays, daysBetween, groupCount, groupSum and more (`docs/reference/components.md`, Functions). `computed` maps a data path to a value derived from others, recomputed after every change; two computed values reading each other is an error. Own functions: `utopia.functions.<name> = {params, body}` (not a built-in name; calls nest 8 deep).

## Data types (money, dates, phones, units, text)

Store amounts as strings, never floats; use these instead of `add`/`mul` for money. `moneyAdd/Sub/Mul(a, b)`, `moneySum(list, field)`, `moneyRound(value, digits, mode)` (half-even by default), `moneyFormat(value, currency)`. Dates keep their kind (`dateKind`: date, datetime, instant, duration, month "2027-03", year, approx "~1990"): `dateAdd/dateSub(value, by: "P1M", zone?)`, `dateDiff(from, to, unit?)`, `dateAt(value, zone, resolve: "earlier"|"later")` (required in a daylight-saving gap or overlap), `dateIn(instant, zone)`. Phones: `phoneParse/phoneValid/phoneFormat(value, country?)` (keeps leading zeros and extensions; store the text, show the format). Units: `unitConvert(value, from, to)`, `unitFormat` (kg to m is an error). Text: `textLen`, `textCut(value, max)` (never splits a Telugu letter or emoji), `textSort(list, by, locale)`. Full table: `docs/reference/components.md`, Functions.

## Connectors

List them in `utopia.connectors`: one of the person's MCP servers by key (`mcp-<name>`) or an own connector as JSON. Call with `{"native": "connector", "args": {"use": "<id>.<op>", ...}}`. The person connects accounts once in Settings, Connections; the app never sees tokens. Reference: `docs/reference/connectors.md`.

## What utopia-check enforces

Errors: bad JSON; missing `root`; wrong `catalogId`; a child, `go` target or `call` that does not exist; an event with no action; unknown op, op key, permission, host shape or category; a data path not in the starting data or computed; a list op on a non-list; `remove` with no `id`; ops nested too deep; a permission nothing needs; a computed cycle; `/$sys` use; list items that disagree with `lists`; `strings` keys missing from `en`. Warnings: accessibility labels, actions nothing triggers, schema shape. Never ship an error; treat warnings as errors.

## Minimal example (passes `npx utopia-check`)

```json
{
  "name": "Counter",
  "description": "Tap to count.",
  "utopia": {
    "v": 1,
    "id": "counter",
    "icon": "🔢",
    "category": "Tools",
    "actions": {
      "up": [{ "inc": "/count", "by": 1 }, { "native": "haptic" }],
      "reset": [{ "set": "/count", "to": 0 }]
    }
  },
  "messages": [{
    "version": "1.0",
    "createSurface": {
      "surfaceId": "home",
      "catalogId": "https://utopia.dev/catalog/v1",
      "dataModel": { "count": 0 },
      "components": [
        { "id": "root", "component": "Column", "children": ["title", "n", "plus", "zero"] },
        { "id": "title", "component": "Text", "text": "# Counter" },
        { "id": "n", "component": "Stat", "label": "Count", "value": { "@path": "/count" } },
        { "id": "plus", "component": "Button", "variant": "primary", "child": "plus_t", "action": { "event": { "name": "up" } } },
        { "id": "plus_t", "component": "Text", "text": "Add one" },
        { "id": "zero", "component": "Button", "child": "zero_t", "action": { "event": { "name": "reset" } } },
        { "id": "zero_t", "component": "Text", "text": "Start over" }
      ]
    }
  }]
}
```

## Fuller example: a list with add, remove, computed, an own function and a permission

```json
{
  "name": "Tasks",
  "description": "Add tasks, tick them off, see what is left.",
  "utopia": {
    "v": 1,
    "id": "tasks-demo",
    "icon": "✅",
    "color": "#2e9e6b",
    "category": "Work",
    "permissions": ["notify"],
    "shares": ["tasks"],
    "lists": { "tasks": { "title": "text", "done": "bool", "due": "date" } },
    "computed": {
      "/left": { "@call": "count", "args": { "list": { "@path": "/tasks" }, "where": { "done": false } } },
      "/summary": { "@call": "left", "args": { "n": { "@path": "/left" } } }
    },
    "functions": {
      "left": { "params": ["n"], "body": { "@call": "formatString", "args": { "value": "${/$arg/n} left" } } }
    },
    "actions": {
      "add": [
        { "if": { "@call": "not", "args": { "value": { "@call": "eq", "args": { "a": { "@path": "/draft" }, "b": "" } } } }, "then": [
          { "add": "/tasks", "item": { "title": { "@path": "/draft" }, "done": false } },
          { "set": "/draft", "to": "" },
          { "toast": "Added" }
        ] }
      ],
      "drop": [{ "remove": "/tasks", "id": { "@path": "/$event/id" } }],
      "clear": [{ "remove": "/tasks", "all": true }],
      "remind": [{ "native": "notify", "args": { "title": "Tasks", "body": "Check what is left", "at": { "@call": "addDays", "args": { "date": { "@call": "today", "args": {} }, "days": 1 } } } }]
    }
  },
  "messages": [{
    "version": "1.0",
    "createSurface": {
      "surfaceId": "home",
      "catalogId": "https://utopia.dev/catalog/v1",
      "dataModel": { "draft": "", "tasks": [{ "id": "t1", "at": "2026-12-01T09:00:00.000Z", "title": "Try Utopia", "done": false, "due": "2026-12-24" }] },
      "components": [
        { "id": "root", "component": "Column", "children": ["title", "left", "field", "add", "list", "remind", "clear"] },
        { "id": "title", "component": "Text", "text": "# Tasks" },
        { "id": "left", "component": "Stat", "label": "Tasks", "value": { "@path": "/summary" } },
        { "id": "field", "component": "TextField", "label": "New task", "value": { "@path": "/draft" } },
        { "id": "add", "component": "Button", "variant": "primary", "child": "add_t", "action": { "event": { "name": "add" } } },
        { "id": "add_t", "component": "Text", "text": "Add" },
        { "id": "list", "component": "List", "children": { "componentId": "row", "path": "/tasks" } },
        { "id": "row", "component": "Row", "align": "center", "children": ["row_done", "row_t", "row_x"] },
        { "id": "row_done", "component": "CheckBox", "label": "Done", "value": { "@path": "done" } },
        { "id": "row_t", "component": "Text", "text": { "@path": "title" }, "weight": 1 },
        { "id": "row_x", "component": "Button", "variant": "danger", "child": "row_x_t", "action": { "event": { "name": "drop", "context": { "id": { "@path": "id" } } } } },
        { "id": "row_x_t", "component": "Text", "text": "Remove" },
        { "id": "remind", "component": "Button", "child": "remind_t", "action": { "event": { "name": "remind" } } },
        { "id": "remind_t", "component": "Text", "text": "Remind me tomorrow" },
        { "id": "clear", "component": "Button", "variant": "danger", "child": "clear_t", "action": { "event": { "name": "clear" } } },
        { "id": "clear_t", "component": "Text", "text": "Clear all" }
      ]
    }
  }]
}
```

Pattern notes: a `bool` field with a `CheckBox` bound to relative `done` toggles in place; `Remove` passes the item `id` through `context`; `remove` with `all: true` is intentional emptying and should be a `danger` button; `shares` exposes the list to other apps only after the person allows it.

## Do not

- Do not embed keys, tokens, personal data or client ids; seed data uses example values and `example.com`.
- Do not ask for permissions or hosts the app does not use: each shows on the consent screen, and an update asking for more does not apply by itself.
- Do not write native or shell code for an app: if the kit lacks a component, say so rather than faking it.
