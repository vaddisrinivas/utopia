---
title: Ask Utopia (the assistant)
summary: The assistant does anything you can do by hand, on this device's own AI first.
---

# Ask Utopia

Open **Ask Utopia** (or say "Ask Utopia" to Siri) and say what you want. The assistant answers from your apps' data and changes it, and it can do anything you can do by hand in Utopia:

- **Get around:** open any app, screen or Settings section.
- **Apps:** find, install, update, make, change, pin, move to a folder, share, remove; clear one app's data or all of it; put an app back to its last kept version.
- **Your data:** back up now or on a schedule, pick where backups go, open restore and import, clear the inbox and the call log.
- **Sync and devices:** sync now, turn sync on or off, pair a device, find your devices nearby, join a shared app, keep data on this device only.
- **Connections:** list, add and remove your MCP servers, and let an app use one.
- **Look and language:** light or dark, accent, density, font, text size, contrast, motion, language, home-screen layout.
- **Privacy:** allow an app or take its access back, workflows and action links per app, lock an app, show one app only, show as one app.
- **AI and accounts:** the model, where the assistant thinks (below), sign in to or out of Google.

What only you can do: type a key, password or sync code; sign in to an account; pick a file or a picture; turn on a passkey. For those it opens the page so you do it there.

## It asks before it takes something away

Removing or clearing an app, clearing data, turning sync off, signing out, changing what an app may use: anything that takes something away waits for your **Allow**, which names the app and the action. Changes to an app's data offer **Undo**, and History keeps a copy: one per app for each request, from before its first change, so Undo on any step takes back everything that request changed in that app. If the app was changed since, by you or by sync, Undo says so and asks first.

A link that opens Ask Utopia with a question in it only fills the box: you tap **Send**. What you type on Home or ask Siri goes straight on.

## Which AI answers

The assistant thinks on **this device** first:

| Device | On-device model |
| --- | --- |
| iPhone, iPad (iOS 26+, Apple Intelligence on) | Apple's Foundation Models |
| Android phones with Gemini Nano (AICore) | Gemini Nano |
| Chrome on a computer | Chrome's built-in model |

That model picks the action, fills in what it needs, and gives short answers and summaries. Nothing leaves the device.

It uses **your own cloud AI** (a key or server you set in Settings → AI) only when:

- this device has no model of its own,
- the request is too big for it (a long conversation, or making a whole app), or
- you ask: tap the cloud button next to Send for one request, or set Settings → AI → **Cloud AI: always**.

Without a key or server you set, nothing goes to a cloud. Once the month's spending reaches your **Monthly cost limit** (Settings → AI), your cloud AI no longer answers, in the chat or by voice; this device's own model still does. Only models with a known price count. Under each answer the chat says which AI gave it: "On this device · Apple Intelligence", or your provider and model.

## Siri, Assistant and Gemini

Everything above works by voice too: Utopia's own actions are listed with your apps' (see [Siri, Assistant and Gemini](voice.md)). "Run Sync now in Utopia", "Run Back up now in Utopia".

## For developers

- One registry: `src/shell/commands.ts` lists every shell action once (id, title, typed params, `destructive`). The assistant's tools, the voice index and `utopia://voice/run?app=shell&action=<id>` links read it; Settings' look and language pages call it too. `test/commands.test.ts` scans the shell's screens and fails when a state-changing call there is neither a command nor listed with a reason a person must do it.
- Tool search: each request sends only the tools its words find (`rank` in `packages/runtime/search.ts`) plus a few always there (list and read apps, search, edit a list, open, more_tools); the model calls `more_tools` to get others mid-request. A device model gets four at a time.
- Claude keeps the system prompt and tools cached (`cacheControl` on the system message). The loop stops after 25 steps or 120,000 tokens (`packages/runtime/budget.ts`).
- The brain: `route()` in `packages/ai/brain.ts`; the device adapter (`packages/ai/deviceModel.ts`) runs the same tool loop on a small model by asking it for JSON: one tool and its args, or a reply. Native models: `aiStatus` / `aiReply` in `modules/utopia-voice` (Foundation Models on iOS, ML Kit's Prompt API on Android).

## No key, no setup

Create works on a fresh phone with nothing typed in. `noSetupPath` (`packages/ai/deviceModel.ts`) picks the path: the phone's own model (no download), else the in-browser model (about 880 MB once, estimate; needs WebGPU), else it says to add a key or a server in Settings. Limits: these are small models, so simple apps work and a large app may need your cloud AI. Nothing is bundled in the install.
