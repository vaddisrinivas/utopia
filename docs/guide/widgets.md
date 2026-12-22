---
title: Make a widget from a sentence
summary: Describe a widget in one sentence, see it at every size, add it. A widget is a small JSON spec that can read several apps, run app actions with a tap, and be shared; nothing runs a model when it refreshes.
---

# Make a widget from a sentence

New widget → Ask: "a water tracker with a +1 button". The assistant fills a small spec (`packages/device/widgetSpec.ts`, strict JSON Schema), `compose` expands it into a widget, the one checker (`widgets.ts`) judges it, and you see it at S, M, L and XL before anything is saved. Paste a shared widget's JSON into the same box to import it.

## The spec

| Field | Meaning |
|---|---|
| `title`, `kind` | `counter`, `tasks`, `countdown`, `ring`, `chart` |
| `reads` | one or more `{app, path, label?}`: several apps in one widget (Travel and Money together). Each app needs your read grant; nothing is read without it |
| `goal` | the target for a `ring` |
| `button` | `{label, app, action, args?, confirm?}`: runs the app's action through the same ops and data store as its own screen, no app launch. `confirm` asks for a second tap ("Tap again: label") within 5 s. The app must be one the widget reads |
| `look` | `radius` 0-40, `pad` 0-32, `accent` `#rrggbb`, `tint` `wallpaper` (Material You on Android, tinted mode on iOS) or `none` |
| `sizes` | any of `s m l xl` |
| `aiPerDay` | opt-in cap for AI calls (1-100). Off by default: refresh is deterministic, free and offline |

`buttons`, `look` and `ai` are optional, additive fields of `WidgetDef`: older widgets and older Utopias are unaffected.

## Tap round trip

A saved widget's buttons are added to the Quick actions widget (`packages/native/actionWidget.ts`): tap → `runQuick` (the app's op) → data store → the widgets redraw. On Android the tap runs at once; on iOS expo-widgets keeps the tap in the widget's props and Utopia runs it when it wakes (see below).

## Share

`shareOut(widget)` is JSON with no data and no grants; `shareIn(text)` checks it and lists the apps you must allow again.

## Limits today

- iOS: expo-widgets has no per-instance configuration intent and no widget text entry, so one placed widget is the Quick actions widget; the choice of widget is made in the app. Text entry is the in-app sheet.
- Android: text entry inside the widget and scrolling lists are not exposed by expo-widgets 58; the buttons and numbers work.
- Mac desktop widgets wait for the Swift shell.
