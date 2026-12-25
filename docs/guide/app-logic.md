---
title: App logic
summary: Give an app its own functions, sub-actions, scripts and offline pages that read and write its data.
---

# App logic

An app file can carry its own logic. Nothing here needs a new Utopia: it is all in the `.utopia.json`, and it can do only what the app's declared permissions allow.

## Your own functions

`utopia.functions` names a formula with parameters. Call it like any built-in:

```json
"functions": { "double": { "params": ["x"], "body": { "@call": "add", "args": { "a": { "@path": "/$arg/x" }, "b": { "@path": "/$arg/x" } } } } }
```

Use it anywhere a value goes: `{"@call": "double", "args": {"x": {"@path": "/n"}}}`. A function can call others (24 deep at most). A name that is already a built-in is refused.

## Built-in list functions

Ready-made formulas that reshape a list, so no app needs code for them:

- `parseText(text, fields)`: one typed line as the fields a list has. "dinner with Sam fri 7pm #home !2" gives a title, date, time, tags and priority, and "pay rent monthly" a repeat rule. Only the names in `fields` are filled, and a date goes to `due`, `date` or `when`, whichever the list has. Words that have no field stay in the title, so nothing typed is lost. Give the list's shape instead of names (`{"name": "text", "price": "number"}`) and each part only goes where its kind fits. Put it in an `add` step as the `item`.
- `tree(list, parent, collapsed)`: rows in outline order with `depth`, `hasChildren` and `collapsed`, for subtasks, nested notes and categories. Indent a List row by `depth`; keep the collapsed ids in the app's data.
- `view(list, view)`: a saved view run on a list. A view is a plain row in the app's data, such as `{"name": "Due today", "where": {"<=": [{"var": "due"}, {"var": "$today"}]}, "by": ["-priority"], "group": "list", "search": "", "limit": 20}`. `where` is [JSON Logic](https://jsonlogic.com) over the row (`$today` and `$now` are there too), `by` lists fields to sort on (a leading `-` means descending), and `group` adds `$group` and sorts by it first. Show the views in a ChoicePicker and run the chosen one; because views are data, they sync like any list.
- `fsrs(card, rating)` and `fsrsNext(card)`: spaced repetition by FSRS, the memory model Anki uses. A card is a plain row; `fsrs` answers the fields to patch back after a review (`due`, `stability`, `difficulty`, `state`, `reps`, `lapses`, `last_review`), and `rating` is `again`, `hard`, `good`, `easy` or 1 to 4. A row with none of those fields is a new card. `fsrsNext` says when each answer would bring the card back, for the buttons. Show the cards whose `due` is not after now.
- `itemHistory(list, id)`: one item's earlier versions from the app's History (the last 5 versions Utopia keeps before each change), newest first: `{at, why, item, changed}`, the first being the item now. `item` is a whole row, so restoring a version is a `patch` with it; `changed` names the fields that differ from the next newer one. The kept versions are mounted for the app only when it calls this function.
- `barcode(kind, value)`: a barcode or QR code as SVG for the Svg component. See [Barcodes and QR codes](barcodes.md).

## Actions that call actions

`{"call": "bump", "args": {"by": 2}}` runs another of the app's actions; it reads the arguments at `/$event/by`. Calls nest 24 deep.

## Scripts

`{"script": "return args.list.length;", "args": {"list": {"@path": "/items"}}, "into": "/count"}` runs JavaScript in the same sandbox the assistant uses. The code is a function body that returns a JSON value. It sees only `args`: no network, no device, no timers. It stops after 2 seconds, and the answer may be 64 KB at most. If it fails, the action stops and data is as it was. Scripts need the sandbox, which ships with the tools; without it the op says so.

## Pages that run offline

`Embed` with `html` shows a page the app carries (the text can come from data, so `{"@path": "/page"}` works). The page can't reach the network or leave itself, and talks to the app through four calls, each returning a promise of a JSON value:

- `utopia.get("/path")` reads data.
- `utopia.set("/path", value)` writes data (never `/$apps` or `/$sys`).
- `utopia.run("action", {args})` runs one of the app's actions.
- `utopia.native("kind", {args})` uses a device feature, only if the app declared its permission.

Utopia also carries a few pages of its own that an app can show with `{"component": "Embed", "asset": "blocks"}` (the visual workflow editor in the Workflows app). They load only when shown, so the app file stays small, and they use the same four calls.

A web page from a host (`url`) stays display-only: it never gets the app's data.

## Custom logic on iPhone and Android

An app's `script` step runs on the QuickJS engine everywhere (WebAssembly on the web and in Node, quickjs-ng on iPhone and Android), with no host functions, a time limit and a memory limit. It is plain JavaScript: no `Intl`, timers, `fetch` or `TextEncoder`, and it can't return a promise. If the engine is missing, the step fails with "scripts can't run on this device: its sandbox is missing". The assistant's `run` tool uses the same engine on the web and computers; it isn't available on phones yet.
