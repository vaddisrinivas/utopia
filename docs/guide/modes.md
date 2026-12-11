---
title: Modes
summary: Work, Sleep, Drive, Gym or your own: apps on home, quiet, theme and commands, switched by hand, voice, Focus, Wi-Fi, Bluetooth, time or routines.
---

# Modes

A mode is a named set of changes that Utopia makes while the mode is on:

- **Apps on home:** home shows only these apps. Leave the list empty to show them all.
- **Widgets:** home shows only these apps' widgets.
- **Quiet:** other apps' notifications go to the notification list without a banner or a sound. The listed apps still notify.
- **Theme:** light, dark or system while the mode is on. The theme you had before comes back when the mode ends.
- **Commands on enter and on exit:** any of Utopia's own commands (the same ones [the assistant](assistant.md) has), written `command value; command value`, like `set_accent green; sync_now`. A mode never runs a command that takes something away, and never switches another mode.

Utopia starts with **Work**, **Sleep**, **Drive** and **Gym**. Change them or make your own in **Settings → Apps → Modes**. Your modes sync to your other devices. Which mode is on is set per device.

Only one mode is on at a time. Switching one on switches the other off first, and runs its exit commands.

## Switch a mode

- **By hand:** Settings → Modes → **Turn on**.
- **By voice and Shortcuts:** "Run Switch a mode on in Utopia" (Siri asks which mode), or the Shortcuts action **Run an action** with *Switch a mode on* and the mode's name. See [Siri, Assistant and Gemini](voice.md).
- **The assistant:** "switch to Sleep mode". It uses `enter_mode` and `leave_mode`.
- **A link** (an NFC tag, Tasker, a widget): `utopia://voice/run?app=shell&action=enter_mode&text=Gym`. Utopia opens and asks you to confirm, as every voice link does.
- **By itself:** open a mode in Settings → Modes, pick what switches it, then tap **Turn on then** or **Turn off then**. This adds a [Workflows](workflows.md) rule whose step is the command `enter_mode` or `leave_mode`. You can edit or pause the rule in the Workflows app, which must be installed.

| Switch it by | Rule | Where it works |
| --- | --- | --- |
| A time | `when: "time"`, `at` | Everywhere |
| A place | `when: "place"` (Workflows) | Phones |
| A Wi-Fi network | `when: "wifi"`, `is` the network's name | Phones, with location allowed |
| A Bluetooth device | `when: "bluetooth"`, `is` part of its name | Android: any device. iPhone: audio devices only |
| Charging | `when: "battery"`, `charging` | Phones, and Chromium browsers |
| Do Not Disturb or Focus | `when: "focus"` | Android: the Do Not Disturb filter. iPhone: a Focus with Utopia's filter |
| An NFC tag | write the link above to the tag | Phones that read NFC |

## iPhone Focus

Each Focus can switch a Utopia mode on:

1. Open **Settings → Focus** and pick a Focus, such as Sleep or Work.
2. Under **Focus Filters**, tap **Add Filter**, then **Utopia**.
3. Pick a mode and tap **Add**.

When that Focus starts, its mode comes on. When the Focus ends, the mode goes off, unless you had switched it on yourself. You need iOS 16 or later, and you need to have opened Utopia once so the filter can list your modes. If Utopia isn't running when the Focus changes, the mode switches the next time Utopia runs, either opened or woken in the background.

A Shortcuts automation can do the same for other triggers: **Shortcuts → Automation → +** → Wi-Fi, Bluetooth, NFC, Charger, Arrive or Leave → **Run an action** → *Switch a mode on*.

## Android Do Not Disturb, Modes and Samsung

Any app may read Android's Do Not Disturb filter, so a `focus` rule fires when it changes to `priority`, `alarms` or `none`, or when it goes off. Android's own Modes (Bedtime, Driving and the ones you make) and Samsung's Modes (Sleep, Work, Driving, Exercise, Relax) show up here only when they turn on Do Not Disturb.

What Utopia can't detect:

- Which Android or Samsung mode is on, by name. Android gives other apps no way to read it, and Samsung publishes no broadcast or API for its Modes.
- A Samsung mode that doesn't turn on Do Not Disturb. To have one switch a Utopia mode, turn on Do Not Disturb in it, or switch the Utopia mode on the same trigger (the same Wi-Fi, Bluetooth device or time).
- Changes while Utopia is closed, until the next background run (Android runs it at least 15 minutes apart). Android sends these changes only to apps that are running.

[Samsung Modes and Routines and Google routines](voice.md#samsung-modes-and-routines-and-google-routines) lists what each one can start in Utopia.

## Limits

- **Quiet** covers notifications that arrive while Utopia is open. Reminders that the phone already holds still show their banner when Utopia is closed. For full quiet, pair the mode with a Focus or Do Not Disturb.
- A theme change reloads Utopia's screens, as it does in Settings.
- Wi-Fi names need location allowed (iPhone and Android). The iPhone also needs the Wi-Fi Information entitlement, which Utopia's own build has. A fork must keep it.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| By hand, the assistant and links; time and charging rules | Same as web | Everything, Focus filters included | Everything except a mode's name |
