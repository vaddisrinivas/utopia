---
title: Your first app
summary: Write a counter app by hand, check it, open it, and grow it.
---

# Your first app

An app is one JSON file. This one counts taps. Save it as `counter.utopia.json`.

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

What is in it:

- `messages` draw the screen. `dataModel` is the app's data; `{"@path": "/count"}` shows a value from it.
- A button names an event (`up`). `utopia.actions.up` is the list of ops that run when it is pressed.
- `haptic` is a native op that needs no permission. Ops that touch the device, like `share` or `camera`, must be listed in `utopia.permissions.grants`.

## Check it

```bash
npm run check-app -- counter.utopia.json     # or a folder: npm run check-app -- apps/
```

Errors mean Utopia refuses to install the file; the message names the component, action or path that is wrong. Warnings mean it installs, but Discover would not list it. The exit code is 1 on any error, so it works in CI. `utopia-check` is the same command from the `@utopia/spec` package.

## Open it

Run `npm run web`, then **Discover → Paste link** and paste the file's text (or its address), or **Open file**. Utopia shows what the app asks for, then installs it. On a phone, share the file to Utopia.

## Grow it

- **Remember more.** Add a list to `dataModel` and `add` / `remove` ops to change it. Declare its fields under `utopia.lists` so other apps and the importers know its shape.
- **Compute.** `utopia.computed` derives a value from data, such as `/double` from `/count`.
- **Reach out.** Add a permission (`notify`, `camera`, …) and the native op that needs it. Install shows each one.
- **Work with other apps.** `shares` offers a list; `reads` takes one from another app. See [App file](../reference/app-file.md#sharing-data-between-apps).
- **Look things up.** Every component, op and native op is in the [reference](../reference/index.md), with a small real example.

## How fast is "first app"?

The goal is under 60 seconds from install to the first saved row. Time a run with the three marks (ms since install):

```
npx tsx scripts/first-app-timer.mts '{"installed":4000,"askOrCreate":9000,"firstRow":30000}'
```

It prints each step, the slowest one, and exits non-zero over budget.

## Create with no key or server
On the Create screen with no AI set, a "Use this device's AI" button appears when the device has its own model (phone model, or WebGPU in a browser: about 880 MB downloaded once). One tap sets the server to `device`; "Add a key" and "Use any chatbot" stay as the fallback. Marks `gate`, `chosen`, `draft`, `installed` (ms since the gate) are kept in `pathMarks` (packages/ai/deviceModel.ts).
