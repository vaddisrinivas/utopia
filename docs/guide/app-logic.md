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

Use it anywhere a value goes: `{"@call": "double", "args": {"x": {"@path": "/n"}}}`. A function can call others (8 deep at most). A name that is already a built-in is refused.

## Actions that call actions

`{"call": "bump", "args": {"by": 2}}` runs another of the app's actions; it reads the arguments at `/$event/by`. Calls nest 8 deep.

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
