---
title: Apps that add to Utopia
summary: An app can add a Settings screen, a home card, a richer widget, shortcuts, shared types and Discover categories, all as data. A shell profile shows only the parts you want.
---

# Apps that add to Utopia

An app can add to Utopia itself with one block, `utopia.contributes`, in its file. No code runs: each part names a screen, an action or a data path the app already has.

```json
"contributes": {
  "settings": { "screen": "tips", "title": "Garden tips" },
  "home": { "title": "Garden", "screen": "tips", "lines": [{ "label": "plants", "value": "/n" }] },
  "widget": [
    { "label": "plants", "value": "/n", "of": "/goal" },
    { "kind": "text", "label": "Next", "value": "/note" },
    { "kind": "list", "label": "Plants", "value": "/plants", "field": "name", "max": 4 },
    { "kind": "picture", "label": "Growth", "value": "/growth", "draw": { "chart": { "mark": "line", "encoding": { "x": { "field": "day" }, "y": { "field": "cm" } } }, "width": 600, "height": 300 } }
  ],
  "shortcuts": [{ "label": "Water", "action": "water", "phrase": "water the garden" }],
  "types": { "plant": { "label": "Plant", "fields": { "name": "text", "watered": "date" } } },
  "categories": ["Plants"]
}
```

| Part | What it does |
| --- | --- |
| `settings` | A row in Settings, under the app's name, that opens one of its screens. |
| `home` | A card on the home screen with up to 3 lines from the app's data. A tap opens `screen`, or the app. |
| `widget` | Replaces `widget` with up to 6 lines for the phone's home-screen widget: a number (with `of`, a progress), a `text`, the first `max` items of a `list`, or a `picture`: `draw` is one of `svg`, `skia` or `chart` (as the `picture` native draws it), filled from the data at `value`, and it shows as an image. The picture is drawn again each time the widget refreshes, and a drawing that fails is left out. A widget showing one app uses the room; a small widget shows its first lines. |
| `shortcuts` | Buttons for the Quick actions widget and Android's launcher shortcuts that run one of the app's actions. `phrase` is also what a voice request can say. |
| `types` | Shared types (like `task`) other apps can name in `types`. A built-in type is never replaced. |
| `categories` | Extra Discover categories, up to 4. The app may file itself under one. A built-in category is never replaced. |

## Only what you installed and allowed

Nothing appears until you installed the app and tapped Allow. When the app is removed, the parts go. An app can only add: it can't replace or hide a Settings section, a built-in type or a built-in category.

## Where it won't work

- **iPhone and iPad:** Siri and Shortcuts can't gain new phrases at runtime, so a shortcut's phrase is not added to Siri. Shortcuts finds each one under Utopia's generic Run action, with the app and action as its values. The Quick actions widget and links work.
- **Android:** shortcuts show in the launcher's long-press menu.
- **Mac, Windows (web) and the widget:** the home-screen widget is phone only. Settings rows, home cards, types and categories work everywhere.

## Open a screen from a link

`utopia://app/<id>/<screen>` opens that screen of an installed app. A name the app doesn't have opens its first screen.

## A shell profile

A profile is a list of what the shell leaves out, as data. The default shows everything. `slim` (in `packages/profiles/slim.json`) leaves out Create and Ask, and the power-user Settings sections. Name it in `brand.json`:

```json
"bundle": { "profile": "slim", "hide": ["discover", "settings/ai", "/scan"] }
```

`hide` takes `create`, `chat`, `discover`, `settings/<section>`, `home/comingUp` or a route like `/scan`. Settings, Help and the home screen can't be left out. A fork adds its own profile as a file in `packages/profiles/` and a line in `PROFILES` in `packages/device/bundle.ts`.

A widget stat whose `unit` starts with a letter is drawn with a space ("6 glasses"); a symbol unit stays tight ("72%"). The Wear app tile lists an app's first three list items.

A standalone widget made from a sentence, with buttons, several apps and sharing, is described in [widgets](widgets.md).
