---
title: Siri, Assistant and Gemini
summary: Open apps, add to lists, run actions and ask Utopia by voice, Shortcuts and Spotlight.
---

# Siri, Assistant and Gemini

Every app in Utopia works with your phone's assistant. You don't set anything up per app: Utopia tells the phone which apps you have, what each one's list is and which actions it can run, and updates that when you add, change or remove an app.

## What you can say

| Say | What happens |
| --- | --- |
| "Open Habits in Utopia" | Opens the app. |
| "Add to Groceries in Utopia" | Siri asks "What should I add?", then adds it to the app's list without opening Utopia. |
| "Run Water up in Utopia" | Runs that action without opening the app. |
| "Ask Utopia" | Siri asks for your question; Utopia's assistant answers from your apps and Siri says the answer. |
| "Search Utopia for receipts" | Opens Search with those words (Apple Intelligence's Siri). |

Use your app's own name ("Groceries", "Water log") and the action's name as the app shows it. Siri can't take free text in the same sentence as the app, so it asks for the item or the question next.

"Add" puts the text in the app's first list, in its title field. An app without a list says so.

## iPhone, iPad

- **Siri:** the phrases above work as soon as you've opened Utopia once.
- **Shortcuts:** open the Shortcuts app, tap **+**, search for Utopia. **Open an app**, **Add to a list**, **Run an action** and **Ask Utopia** are there, each with the app or action to pick from your own. Use them in automations: "Add to a list" at a time of day, or "Run an action" when you arrive somewhere. Each returns what it said, so a next step can use it.
- **Spotlight:** search for an app's name; it shows with Utopia's apps, and tapping it opens the app.

Running in the background: Siri runs the request in Utopia without showing it. If Utopia wasn't running and doesn't start in time, Siri offers to continue in Utopia, which then asks you to confirm the change. That needs iOS 26 or later; on older versions Siri says to open Utopia.

## Android

- **Long-press Utopia's icon:** your apps are listed as shortcuts. Drag one to the home screen.
- **"Hey Google, open Habits in Utopia":** opens the app.
- **"Hey Google, create milk in Utopia":** opens Utopia and asks you to confirm adding it. Say the app as well ("…in Groceries") or Utopia asks which one.
- **Gemini:** Utopia offers Gemini three tools: list your apps, run an action and add an item. They are built in, but Google lets only a few chosen apps use them so far (Android 16 AppFunctions, a private preview). They will start working when Google opens them to all apps, with no update needed.

## Mac

Not yet. The Mac app is a different build without Siri's app intents; use [action links](action-links.md) from Shortcuts on the Mac.

## What it won't do

- Run an app you haven't opened and allowed yet. Open it once first.
- Reach an app that is locked and closed, or any other app while Utopia is set to [one app](one-app.md).
- Run an action that needs the screen (pickers, scanning, sharing).
- Answer a question without an AI set up in Settings; it opens the assistant instead.

From Siri, Shortcuts and Gemini a request runs straight away, like a tap of your own. A link (Assistant's, or any `utopia://voice/…` link) can come from anywhere, so a change it asks for waits for **Add it** or **Run it**.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| No | No; use action links | Siri, Shortcuts, Spotlight | Shortcuts, Assistant; Gemini when Google opens it |

## For developers

The native side is generic: four App Intents (`plugins/voice/UtopiaIntents.swift`, copied into the app target by `plugins/voice.js`), and on Android dynamic shortcuts, `shortcuts.xml` capabilities and an AppFunctions service (`modules/utopia-voice`). They read an index of apps and actions that `src/utopia/voice.ts` writes on each change, and send requests back to it. A request runs through the same headless path as [action links](action-links.md) and the [MCP server](mcp.md).

- `utopia://voice/open?app=<name>`, `voice/add?app=<name>&text=<item>`, `voice/run?app=<name>&action=<name>&text=<value>`, `voice/ask?text=<question>`: the same requests as links. `app` and `action` match ids or names as said.
- Testing: an unsigned simulator build has no team id, so the iOS 26 simulator won't resolve a picked app or action (Shortcuts says "an internal error occurred"); "Ask Utopia" and the links work there. Test the app and action pickers on a signed build.
- Waiting on Apple: Siri without "in Utopia" in the phrase, which comes with Apple Intelligence's Siri opening app intents to all apps (developer preview, iOS 27). Utopia's intents and Spotlight entities are ready for it.
- Waiting on Google: Gemini's AppFunctions for all apps (private preview on Android 16, broader on Android 17). Google Assistant's App Actions are being replaced by Gemini; the shortcuts keep working on the launcher.
