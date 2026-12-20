# Family feature matrices

One file per app family: what the category leaders offer, and for each feature whether Utopia has it, can build it from existing parts, or needs a new platform capability. The aim is one finished template per family, with variants made by script from compact specs (`packages/forge`, `apps/presets`), so what a family lacks is named once here and filled once on the platform.

Written 2026-12-14 against `master` 49450af7. Rival feature lists come from the research in `docs/research/flagship/` and the rivals' own pages where those were read; marks for the platform come from the spec (`packages/spec/v2`), `docs/reference` and the catalog apps named in each file's `studied`.

## The files

- `<family>.features.json`: one per family in `packages/device/families.ts` (all but `3d`, which has no words of its own).
  `rooms` (live call, shared board and video) is the newest: `rooms.template.json` and `catalog/variants/rooms/` make Huddle Rooms and Watch Rooms.
  Device shape (FAM3): watch-width windows get 48 dp chips; a car draws list rows like a watch; see `devices.md` and `docs/guide/devices.md`.
- `gaps.json`: every new capability a feature can point at, with the least-code way to fill it.
- `features.schema.json`: the JSON Schema for both. `test/familyFeatures.test.ts` checks every file against it.

### A family file

```json
{
  "family": "tasks",
  "label": "Tasks and checklists",
  "scope": "one sentence",
  "studied": ["my-day", "homestretch-tasks", "yoga-flexibility-goals"],
  "rivals": [{ "name": "Todoist", "note": "what it is known for" }],
  "features": [
    { "n": 1, "area": "views", "name": "Kanban board with drag between columns", "status": "have", "uses": ["component:Board"] },
    { "n": 2, "area": "organize", "name": "Drag to reorder or move between groups", "status": "gap", "gap": "drag-reorder", "uses": ["step:reorder"] }
  ]
}
```

`status`:

- `have`: the platform ships it; the family app only turns it on or lays it out. `uses` names what makes it so.
- `config`: the app JSON can do it by composing parts that exist (formulas, actions, data, connectors). No platform change; it is work in the family template.
- `gap`: needs a new capability. `gap` is an id in `gaps.json`; `uses` (optional) is what it would sit on.

`uses` entries are `kind:name`, and the test checks each one exists:

| kind | checked against |
| --- | --- |
| `component` | `packages/spec/v2/ui.catalog.json` |
| `function` | `packages/spec/v2/functions.catalog.json` |
| `native` | the native ops in `actions.schema.json` |
| `permission` | `permissions.schema.json` |
| `step` | the action step kinds in `actions.schema.json` |
| `trigger` | the workflow `when` list in `docs/reference/triggers.md` |
| `op` | the shell ops in `packages/spec/v2/capabilities.json` |
| `doc` | a file in the repo (a guide or ADR that says so, or the source file) |

`area` groups features (views, fields, recurrence, reminders, capture, search, organize, attachments, io, sharing, glance, devices, offline, history, templates, stats, ai, automation, keyboard, privacy, playback, play, other). Each file has 30 to 60 features.

To change a mark: edit the file, keep `n` in order, and run `npx vitest run test/familyFeatures.test.ts`. When a gap is filled, change its features to `have` or `config`, drop the `gap` key, add `uses`, and delete the entry from `gaps.json`; the README table below must then be updated to match (the test reads it).

## Not repeated in every file

The shell gives every family these, so they are left out of the 30 to 60: sync across devices and offline use (ADR 0003, 0005), history and conflicts that never lose data (ADR 0022), themes and accessibility, translations, assistant and MCP access, backup, the home search, Siri and Shortcuts, and CSV import. A family file lists one only where it needs a family-specific twist (for example, notification buttons, widgets, or a lock for health data).

## Where each family stands

| Family | Rivals | Features | have | config | gap |
| --- | --- | --- | --- | --- | --- |
| Tasks and checklists (`tasks`) | 8 | 58 | 35 | 21 | 2 |
| Notes and journal (`notes`) | 10 | 59 | 41 | 14 | 4 |
| Money, budget and bills (`money`) | 9 | 56 | 41 | 14 | 1 |
| Health, habits and fitness (`health`) | 13 | 60 | 30 | 23 | 7 |
| People and contacts (`people`) | 9 | 57 | 34 | 19 | 4 |
| Events, trips and planning (`events`) | 9 | 60 | 36 | 18 | 6 |
| Inventory and collections (`inventory`) | 9 | 59 | 39 | 16 | 4 |
| Food and cooking (`food`) | 9 | 60 | 29 | 26 | 5 |
| Home, pets and garden (`home`) | 9 | 60 | 33 | 21 | 6 |
| Study and learning (`learning`) | 9 | 60 | 39 | 18 | 3 |
| Work and projects (`work`) | 10 | 60 | 37 | 21 | 2 |
| Games, media and hobbies (`fun`) | 9 | 60 | 38 | 20 | 2 |
| Play, stories and quests (`play`) | 9 | 59 | 45 | 11 | 3 |
| **All** |  | 768 | 477 | 242 | 49 |

Most of every family is `have` or `config`: the building blocks are there, and the shallow variants come from not using them. The gaps are few, small, and shared.

## Gaps, ranked by how many families each unblocks

Ties break by the number of features it fills. Size is S about an hour, M half a day, L a day or more. Each fill follows AGENTS.md: reuse what is in the repo first, then a standard, then a maintained library, then new code.

| # | Gap | Families | Features | Size | What | Least-code fill | Families named |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `live-activity` | 7 | 7 | M | Lock-screen timer or progress: A running timer or progress that stays on the lock screen or in the status bar (workout rest, cooking, focus, a trip leg). | Drive an ActivityKit Live Activity (iOS) and an ongoing notification with a chronometer (Android) from the same `picture` and `contributes` line widgets already use. Library: expo-widgets (already in) with ActivityKit. | tasks, health, events, food, work, play, care |
| 2 | `persistent-alarm` | 6 | 6 | M | Alarm that rings until answered: A reminder that keeps ringing through silent and focus modes until acknowledged (medicine, wake-up, a timer). | An `alarm: true` argument on `notify`: AlarmManager.setAlarmClock on Android and AlarmKit on iOS 26; Done and Snooze buttons exist already. Standard: Android AlarmManager alarm clock, iOS AlarmKit. | tasks, health, events, food, home, care |
| 3 | `doc-viewer` | 5 | 5 | M | In-app PDF and image viewer: Open a PDF or large picture in the app with zoom, pages and highlights (manuals, receipts, contracts, textbooks, boarding passes). | A `pdf` kind in Media: PdfRenderer (Android), PDFKit (iOS), pdf.js on the web. Library: pdf.js (Apache-2.0). | notes, inventory, home, learning, fun |
| 4 | `fetch-pages` | 5 | 5 | M | Fetch a page, not only JSON: GET a web page, feed or calendar from a declared host and read it: readable text, schema.org data, RSS, ICS (recipes, articles, products, bookings, podcasts, shared calendars). | Give `fetch` and connectors an `as: "text"` and a `page` reader that returns title, text and JSON-LD; the hosts list and permission stay as they are. On the web the call goes through the relay, as connectors do. Standard: schema.org JSON-LD, RSS 2.0/Atom, RFC 5545; Library: @mozilla/readability (Apache-2.0), fast-xml-parser (MIT). | notes, events, food, learning, fun |
| 5 | `vision-ask` | 5 | 5 | S | Ask the AI about a picture: Send a photo with `ask` to identify, read, count or describe it (a plant, a receipt, a dish, a card, a part). | An `image` argument on the `ask` step, passed to the provider's image input; on-device first, the cloud key only if the person set one. No new op. | money, inventory, food, home, care |
| 6 | `data-packs` | 4 | 4 | M | Reference data packs: A read-only dataset installed once and searched offline: food nutrition, drug interactions, plant care, airports, tax tables, word lists. | A pack is signed JSON lines kept as app media and searched with `mediaSearch`; packs install like apps. Online lookups through `fetch` on a declared host stay the first choice. Standard: JSON Lines. | health, inventory, food, home |
| 7 | `audio-transcribe` | 4 | 4 | M | Transcribe a recording: Turn a recorded or picked audio file into text on the device (meetings, lectures, voice notes, calls). | A `transcribe` mode on `dictate` that takes a file; Whisper small model through the runtime the model runner already uses; text never leaves the device. Library: whisper.cpp via whisper.rn (MIT); transformers.js on the web. | notes, learning, work, care |
| 8 | `graph-layout` | 3 | 3 | S | Graph of linked items: Show items and their links as a graph you can pan and tap (notes, people, task dependencies, family trees). | A formula `forceLayout(nodes, links)` returns x and y; draw it with Svg or Skia, which exist. Library: d3-force (ISC). | notes, people, play |
| 9 | `map-layers` | 3 | 3 | M | Map with routes, areas and clusters: A Map that draws lines, polygons, coloured and clustered pins and a selected pin, from app data. | Feed GeoJSON to the Map component; draw it with the renderer already used on each platform. Standard: GeoJSON; Library: MapLibre GL / maplibre-react-native (BSD). | health, events, play |
| 10 | `nfc-write` | 3 | 3 | S | Write an NFC tag: Write a link or text to a tag so a tap opens the item or runs an action (a shelf, a plant, a card). | A `write` argument on the `nfc` op using the same module; the tag holds a `utopia://run/...` action link. Standard: NFC Forum NDEF; Library: react-native-nfc-manager (already in). | people, inventory, home |
| 11 | `location-track` | 3 | 3 | M | Record a route: Record GPS positions while the app is in the background and keep the track (runs, rides, walks, trips, field rounds). | One `track` native op over expo-location background updates and the TaskManager task `geofence.ts` already registers; stores GeoJSON points in app data. Standard: GeoJSON LineString; Library: expo-location (already in). | health, home, field |
| 12 | `wallet-pass` | 2 | 2 | L | Wallet passes: Read a .pkpass or add a pass (ticket, boarding pass, card, loyalty) to the phone's wallet. | Reading and showing a .pkpass is local; adding needs a certificate-signed pass, which only a server can issue, so the first step is read-only. Standard: Apple PassKit pass format; Needs a server: not planned. | people, events |
| 13 | `contacts-bulk` | 2 | 2 | S | Whole address book: Read all contacts, groups and birthdays, find duplicates, and write a contact back; not just pick one. | A `contacts` native op beside `pickContact` on expo-contacts (already in), with the same `contacts` permission; vCard for the file route. Standard: RFC 6350 vCard; Library: expo-contacts (already in). | people, care |
| 14 | `watch-sensors` | 2 | 2 | L | Watch workout and sensors: A session on the watch with heart rate, haptic cues and one-tap logging, sent to the phone's app (workouts, breathing, sleep, cooking timers). | One generic watch session screen described by app data (steps, timers, what to log) on the watch app that exists, reading heart rate from HealthKit workout sessions and Health Services. Standard: HealthKit HKWorkoutSession, Wear Health Services. | health, care |
| 15 | `map-offline` | 2 | 2 | L | Offline map tiles: A downloaded map region that works with no network (trips, hikes, field work). | One PMTiles file per region kept as app media, read by the Map; the person picks the region. Standard: PMTiles single-file tile archive; Library: pmtiles (BSD). | events, field |
| 16 | `health-more` | 1 | 1 | M | More health data, and writing it: Read more health types (HRV, blood pressure, glucose, SpO2, water, mindful minutes, cycle, nutrition) and write workouts, weight, nutrition and mindful time back. | Widen the type list and add a `write` argument to the existing `health` op; same permission, same two libraries. Library: @kingstinct/react-native-healthkit and react-native-health-connect (both already in). | health |

### Reading the table

- The first five (``interchange-formats`, `quick-add-parse`, `field-suggest`, `grid-edit`, `saved-views``) are each an hour to half a day and touch most families; build them first.
- `fetch-pages`, `vision-ask` and `interchange-formats` are what let a family's rivals' content come in (recipes, books, bookings, plant photos, other apps' exports).
- `location-track`, `health-more`, `watch-sensors` and `live-activity` are the device work; they need a native build (the O5 rebuild in `docs/design/blocks.md`).
- `wallet-pass` cannot be completed without a server that signs passes, so only its read-only half is planned.
- Some blocks.md gaps are already filled and are `have` here (repeating reminders, `nextDate`, schedules, notification buttons, widgets, many-pin Map, media that syncs, shared spaces, health reads).

## Variants by script

A variant is a preset (`apps/presets/*.preset.json`: `extends`, `swap`, `patch`) or a forge spec (`packages/forge`: fields, seed rows, kind). The `config` rows are what the template carries so a variant needs only words, fields and seed data; the `have` rows come free. A variant must not turn on a `gap` row until its capability exists.

## Templates, parts and variants (lane T2)

The matrices say what a family needs; these make the apps.

- `catalog/parts/<part>.json`: one reusable fragment (a screen section, an action, a computed value, a form block, a glance line, a key map). It names what it `needs` (a date field, a choice field, a notes field; a part whose fields an app lacks is left out), what it `provides` (the `kind:name` tokens of this README, checked by `test/familyFeatures.test.ts`), and what it adds: `components`, `top` (above the views; order 60 and up goes to the "More" view), `tabs`, `form`, `rowActions`, `actions`, `hooks` (`after_save`, `after_toggle`), `computed`, `data`, `perms`, `keys`, `contributes`. Text may hold `{{field}}` values from the variant (`title`, `date`, `num`, `choice`, `items`, ...), `{"$if": "var", "then": ..}` and `"{{*list}}"` to splice a list.
- `catalog/families/<family>.template.json`: the parts the family uses, in order, `optIn` for the ones an app takes only when it asks (photo, place, scan, person, voice, files, ...), and `vars` for what is family-wide (a file format, a currency, a lookup host).
- `catalog/variants/<family>/<id>.json`: one app: name, icon (an icon name), accent, fields, seed rows, `with` (the opt-in parts), `omit`, and `replaces: [id]` when it takes the place of an older app of the same id (the new file must keep every list and field the old one had, or the script refuses, so saved data survives; nothing needs a migration while fields are only added).
- `npx tsx scripts/families.mts --generate [--only=id,id]` writes `apps/<id>.utopia.json` with `utopia["x-utopia-generated"]` set; `--check` fails when a file is not what its variant and template make now, and never touches an app that lacks the marker unless the variant names it in `replaces`; `--report` writes `coverage.md` and raises `coverage.floor.json`.
- A feature counts as wired when every `uses` entry is provided by a part of the family's template, or by the shell for any app that declares a list (import and export, history, conflicts, workflow triggers on saved items). It says the capability is switched on and drawn, not how deep a rival's version of it goes.

Capture parts (photo, place, sketch, voice) are opt-in per variant via `with`; `omit` drops a part (e.g. `dictate` for apps where notes are not speech).
`pick` and `review` are safe in any variant: pick has no random computed (reload gives the same data), and a blank row is a new FSRS card.

## Device classes (FAM1, ADR 0089)

`devices.json` says how every family works on phone, tablet, desktop, watch, TV and car: per-class defaults (watch and car are cut from the family's `glance` part, TV is the focusable screen, tablet and desktop are the renderer's master-detail) and the few pairs a family overrides or rules out with a reason. A family with no entry works everywhere on the defaults. `devices.schema.json` is the one schema; `devices.md` is the generated families x classes table (`npx tsx scripts/device-coverage.mts --write`). `test/familyDevices.test.ts` fails on an unexplained gap (a family missing the part a class needs and not declared), hover-only keys, targets under the class minimum, car/watch glances over their item limit and shortcuts that are not actions. `scripts/device-shots.mts` takes the six-size screenshots.

### Apps say what will not work (FAM2)
`scripts/spec-build.mts` writes `utopia.targets.notOn` (`{device: reason}`) for every `unsupported` pair of the app's family in `devices.json`. Discover shows "Not available on watch and car". `car` is a device value. `targets.devices` stays derived from the blocks.

## Converting a hand-written app (CONV2)

`npx tsx scripts/family-similarity.mts --emit DIR --min 0.5` writes a family spec per app; `npx tsx scripts/conv-gate.mts DIR [--install]` keeps only specs that build, keep every behaviour of the original (extras may only add) and pass the device lints. `extras()` carries actions, computed paths and ui/draft defaults that differ from the family's, so the app's own wins. The `glance` part (widget, home card, voice shortcut, share-in) asks for nothing; the dictate button and the microphone permission are the separate `voiceadd` part, so an app without the microphone still gets watch/car glances (CONV3, `test/glance-split.test.ts` proves permissions are unchanged for every app). `scripts/conv-regen.mts` is the Haiku batch regeneration (checks in code, 2 retries, output to a scratch dir).

The shortlist word index (`packages/ai/family.words.gen.ts`, `scripts/family-gen.mts`) is built from `catalog/variants` and every `specs/apps/*.spec.json` variant. A converted field keeps its `unit` (widget stats show it).

Converted apps are also indexed under their category domain family (e.g. Money) so shortlist ranking is not swamped by the generic family.

## Shortcuts in a spec (FAM5)

A spec whose app has no quick action, or words it differently, carries `extras.shortcuts` (`[{label, action, phrase?}]`, `[]` for none): it replaces the glance part's `New <item>` shortcut, so `contributes.shortcuts` never points at an action the app lacks.
