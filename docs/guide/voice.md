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
| "Run Sync now in Utopia" | Runs one of Utopia's own actions: sync, back up, theme, language, clear an app's data and [the rest](assistant.md). |

Use your app's own name ("Groceries", "Water log") and the action's name as the app shows it. Siri can't take free text in the same sentence as the app, so it asks for the item or the question next.

"Add" puts the text in the app's first list, in its title field. An app without a list says so.

Utopia itself is in the list of apps, with everything you can do by hand in its screens as actions (the same ones [the assistant](assistant.md) has). For one that takes a value, Siri asks for it: "Run Light or dark in Utopia" → "dark".

## iPhone, iPad

- **Siri:** the phrases above work as soon as you've opened Utopia once.
- **Shortcuts:** open the Shortcuts app, tap **+**, search for Utopia. **Open an app**, **Add to a list**, **Run an action** and **Ask Utopia** are there, each with the app or action to pick from your own. Use them in automations: "Add to a list" at a time of day, or "Run an action" when you arrive somewhere. Each returns what it said, so a next step can use it.
- **Spotlight:** search for an app's name; it shows with Utopia's apps, and tapping it opens the app.

Running in the background: Siri runs the request in Utopia without showing it. If Utopia wasn't running and doesn't start in time, Siri offers to continue in Utopia, which then asks you to confirm the change. That needs iOS 26 or later; on older versions Siri says to open Utopia.

## Android

- **Long-press Utopia's icon:** your apps are listed as shortcuts. Drag one to the home screen.
- **"Hey Google, open Habits in Utopia":** opens the app.
- **"Hey Google, create milk in Utopia":** opens Utopia and asks you to confirm adding it. Say the app as well ("…in Groceries") or Utopia asks which one.
- **Watch and car:** **Speak** on the Wear OS watch and **Say** in Android Auto take "add milk to groceries" and questions. See [Devices](devices.md#watch-tv-and-car-android).
- **Gemini:** Utopia offers Gemini three tools: list your apps, run an action and add an item. They are built in, but Google lets only a few chosen apps use them so far (Android 16 AppFunctions, a private preview). They will start working when Google opens them to all apps, with no update needed.

## Widgets, notifications and shortcuts

Everything Utopia can do (each of its commands, and each app's actions) can also run from outside its screens.

- **Quick actions:** in **Settings → Quick actions**, add a command or an app's action with its values fixed. They become the buttons of the [Quick actions widget](home.md#quick-actions-widget) and, on Android, launcher shortcuts. Each row has **Copy link** and, on Android, **Add to home screen**. The assistant can add them too ("add a quick action for back up now").
- **Notifications with buttons:** every reminder an app sets, every app schedule and every workflow that notifies you gets **Done**, **Snooze 10 min**, **Log** and **Reply**. They run without opening Utopia. Log and Reply add to the app's list; an app can name its own Done and Log actions. "Notify me in 30 minutes to back up" (the `notify_me` command) makes a notification whose **Run it** button runs that command. One that takes something away shows **Open to confirm** instead.
- **Apple Shortcuts:** every command is its own action under Utopia in the Shortcuts app, with its values as fields: **Light or dark** offers system, light and dark; **Back up automatically** offers off, day and week. Apps' own actions stay in **Run an action**. Each returns what it said.
- **Android shortcuts and links:** quick actions are on the launcher's long-press list and can go on the home screen. Every command also runs from a link: `utopia://voice/run?app=shell&action=<command>&<value>=…`. A quick action's copied link carries this device's key, so it runs like a tap; any other link opens the confirm screen first.

### Samsung: Bixby and Modes and Routines

Samsung has no open Bixby voice SDK for apps now, so Utopia can't add its own Bixby phrases. Use a quick action instead:

1. In Utopia, **Settings → Quick actions**: add the action (for example **Back up now**), then tap its **Add to home screen** button and allow it. It's now a shortcut on the home screen, and on Utopia's long-press list.
2. **Bixby quick command:** open Bixby → **Quick commands** → **+**, type a phrase ("back up my apps"), **Add action** → **Apps** and pick Utopia's shortcut if your phone lists app shortcuts there. If it doesn't, pick **Open an app** → Utopia; the action then needs a tap.
3. **Modes and Routines** (Settings → Modes and Routines → Routines → **+**): set **If** (a time, Wi-Fi, charging…), then **Then** → **Apps** → **Open an app** → Utopia. That opens Utopia's home, not a given action. Apps that open links (Tasker, Good Lock's routines) can open the quick action's copied link instead.
4. **Google routines** can't open an app or a shortcut. Use the copied link with an automation app (Tasker, MacroDroid) instead.

These menus differ by One UI version; not every phone lists app shortcuts. The link works wherever an app can open a link.

## Samsung Modes and Routines and Google routines

Neither one lets an app add its own actions yet, so Utopia can't appear as a step inside them. This is what works today (December 2026).

**Every Utopia command as a link.** Anything that can open a link can run a command: an NFC tag, Tasker, MacroDroid, or a home-screen link shortcut.

`utopia://voice/run?app=shell&action=<command>&text=<value>`

- Example: `utopia://voice/run?app=shell&action=enter_mode&text=Sleep`.
- An app's own action works the same way: `app=<app>&action=<action>`.
- The command list is in [the assistant's page](assistant.md). Each command's id is what the assistant uses.
- Utopia opens and asks **Run it** before anything changes.
- For an app's action that runs with no tap, use an [action link](action-links.md) instead.

**Samsung Modes and Routines** (Settings → Modes and Routines)

- **To switch a Utopia mode with a Samsung mode:** in the Samsung mode, turn on **Do not disturb**. Then in Utopia, Settings → Modes → your mode → **With Do Not Disturb** → **Turn on then**, and add a **Turn off then** rule for when it ends.
  - Utopia sees Do Not Disturb change, not the Samsung mode's name. Two Samsung modes that both turn on Do Not Disturb look the same to Utopia.
- **To open Utopia from a routine:** add the action **Apps → Open an app → Utopia**. It opens Utopia's home. It can't open a given app or run a command.
- **To use the same trigger:** Samsung's routine conditions (Wi-Fi, Bluetooth device, NFC tag, time, place) are also Utopia's own [mode triggers](modes.md#switch-a-mode). Set the same condition in Utopia, and both run together.
- **What's not possible:** Samsung publishes no way for an app to add routine actions or conditions, or to learn which Samsung mode is on. Bixby can't run Utopia's commands either. "Hi Bixby, open Utopia" only opens it.

**Google routines and Android Modes**

- **Google Home / Assistant routines:** these can't open an app or an app shortcut. Their actions are commands to Google's own services and devices. Use Utopia's own triggers instead.
- **Android Modes** (Settings → Modes, Android 15+: Bedtime, Driving and your own): Utopia sees one only when it turns on Do Not Disturb, the same as Samsung's.
- **"Hey Google, open Habits in Utopia"** opens an app. Assistant has no phrase that runs a command.
- **Gemini:** its *run an action* tool reaches Utopia's commands, `enter_mode` included, once Google opens AppFunctions to all apps (see Android above).

**iPhone:** Shortcuts automations are the routines. Use **Automation → +**, pick a trigger (time, arrive or leave, Wi-Fi, Bluetooth, NFC, charger, Do Not Disturb), then **Run an action** with any of Utopia's commands. They run without opening Utopia. A Focus can also switch a mode directly through [Utopia's Focus filter](modes.md#iphone-focus).

## Mac

Not yet. The Mac app is a different build without Siri's app intents; use [action links](action-links.md) from Shortcuts on the Mac.

## What it won't do

- Run an app you haven't opened and allowed yet. Open it once first.
- Reach an app that is locked and closed, or any other app while Utopia is set to [one app](one-app.md).
- Run an action that needs the screen (pickers, scanning, sharing).
- Answer a question without an AI set up in Settings; it opens the assistant instead.

From Siri, Shortcuts and Gemini a request runs straight away, like a tap of your own, unless it takes something away: removing or clearing an app, clearing data, turning sync off, an action named delete, remove or clear. Those open Utopia on a screen that names the app and the action, and wait for **Run it**. A link (Assistant's, or any `utopia://voice/…` link) can come from anywhere, so every change it asks for waits for **Add it** or **Run it**, and a question it carries waits in the assistant's box until you tap **Send**.

When a question to Siri, a watch or a car changes something and another step needs your yes, the answer says what was done and that the rest is not done yet: ask for that in Utopia. A question from a watch or a car that can't be answered there leaves a notification on your phone: it opens the assistant with the question in the box, and nothing is sent until you tap **Send**.

"Ask Utopia" answers with this device's own AI first (Apple Intelligence, Gemini Nano), and your cloud key only when needed; see [which AI answers](assistant.md#which-ai-answers).

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| No | No; use action links | Siri, Shortcuts (one action per command), Spotlight, Quick actions widget (iOS 17+), notification buttons | Launcher shortcuts, Assistant, Routines via links (Tasker, MacroDroid), Quick actions widget, notification buttons; Gemini when Google opens it |

## For developers

Shortcuts an app adds (`contributes.shortcuts`, see [Apps that add to Utopia](shell-contributions.md)) join your quick actions while the app is installed and allowed. iOS App Shortcuts can't gain phrases at runtime, so on iPhone they run through the generic Run action intent with the app and action as its values; Android shows them as launcher shortcuts.

The native side is generic: four App Intents (`plugins/voice/UtopiaIntents.swift`, copied into the app target by `plugins/voice.js`), and on Android dynamic shortcuts, `shortcuts.xml` capabilities and an AppFunctions service (`modules/utopia-voice`). They read an index of apps and actions that `packages/device/voice.ts` writes on each change, and send requests back to it. A request runs through the same headless path as [action links](action-links.md) and the [MCP server](mcp.md).

- `utopia://voice/open?app=<name>`, `voice/add?app=<name>&text=<item>`, `voice/run?app=<name>&action=<name>&text=<value>`, `voice/ask?text=<question>`: the same requests as links. `app` and `action` match ids or names as said.
- Utopia's own actions are the index entry `shell` (named after the build), made from `src/shell/commands.ts`. `text` fills a command's first value and other values go by name: `voice/run?app=shell&action=set_theme&text=dark`, `voice/run?app=shell&action=move_app&text=Habits&folder=Health`. Android pushes no launcher shortcut for it.
- Per-command Shortcuts actions: `plugins/voice.js` writes `UtopiaCommands.swift` at prebuild from `plugins/voice/commands.json` (an AppIntent per command; a value with a fixed list is an AppEnum). `test/commands.test.ts` keeps the JSON in step with `src/shell/commands.ts`: after changing a command, run `npx vitest -u test/commands.test.ts`. A value named like the request's own keys (`app`, `action`, `text`) is sent as `arg.<name>`, in links too: `voice/run?app=shell&action=server_for_app&server=x&arg.app=habits&on=true`.
- Quick actions: `packages/device/quick.ts` (list, links with the device key, widget taps), `packages/native/actionWidget.ts` (the widget's app side), `UtopiaActions` in `app.json`. The widget's layout keeps each tap in its own props (`tapped`), so a tap made while Utopia slept runs when it wakes. iOS reads them with `getTimeline()`; Android through `UtopiaVoice.widgetProps`. Android pushes quick actions as dynamic shortcuts (`quick:<key>`) and pins one with `UtopiaVoice.pin`.
- Notification buttons: `src/utopia/reminders.ts` (categories `utopia.remind`, `utopia.run`, `utopia.sure`; `startButtons`). An app's `{"native":"notify"}` may name `done` and `log` actions; `run` (a voice request) makes a Run it button.
- Coverage: `test/commands.test.ts` checks each command reaches the assistant, Shortcuts, Android (AppFunctions and links), the widget and notification buttons, or is in `NOT_QUICK` with a reason.
- On-device AI: the same native module answers `aiStatus` and `aiReply` (Foundation Models on iOS 26+, ML Kit GenAI Prompt API / Gemini Nano on Android).
- Testing: an unsigned simulator build has no team id, so the iOS 26 simulator won't resolve a picked app or action (Shortcuts says "an internal error occurred"); "Ask Utopia" and the links work there. Test the app and action pickers on a signed build.
- Waiting on Apple: Siri without "in Utopia" in the phrase, which comes with Apple Intelligence's Siri opening app intents to all apps (developer preview, iOS 27). Utopia's intents and Spotlight entities are ready for it.
- Waiting on Google: Gemini's AppFunctions for all apps (private preview on Android 16, broader on Android 17). Google Assistant's App Actions are being replaced by Gemini; the shortcuts keep working on the launcher.
