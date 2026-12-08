---
title: Action Links
summary: Run an app's action from a link, Shortcuts, Tasker, a QR code or an NFC tag.
---

# Action Links

An action link runs one action of one app, such as "add a glass of water", without opening the app's screen. You can put a link in an iPhone Shortcuts automation, a Tasker task, a QR code or an NFC tag. Each app's links are off until you switch them on.

## What a link looks like

```
utopia://run/<app>/<action>?name=value
```

- On a phone or the Mac app, use `utopia://run/…`.
- On the web, use `https://apps.thetechcruise.com/run/<app>/<action>?name=value`.
- Anything after `?` is passed to the action as text. Actions that read values (a note's title, an amount) take them from here.

Example: `utopia://run/calorie-log/water_up`.

## Turn links on for an app

1. Open **Settings → Data → Your data & workflows**.
2. Find the app. Switch on **Links can run actions**. The row shows the link prefix, `utopia://run/<app>/…`. The switch appears only for apps that have actions needing no screen.
3. The first time a link runs an action, Utopia asks **Run it** or **Not now** and shows the values it was given. Say yes once and that action runs without asking from then on.

Switch the app's links off at any time in the same place.

## What a link won't do

- Run an app that hasn't been switched on, or hasn't been opened and allowed yet. Open the app once first.
- Run an action that needs the screen (pickers, scanning, sharing).
- Run an unknown app or action.
- Run from inside another page, such as an embed or a site framing Utopia.
- Run anything else when Utopia is locked to [one app](one-app.md).

Utopia shows a short message saying what happened, or why it refused.

## iPhone Shortcuts

1. In Shortcuts, open **Automation** and create a personal automation: **Time of Day**, **Arrive** / **Leave**, **NFC** (tap a tag) or **Battery Level**.
2. Add the **Open URLs** action with your link.
3. Choose **Run Immediately** so it doesn't ask each time.

Arrive and Leave are how to do place triggers on iPhone without a [workflow](workflows.md) place rule.

## Android: Tasker and MacroDroid

- **Tasker:** make a task with **Browse URL** (or **Send Intent** with action `android.intent.action.VIEW` and the link as data). Attach it to any profile: time, location, battery, Wi-Fi.
- **MacroDroid:** use **Open Website / HTTP GET**, set to open in the browser, with the link.

## QR codes

Put a link in any QR code (a QR maker, or the QR component in an app). Scan it with your phone's camera app to open the link.

Utopia's own scanner opens Utopia QR codes for apps, shared data and pairing (see [Barcodes](barcodes.md)). It treats an `https` link by opening it. It does not run a `utopia://run` link directly, so use the camera app.

## NFC tags

1. Write the link to a tag as a URL record, using an app like NFC Tools. Tapping the tag then opens the link.
2. Or let an app write it: an app can write a tag itself with the `nfc` native op. A `utopia://` or `https://` link becomes a URL record; anything else becomes a text record. See [native ops](../reference/native.md).

Differences by phone:

- **Android:** a tag written this way opens Utopia and runs the action even when Utopia is closed. The same consent as any link applies.
- **iPhone:** iOS won't start Utopia from a background tag tap. Use an **NFC** Shortcuts automation with the link, or read a tag from inside an open app.
- **Web:** writing works only in Android Chrome (Web NFC). Other browsers say NFC isn't available.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes, `https` links; NFC only in Android Chrome | Yes, `utopia://` links; no NFC | Yes; NFC through Shortcuts only, reads in the foreground | Yes; tags run actions even when Utopia is closed |

## Limits

- Siri, Shortcuts "actions" and Android app actions for these actions are planned (the shared action list exists), but they aren't available yet. Use the links above.
- Values passed in a link are always text.
