# ADR 0040: One collection pattern: rows, actions and selection, laid out by the device

- Status: Accepted
- Date: 2026-12-13

## Context

Every list in Utopia (games, apps, Discover's "See all", history, folders, an app's own items) picks its own look. Games are tall cards, each with its own Play and Pin buttons. The app list is rows. Discover uses card grids. Nothing says how you select several items, where actions go, or what a long press or a swipe does. The same job feels different on each screen, and on a wide screen the space is wasted.

## Decision

The spec gets **one** way to show a set of items: a `List` whose rows are items with **fields**, a **primary action**, **more actions** and optional **selection with bulk actions**. The renderer chooses the layout from the window size. Apps never lay this out themselves.

```json
{ "component": "List", "children": {"path": "/games"},
  "item": { "title": "name", "sub": "description", "icon": "icon", "meta": ["players", "kind"] },
  "primary": { "label": "Play", "action": {"event": {"name": "play", "context": {"id": {"@path": "id"}}}} },
  "actions": [ { "label": "Pin to home", "action": {"event": {"name": "pin", "context": {"id": {"@path": "id"}}}} },
               { "label": "Remove", "danger": true, "action": {"event": {"name": "remove", "context": {"id": {"@path": "id"}}}} } ],
  "select": {"@path": "/picked"}, "bulk": [ { "label": "Remove", "danger": true, "action": {"event": {"name": "removeMany"}} } ] }
```

`item` names fields of each item (`title`, `sub`, `icon`, `color`, `meta`), or `item.view` names a component shown as the item when its text is formatted or it holds its own controls (then `tap: false`: the row is not itself a button). Actions run in the item's scope, so `@path` in their context reads that item. A list with one action and no `primary` uses that action as its primary. Every row with more actions shows "⋯" (named "More for <item>") on every device, so they are reachable without a long press or swipe. An action may carry `visible` (read in the item's scope; false hides it for that row) and `a11y` (the name a screen reader gets, e.g. "Edit campaign"; the label when absent). A `danger` action is never the primary (a row tap would run it unasked): it goes to the menu, which asks first. Sorting a column compares whole numbers as numbers.

Each device has its own ways, from one declaration (`useMode()` in src/renderer/Collection.tsx):

| | Desktop (web, Mac, wide) | Tablet | Phone | TV | Watch |
|---|---|---|---|---|---|
| Layout | **Table**: `meta` as sortable columns | **Rows**, meta as a caption | **Rows**, meta as a caption | Big **rows** (10-foot scale) | **One line** each: title only |
| Primary action | Button at the row's end; Enter | Button at the row's end | **Tap** the row | Button at the row's end, reached with the arrows; OK presses it | **Tap** the row |
| More actions | "⋯" at the end; right-click | "⋯" at the end; long press; swipe | **Long press**; **swipe left** = first action, **right** = second (a `danger` one asks first) | "⋯" at the end; holding OK | **Long press** (a watch's swipe is "back") |
| Select | Checkbox column; Shift/Cmd/Ctrl-click; Esc clears | "Select" in the menu: checkboxes | "Select" in the menu: checkboxes | "Select" in the menu | Not offered |
| Bulk actions | Toolbar above: "3 picked · Remove · Cancel" | The same bar | The same bar | The same bar | — |
| Sideways scrolling | Never | Never | Never | Never | Never |

The watch companions (targets/watch, plugins/wear) are native: when they show a set of things they follow the same rules with the platform's own parts (SwiftUI `List` with `swipeActions` and `contextMenu`; Wear's rotary scrolling and long press).

Cards (a grid of `Button`s with `width`) stay for **browsing** things you don't have yet (Discover's front page, packs). Anything you **own or act on** is a collection.

## Why

One pattern means one thing to learn, one place to fix, and every app gets the wide-screen table and the phone gestures without writing them. It follows the standards below.


- Rows follow Material 3 list items (leading, headline, supporting text, trailing) and Apple's HIG list rows; swipe actions follow iOS `swipeActions` and Android's swipe-to-reveal; the menu is the same on long press and right-click (both platforms' guidance).
- The wide layout follows the common data-table pattern (Material data tables, Fluent `DetailsList`): checkbox column, toolbar for bulk actions, sortable headers.
- Keyboard follows WAI-ARIA's `grid` pattern for the table and `listbox` (multi-select) for the rows: arrow keys move, Space toggles, Shift extends.
- In the spec this is an extension of A2UI's `List` (A2UI has no table or selection model); the extra properties are named and documented in `packages/spec/v2`, and an A2UI renderer that ignores them still shows a plain list.

## Consequences

It reuses `Row` (leading/title/sub/trailing), `held` long press and `Menu` (src/renderer/ui.tsx), `Picked` selection with Shift/Cmd/Esc (basicCatalog.tsx), virtualised `Rows`, and `useWindowClass`. New code: the table layout, swipe-to-reveal, the bulk bar, and reading `item`/`primary`/`actions`/`select` from the spec.

Migration: 
The system apps that show sets of things move to it: Games, the app list, Discover's "See all" and search, Recently removed, History, Folders, People and Settings' app list. App files in `apps/` can use it at once; nothing breaks for those that don't (a List without `item` renders as today). `utopia-check` suggests it for a List of Buttons that each repeat the same two actions.

## Alternatives considered

- Leave each screen its own layout: what we had; it is why Games and Discover feel different.
- Separate desktop and phone screens per app: twice the files, and they drift.

Not decided here: 
Drag to reorder (Boards already have it); column resizing; saved views.
